#include "satya.h"

#include <errno.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

static int cfg_valid(Config c) {
    return c.vocab_size > 0 && c.n_layer > 0 && c.n_head > 0 &&
           c.n_embd > 0 && c.block_size > 0 && c.n_ff > 0 &&
           (c.n_embd % c.n_head) == 0;
}

size_t model_param_count(Config c) {
    size_t V = (size_t)c.vocab_size, S = (size_t)c.block_size;
    size_t L = (size_t)c.n_layer, C = (size_t)c.n_embd, F = (size_t)c.n_ff;
    return V * C + S * C + L * C + L * C + L * 3 * C * C + L * 3 * C +
           L * C * C + L * C + L * C + L * C + L * F * C + L * F +
           L * C * F + L * C + C + C;
}

void bind_tensors(Config c, float *data, Tensors *t) {
    size_t V = (size_t)c.vocab_size, S = (size_t)c.block_size;
    size_t L = (size_t)c.n_layer, C = (size_t)c.n_embd, F = (size_t)c.n_ff;
    float *p = data;
    t->wte = p; p += V * C;
    t->wpe = p; p += S * C;
    t->ln1w = p; p += L * C;
    t->ln1b = p; p += L * C;
    t->wqkv = p; p += L * 3 * C * C;
    t->bqkv = p; p += L * 3 * C;
    t->wattn = p; p += L * C * C;
    t->battn = p; p += L * C;
    t->ln2w = p; p += L * C;
    t->ln2b = p; p += L * C;
    t->wfc = p; p += L * F * C;
    t->bfc = p; p += L * F;
    t->wproj = p; p += L * C * F;
    t->bproj = p; p += L * C;
    t->lnfw = p; p += C;
    t->lnfb = p; p += C;
}

static int tensor_block_init_with(Config c, TensorBlock *b) {
    b->n = model_param_count(c);
    b->data = (float *)calloc(b->n, sizeof(float));
    if (!b->data) return -1;
    bind_tensors(c, b->data, &b->t);
    return 0;
}

int tensor_block_init(Config c, TensorBlock *b) {
    return tensor_block_init_with(c, b);
}

void tensor_block_free(TensorBlock *b) {
    free(b->data);
    b->data = NULL;
    b->n = 0;
}

static size_t ws_float_count(Config c, int T) {
    size_t L = (size_t)c.n_layer, C = (size_t)c.n_embd, F = (size_t)c.n_ff;
    size_t V = (size_t)c.vocab_size, H = (size_t)c.n_head;
    size_t n = 0;
    n += (L + 1) * (size_t)T * C;       /* xs */
    n += L * (size_t)T * C;             /* ln1 */
    n += L * (size_t)T * 3 * C;         /* qkv */
    n += L * H * (size_t)T * (size_t)T; /* probs */
    n += L * (size_t)T * C;             /* attn_out */
    n += L * (size_t)T * C;             /* x2 */
    n += L * (size_t)T * C;             /* ln2 */
    n += L * (size_t)T * F;             /* ffn_h */
    n += L * (size_t)T * F;             /* ffn_g */
    n += (size_t)T * C;                 /* final */
    n += (size_t)T * V;                 /* logits */
    n += (size_t)T * V;                 /* dlogits */
    n += (size_t)T * C;                 /* dx */
    n += (size_t)T * C;                 /* dln1 */
    n += (size_t)T * 3 * C;             /* dqkv */
    n += (size_t)T * C;                 /* dattn_out */
    n += (size_t)T * F;                 /* dffn_h */
    n += (size_t)T * C;                 /* dln2 */
    n += (size_t)T * (size_t)T;         /* dprobs */
    return n;
}

