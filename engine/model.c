#include "satya.h"

#include <math.h>
#include <stdlib.h>
#include <string.h>

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

static inline float dotf(const float *restrict a, const float *restrict b, int n) {
    float s0 = 0.0f, s1 = 0.0f, s2 = 0.0f, s3 = 0.0f;
    int i = 0;
    for (; i + 3 < n; i += 4) {
        s0 += a[i] * b[i];
        s1 += a[i + 1] * b[i + 1];
        s2 += a[i + 2] * b[i + 2];
        s3 += a[i + 3] * b[i + 3];
    }
    float s = (s0 + s1) + (s2 + s3);
    for (; i < n; i++) s += a[i] * b[i];
    return s;
}

static void layernorm_forward(float *restrict y, const float *restrict x,
                              const float *restrict g, const float *restrict b,
                              int T, int C) {
    for (int t = 0; t < T; t++) {
        const float *xr = x + (size_t)t * C;
        float *yr = y + (size_t)t * C;
        float mean = 0.0f;
        for (int c = 0; c < C; c++) mean += xr[c];
        mean /= (float)C;
        float var = 0.0f;
        for (int c = 0; c < C; c++) {
            float d = xr[c] - mean;
            var += d * d;
        }
        var /= (float)C;
        float rstd = 1.0f / sqrtf(var + SATYA_LN_EPS);
        for (int c = 0; c < C; c++) {
            float xhat = (xr[c] - mean) * rstd;
            yr[c] = xhat * g[c] + b[c];
        }
    }
}

static void layernorm_backward(float *restrict dx, const float *restrict dy,
                               const float *restrict x, const float *restrict g,
                               float *restrict dg, float *restrict db,
                               int T, int C) {
    for (int t = 0; t < T; t++) {
        const float *xr = x + (size_t)t * C;
        const float *dyr = dy + (size_t)t * C;
        float *dxr = dx + (size_t)t * C;
        float mean = 0.0f;
        for (int c = 0; c < C; c++) mean += xr[c];
        mean /= (float)C;
        float var = 0.0f;
        for (int c = 0; c < C; c++) {
            float d = xr[c] - mean;
            var += d * d;
        }
        var /= (float)C;
        float rstd = 1.0f / sqrtf(var + SATYA_LN_EPS);
        float sum1 = 0.0f, sum2 = 0.0f;
        for (int c = 0; c < C; c++) {
            float dyg = dyr[c] * g[c];
            float xhat = (xr[c] - mean) * rstd;
            sum1 += dyg;
            sum2 += dyg * xhat;
        }
        float m1 = sum1 / (float)C;
        float m2 = sum2 / (float)C;
        for (int c = 0; c < C; c++) {
            float dyg = dyr[c] * g[c];
            float xhat = (xr[c] - mean) * rstd;
            dxr[c] += rstd * (dyg - m1 - xhat * m2);
            if (dg) dg[c] += dyr[c] * xhat;
            if (db) db[c] += dyr[c];
        }
    }
}

static inline float gelu_f(float x) {
    float x3 = x * x * x;
    return 0.5f * x * (1.0f + tanhf(0.7978845608028654f * (x + 0.044715f * x3)));
}

static inline float gelu_df(float x) {
    float x2 = x * x;
    float u = 0.7978845608028654f * (x + 0.044715f * x * x2);
    float th = tanhf(u);
    return 0.5f * (1.0f + th) +
           0.5f * x * (1.0f - th * th) * 0.7978845608028654f *
               (1.0f + 3.0f * 0.044715f * x2);
}

static void gelu_forward(float *y, const float *x, int n) {
    for (int i = 0; i < n; i++) y[i] = gelu_f(x[i]);
}

static void gelu_backward(float *dx, const float *x, int n) {
    for (int i = 0; i < n; i++) dx[i] *= gelu_df(x[i]);
}

static void linear_forward(float *restrict y, const float *restrict x,
                           const float *restrict W, const float *restrict b,
                           int T, int O, int I) {
    for (int t = 0; t < T; t++) {
        const float *xr = x + (size_t)t * I;
        float *yr = y + (size_t)t * O;
        for (int o = 0; o < O; o++) {
            const float *wr = W + (size_t)o * I;
            float s0 = b ? b[o] : 0.0f, s1 = 0.0f, s2 = 0.0f, s3 = 0.0f;
            int i = 0;
            for (; i + 3 < I; i += 4) {
                s0 += xr[i] * wr[i];
                s1 += xr[i + 1] * wr[i + 1];
                s2 += xr[i + 2] * wr[i + 2];
                s3 += xr[i + 3] * wr[i + 3];
            }
            float s = (s0 + s1) + (s2 + s3);
            for (; i < I; i++) s += xr[i] * wr[i];
            yr[o] = s;
        }
    }
}

