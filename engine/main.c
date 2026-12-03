#include "satya.h"

#include <errno.h>
#include <math.h>
#include <pthread.h>
#include <signal.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

#define DEFAULT_SYSTEM "You are SatyaAI, a helpful AI assistant."

static const char *arg_value(int argc, char **argv, const char *key, const char *def) {
    for (int i = 1; i + 1 < argc; i++) {
        if (strcmp(argv[i], key) == 0) return argv[i + 1];
    }
    return def;
}

static int arg_flag(int argc, char **argv, const char *key) {
    for (int i = 1; i < argc; i++) if (strcmp(argv[i], key) == 0) return 1;
    return 0;
}

static void usage(void) {
    fprintf(stderr,
            "SatyaAI engine\n"
            "  satya train --data datasets --out checkpoints [--steps N] [--batch N]\n"
            "              [--threads N] [--lr F] [--resume] [--seed N]\n"
            "              [--init-model PATH] [--answer-loss]\n"
            "  satya generate --model checkpoints/satya.bin --vocab datasets/vocab.bin\n"
            "                 --prompt \"...\" [--max N] [--temp F] [--top-k N]\n"
            "  satya serve --model ... --vocab ...\n"
            "  satya tokenize --vocab ... --text \"...\"\n"
            "  satya gradcheck\n");
}

static int join_path(char *dst, size_t cap, const char *dir, const char *name) {
    int n = snprintf(dst, cap, "%s/%s", dir, name);
    return (n > 0 && (size_t)n < cap) ? 0 : -1;
}

/* ------------------------------------------------------------------------- */
/* tokenizer inspection                                                      */
/* ------------------------------------------------------------------------- */
static int cmd_tokenize(int argc, char **argv) {
    const char *vocab = arg_value(argc, argv, "--vocab", "datasets/vocab.bin");
    const char *text = arg_value(argc, argv, "--text", "Hello, SatyaAI!");
    Tokenizer tok;
    if (tokenizer_load(vocab, &tok) != 0) {
        fprintf(stderr, "failed to load tokenizer: %s\n", vocab);
        return 1;
    }
    int *ids = NULL;
    int n = tokenizer_encode_alloc(&tok, text, &ids);
    if (n < 0) { tokenizer_free(&tok); return 1; }
    printf("tokens: %d\n", n);
    for (int i = 0; i < n; i++) printf("%d%s", ids[i], i + 1 == n ? "\n" : " ");
    printf("decoded: ");
    for (int i = 0; i < n; i++) {
        const unsigned char *p = NULL;
        int len = tokenizer_token_text(&tok, ids[i], &p);
        if (len > 0) fwrite(p, 1, (size_t)len, stdout);
    }
    printf("\n");
    free(ids);
    tokenizer_free(&tok);
    return 0;
}

/* ------------------------------------------------------------------------- */
/* gradient check                                                            */
/* ------------------------------------------------------------------------- */
static int cmd_gradcheck(void) {
    Config cfg = {.vocab_size = 40, .n_layer = 2, .n_head = 2,
                  .n_embd = 16, .block_size = 8, .n_ff = 32};
    TensorBlock p, g;
    model_init(cfg, &p, 12345);
    if (tensor_block_init(cfg, &g) != 0) return 1;
    Workspace ws;
    if (workspace_init(cfg, cfg.block_size, &ws) != 0) return 1;
    uint64_t rng = 999;
    int tokens[9];
    for (int i = 0; i < 9; i++) tokens[i] = (int)(rng_next(&rng) % cfg.vocab_size);
    memset(g.data, 0, g.n * sizeof(float));
    float loss = 0.0f;
    model_forward_backward(&cfg, &p.t, &ws, tokens, 1, &g, NULL, &loss);
    printf("loss = %.6f\n", loss);
    int checks = 48;
    double max_rel = 0.0;
    int significant = 0;
    for (int k = 0; k < checks; k++) {
        size_t idx = (size_t)(rng_next(&rng) % p.n);
        float analytic = g.data[idx];
        float eps = 2e-3f;
        float orig = p.data[idx];
        p.data[idx] = orig + eps;
        float lp = model_forward_loss(&cfg, &p.t, &ws, tokens, NULL);
        p.data[idx] = orig - eps;
        float lm = model_forward_loss(&cfg, &p.t, &ws, tokens, NULL);
        p.data[idx] = orig;
        float numeric = (lp - lm) / (2.0f * eps);
        double denom = fabs((double)analytic) + fabs((double)numeric) + 1e-6;
        double rel = fabs((double)analytic - (double)numeric) / denom;
        if (fabs(analytic) > 1e-4) {
            significant++;
            if (rel > max_rel) max_rel = rel;
        }
        if (k < 12) {
            printf("  param %zu: analytic %+.6f numeric %+.6f rel %.3g\n",
                   idx, analytic, numeric, rel);
        }
    }
    printf("significant params checked: %d, max relative error: %.3g\n",
           significant, max_rel);
    workspace_free(&ws);
    tensor_block_free(&p);
    tensor_block_free(&g);
    return max_rel < 2e-2 ? 0 : 1;
}

