# Lean Key program: Lean 4 + lean-svm.
#   make           check every proof, then build build/twokey.so
#   make test      LiteSVM tests (positive and every negative case) + the Lean vectors on the .so
#   make proofs    every theorem with its axioms (0 sorry, standard axioms only) -> build/proofs.json
#   make vectors   test vectors from the Lean spec -> build/vectors.json (+ packages/core/test)
#   make audit     the program uses only what lean-svm compiles faithfully
#   make release   proofs.json, vectors.json, the .so with its sha256 and sizes -> release/ (tracked)

LAKE ?= lake
BUN ?= bun

.PHONY: all build test proofs vectors audit release clean

all: proofs build

build: build/twokey.so

build/twokey.so: Twokey.lean $(wildcard Twokey/*.lean Twokey/*/*.lean) lakefile.toml lean-toolchain
	python3 scripts/audit.py
	$(LAKE) build
	mkdir -p build
	$(LAKE) exe lean-svm build Twokey.Program Twokey.entrypoint -o build/twokey.so
	@shasum -a 256 build/twokey.so

proofs:
	$(LAKE) build
	$(BUN) scripts/proofs.ts
	@$(BUN) -e 'const p = require("./build/proofs.json"); for (const t of p.theorems) console.log((t.title ? "* " : "  ") + t.name.padEnd(58) + " " + t.file + ":" + t.line + "  [" + t.axioms.join(", ") + "]")'

vectors:
	$(LAKE) build twokey-vectors
	mkdir -p build
	$(LAKE) exe twokey-vectors > build/vectors.json
	cp build/vectors.json ../packages/core/test/vectors.json
	cd ../packages/core && $(BUN) test test/vectors.test.ts

test: build vectors
	cd tests && $(BUN) test

audit:
	python3 scripts/audit.py

release: all vectors
	$(BUN) scripts/release.ts

clean:
	rm -rf build