static void linear_backward(float *restrict dx, float *restrict dW,
                            float *restrict db, const float *restrict dy,
                            const float *restrict x, const float *restrict W,
                            int T, int O, int I) {
    for (int t = 0; t < T; t++) {
        const float *xr = x + (size_t)t * I;
        const float *dyr = dy + (size_t)t * O;
        float *dxr = dx + (size_t)t * I;
        for (int o = 0; o < O; o++) {
            float d = dyr[o];
            if (db) db[o] += d;
            float *dwr = dW + (size_t)o * I;
            const float *wr = W + (size_t)o * I;
            int i = 0;
            for (; i + 3 < I; i += 4) {
                dwr[i] += d * xr[i];
                dxr[i] += d * wr[i];
                dwr[i + 1] += d * xr[i + 1];
                dxr[i + 1] += d * wr[i + 1];
                dwr[i + 2] += d * xr[i + 2];
                dxr[i + 2] += d * wr[i + 2];
                dwr[i + 3] += d * xr[i + 3];
                dxr[i + 3] += d * wr[i + 3];
            }
            for (; i < I; i++) {
                dwr[i] += d * xr[i];
                dxr[i] += d * wr[i];
            }
        }
    }
}

static void output_forward(float *restrict logits, const float *restrict x,
                           const float *restrict wte, int T, int V, int C) {
    for (int t = 0; t < T; t++) {
        const float *xr = x + (size_t)t * C;
        float *lr = logits + (size_t)t * V;
        for (int v = 0; v < V; v++) {
            lr[v] = dotf(xr, wte + (size_t)v * C, C);
        }
    }
}

static void output_backward(float *restrict dx, float *restrict dwte,
                            const float *restrict dlogits, const float *restrict x,
                            const float *restrict wte, int T, int V, int C) {
    memset(dx, 0, (size_t)T * C * sizeof(float));
    for (int t = 0; t < T; t++) {
        const float *xr = x + (size_t)t * C;
        float *dxr = dx + (size_t)t * C;
        const float *dlr = dlogits + (size_t)t * V;
        for (int v = 0; v < V; v++) {
            float d = dlr[v];
            const float *wr = wte + (size_t)v * C;
            float *dwr = dwte + (size_t)v * C;
            int c = 0;
            for (; c + 3 < C; c += 4) {
                dxr[c] += d * wr[c];
                dwr[c] += d * xr[c];
                dxr[c + 1] += d * wr[c + 1];
                dwr[c + 1] += d * xr[c + 1];
                dxr[c + 2] += d * wr[c + 2];
                dwr[c + 2] += d * xr[c + 2];
                dxr[c + 3] += d * wr[c + 3];
                dwr[c + 3] += d * xr[c + 3];
            }
            for (; c < C; c++) {
                dxr[c] += d * wr[c];
                dwr[c] += d * xr[c];
            }
        }
    }
}

static double ce_loss_backward(const int *targets, float *logits, float *dlogits,
                               int T, int V, float scale,
                               const unsigned char *loss_mask) {
    double loss = 0.0;
    for (int t = 0; t < T; t++) {
        float *dlr = dlogits + (size_t)t * V;
        if (loss_mask && !loss_mask[t]) {
            memset(dlr, 0, (size_t)V * sizeof(float));
            continue;
        }
        int target = targets[t];
        if (target < 0 || target >= V) target = 0;
        float *lr = logits + (size_t)t * V;
        float maxv = lr[0];
        for (int v = 1; v < V; v++) if (lr[v] > maxv) maxv = lr[v];
        float target_logit = lr[target];
        double sum = 0.0;
        for (int v = 0; v < V; v++) {
            float e = expf(lr[v] - maxv);
            lr[v] = e;
            sum += (double)e;
        }
        double lse = log(sum) + (double)maxv;
        loss += lse - (double)target_logit;
        float inv = (float)(1.0 / sum);
        for (int v = 0; v < V; v++) {
            float p = lr[v] * inv;
            lr[v] = p;
            dlr[v] = p * scale;
        }
        dlr[target] -= scale;
    }
    return loss;
}

static double ce_loss_only(const int *targets, const float *logits,
                           int T, int V, const unsigned char *loss_mask) {
    double loss = 0.0;
    for (int t = 0; t < T; t++) {
        if (loss_mask && !loss_mask[t]) continue;
        int target = targets[t];
        if (target < 0 || target >= V) target = 0;
        const float *lr = logits + (size_t)t * V;
        float maxv = lr[0];
        for (int v = 1; v < V; v++) if (lr[v] > maxv) maxv = lr[v];
        double sum = 0.0;
        for (int v = 0; v < V; v++) sum += exp((double)(lr[v] - maxv));
        loss += log(sum) + (double)maxv - (double)lr[target];
    }
    return loss;
}