/* ------------------------------------------------------------------------- */
/* training                                                                  */
/* ------------------------------------------------------------------------- */
static int sample_windows(const uint16_t *data, size_t n, int T, int count,
                          size_t *out, uint64_t *rng) {
    if (n < (size_t)T + 2) return 0;
    size_t limit = n - (size_t)T - 2;
    for (int i = 0; i < count; i++) out[i] = (size_t)(rng_next(rng) % (limit + 1));
    return count;
}

static int cmd_train(int argc, char **argv) {
    const char *data_dir = arg_value(argc, argv, "--data", "datasets");
    const char *out_dir = arg_value(argc, argv, "--out", "checkpoints");
    int steps = atoi(arg_value(argc, argv, "--steps", "6000"));
    int batch = atoi(arg_value(argc, argv, "--batch", "8"));
    int nthreads = atoi(arg_value(argc, argv, "--threads", "8"));
    double base_lr = atof(arg_value(argc, argv, "--lr", "0.0008"));
    int seed = atoi(arg_value(argc, argv, "--seed", "2026"));
    int val_every = atoi(arg_value(argc, argv, "--val-every", "250"));
    int save_every = atoi(arg_value(argc, argv, "--save-every", "500"));
    int resume = arg_flag(argc, argv, "--resume");
    int answer_loss = arg_flag(argc, argv, "--answer-loss");
    const char *init_model = arg_value(argc, argv, "--init-model", NULL);
    if (steps < 1) steps = 1;
    if (batch < 1) batch = 1;
    if (nthreads < 1) nthreads = 1;
    if (nthreads > batch) nthreads = batch;
    if (nthreads > 32) nthreads = 32;
    int warmup = atoi(arg_value(argc, argv, "--warmup", "200"));
    double wd = atof(arg_value(argc, argv, "--wd", "0.01"));

    char path[4096];
    join_path(path, sizeof(path), data_dir, "vocab.bin");
    Tokenizer tok;
    if (tokenizer_load(path, &tok) != 0) {
        fprintf(stderr, "failed to load %s\n", path);
        return 1;
    }
    int assistant_id = -1, end_id = -1;
    for (int i = 0; i < tok.n_specials; i++) {
        if (strcmp(tok.special_str[i], "<|assistant|>") == 0) assistant_id = tok.special_ids[i];
        if (strcmp(tok.special_str[i], "<|end|>") == 0) end_id = tok.special_ids[i];
    }
    int vocab = tok.vocab_size;
    tokenizer_free(&tok);
    if (answer_loss && (assistant_id < 0 || end_id < 0)) {
        fprintf(stderr, "answer-loss requires <|assistant|> and <|end|> special tokens\n");
        return 1;
    }

    join_path(path, sizeof(path), data_dir, "train.bin");
    unsigned char *train_raw = NULL, *val_raw = NULL;
    size_t train_bytes = 0, val_bytes = 0;
    if (read_file(path, &train_raw, &train_bytes) != 0) {
        fprintf(stderr, "failed to load %s\n", path);
        return 1;
    }
    join_path(path, sizeof(path), data_dir, "val.bin");
    if (read_file(path, &val_raw, &val_bytes) != 0) {
        fprintf(stderr, "failed to load %s\n", path);
        free(train_raw);
        return 1;
    }
    if ((train_bytes & 1) || (val_bytes & 1)) {
        fprintf(stderr, "token files must contain uint16 values\n");
        return 1;
    }
    const uint16_t *train = (const uint16_t *)train_raw;
    const uint16_t *val = (const uint16_t *)val_raw;
    size_t train_n = train_bytes / 2, val_n = val_bytes / 2;

    TensorBlock p, m, v, grad;
    memset(&p, 0, sizeof(p));
    memset(&m, 0, sizeof(m));
    memset(&v, 0, sizeof(v));
    memset(&grad, 0, sizeof(grad));
    Config cfg;
    int start_step = 1;
    char state_path[4096];
    join_path(state_path, sizeof(state_path), out_dir, "satya_state.bin");
    if (resume) {
        int st = 0;
        if (load_state(state_path, &cfg, &st, &p, &m, &v) == 0) {
            start_step = st + 1;
            printf("resumed at step %d\n", st);
        } else {
            printf("no resumable state, starting fresh\n");
            resume = 0;
        }
    }
    if (!resume) {
        if (init_model) {
            if (load_model(init_model, &cfg, &p) != 0) {
                fprintf(stderr, "failed to load init model: %s\n", init_model);
                return 1;
            }
            printf("initialized weights from %s\n", init_model);
            if (tensor_block_init(cfg, &m) != 0 || tensor_block_init(cfg, &v) != 0) {
                fprintf(stderr, "out of memory\n");
                return 1;
            }
        } else {
            cfg = (Config){.vocab_size = vocab, .n_layer = 4, .n_head = 4,
                           .n_embd = 160, .block_size = 256, .n_ff = 640};
            const char *ms = arg_value(argc, argv, "--model", NULL);
            if (ms) {
                int L, H, C, S, F;
                if (sscanf(ms, "%d,%d,%d,%d,%d", &L, &H, &C, &S, &F) == 5) {
                    cfg.n_layer = L; cfg.n_head = H; cfg.n_embd = C;
                    cfg.block_size = S; cfg.n_ff = F;
                }
            }
            cfg.vocab_size = vocab;
            if (cfg.n_embd % cfg.n_head != 0) {
                fprintf(stderr, "n_embd must be divisible by n_head\n");
                return 1;
            }
            model_init(cfg, &p, (uint64_t)seed);
            if (tensor_block_init(cfg, &m) != 0 || tensor_block_init(cfg, &v) != 0) {
                fprintf(stderr, "out of memory\n");
                return 1;
            }
        }
    }
    if (cfg.vocab_size != vocab) {
        fprintf(stderr, "model vocab (%d) does not match tokenizer (%d)\n",
                cfg.vocab_size, vocab);
        return 1;
    }
    if (train_n < (size_t)cfg.block_size + 2 || val_n < (size_t)cfg.block_size + 2) {
        fprintf(stderr, "token data is too short for block size %d\n", cfg.block_size);
        return 1;
    }
    if (tensor_block_init(cfg, &grad) != 0) {
        fprintf(stderr, "out of memory\n");
        return 1;
    }
    size_t np = p.n;
    float *gsum = (float *)calloc(np, sizeof(float));
    if (!gsum) return 1;

    int per_thread = (batch + nthreads - 1) / nthreads;
    Workspace *ws = (Workspace *)calloc((size_t)nthreads, sizeof(Workspace));
    TensorBlock *gthread = (TensorBlock *)calloc((size_t)nthreads, sizeof(TensorBlock));
    TrainJob *jobs = (TrainJob *)calloc((size_t)nthreads, sizeof(TrainJob));
    pthread_t *tids = (pthread_t *)calloc((size_t)nthreads, sizeof(pthread_t));
    size_t **offsets = (size_t **)calloc((size_t)nthreads, sizeof(size_t *));
    if (!ws || !gthread || !jobs || !tids || !offsets) return 1;
    for (int i = 0; i < nthreads; i++) {
        if (workspace_init(cfg, cfg.block_size, &ws[i]) != 0 ||
            tensor_block_init(cfg, &gthread[i]) != 0) {
            fprintf(stderr, "out of memory allocating thread workspaces\n");
            return 1;
        }
        offsets[i] = (size_t *)calloc((size_t)per_thread, sizeof(size_t));
    }

    printf("SatyaAI training\n");
    printf("  params: %zu\n", np);
    printf("  layers: %d  heads: %d  embd: %d  ctx: %d  ffn: %d  vocab: %d\n",
           cfg.n_layer, cfg.n_head, cfg.n_embd, cfg.block_size, cfg.n_ff, cfg.vocab_size);
    printf("  train tokens: %zu  val tokens: %zu\n", train_n, val_n);
    printf("  batch: %d  threads: %d  steps: %d  lr: %.3g  warmup: %d\n",
           batch, nthreads, steps, base_lr, warmup);
    printf("  answer-only loss: %s\n", answer_loss ? "on" : "off");
    fflush(stdout);

    uint64_t rng = (uint64_t)seed * 6364136223846793005ULL + 1442695040888963407ULL;
    double best_val = 1e30;
    int best_step = 0;
    double t_last = now_seconds();
    double tokens_per_step = (double)batch * cfg.block_size;
    int final_step = start_step - 1;

    for (int step = start_step; step <= steps; step++) {
        double lr;
        if (step <= warmup) {
            lr = base_lr * (double)step / (double)warmup;
        } else {
            double prog = (double)(step - warmup) / (double)((steps > warmup) ? (steps - warmup) : 1);
            if (prog > 1.0) prog = 1.0;
            lr = base_lr * (0.1 + 0.9 * 0.5 * (1.0 + cos(M_PI * prog)));
        }
        memset(gsum, 0, np * sizeof(float));
        double step_loss = 0.0;
        int seq = 0;
        for (int i = 0; i < nthreads; i++) {
            jobs[i].cfg = &cfg;
            jobs[i].model = &p.t;
            jobs[i].data = train;
            jobs[i].data_len = train_n;
            jobs[i].T = cfg.block_size;
            jobs[i].batch_global = batch;
            jobs[i].seed = rng_next(&rng);
            jobs[i].ws = &ws[i];
            jobs[i].grad = &gthread[i];
            jobs[i].offsets = offsets[i];
            jobs[i].n_offsets = 0;
            jobs[i].answer_loss = answer_loss;
            jobs[i].assistant_id = assistant_id;
            jobs[i].end_id = end_id;
            jobs[i].loss = 0.0;
        }
        for (int b = 0; b < batch; b++) {
            int ti = b % nthreads;
            jobs[ti].offsets[jobs[ti].n_offsets++] = (size_t)(rng_next(&rng) % (train_n - cfg.block_size - 1));
            seq++;
        }
        (void)seq;
        if (nthreads == 1) {
            train_worker(&jobs[0]);
        } else {
            for (int i = 0; i < nthreads; i++) {
                if (pthread_create(&tids[i], NULL, train_worker, &jobs[i]) != 0) {
                    fprintf(stderr, "pthread_create failed\n");
                    return 1;
                }
            }
            for (int i = 0; i < nthreads; i++) pthread_join(tids[i], NULL);
        }
        for (int i = 0; i < nthreads; i++) {
            step_loss += jobs[i].loss;
            for (size_t k = 0; k < np; k++) gsum[k] += gthread[i].data[k];
        }
        step_loss /= (double)batch;

        double norm2 = 0.0;
        for (size_t k = 0; k < np; k++) norm2 += (double)gsum[k] * gsum[k];
        double gnorm = sqrt(norm2);
        double clip = 1.0;
        double gscale = gnorm > clip ? clip / gnorm : 1.0;
        float b1 = 0.9f, b2 = 0.95f, eps = 1e-8f;
        float bc1 = 1.0f - powf(b1, (float)step);
        float bc2 = 1.0f - powf(b2, (float)step);
        float lrf = (float)lr;
        for (size_t k = 0; k < np; k++) {
            float g = (float)(gsum[k] * gscale);
            m.data[k] = b1 * m.data[k] + (1.0f - b1) * g;
            v.data[k] = b2 * v.data[k] + (1.0f - b2) * g * g;
            float mh = m.data[k] / bc1;
            float vh = v.data[k] / bc2;
            p.data[k] -= lrf * (float)wd * p.data[k];
            p.data[k] -= lrf * mh / (sqrtf(vh) + eps);
        }

        if (step % 10 == 0 || step == start_step) {
            double now = now_seconds();
            double dt = now - t_last;
            printf("step %6d | loss %.4f | lr %.2e | gnorm %.3f | %.1f ms | %.0f tok/s\n",
                   step, step_loss, lr, gnorm, 1000.0 * dt / 10.0,
                   tokens_per_step * 10.0 / (dt > 1e-9 ? dt : 1e-9));
            fflush(stdout);
            t_last = now;
        }
        final_step = step;

        if (val_every > 0 && (step % val_every == 0 || step == steps)) {
            int nval = 32;
            double vloss = 0.0;
            uint64_t vrng = (uint64_t)(1234567 + step);
            size_t *voff = (size_t *)malloc((size_t)nval * sizeof(size_t));
            sample_windows(val, val_n, cfg.block_size, nval, voff, &vrng);
            for (int i = 0; i < nval; i++) {
                for (int t = 0; t <= cfg.block_size; t++) {
                    ws[0].tokens[t] = (int)val[voff[i] + (size_t)t];
                }
                const unsigned char *vmask = NULL;
                if (answer_loss) {
                    model_build_answer_mask(ws[0].tokens, cfg.block_size,
                                            assistant_id, end_id, ws[0].loss_mask);
                    vmask = ws[0].loss_mask;
                }
                vloss += model_forward_loss(&cfg, &p.t, &ws[0], ws[0].tokens, vmask);
            }
            vloss /= (double)nval;
            free(voff);
            printf("         val loss %.4f\n", vloss);
            fflush(stdout);
            if (vloss < best_val) {
                best_val = vloss;
                best_step = step;
                join_path(path, sizeof(path), out_dir, "satya_best.bin");
                save_model(path, cfg, &p.t);
            }
        }

        if (save_every > 0 && (step % save_every == 0 || step == steps)) {
            join_path(path, sizeof(path), out_dir, "satya.bin");
            save_model(path, cfg, &p.t);
            join_path(path, sizeof(path), out_dir, "satya_state.bin");
            save_state(path, cfg, step, &p.t, &m.t, &v.t);
        }
    }

    join_path(path, sizeof(path), out_dir, "satya.bin");
    save_model(path, cfg, &p.t);
    join_path(path, sizeof(path), out_dir, "satya_state.bin");
    save_state(path, cfg, final_step, &p.t, &m.t, &v.t);
    printf("done. best val %.4f at step %d\n", best_val, best_step);
    join_path(path, sizeof(path), out_dir, "satya_best.bin");
    FILE *bf = fopen(path, "rb");
    if (!bf) {
        save_model(path, cfg, &p.t);
    } else {
        fclose(bf);
    }
    fflush(stdout);
    for (int i = 0; i < nthreads; i++) {
        workspace_free(&ws[i]);
        tensor_block_free(&gthread[i]);
        free(offsets[i]);
    }
    free(ws); free(gthread); free(jobs); free(tids); free(offsets);
    free(gsum);
    tensor_block_free(&p);
    tensor_block_free(&m);
    tensor_block_free(&v);
    tensor_block_free(&grad);
    free(train_raw);
    free(val_raw);
    return 0;
}