int workspace_init(Config c, int T, Workspace *ws) {
    memset(ws, 0, sizeof(*ws));
    if (T <= 0 || T > c.block_size) return -1;
    ws->T = T;
    ws->C = c.n_embd;
    ws->n = ws_float_count(c, T);
    ws->data = (float *)calloc(ws->n, sizeof(float));
    ws->tokens = (int *)calloc((size_t)T + 1, sizeof(int));
    ws->targets = (int *)calloc((size_t)T + 1, sizeof(int));
    ws->loss_mask = (unsigned char *)calloc((size_t)T + 1, sizeof(unsigned char));
    if (!ws->data || !ws->tokens || !ws->targets || !ws->loss_mask) {
        workspace_free(ws);
        return -1;
    }
    size_t L = (size_t)c.n_layer, C = (size_t)c.n_embd, F = (size_t)c.n_ff;
    size_t V = (size_t)c.vocab_size, H = (size_t)c.n_head;
    float *p = ws->data;
    ws->xs = p; p += (L + 1) * (size_t)T * C;
    ws->ln1 = p; p += L * (size_t)T * C;
    ws->qkv = p; p += L * (size_t)T * 3 * C;
    ws->probs = p; p += L * H * (size_t)T * (size_t)T;
    ws->attn_out = p; p += L * (size_t)T * C;
    ws->x2 = p; p += L * (size_t)T * C;
    ws->ln2 = p; p += L * (size_t)T * C;
    ws->ffn_h = p; p += L * (size_t)T * F;
    ws->ffn_g = p; p += L * (size_t)T * F;
    ws->final = p; p += (size_t)T * C;
    ws->logits = p; p += (size_t)T * V;
    ws->dlogits = p; p += (size_t)T * V;
    ws->dx = p; p += (size_t)T * C;
    ws->dln1 = p; p += (size_t)T * C;
    ws->dqkv = p; p += (size_t)T * 3 * C;
    ws->dattn_out = p; p += (size_t)T * C;
    ws->dffn_h = p; p += (size_t)T * F;
    ws->dln2 = p; p += (size_t)T * C;
    ws->dprobs = p; p += (size_t)T * (size_t)T;
    return 0;
}

void workspace_free(Workspace *ws) {
    free(ws->data);
    free(ws->tokens);
    free(ws->targets);
    free(ws->loss_mask);
    memset(ws, 0, sizeof(*ws));
}

uint64_t rng_next(uint64_t *state) {
    uint64_t z = (*state += 0x9e3779b97f4a7c15ULL);
    z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ULL;
    z = (z ^ (z >> 27)) * 0x94d049bb133111ebULL;
    return z ^ (z >> 31);
}

float rng_normal(uint64_t *state) {
    double u1 = 0.0, u2 = 0.0;
    do {
        u1 = (double)(rng_next(state) >> 11) / 9007199254740992.0;
    } while (u1 <= 1e-12);
    u2 = (double)(rng_next(state) >> 11) / 9007199254740992.0;
    return (float)(sqrt(-2.0 * log(u1)) * cos(6.283185307179586 * u2));
}

double now_seconds(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (double)ts.tv_sec + (double)ts.tv_nsec * 1e-9;
}

int read_file(const char *path, unsigned char **out, size_t *n) {
    FILE *f = fopen(path, "rb");
    if (!f) return -1;
    if (fseek(f, 0, SEEK_END) != 0) { fclose(f); return -1; }
    long sz = ftell(f);
    if (sz < 0) { fclose(f); return -1; }
    rewind(f);
    unsigned char *buf = (unsigned char *)malloc((size_t)sz + 1);
    if (!buf) { fclose(f); return -1; }
    size_t got = fread(buf, 1, (size_t)sz, f);
    fclose(f);
    if (got != (size_t)sz) { free(buf); return -1; }
    buf[sz] = 0;
    *out = buf;
    *n = (size_t)sz;
    return 0;
}

int write_file(const char *path, const void *data, size_t n) {
    FILE *f = fopen(path, "wb");
    if (!f) return -1;
    size_t wrote = fwrite(data, 1, n, f);
    int rc = fclose(f);
    return (wrote == n && rc == 0) ? 0 : -1;
}

static int write_config(FILE *f, Config c) {
    int32_t v[6] = {c.vocab_size, c.n_layer, c.n_head, c.n_embd,
                    c.block_size, c.n_ff};
    return fwrite(v, sizeof(int32_t), 6, f) == 6 ? 0 : -1;
}

static int read_config(FILE *f, Config *c) {
    int32_t v[6];
    if (fread(v, sizeof(int32_t), 6, f) != 6) return -1;
    c->vocab_size = v[0];
    c->n_layer = v[1];
    c->n_head = v[2];
    c->n_embd = v[3];
    c->block_size = v[4];
    c->n_ff = v[5];
    return cfg_valid(*c) ? 0 : -1;
}