/* Mark target positions that belong to an assistant reply.  The assistant
 * marker itself is a prompt token, the first reply token and the closing
 * <|end|> token are trained.  A window that starts mid-reply has no marker,
 * so its answer tokens are intentionally skipped. */
void model_build_answer_mask(const int *tokens, int T, int assistant_id,
                             int end_id, unsigned char *mask) {
    int in_answer = 0;
    for (int t = 0; t <= T; t++) {
        int tok = tokens[t];
        if (t > 0) mask[t - 1] = (unsigned char)(in_answer ? 1 : 0);
        if (tok == assistant_id) in_answer = 1;
        else if (tok == end_id) in_answer = 0;
    }
}

static void attention_forward(float *restrict out, const float *restrict qkv,
                              float *restrict probs, int T, int C, int H) {
    int hd = C / H;
    float inv = 1.0f / sqrtf((float)hd);
    for (int h = 0; h < H; h++) {
        for (int i = 0; i < T; i++) {
            const float *q = qkv + (size_t)i * 3 * C + h * hd;
            float *pr = probs + ((size_t)h * T + i) * T;
            float maxv = SATYA_NEG_INF;
            for (int j = 0; j <= i; j++) {
                const float *k = qkv + (size_t)j * 3 * C + C + h * hd;
                float s = dotf(q, k, hd) * inv;
                pr[j] = s;
                if (s > maxv) maxv = s;
            }
            float sum = 0.0f;
            for (int j = 0; j <= i; j++) {
                float e = expf(pr[j] - maxv);
                pr[j] = e;
                sum += e;
            }
            float sinv = 1.0f / sum;
            for (int j = 0; j <= i; j++) pr[j] *= sinv;
            for (int j = i + 1; j < T; j++) pr[j] = 0.0f;
            for (int d = 0; d < hd; d++) {
                float acc = 0.0f;
                for (int j = 0; j <= i; j++) {
                    acc += pr[j] * qkv[(size_t)j * 3 * C + 2 * C + h * hd + d];
                }
                out[(size_t)i * C + h * hd + d] = acc;
            }
        }
    }
}

static void attention_backward(float *restrict dqkv, const float *restrict dout,
                               const float *restrict qkv, const float *restrict probs,
                               float *restrict dprobs, int T, int C, int H) {
    int hd = C / H;
    float inv = 1.0f / sqrtf((float)hd);
    for (int h = 0; h < H; h++) {
        for (int i = 0; i < T; i++) {
            const float *q = qkv + (size_t)i * 3 * C + h * hd;
            const float *pr = probs + ((size_t)h * T + i) * T;
            const float *do_ = dout + (size_t)i * C + h * hd;
            float *dq = dqkv + (size_t)i * 3 * C + h * hd;
            float dotp = 0.0f;
            for (int j = 0; j <= i; j++) {
                const float *v = qkv + (size_t)j * 3 * C + 2 * C + h * hd;
                float s = dotf(do_, v, hd);
                dprobs[j] = s;
                dotp += pr[j] * s;
            }
            for (int j = 0; j <= i; j++) {
                float ds = pr[j] * (dprobs[j] - dotp);
                const float *k = qkv + (size_t)j * 3 * C + C + h * hd;
                float *dk = dqkv + (size_t)j * 3 * C + C + h * hd;
                float *dv = dqkv + (size_t)j * 3 * C + 2 * C + h * hd;
                for (int d = 0; d < hd; d++) {
                    dq[d] += ds * k[d] * inv;
                    dk[d] += ds * q[d] * inv;
                    dv[d] += pr[j] * do_[d];
                }
            }
        }
    }
}

