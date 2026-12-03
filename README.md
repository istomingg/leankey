# Lean Key

A Solana vault that needs two keys to move anything out of it.

1. **Ed25519.** The vault's owner signs the transaction, like any Solana account. That is your normal wallet (Phantom, Solflare, Backpack, a Ledger) or a hot account in the Lean Key extension.
2. **WOTS+.** A one-time Winternitz signature, built only on SHA-256, over the exact intent: action, asset, amount, destination and the hash of the next one-time key.

Each one-time key signs one intent. After a withdrawal the vault moves to the next key, so an old signature is worthless. A stolen wallet key moves nothing, and neither does a stolen seed phrase for the one-time keys. The WOTS+ half does not rely on elliptic curves, so a quantum computer that recovers the Ed25519 key still cannot withdraw.

Site: [leankey.tech](https://leankey.tech). The on-chain program is written in Lean 4 and compiled to sBPF v3 with [lean-svm](https://github.com/aeyakovenko/lean-svm). Its rules are stated as theorems and checked by Lean's kernel.

## Deployments

| | |
| --- | --- |
| Mainnet program | [`KeyW6VkKqn3awBMcun9aLPKJuCP77BFM7KE66CyzCjE`](https://explorer.solana.com/address/KeyW6VkKqn3awBMcun9aLPKJuCP77BFM7KE66CyzCjE) |
| Devnet program | [`TwoKhewkScEnH75rbs9nC5ScrsFQT93DrHsSSZvpVHn`](https://explorer.solana.com/address/TwoKhewkScEnH75rbs9nC5ScrsFQT93DrHsSSZvpVHn?cluster=devnet) |
| Release build | `program/release/twokey.so`, 14,688 bytes, sha256 `4e174b5a9bdd90ca5092b8db8bb4b0b158b722902a75d863ffc47ae684e69b1d` |
| Upgrade authority (both) | `6MYxzskeNrvpDJLtuyYubAvNrDM7m7c7fLbZxy7PcvG9` |

Both deployments are byte-for-byte the release build. They are upgradeable: whoever holds the authority key can replace the program, and replaced code is covered by none of the proofs below. Check the current state yourself (see [Verify](#verify)).

## The program

Five instructions, and no others:

| Instruction | Needs | Does |
| --- | --- | --- |
| `InitVault` | owner | Creates the vault PDA with key index 0 and the hash of the first one-time key. |
| `WithdrawSol` | owner + WOTS+ | Sends the intent's lamports to the intent's destination, keeps the vault rent-exempt, rotates the key. |
| `WithdrawToken` | owner + WOTS+ | `TransferChecked` for SPL Token and Token-2022 (mints with a transfer hook are refused), rotates the key. |
| `CloseTokenAccount` | owner + WOTS+ | Closes an empty token account of the vault, rotates the key. |
| `CloseVault` | owner + WOTS+ | Sends everything above rent to the destination and leaves a closed tombstone. |

There is no admin account, no config account and no instruction that changes a vault's owner. Deposits are plain transfers to the vault address.

A withdrawal verifies a hash signature on chain, so it costs about 490k to 650k compute units (measured on a local validator, `scripts/localnet/e2e-report.json`).

## What is proven, and what is not

51 theorems, no `sorry`, only Lean's standard axioms (`propext`, `Quot.sound`, `Classical.choice`). The full list with files and lines is in `program/release/proofs.json`.

Proven:

- **WOTS+ specification** (`program/Twokey/Proofs/Wots.lean`): an honest signature always verifies (`wots_complete`); verification costs between 510 and 6,375 hash steps (`verifySteps_bounds`); one signature cannot be walked forward into a signature of a different intent (`wots_no_domination`).
- **State-machine model of the program** (`Proofs/Machine.lean`): every withdrawal needs the owner's signature and a valid WOTS+ signature, the intent fixes the transfer, the key rotates, lamports and tokens are conserved, the vault stays rent-exempt, a vault opens once, there is no admin path, and the owner's wallet key alone moves nothing.
- **The program's Lean source** (`Proofs/Code.lean`): each handler checks the owner's signature, that the vault belongs to the program, and the stored owner.

Tested, not proven: that the on-chain WOTS+ verifier equals the specification (vectors exported from Lean), that the program behaves as the model (LiteSVM and a local validator), and all clients.

Trusted: SHA-256, the lean-svm compiler, the Lean kernel, the Solana runtime, your browser and OS. There has been no third-party audit. `docs/trust-boundaries.mdx` draws every line in detail.

## Repository

```
program/            Lean 4 source, proofs, LiteSVM tests, release build
  Twokey/Spec/        WOTS+, intent encoding, the state machine
  Twokey/Proofs/      the theorems
  Twokey/Program.lean the program lean-svm compiles
  release/            twokey.so, proofs.json, vectors.json (tracked)
packages/core/      TypeScript: WOTS+, intents, instruction builders, seed encryption; tested against the Lean vectors
apps/cli/           `leankey` command-line tool (Bun)
apps/extension/     Wallet Standard extension for Chromium browsers, Firefox and Safari
apps/web/           Next.js site: app, docs, proofs, release verification
docs/               the documentation the site renders
scripts/            localnet end-to-end test, release signing
```

Some internal names (the Lean namespace `Twokey`, `twokey.so`, the hash domain tags `TWOKEY/v1/*`) are from before the project was renamed. The tags are part of every key and signature, so they stay.

## Build and test

Needs [elan](https://github.com/leanprover/elan) (the toolchain is pinned in `program/lean-toolchain`), [Bun](https://bun.sh), and Agave 4.4.2 for the local-validator tests.

```bash
bun install
make -C program            # check every proof, then build program/build/twokey.so
make -C program test       # LiteSVM tests, every negative case, Lean vectors against the .so
bun run test               # packages/core
bun run e2e                # CLI against a local validator: open, deposit, withdraw, close (26 checks)
bun run e2e:ext            # the extension in Chromium against a local validator (19 checks)
```

The build is reproducible: `make -C program build` should print the same sha256 as above.

## Verify

```bash
# the deployed bytes against the release build
solana program dump -u mainnet-beta KeyW6VkKqn3awBMcun9aLPKJuCP77BFM7KE66CyzCjE deployed.so
shasum -a 256 deployed.so program/release/twokey.so

# the same check plus the upgrade authority, with the CLI
bun apps/cli/src/main.ts verify KeyW6VkKqn3awBMcun9aLPKJuCP77BFM7KE66CyzCjE
```

Releases of the extension and the CLI are listed with their hashes in `apps/web/data/release/release.json`, signed with Ed25519 and ML-DSA-65 (FIPS 204). The public keys are in `apps/web/data/release/release-keys.json`.
