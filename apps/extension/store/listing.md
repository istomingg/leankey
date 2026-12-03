# Lean Key: store listing (Chrome Web Store, Edge Add-ons, Firefox AMO)

Prepared, not submitted. Submitting is a separate step the owner runs.

## Name
Lean Key

## Short description (≤132 characters)
A Solana vault that needs two signatures for every withdrawal: your wallet's Ed25519 and a one-time post-quantum hash signature.

## Category
Chrome / Edge: Productivity (Developer Tools is the alternative). Firefox: Privacy & Security.

## Full description
Lean Key keeps the second key of a Solana vault.

A Lean Key vault is an account of an open-source Solana program. Every withdrawal needs two signatures at once:

- the owner's Ed25519 signature (your usual wallet: Phantom, Solflare, Backpack or a Ledger, or a hot account inside Lean Key), and
- a one-time WOTS+ hash signature over the exact withdrawal: action, asset, amount, recipient and key number. Hash-based signatures do not rely on elliptic curves, so a future quantum computer that breaks Ed25519 still cannot move the funds.

Each one-time key signs exactly one withdrawal. Lean Key keeps a journal of what each key signed and refuses to sign anything else with it.

What the extension does:
- registers as a Wallet Standard wallet, so Solana dApps find it;
- shows every request decoded (programs by name, unknown programs flagged) and simulated before you approve;
- keeps the post-quantum seed and the optional hot account encrypted with your password (scrypt, AES-256-GCM), locks itself after 15 minutes;
- checks your 24-word backup with a quiz before you rely on it.

What it does not do:
- it does not send your keys or seed anywhere; there is no Lean Key server holding anything;
- it does not make your vault safe from a compromised computer if both keys live in it (built-in owner mode). Use your own wallet as the owner for two independent devices.

Status: unaudited beta. On mainnet keep at most 10 SOL per vault. The program's properties are proven in Lean 4; the proofs and the build are published so anyone can check them.

## Permissions, and why
- storage: the encrypted seed, the journal of signed intents, settings.
- alarms: auto-lock.
- host access to api.devnet.solana.com, api.mainnet-beta.solana.com and 127.0.0.1:8899: reading the chain and sending transactions. Other RPC hosts only when you add one in Settings (optional permission).
- api.coingecko.com: the USD price shown next to SOL; off when the display currency is "SOL only".
- content script on all sites: makes the wallet visible to dApps through the Wallet Standard. It only passes messages; it never holds keys.

## Data use (for the privacy forms)
No personal data is collected or sent to the developer. The extension talks only to the Solana RPC you choose and, if enabled, CoinGecko for the SOL price.

## Screenshots (1280×800)
store/screenshots/1-vault.png, 2-withdraw-review.png, 3-approve-intent.png, 4-clear-signing.png, 5-backup.png
These are written by `bun run e2e` from a real run on a local validator.

## Icons
store/icons/icon-128.png (also public/icon/16, 32, 48, 128).