static void forward_sequence(const Config *cfg, const Tensors *p, Workspace *ws,
                             const int *tokens) {
    int T = ws->T, C = cfg->n_embd, L = cfg->n_layer, H = cfg->n_head;
    int F = cfg->n_ff, V = cfg->vocab_size;
    int hd = C / H;
    (void)hd;
    for (int t = 0; t < T; t++) {
        int tok = tokens[t];
        if (tok < 0 || tok >= V) tok = 0;
        memcpy(ws->xs + (size_t)t * C, p->wte + (size_t)tok * C,
               (size_t)C * sizeof(float));
        float *xrow = ws->xs + (size_t)t * C;
        const float *prow = p->wpe + (size_t)t * C;
        for (int c = 0; c < C; c++) xrow[c] += prow[c];
    }

    for (int l = 0; l < L; l++) {
        float *x_in = ws->xs + (size_t)l * T * C;
        float *x2 = ws->x2 + (size_t)l * T * C;
        float *ln1 = ws->ln1 + (size_t)l * T * C;
        float *ln2 = ws->ln2 + (size_t)l * T * C;
        float *qkv = ws->qkv + (size_t)l * T * 3 * C;
        float *probs = ws->probs + (size_t)l * H * T * T;
        float *attn_out = ws->attn_out + (size_t)l * T * C;
        float *ffn_h = ws->ffn_h + (size_t)l * T * F;
        float *ffn_g = ws->ffn_g + (size_t)l * T * F;
        float *x_out = ws->xs + (size_t)(l + 1) * T * C;

        layernorm_forward(ln1, x_in, p->ln1w + (size_t)l * C,
                          p->ln1b + (size_t)l * C, T, C);
        linear_forward(qkv, ln1, p->wqkv + (size_t)l * 3 * C * C,
                       p->bqkv + (size_t)l * 3 * C, T, 3 * C, C);
        attention_forward(attn_out, qkv, probs, T, C, H);
        linear_forward(x2, attn_out, p->wattn + (size_t)l * C * C,
                       p->battn + (size_t)l * C, T, C, C);
        for (size_t i = 0; i < (size_t)T * C; i++) x2[i] += x_in[i];
        layernorm_forward(ln2, x2, p->ln2w + (size_t)l * C,
                          p->ln2b + (size_t)l * C, T, C);
        linear_forward(ffn_h, ln2, p->wfc + (size_t)l * F * C,
                       p->bfc + (size_t)l * F, T, F, C);
        gelu_forward(ffn_g, ffn_h, T * F);
        linear_forward(x_out, ffn_g, p->wproj + (size_t)l * C * F,
                       p->bproj + (size_t)l * C, T, C, F);
        for (size_t i = 0; i < (size_t)T * C; i++) x_out[i] += x2[i];
    }

    float *x_end = ws->xs + (size_t)L * T * C;
    layernorm_forward(ws->final, x_end, p->lnfw, p->lnfb, T, C);
    output_forward(ws->logits, ws->final, p->wte, T, V, C);
}

void model_forward_backward(const Config *cfg, const Tensors *p, Workspace *ws,
                            const int *tokens, int B_global, TensorBlock *grad,
                            const unsigned char *loss_mask, float *loss_sum) {
    int T = ws->T, C = cfg->n_embd, L = cfg->n_layer, H = cfg->n_head;
    int F = cfg->n_ff, V = cfg->vocab_size;
    if (B_global < 1) B_global = 1;
    forward_sequence(cfg, p, ws, tokens);
    int count = T;
    if (loss_mask) {
        count = 0;
        for (int t = 0; t < T; t++) if (loss_mask[t]) count++;
        if (count == 0) {
            loss_mask = NULL;
            count = T;
        }
    }
    float scale = 1.0f / ((float)count * (float)B_global);
    double loss = ce_loss_backward(tokens + 1, ws->logits, ws->dlogits, T, V,
                                   scale, loss_mask);
    *loss_sum = (float)(loss / (double)count);

    /* final classifier + layernorm */
    output_backward(ws->dx, grad->t.wte, ws->dlogits, ws->final, p->wte, T, V, C);
    memcpy(ws->dattn_out, ws->dx, (size_t)T * C * sizeof(float));
    memset(ws->dx, 0, (size_t)T * C * sizeof(float));
    layernorm_backward(ws->dx, ws->dattn_out, ws->xs + (size_t)L * T * C,
                       p->lnfw, grad->t.lnfw, grad->t.lnfb, T, C);

    for (int l = L - 1; l >= 0; l--) {
        float *x_in = ws->xs + (size_t)l * T * C;
        float *x2 = ws->x2 + (size_t)l * T * C;
        float *ln1 = ws->ln1 + (size_t)l * T * C;
        float *ln2 = ws->ln2 + (size_t)l * T * C;
        float *qkv = ws->qkv + (size_t)l * T * 3 * C;
        float *probs = ws->probs + (size_t)l * H * T * T;
        float *attn_out = ws->attn_out + (size_t)l * T * C;
        float *ffn_h = ws->ffn_h + (size_t)l * T * F;
        float *ffn_g = ws->ffn_g + (size_t)l * T * F;

        /* FFN projection: x2 -> ffn_g -> ffn_h -> ln2 */
        memset(ws->dffn_h, 0, (size_t)T * F * sizeof(float));
        linear_backward(ws->dffn_h, grad->t.wproj + (size_t)l * C * F,
                        grad->t.bproj + (size_t)l * C, ws->dx, ffn_g,
                        p->wproj + (size_t)l * C * F, T, C, F);
        gelu_backward(ws->dffn_h, ffn_h, T * F);

        memset(ws->dln2, 0, (size_t)T * C * sizeof(float));
        linear_backward(ws->dln2, grad->t.wfc + (size_t)l * F * C,
                        grad->t.bfc + (size_t)l * F, ws->dffn_h, ln2,
                        p->wfc + (size_t)l * F * C, T, F, C);
        layernorm_backward(ws->dx, ws->dln2, x2,
                           p->ln2w + (size_t)l * C, grad->t.ln2w + (size_t)l * C,
                           grad->t.ln2b + (size_t)l * C, T, C);

        /* attention projection: attn_out -> x2 */
        memset(ws->dattn_out, 0, (size_t)T * C * sizeof(float));
        linear_backward(ws->dattn_out, grad->t.wattn + (size_t)l * C * C,
                        grad->t.battn + (size_t)l * C, ws->dx, attn_out,
                        p->wattn + (size_t)l * C * C, T, C, C);

        memset(ws->dqkv, 0, (size_t)T * 3 * C * sizeof(float));
        attention_backward(ws->dqkv, ws->dattn_out, qkv, probs, ws->dprobs,
                           T, C, H);

        memset(ws->dln1, 0, (size_t)T * C * sizeof(float));
        linear_backward(ws->dln1, grad->t.wqkv + (size_t)l * 3 * C * C,
                        grad->t.bqkv + (size_t)l * 3 * C, ws->dqkv, ln1,
                        p->wqkv + (size_t)l * 3 * C * C, T, 3 * C, C);
        layernorm_backward(ws->dx, ws->dln1, x_in,
                           p->ln1w + (size_t)l * C, grad->t.ln1w + (size_t)l * C,
                           grad->t.ln1b + (size_t)l * C, T, C);
    }

    for (int t = 0; t < T; t++) {
        int tok = tokens[t];
        if (tok < 0 || tok >= V) tok = 0;
        float *dx = ws->dx + (size_t)t * C;
        float *gwte = grad->t.wte + (size_t)tok * C;
        float *gwpe = grad->t.wpe + (size_t)t * C;
        for (int c = 0; c < C; c++) {
            gwte[c] += dx[c];
            gwpe[c] += dx[c];
        }
    }
}