/* ------------------------------------------------------------------------- */
/* generation                                                                */
/* ------------------------------------------------------------------------- */
static int load_all(const char *model_path, const char *vocab_path,
                    Config *cfg, TensorBlock *p, Tokenizer *tok, InferCtx *ctx) {
    if (load_model(model_path, cfg, p) != 0) {
        fprintf(stderr, "failed to load model: %s\n", model_path);
        return -1;
    }
    if (tokenizer_load(vocab_path, tok) != 0) {
        fprintf(stderr, "failed to load tokenizer: %s\n", vocab_path);
        tensor_block_free(p);
        return -1;
    }
    if (tok->vocab_size != cfg->vocab_size) {
        fprintf(stderr, "model/tokenizer vocabulary mismatch\n");
        tokenizer_free(tok);
        tensor_block_free(p);
        return -1;
    }
    if (infer_init(*cfg, &p->t, ctx) != 0) {
        fprintf(stderr, "failed to allocate inference context\n");
        tokenizer_free(tok);
        tensor_block_free(p);
        return -1;
    }
    return 0;
}

static char *build_prompt(const char *system, const char *user) {
    size_t n = strlen(system) + strlen(user) + 64;
    char *buf = (char *)malloc(n);
    if (!buf) return NULL;
    snprintf(buf, n, "<|system|>%s<|user|>%s<|assistant|>", system, user);
    return buf;
}