int save_model(const char *path, Config cfg, const Tensors *t) {
    FILE *f = fopen(path, "wb");
    if (!f) return -1;
    size_t np = model_param_count(cfg);
    int ok = 1;
    ok &= fwrite(SATYA_MAGIC_MODEL, 1, 8, f) == 8;
    int32_t ver = SATYA_VERSION;
    ok &= fwrite(&ver, sizeof(int32_t), 1, f) == 1;
    ok &= write_config(f, cfg) == 0;
    ok &= fwrite(&np, sizeof(size_t), 1, f) == 1;
    ok &= fwrite(t->wte, sizeof(float), np, f) == np;
    ok &= fclose(f) == 0;
    return ok ? 0 : -1;
}

int load_model(const char *path, Config *cfg, TensorBlock *params) {
    FILE *f = fopen(path, "rb");
    if (!f) return -1;
    char magic[8];
    int32_t ver = 0;
    size_t np = 0;
    int ok = 1;
    ok &= fread(magic, 1, 8, f) == 8 && memcmp(magic, SATYA_MAGIC_MODEL, 8) == 0;
    ok &= fread(&ver, sizeof(int32_t), 1, f) == 1 && ver == SATYA_VERSION;
    ok &= read_config(f, cfg) == 0;
    ok &= fread(&np, sizeof(size_t), 1, f) == 1;
    if (!ok || np != model_param_count(*cfg)) { fclose(f); return -1; }
    params->n = np;
    params->data = (float *)malloc(np * sizeof(float));
    if (!params->data) { fclose(f); return -1; }
    if (fread(params->data, sizeof(float), np, f) != np) {
        free(params->data);
        params->data = NULL;
        fclose(f);
        return -1;
    }
    fclose(f);
    bind_tensors(*cfg, params->data, &params->t);
    return 0;
}

int save_state(const char *path, Config cfg, int step, const Tensors *p,
               const Tensors *m, const Tensors *v) {
    FILE *f = fopen(path, "wb");
    if (!f) return -1;
    size_t np = model_param_count(cfg);
    int32_t ver = SATYA_VERSION;
    int ok = 1;
    ok &= fwrite(SATYA_MAGIC_STATE, 1, 8, f) == 8;
    ok &= fwrite(&ver, sizeof(int32_t), 1, f) == 1;
    ok &= write_config(f, cfg) == 0;
    int32_t st = step;
    ok &= fwrite(&st, sizeof(int32_t), 1, f) == 1;
    ok &= fwrite(&np, sizeof(size_t), 1, f) == 1;
    ok &= fwrite(p->wte, sizeof(float), np, f) == np;
    ok &= fwrite(m->wte, sizeof(float), np, f) == np;
    ok &= fwrite(v->wte, sizeof(float), np, f) == np;
    ok &= fclose(f) == 0;
    return ok ? 0 : -1;
}

int load_state(const char *path, Config *cfg, int *step, TensorBlock *p,
               TensorBlock *m, TensorBlock *v) {
    FILE *f = fopen(path, "rb");
    if (!f) return -1;
    char magic[8];
    int32_t ver = 0, st = 0;
    size_t np = 0;
    int ok = 1;
    ok &= fread(magic, 1, 8, f) == 8 && memcmp(magic, SATYA_MAGIC_STATE, 8) == 0;
    ok &= fread(&ver, sizeof(int32_t), 1, f) == 1 && ver == SATYA_VERSION;
    ok &= read_config(f, cfg) == 0;
    ok &= fread(&st, sizeof(int32_t), 1, f) == 1;
    ok &= fread(&np, sizeof(size_t), 1, f) == 1;
    if (!ok || np != model_param_count(*cfg)) { fclose(f); return -1; }
    if (tensor_block_init(*cfg, p) != 0) { fclose(f); return -1; }
    if (tensor_block_init(*cfg, m) != 0) { tensor_block_free(p); fclose(f); return -1; }
    if (tensor_block_init(*cfg, v) != 0) { tensor_block_free(p); tensor_block_free(m); fclose(f); return -1; }
    ok &= fread(p->data, sizeof(float), np, f) == np;
    ok &= fread(m->data, sizeof(float), np, f) == np;
    ok &= fread(v->data, sizeof(float), np, f) == np;
    fclose(f);
    if (!ok) {
        tensor_block_free(p);
        tensor_block_free(m);
        tensor_block_free(v);
        return -1;
    }
    *step = st;
    return 0;
}
