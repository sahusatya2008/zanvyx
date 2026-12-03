#include "satya.h"

#include <ctype.h>
#include <stdlib.h>
#include <string.h>

static uint64_t pair_key(int a, int b) {
    return ((uint64_t)(uint32_t)a << 32) | (uint32_t)b;
}

static uint64_t pair_hash(uint64_t k) {
    k ^= k >> 33;
    k *= 0xff51afd7ed558ccdULL;
    k ^= k >> 33;
    k *= 0xc4ceb9fe1a85ec53ULL;
    k ^= k >> 33;
    return k;
}

static int merge_lookup(const Tokenizer *tok, int a, int b, int *new_id) {
    if (tok->merge_cap <= 0) return -1;
    uint64_t key = pair_key(a, b);
    uint32_t mask = (uint32_t)tok->merge_cap - 1;
    uint32_t slot = (uint32_t)(pair_hash(key) & mask);
    for (int probe = 0; probe < tok->merge_cap; probe++) {
        int idx = tok->merge_rank[slot];
        if (idx < 0) return -1;
        if (pair_key(tok->merge_a[idx], tok->merge_b[idx]) == key) {
            *new_id = tok->merge_new[idx];
            return idx;
        }
        slot = (slot + 1) & mask;
    }
    return -1;
}

static void build_merge_hash(Tokenizer *tok) {
    int cap = 1;
    while (cap < tok->n_merges * 2 + 16) cap <<= 1;
    tok->merge_cap = cap;
    tok->merge_rank = (int *)malloc((size_t)cap * sizeof(int));
    for (int i = 0; i < cap; i++) tok->merge_rank[i] = -1;
    uint32_t mask = (uint32_t)cap - 1;
    for (int i = 0; i < tok->n_merges; i++) {
        uint64_t key = pair_key(tok->merge_a[i], tok->merge_b[i]);
        uint32_t slot = (uint32_t)(pair_hash(key) & mask);
        while (tok->merge_rank[slot] >= 0) slot = (slot + 1) & mask;
        tok->merge_rank[slot] = i;
    }
}

static uint32_t rd_u32(FILE *f, int *ok) {
    uint32_t v = 0;
    if (fread(&v, sizeof(v), 1, f) != 1) *ok = 0;
    return v;
}

int tokenizer_load(const char *path, Tokenizer *tok) {
    memset(tok, 0, sizeof(*tok));
    FILE *f = fopen(path, "rb");
    if (!f) return -1;
    char magic[8];
    int ok = 1;
    ok &= fread(magic, 1, 8, f) == 8 && memcmp(magic, SATYA_MAGIC_TOKEN, 8) == 0;
    uint32_t ver = rd_u32(f, &ok);
    if (ver != SATYA_VERSION) ok = 0;
    int V = (int)rd_u32(f, &ok);
    int M = (int)rd_u32(f, &ok);
    int S = (int)rd_u32(f, &ok);
    if (!ok || V <= 0 || V > 65536 || M < 0 || S < 0 || S > 8) {
        fclose(f);
        return -1;
    }
    tok->vocab_size = V;
    tok->n_merges = M;
    tok->n_specials = S;
    tok->tokens = (unsigned char **)calloc((size_t)V, sizeof(unsigned char *));
    tok->token_lens = (int *)calloc((size_t)V, sizeof(int));
    tok->merge_a = (int *)calloc((size_t)M + 1, sizeof(int));
    tok->merge_b = (int *)calloc((size_t)M + 1, sizeof(int));
    tok->merge_new = (int *)calloc((size_t)M + 1, sizeof(int));
    if (!tok->tokens || !tok->token_lens || !tok->merge_a || !tok->merge_b || !tok->merge_new) {
        ok = 0;
    }
    for (int i = 0; ok && i < V; i++) {
        uint32_t len = rd_u32(f, &ok);
        if (!ok || len > 1024) { ok = 0; break; }
        unsigned char *buf = (unsigned char *)malloc(len + 1);
        if (!buf) { ok = 0; break; }
        if (fread(buf, 1, len, f) != len) { free(buf); ok = 0; break; }
        buf[len] = 0;
        tok->tokens[i] = buf;
        tok->token_lens[i] = (int)len;
    }
    for (int i = 0; ok && i < S; i++) {
        uint32_t id = rd_u32(f, &ok);
        uint32_t len = rd_u32(f, &ok);
        if (!ok || len > 256 || id >= V) { ok = 0; break; }
        unsigned char *buf = (unsigned char *)malloc(len + 1);
        if (!buf) { ok = 0; break; }
        if (fread(buf, 1, len, f) != len) { free(buf); ok = 0; break; }
        buf[len] = 0;
        tok->special_ids[i] = (int)id;
        tok->special_str[i] = (char *)buf;
        tok->special_len[i] = (int)len;
    }
    for (int i = 0; ok && i < M; i++) {
        uint32_t a = rd_u32(f, &ok);
        uint32_t b = rd_u32(f, &ok);
        uint32_t nid = rd_u32(f, &ok);
        if (!ok || (int)a >= V || (int)b >= V || (int)nid >= V) { ok = 0; break; }
        tok->merge_a[i] = (int)a;
        tok->merge_b[i] = (int)b;
        tok->merge_new[i] = (int)nid;
    }
    fclose(f);
    if (!ok) {
        tokenizer_free(tok);
        return -1;
    }
    build_merge_hash(tok);
    return 0;
}