static int cmd_generate(int argc, char **argv) {
    const char *model_path = arg_value(argc, argv, "--model", "checkpoints/satya.bin");
    const char *vocab_path = arg_value(argc, argv, "--vocab", "datasets/vocab.bin");
    const char *prompt = arg_value(argc, argv, "--prompt", "Hello");
    const char *system = arg_value(argc, argv, "--system", DEFAULT_SYSTEM);
    int max_new = atoi(arg_value(argc, argv, "--max", "120"));
    float temp = (float)atof(arg_value(argc, argv, "--temp", "0.8"));
    int top_k = atoi(arg_value(argc, argv, "--top-k", "40"));
    float top_p = (float)atof(arg_value(argc, argv, "--top-p", "0.95"));
    int raw = arg_flag(argc, argv, "--raw");
    uint64_t seed = (uint64_t)time(NULL) ^ ((uint64_t)getpid() << 16);
    Config cfg;
    TensorBlock p;
    Tokenizer tok;
    InferCtx ctx;
    if (load_all(model_path, vocab_path, &cfg, &p, &tok, &ctx) != 0) return 1;
    char *full = raw ? strdup(prompt) : build_prompt(system, prompt);
    if (!full) return 1;
    int *ids = NULL;
    int n = tokenizer_encode_alloc(&tok, full, &ids);
    if (n < 0) { free(full); return 1; }
    unsigned char *out = NULL;
    int out_len = 0, gen = 0;
    if (generate_text(&cfg, &p.t, &tok, &ctx, ids, n, max_new, temp, top_k,
                      top_p, seed, &out, &out_len, &gen) != 0) {
        fprintf(stderr, "generation failed\n");
        return 1;
    }
    fwrite(out, 1, (size_t)out_len, stdout);
    printf("\n");
    printf("[%d tokens, %zu bytes prompt]\n", gen, strlen(full));
    free(out);
    free(ids);
    free(full);
    infer_free(&ctx);
    tokenizer_free(&tok);
    tensor_block_free(&p);
    return 0;
}