float model_forward_loss(const Config *cfg, const Tensors *p, Workspace *ws,
                         const int *tokens, const unsigned char *loss_mask) {
    int T = ws->T, V = cfg->vocab_size;
    forward_sequence(cfg, p, ws, tokens);
    int count = T;
    if (loss_mask) {
        count = 0;
        for (int t = 0; t < T; t++) if (loss_mask[t]) count++;
        if (count == 0) {
            loss_mask = NULL;
            count = T;
        }
    }
    double loss = ce_loss_only(tokens + 1, ws->logits, T, V, loss_mask);
    return (float)(loss / (double)count);
}

void *train_worker(void *arg) {
    TrainJob *job = (TrainJob *)arg;
    memset(job->grad->data, 0, job->grad->n * sizeof(float));
    double total = 0.0;
    for (int k = 0; k < job->n_offsets; k++) {
        size_t off = job->offsets[k];
        if (off + (size_t)job->T + 1 > job->data_len) continue;
        for (int t = 0; t <= job->T; t++) {
            job->ws->tokens[t] = (int)job->data[off + (size_t)t];
        }
        float loss = 0.0f;
        const unsigned char *mask = NULL;
        if (job->answer_loss) {
            model_build_answer_mask(job->ws->tokens, job->T, job->assistant_id,
                                    job->end_id, job->ws->loss_mask);
            mask = job->ws->loss_mask;
        }
        model_forward_backward(job->cfg, job->model, job->ws, job->ws->tokens,
                               job->batch_global, job->grad, mask, &loss);
        total += (double)loss;
    }
    job->loss = total;
    return NULL;
}

/* ------------------------------------------------------------------------- */
/* initialization                                                            */
/* ------------------------------------------------------------------------- */
static void fill_normal(float *p, size_t n, float std, uint64_t *rng) {
    for (size_t i = 0; i < n; i++) p[i] = std * rng_normal(rng);
}

