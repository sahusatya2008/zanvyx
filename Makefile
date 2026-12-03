CC ?= cc
CFLAGS ?= -O3 -ffast-math -fno-math-errno -mcpu=native -std=gnu11 -Wall -Wextra -Wno-unused-parameter
LDFLAGS ?= -lm -lpthread

SRC = engine/util.c engine/tokenizer.c engine/model.c engine/main.c
OBJ = $(SRC:.c=.o)

all: engine/satya

engine/satya: $(OBJ)
	$(CC) $(CFLAGS) -o $@ $(OBJ) $(LDFLAGS)

engine/%.o: engine/%.c engine/satya.h
	$(CC) $(CFLAGS) -c -o $@ $<

clean:
	rm -f engine/*.o engine/satya

.PHONY: all clean