/* ------------------------------------------------------------------------- */
/* server mode: JSON-free hex protocol over stdin/stdout                     */
/* ------------------------------------------------------------------------- */
static int hexval(int c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
}

static unsigned char *hex_decode(const char *s, int *out_len) {
    size_t n = strlen(s);
    if (n & 1) return NULL;
    unsigned char *buf = (unsigned char *)malloc(n / 2 + 1);
    if (!buf) return NULL;
    for (size_t i = 0; i < n; i += 2) {
        int a = hexval((unsigned char)s[i]);
        int b = hexval((unsigned char)s[i + 1]);
        if (a < 0 || b < 0) { free(buf); return NULL; }
        buf[i / 2] = (unsigned char)((a << 4) | b);
    }
    buf[n / 2] = 0;
    *out_len = (int)(n / 2);
    return buf;
}

static void print_hex(const unsigned char *buf, int len) {
    static const char *hex = "0123456789abcdef";
    for (int i = 0; i < len; i++) {
        fputc(hex[buf[i] >> 4], stdout);
        fputc(hex[buf[i] & 15], stdout);
    }
}

static int cmd_serve(int argc, char **argv) {
    const char *model_path = arg_value(argc, argv, "--model", "checkpoints/satya.bin");
    const char *vocab_path = arg_value(argc, argv, "--vocab", "datasets/vocab.bin");
    Config cfg;
    TensorBlock p;
    Tokenizer tok;
    InferCtx ctx;
    if (load_all(model_path, vocab_path, &cfg, &p, &tok, &ctx) != 0) return 1;
    setvbuf(stdout, NULL, _IONBF, 0);
    printf("READY %zu %d %d\n", p.n, cfg.vocab_size, cfg.block_size);
    fflush(stdout);
    char *line = NULL;
    size_t linecap = 0;
    while (getline(&line, &linecap, stdin) >= 0) {
        char *nl = strchr(line, '\n');
        if (nl) *nl = 0;
        if (strcmp(line, "PING") == 0) {
            printf("PONG\n");
            fflush(stdout);
            continue;
        }
        if (strcmp(line, "QUIT") == 0) break;
        if (strncmp(line, "GEN ", 4) != 0) {
            printf("ERR 62616420636f6d6d616e64\n");
            fflush(stdout);
            continue;
        }
        char *save = NULL;
        char *hex = strtok_r(line + 4, " ", &save);
        char *smax = strtok_r(NULL, " ", &save);
        char *stemp = strtok_r(NULL, " ", &save);
        char *stopk = strtok_r(NULL, " ", &save);
        char *stopp = strtok_r(NULL, " ", &save);
        char *sseed = strtok_r(NULL, " ", &save);
        if (!hex || !smax || !stemp || !stopk || !stopp || !sseed) {
            printf("ERR 6261642072657175657374\n");
            fflush(stdout);
            continue;
        }
        int prompt_bytes = 0;
        unsigned char *prompt = hex_decode(hex, &prompt_bytes);
        if (!prompt || prompt_bytes <= 0 || prompt_bytes > 65536) {
            free(prompt);
            printf("ERR 6261642070726f6d7074\n");
            fflush(stdout);
            continue;
        }
        int max_new = atoi(smax);
        float temp = (float)atof(stemp);
        int top_k = atoi(stopk);
        float top_p = (float)atof(stopp);
        uint64_t seed = strtoull(sseed, NULL, 10);
        if (max_new < 1) max_new = 1;
        if (max_new > cfg.block_size) max_new = cfg.block_size;
        int *ids = NULL;
        int n = tokenizer_encode_alloc(&tok, (char *)prompt, &ids);
        if (n < 0) {
            free(prompt);
            printf("ERR 656e636f6465206661696c6564\n");
            fflush(stdout);
            continue;
        }
        unsigned char *out = NULL;
        int out_len = 0, gen = 0;
        if (generate_text(&cfg, &p.t, &tok, &ctx, ids, n, max_new, temp,
                          top_k, top_p, seed, &out, &out_len, &gen) != 0) {
            free(ids); free(prompt);
            printf("ERR 67656e65726174696f6e206661696c6564\n");
            fflush(stdout);
            continue;
        }
        printf("R ");
        print_hex(out, out_len);
        printf("\nDONE %d\n", gen);
        fflush(stdout);
        free(out); free(ids); free(prompt);
    }
    free(line);
    infer_free(&ctx);
    tokenizer_free(&tok);
    tensor_block_free(&p);
    return 0;
}

int main(int argc, char **argv) {
    signal(SIGPIPE, SIG_IGN);
    if (argc < 2) { usage(); return 1; }
    if (strcmp(argv[1], "train") == 0) return cmd_train(argc, argv);
    if (strcmp(argv[1], "generate") == 0) return cmd_generate(argc, argv);
    if (strcmp(argv[1], "serve") == 0) return cmd_serve(argc, argv);
    if (strcmp(argv[1], "tokenize") == 0) return cmd_tokenize(argc, argv);
    if (strcmp(argv[1], "gradcheck") == 0) return cmd_gradcheck();
    usage();
    return 1;
}