void model_init(Config cfg, TensorBlock *p, uint64_t seed) {
    if (tensor_block_init(cfg, p) != 0) {
        fprintf(stderr, "out of memory initializing model\n");
        exit(1);
    }
    uint64_t rng = seed ? seed : 1;
    int V = cfg.vocab_size, S = cfg.block_size, L = cfg.n_layer;
    int C = cfg.n_embd, F = cfg.n_ff;
    float res_std = 0.02f / sqrtf((float)(2 * L));
    fill_normal(p->t.wte, (size_t)V * C, 0.02f, &rng);
    fill_normal(p->t.wpe, (size_t)S * C, 0.02f, &rng);
    for (int l = 0; l < L; l++) {
        fill_normal(p->t.ln1w + (size_t)l * C, C, 0.0f, &rng);
        fill_normal(p->t.ln1b + (size_t)l * C, C, 0.0f, &rng);
        fill_normal(p->t.wqkv + (size_t)l * 3 * C * C, (size_t)3 * C * C, 0.02f, &rng);
        fill_normal(p->t.bqkv + (size_t)l * 3 * C, (size_t)3 * C, 0.0f, &rng);
        fill_normal(p->t.wattn + (size_t)l * C * C, (size_t)C * C, res_std, &rng);
        fill_normal(p->t.battn + (size_t)l * C, C, 0.0f, &rng);
        fill_normal(p->t.ln2w + (size_t)l * C, C, 0.0f, &rng);
        fill_normal(p->t.ln2b + (size_t)l * C, C, 0.0f, &rng);
        fill_normal(p->t.wfc + (size_t)l * F * C, (size_t)F * C, 0.02f, &rng);
        fill_normal(p->t.bfc + (size_t)l * F, F, 0.0f, &rng);
        fill_normal(p->t.wproj + (size_t)l * C * F, (size_t)C * F, res_std, &rng);
        fill_normal(p->t.bproj + (size_t)l * C, C, 0.0f, &rng);
        for (int c = 0; c < C; c++) {
            p->t.ln1w[(size_t)l * C + c] = 1.0f;
            p->t.ln2w[(size_t)l * C + c] = 1.0f;
        }
    }
    for (int c = 0; c < C; c++) p->t.lnfw[c] = 1.0f;
    for (int c = 0; c < C; c++) p->t.lnfb[c] = 0.0f;
    /* fill_normal with std 0 leaves zeros; explicitly keep all biases zero */
    memset(p->t.bqkv, 0, (size_t)L * 3 * C * sizeof(float));
    memset(p->t.battn, 0, (size_t)L * C * sizeof(float));
    memset(p->t.bfc, 0, (size_t)L * F * sizeof(float));
    memset(p->t.bproj, 0, (size_t)L * C * sizeof(float));
}

/* ------------------------------------------------------------------------- */
/* inference                                                                 */
/* ------------------------------------------------------------------------- */
int infer_init(Config cfg, const Tensors *p, InferCtx *ctx) {
    (void)p;
    memset(ctx, 0, sizeof(*ctx));
    int L = cfg.n_layer, S = cfg.block_size, C = cfg.n_embd, F = cfg.n_ff;
    int V = cfg.vocab_size;
    ctx->L = L;
    ctx->cap = S;
    ctx->C = C;
    ctx->k = (float *)calloc((size_t)L * S * C, sizeof(float));
    ctx->v = (float *)calloc((size_t)L * S * C, sizeof(float));
    ctx->x = (float *)calloc((size_t)C, sizeof(float));
    ctx->ln = (float *)calloc((size_t)C, sizeof(float));
    ctx->qkv = (float *)calloc((size_t)3 * C, sizeof(float));
    ctx->attn = (float *)calloc((size_t)C, sizeof(float));
    ctx->proj = (float *)calloc((size_t)C, sizeof(float));
    ctx->ffn_h = (float *)calloc((size_t)F, sizeof(float));
    ctx->ffn_g = (float *)calloc((size_t)F, sizeof(float));
    ctx->logits = (float *)calloc((size_t)V, sizeof(float));
    ctx->scores = (float *)calloc((size_t)S, sizeof(float));
    if (!ctx->k || !ctx->v || !ctx->x || !ctx->ln || !ctx->qkv ||
        !ctx->attn || !ctx->proj || !ctx->ffn_h || !ctx->ffn_g ||
        !ctx->logits || !ctx->scores) {
        infer_free(ctx);
        return -1;
    }
    return 0;
}

void infer_free(InferCtx *ctx) {
    free(ctx->k);
    free(ctx->v);
    free(ctx->x);
    free(ctx->ln);
    free(ctx->qkv);
    free(ctx->attn);
    free(ctx->proj);
    free(ctx->ffn_h);
    free(ctx->ffn_g);
    free(ctx->logits);
    free(ctx->scores);
    memset(ctx, 0, sizeof(*ctx));
}

void infer_reset(InferCtx *ctx) {
    ctx->pos = 0;
}