void tokenizer_free(Tokenizer *tok) {
    if (tok->tokens) {
        for (int i = 0; i < tok->vocab_size; i++) free(tok->tokens[i]);
    }
    for (int i = 0; i < tok->n_specials; i++) free(tok->special_str[i]);
    free(tok->tokens);
    free(tok->token_lens);
    free(tok->merge_a);
    free(tok->merge_b);
    free(tok->merge_new);
    free(tok->merge_rank);
    memset(tok, 0, sizeof(*tok));
}

int tokenizer_token_text(const Tokenizer *tok, int id, const unsigned char **ptr) {
    if (id < 0 || id >= tok->vocab_size) return -1;
    *ptr = tok->tokens[id];
    return tok->token_lens[id];
}

static int is_letter_byte(unsigned char c) {
    return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z');
}

static int is_digit_byte(unsigned char c) {
    return c >= '0' && c <= '9';
}

static int is_punct_byte(unsigned char c) {
    return !isspace(c) && !is_letter_byte(c) && !is_digit_byte(c);
}

static int special_at(const Tokenizer *tok, const char *p, int *id) {
    for (int i = 0; i < tok->n_specials; i++) {
        int len = tok->special_len[i];
        if (len > 0 && strncmp(p, tok->special_str[i], (size_t)len) == 0) {
            *id = tok->special_ids[i];
            return len;
        }
    }
    return 0;
}

static int chunk_len(const Tokenizer *tok, const char *p) {
    size_t n = strlen(p);
    if (n == 0) return 0;
    unsigned char c = (unsigned char)p[0];
    int extra = 0;
    if (c == ' ' && n >= 2) {
        int spec = 0;
        if (special_at(tok, p + 1, &spec) > 0) {
            return 1; /* leave the marker for the next iteration */
        }
        unsigned char d = (unsigned char)p[1];
        if (is_letter_byte(d)) {
            int i = 2;
            while ((size_t)i < n && is_letter_byte((unsigned char)p[i])) i++;
            return i;
        }
        if (is_digit_byte(d)) return 2;
        if (is_punct_byte(d)) {
            int i = 2;
            int sid = 0;
            while ((size_t)i < n && is_punct_byte((unsigned char)p[i])) {
                if (special_at(tok, p + i, &sid) > 0) break;
                i++;
            }
            return i;
        }
    }
    if (is_letter_byte(c)) {
        int i = 1;
        while ((size_t)i < n && is_letter_byte((unsigned char)p[i])) i++;
        return i;
    }
    if (is_digit_byte(c)) return 1;
    if (is_punct_byte(c)) {
        int i = 1;
        int sid = 0;
        while ((size_t)i < n && is_punct_byte((unsigned char)p[i])) {
            if (special_at(tok, p + i, &sid) > 0) break;
            i++;
        }
        return i;
    }
    if (isspace(c)) {
        int i = 1;
        while ((size_t)i < n && isspace((unsigned char)p[i])) i++;
        return i;
    }
    (void)extra;
    return 1;
}

static int encode_chunk(const Tokenizer *tok, const char *chunk, int len,
                        int *out, int cap, int *written, int *sym, int *sym2) {
    int n = 0;
    for (int i = 0; i < len; i++) sym[n++] = (unsigned char)chunk[i];
    while (n > 1) {
        int best_rank = 0x7fffffff;
        int best_a = -1, best_b = -1, best_new = -1;
        for (int i = 0; i + 1 < n; i++) {
            int new_id;
            int rank = merge_lookup(tok, sym[i], sym[i + 1], &new_id);
            if (rank >= 0 && rank < best_rank) {
                best_rank = rank;
                best_a = sym[i];
                best_b = sym[i + 1];
                best_new = new_id;
            }
        }
        if (best_rank == 0x7fffffff) break;
        (void)sym2;
        int w = 0;
        for (int i = 0; i < n;) {
            if (i + 1 < n && sym[i] == best_a && sym[i + 1] == best_b) {
                sym[w++] = best_new;
                i += 2;
            } else {
                sym[w++] = sym[i];
                i++;
            }
        }
        n = w;
    }
    for (int i = 0; i < n; i++) {
        if (*written >= cap) return -1;
        out[(*written)++] = sym[i];
    }
    return 0;
}

int tokenizer_encode(const Tokenizer *tok, const char *text, int *out, int cap) {
    int written = 0;
    const char *p = text;
    size_t text_len = strlen(text);
    int *sym = (int *)malloc((text_len + 8) * sizeof(int));
    int *sym2 = (int *)malloc((text_len + 8) * sizeof(int));
    if (!sym || !sym2) { free(sym); free(sym2); return -1; }
    while (*p) {
        int sid = 0;
        int slen = special_at(tok, p, &sid);
        if (slen > 0) {
            if (written >= cap) { free(sym); free(sym2); return written; }
            out[written++] = sid;
            p += slen;
            continue;
        }
        int len = chunk_len(tok, p);
        if (len <= 0) break;
        if (encode_chunk(tok, p, len, out, cap, &written, sym, sym2) != 0) {
            free(sym);
            free(sym2);
            return written;
        }
        p += len;
    }
    free(sym);
    free(sym2);
    return written;
}

int tokenizer_encode_alloc(const Tokenizer *tok, const char *text, int **out) {
    size_t n = strlen(text);
    int cap = (int)n + 32;
    int *ids = (int *)malloc((size_t)cap * sizeof(int));
    if (!ids) return -1;
    int got = tokenizer_encode(tok, text, ids, cap);
    if (got < 0) { free(ids); return -1; }
    *out = ids;
    return got;
}
