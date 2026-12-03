#ifndef SATYA_H
#define SATYA_H

#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

#define SATYA_MAGIC_MODEL "SATYAMOD"
#define SATYA_MAGIC_STATE "SATYASTA"
#define SATYA_MAGIC_TOKEN "SATYATOK"
#define SATYA_VERSION 1
#define SATYA_NEG_INF (-1.0e30f)
#define SATYA_LN_EPS 1.0e-5f

typedef struct {
    int vocab_size;
    int n_layer;
    int n_head;
    int n_embd;
    int block_size;
    int n_ff;
} Config;

typedef struct {
    float *wte;
    float *wpe;
    float *ln1w;
    float *ln1b;
    float *wqkv;
    float *bqkv;
    float *wattn;
    float *battn;
    float *ln2w;
    float *ln2b;
    float *wfc;
    float *bfc;
    float *wproj;
    float *bproj;
    float *lnfw;
    float *lnfb;
} Tensors;

typedef struct {
    float *data;
    size_t n;
    Tensors t;
} TensorBlock;

typedef struct {
    float *data;
    size_t n;
    int T;
    int C;
    float *xs;
    float *ln1;
    float *qkv;
    float *probs;
    float *attn_out;
    float *x2;
    float *ln2;
    float *ffn_h;
    float *ffn_g;
    float *final;
    float *logits;
    float *dlogits;
    float *dx;
    float *dln1;
    float *dqkv;
    float *dattn_out;
    float *dffn_h;
    float *dln2;
    float *dprobs;
    int *tokens;
    int *targets;
    unsigned char *loss_mask;
} Workspace;

typedef struct {
    int vocab_size;
    int n_merges;
    int n_specials;
    unsigned char **tokens;
    int *token_lens;
    int *merge_a;
    int *merge_b;
    int *merge_new;
    int *merge_rank;
    int merge_cap;
    int special_ids[8];
    char *special_str[8];
    int special_len[8];
} Tokenizer;

typedef struct {
    int L;
    int cap;
    int C;
    float *k;
    float *v;
    int pos;
    float *x;
    float *ln;
    float *qkv;
    float *attn;
    float *proj;
    float *ffn_h;
    float *ffn_g;
    float *logits;
    float *scores;
} InferCtx;

typedef struct {
    const Config *cfg;
    const Tensors *model;
    const uint16_t *data;
    size_t data_len;
    int T;
    int batch_global;
    uint64_t seed;
    Workspace *ws;
    TensorBlock *grad;
    size_t *offsets;
    int n_offsets;
    int answer_loss;
    int assistant_id;
    int end_id;
    double loss;
} TrainJob;

/* util / tensor storage */
size_t model_param_count(Config c);
void bind_tensors(Config c, float *data, Tensors *t);
int tensor_block_init(Config c, TensorBlock *b);
void tensor_block_free(TensorBlock *b);
int workspace_init(Config c, int T, Workspace *ws);
void workspace_free(Workspace *ws);
uint64_t rng_next(uint64_t *state);
float rng_normal(uint64_t *state);
double now_seconds(void);
int read_file(const char *path, unsigned char **out, size_t *n);
int write_file(const char *path, const void *data, size_t n);
int save_model(const char *path, Config cfg, const Tensors *t);
int load_model(const char *path, Config *cfg, TensorBlock *params);
int save_state(const char *path, Config cfg, int step, const Tensors *p,
               const Tensors *m, const Tensors *v);
int load_state(const char *path, Config *cfg, int *step, TensorBlock *p,
               TensorBlock *m, TensorBlock *v);

/* tokenizer */
int tokenizer_load(const char *path, Tokenizer *tok);
void tokenizer_free(Tokenizer *tok);
int tokenizer_encode(const Tokenizer *tok, const char *text, int *out, int cap);
int tokenizer_token_text(const Tokenizer *tok, int id, const unsigned char **ptr);
int tokenizer_encode_alloc(const Tokenizer *tok, const char *text, int **out);

/* model */
void model_init(Config cfg, TensorBlock *p, uint64_t seed);
void model_forward_backward(const Config *cfg, const Tensors *p, Workspace *ws,
                            const int *tokens, int B_global, TensorBlock *grad,
                            const unsigned char *loss_mask, float *loss_sum);
float model_forward_loss(const Config *cfg, const Tensors *p, Workspace *ws,
                         const int *tokens, const unsigned char *loss_mask);
void model_build_answer_mask(const int *tokens, int T, int assistant_id,
                             int end_id, unsigned char *mask);
void *train_worker(void *arg);

int infer_init(Config cfg, const Tensors *p, InferCtx *ctx);
void infer_free(InferCtx *ctx);
void infer_reset(InferCtx *ctx);
void infer_step(const Config *cfg, const Tensors *p, InferCtx *ctx, int token);
int sample_token(const float *logits, int n, float temperature, int top_k,
                 float top_p, float repetition_penalty, const int *recent,
                 int n_recent, uint64_t *rng);
int generate_text(const Config *cfg, const Tensors *p, const Tokenizer *tok,
                  InferCtx *ctx, const int *prompt, int prompt_len,
                  int max_new, float temperature, int top_k, float top_p,
                  uint64_t seed, unsigned char **out, int *out_len,
                  int *n_generated);

#endif