void infer_step(const Config *cfg, const Tensors *p, InferCtx *ctx, int token) {
    int pos = ctx->pos;
    int S = cfg->block_size, C = cfg->n_embd, L = cfg->n_layer;
    int H = cfg->n_head, F = cfg->n_ff, V = cfg->vocab_size;
    int hd = C / H;
    if (pos < 0 || pos >= S) return;
    if (token < 0 || token >= V) token = 0;
    for (int c = 0; c < C; c++) {
        ctx->x[c] = p->wte[(size_t)token * C + c] + p->wpe[(size_t)pos * C + c];
    }
    for (int l = 0; l < L; l++) {
        layernorm_forward(ctx->ln, ctx->x, p->ln1w + (size_t)l * C,
                          p->ln1b + (size_t)l * C, 1, C);
        linear_forward(ctx->qkv, ctx->ln, p->wqkv + (size_t)l * 3 * C * C,
                       p->bqkv + (size_t)l * 3 * C, 1, 3 * C, C);
        float *kc = ctx->k + ((size_t)l * S + pos) * C;
        float *vc = ctx->v + ((size_t)l * S + pos) * C;
        memcpy(kc, ctx->qkv + C, (size_t)C * sizeof(float));
        memcpy(vc, ctx->qkv + 2 * C, (size_t)C * sizeof(float));
        float inv = 1.0f / sqrtf((float)hd);
        for (int h = 0; h < H; h++) {
            const float *q = ctx->qkv + h * hd;
            float maxv = SATYA_NEG_INF;
            for (int j = 0; j <= pos; j++) {
                const float *k = ctx->k + ((size_t)l * S + j) * C + h * hd;
                float s = dotf(q, k, hd) * inv;
                ctx->scores[j] = s;
                if (s > maxv) maxv = s;
            }
            float sum = 0.0f;
            for (int j = 0; j <= pos; j++) {
                float e = expf(ctx->scores[j] - maxv);
                ctx->scores[j] = e;
                sum += e;
            }
            float sinv = 1.0f / sum;
            for (int j = 0; j <= pos; j++) ctx->scores[j] *= sinv;
            for (int d = 0; d < hd; d++) {
                float acc = 0.0f;
                for (int j = 0; j <= pos; j++) {
                    acc += ctx->scores[j] *
                           ctx->v[((size_t)l * S + j) * C + h * hd + d];
                }
                ctx->attn[h * hd + d] = acc;
            }
        }
        linear_forward(ctx->proj, ctx->attn, p->wattn + (size_t)l * C * C,
                       p->battn + (size_t)l * C, 1, C, C);
        for (int c = 0; c < C; c++) ctx->x[c] += ctx->proj[c];
        layernorm_forward(ctx->ln, ctx->x, p->ln2w + (size_t)l * C,
                          p->ln2b + (size_t)l * C, 1, C);
        linear_forward(ctx->ffn_h, ctx->ln, p->wfc + (size_t)l * F * C,
                       p->bfc + (size_t)l * F, 1, F, C);
        gelu_forward(ctx->ffn_g, ctx->ffn_h, F);
        linear_forward(ctx->proj, ctx->ffn_g, p->wproj + (size_t)l * C * F,
                       p->bproj + (size_t)l * C, 1, C, F);
        for (int c = 0; c < C; c++) ctx->x[c] += ctx->proj[c];
    }
    layernorm_forward(ctx->ln, ctx->x, p->lnfw, p->lnfb, 1, C);
    output_forward(ctx->logits, ctx->ln, p->wte, 1, V, C);
    ctx->pos = pos + 1;
}

typedef struct {
    float v;
    int i;
} IdxVal;

static int cmp_idx_desc(const void *a, const void *b) {
    const IdxVal *x = (const IdxVal *)a;
    const IdxVal *y = (const IdxVal *)b;
    if (x->v < y->v) return 1;
    if (x->v > y->v) return -1;
    return 0;
}

static float urand(uint64_t *rng) {
    return (float)((rng_next(rng) >> 11) / 9007199254740992.0);
}

int sample_token(const float *logits, int n, float temperature, int top_k,
                 float top_p, float repetition_penalty, const int *recent,
                 int n_recent, uint64_t *rng) {
    float *tmp = (float *)malloc((size_t)n * sizeof(float));
    IdxVal *idx = (IdxVal *)malloc((size_t)n * sizeof(IdxVal));
    if (!tmp || !idx) { free(tmp); free(idx); return 0; }
    memcpy(tmp, logits, (size_t)n * sizeof(float));
    if (repetition_penalty > 0.0f) {
        for (int r = 0; r < n_recent; r++) {
            int id = recent[r];
            if (id >= 0 && id < n) {
                if (tmp[id] > 0.0f) tmp[id] /= repetition_penalty;
                else tmp[id] *= repetition_penalty;
            }
        }
    }
    int result = 0;
    if (temperature <= 0.01f) {
        float best = tmp[0];
        for (int i = 1; i < n; i++) if (tmp[i] > best) { best = tmp[i]; result = i; }
        free(tmp);
        free(idx);
        return result;
    }
    float invt = 1.0f / temperature;
    float maxv = SATYA_NEG_INF;
    for (int i = 0; i < n; i++) {
        tmp[i] *= invt;
        if (tmp[i] > maxv) maxv = tmp[i];
        idx[i].v = tmp[i];
        idx[i].i = i;
    }
    qsort(idx, (size_t)n, sizeof(IdxVal), cmp_idx_desc);
    int k = top_k > 0 && top_k < n ? top_k : n;
    float sum = 0.0f;
    for (int i = 0; i < k; i++) {
        float p = expf(tmp[idx[i].i] - maxv);
        tmp[idx[i].i] = p;
        sum += p;
    }
    float keep_sum = sum;
    int keep = k;
    if (top_p > 0.0f && top_p < 1.0f) {
        float cum = 0.0f;
        keep = 1;
        for (int i = 0; i < k; i++) {
            cum += tmp[idx[i].i] / sum;
            keep = i + 1;
            if (cum >= top_p) break;
        }
        keep_sum = 0.0f;
        for (int i = 0; i < keep; i++) keep_sum += tmp[idx[i].i];
    }
    float r = urand(rng) * keep_sum;
    float cum = 0.0f;
    result = idx[0].i;
    for (int i = 0; i < keep; i++) {
        cum += tmp[idx[i].i];
        result = idx[i].i;
        if (r <= cum) break;
    }
    free(tmp);
    free(idx);
    return result;
}

static int special_id_for(const Tokenizer *tok, const char *text) {
    for (int i = 0; i < tok->n_specials; i++) {
        if (strcmp(tok->special_str[i], text) == 0) return tok->special_ids[i];
    }
    return -1;
}

int generate_text(const Config *cfg, const Tensors *p, const Tokenizer *tok,
                  InferCtx *ctx, const int *prompt, int prompt_len,
                  int max_new, float temperature, int top_k, float top_p,
                  uint64_t seed, unsigned char **out, int *out_len,
                  int *n_generated) {
    int cap_ctx = cfg->block_size;
    if (prompt_len > cap_ctx - 2) prompt_len = cap_ctx - 2;
    if (prompt_len < 0) prompt_len = 0;
    if (max_new > cap_ctx - prompt_len) max_new = cap_ctx - prompt_len;
    if (max_new < 0) max_new = 0;
    int stop_end = special_id_for(tok, "<|end|>");
    int stop_user = special_id_for(tok, "<|user|>");
    int stop_system = special_id_for(tok, "<|system|>");
    int stop_assistant = special_id_for(tok, "<|assistant|>");

    infer_reset(ctx);
    int recent[128];
    int n_recent = 0;
    for (int i = 0; i < prompt_len; i++) {
        infer_step(cfg, p, ctx, prompt[i]);
        if (n_recent < 128) recent[n_recent++] = prompt[i];
        else {
            memmove(recent, recent + 1, 127 * sizeof(int));
            recent[127] = prompt[i];
        }
    }
    size_t cap = 4096, len = 0;
    unsigned char *buf = (unsigned char *)malloc(cap);
    if (!buf) return -1;
    uint64_t rng = seed ? seed : 1;
    int generated = 0;
    for (int step = 0; step < max_new; step++) {
        if (ctx->pos >= cap_ctx) break;
        int next = sample_token(ctx->logits, cfg->vocab_size, temperature,
                                top_k, top_p, 1.08f, recent, n_recent, &rng);
        if (next == stop_end || next == stop_user ||
            next == stop_system || next == stop_assistant) {
            break;
        }
        const unsigned char *tb = NULL;
        int tl = tokenizer_token_text(tok, next, &tb);
        if (tl > 0) {
            if (len + (size_t)tl + 1 > cap) {
                while (len + (size_t)tl + 1 > cap) cap *= 2;
                unsigned char *nb = (unsigned char *)realloc(buf, cap);
                if (!nb) { free(buf); return -1; }
                buf = nb;
            }
            memcpy(buf + len, tb, (size_t)tl);
            len += (size_t)tl;
        }
        generated++;
        if (n_recent < 128) recent[n_recent++] = next;
        else {
            memmove(recent, recent + 1, 127 * sizeof(int));
            recent[127] = next;
        }
        infer_step(cfg, p, ctx, next);
    }
    buf[len] = 0;
    *out = buf;
    *out_len = (int)len;
    *n_generated = generated;
    return 0;
}
