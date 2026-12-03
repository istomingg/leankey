import type { Metadata } from "next";
import Link from "next/link";
import { SectionHead } from "@/components/Brand";
import { ChallengeLive } from "@/components/ChallengeLive";
import { CodeTabs } from "@/components/CodeTabs";
import { NETWORK, PROGRAM, RPC_URL } from "@/lib/server/config";
import { challengeVault } from "@/lib/server/chain";

export const metadata: Metadata = { title: "Open Key Challenge", description: "The owner key of a real Lean Key vault is published. Take the money if you can." };

export default function ChallengePage() {
  if (!challengeVault() || !PROGRAM) return <NotOpenYet />;
  const vault = challengeVault()!;
  const rpc = NETWORK === "mainnet" ? "https://api.mainnet-beta.solana.com" : NETWORK === "devnet" ? "https://api.devnet.solana.com" : RPC_URL;
  const ts = `import { Connection, Keypair, PublicKey, Transaction, TransactionInstruction, ComputeBudgetProgram } from "@solana/web3.js";
import bs58 from "bs58";

const conn = new Connection("${rpc}", "confirmed");
const owner = Keypair.fromSecretKey(bs58.decode("<the published key above>"));
const program = new PublicKey("${PROGRAM}");
const vault = new PublicKey("${vault}");

// WithdrawSol: op 1 | amount u64 LE | next key hash (32 B) | WOTS+ signature (624 B)
const amount = 100_000_000n;                        // 0.1 SOL
const data = Buffer.alloc(1 + 8 + 32 + 624);
data[0] = 1;
data.writeBigUInt64LE(amount, 1);
// bytes 9..41: any next key hash. 41..665: your best guess at the one-time signature.

const ix = new TransactionInstruction({
  programId: program,
  keys: [
    { pubkey: owner.publicKey, isSigner: true, isWritable: true }, // destination = owner
    { pubkey: vault, isSigner: false, isWritable: true },
    { pubkey: owner.publicKey, isSigner: false, isWritable: true },
  ],
  data,
});
const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 1_000_000 }), ix);
// skipPreflight so the attempt lands on chain and is counted
const sig = await conn.sendTransaction(tx, [owner], { skipPreflight: true });
console.log(sig);`;
  const py = `# pip install "solana>=0.42" solders base58
import asyncio
import struct
import base58
from solana.rpc.async_api import AsyncClient
from solana.rpc.models import TxOpts
from solders.compute_budget import set_compute_unit_limit
from solders.instruction import AccountMeta, Instruction
from solders.keypair import Keypair
from solders.message import Message
from solders.pubkey import Pubkey
from solders.transaction import Transaction

owner = Keypair.from_bytes(base58.b58decode("<the published key above>"))
program = Pubkey.from_string("${PROGRAM}")
vault = Pubkey.from_string("${vault}")

# WithdrawSol: op 1 | amount u64 LE | next key hash (32 B) | WOTS+ signature (624 B)
amount = 100_000_000                      # 0.1 SOL
next_key_hash = bytes(32)                 # any next key hash
guess = bytes(624)                        # your best guess at the one-time signature
data = bytes([1]) + struct.pack("<Q", amount) + next_key_hash + guess

ix = Instruction(program, data, [
    AccountMeta(owner.pubkey(), True, True),    # destination = owner
    AccountMeta(vault, False, True),
    AccountMeta(owner.pubkey(), False, True),
])

async def main():
    async with AsyncClient("${rpc}") as client:
        blockhash = (await client.get_latest_blockhash()).value.blockhash
        msg = Message([set_compute_unit_limit(1_000_000), ix], owner.pubkey())
        tx = Transaction([owner], msg, blockhash)
        # skip_preflight so the attempt lands on chain and is counted
        sent = await client.send_raw_transaction(bytes(tx), opts=TxOpts(skip_preflight=True))
        print(sent.value)

asyncio.run(main())`;
  const rust = `// Cargo.toml: solana-sdk = "2.2", solana-client = "2.2"
use solana_client::{rpc_client::RpcClient, rpc_config::RpcSendTransactionConfig};
use solana_sdk::{
    compute_budget::ComputeBudgetInstruction,
    instruction::{AccountMeta, Instruction},
    pubkey::Pubkey,
    signature::{Keypair, Signer},
    transaction::Transaction,
};
use std::str::FromStr;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let client = RpcClient::new("${rpc}".to_string());
    let owner = Keypair::from_base58_string("<the published key above>");
    let program = Pubkey::from_str("${PROGRAM}")?;
    let vault = Pubkey::from_str("${vault}")?;

    // WithdrawSol: op 1 | amount u64 LE | next key hash (32 B) | WOTS+ signature (624 B)
    let amount: u64 = 100_000_000; // 0.1 SOL
    let mut data = vec![1u8];
    data.extend_from_slice(&amount.to_le_bytes());
    data.extend_from_slice(&[0u8; 32]); // any next key hash
    data.extend_from_slice(&[0u8; 624]); // your best guess at the one-time signature

    let ix = Instruction::new_with_bytes(program, &data, vec![
        AccountMeta::new(owner.pubkey(), true), // destination = owner
        AccountMeta::new(vault, false),
        AccountMeta::new(owner.pubkey(), false),
    ]);
    let tx = Transaction::new_signed_with_payer(
        &[ComputeBudgetInstruction::set_compute_unit_limit(1_000_000), ix],
        Some(&owner.pubkey()),
        &[&owner],
        client.get_latest_blockhash()?,
    );
    // skip_preflight so the attempt lands on chain and is counted
    let config = RpcSendTransactionConfig { skip_preflight: true, ..Default::default() };
    println!("{}", client.send_transaction_with_config(&tx, config)?);
    Ok(())
}`;
  const sh = `# save the JSON array above as owner.json, then make any seed
$ leankey keygen --out guess.seed
$ leankey send ${vault} <your address> max --owner owner.json --pq guess.seed --network ${NETWORK} --skip-preflight`;
  return (
    <div className="mx-auto max-w-[1280px] px-5 pt-14 sm:px-8">
      <SectionHead
        eyebrow={`Open Key Challenge · ${NETWORK}`}
        title="Here is the owner key. Take the money."
        lead="This vault's owner key is public: anyone can sign as its owner. A Lean Key withdrawal also needs a one-time hash signature that only the holder of the post-quantum seed can make, and that seed is not published. If the second key is real, the balance below never moves."
      />
      <div className="mt-10">
        <ChallengeLive />
      </div>

      <section className="pt-20">
        <h2 className="display text-[34px]">Try it</h2>
        <p className="mt-2 max-w-[760px] text-[15px] text-muted">
          Import the key in any wallet, or build the transaction yourself. Send with preflight off so the attempt reaches the chain; it then appears in the list above with the program&apos;s reason for refusing it.
        </p>
        <CodeTabs
          className="mt-6"
          tabs={[
            { id: "ts", label: "TypeScript", file: "attempt.ts · @solana/web3.js", lang: "ts", code: ts },
            { id: "py", label: "Python", file: "attempt.py · solana-py + solders", lang: "py", code: py },
            { id: "rust", label: "Rust", file: "main.rs · solana-sdk", lang: "rust", code: rust },
            { id: "cli", label: "leankey CLI", file: "shell", lang: "sh", code: sh },
          ]}
        />
      </section>

      <section className="grid gap-10 pt-20 lg:grid-cols-2">
        <div>
          <h2 className="display text-[34px]">Rules</h2>
          <ul className="mt-5 space-y-3 text-[15px] leading-relaxed text-muted">
            <li>Anything that moves SOL out of this vault on {NETWORK} counts. If you manage it, the SOL is yours.</li>
            <li>Tell us how at the security contact on <Link className="underline underline-offset-4" href="/security">Security</Link>, so the hole is fixed for everyone.</li>
            <li>No denial of service against the RPC or this site; it proves nothing about the vault.</li>
            <li>This runs on {NETWORK}. {NETWORK === "mainnet" ? "" : "Devnet SOL has no market value; the challenge tests the cryptography, not your wallet."}</li>
          </ul>
        </div>
        <div>
          <h2 className="display text-[34px]">What it does not prove</h2>
          <p className="mt-5 text-[15px] leading-relaxed text-muted">
            An untouched vault is evidence, not proof. The challenge says nobody has broken the hash signature with the owner key in hand. It says nothing about attacks on the seed holder&apos;s machine, on a future version of the program, or about bugs nobody has looked for yet. What is proven, and what is not, is listed on <Link className="underline underline-offset-4" href="/proofs">Proofs</Link> and in <Link className="underline underline-offset-4" href="/docs/trust-boundaries">Trust boundaries</Link>.
          </p>
        </div>
      </section>
    </div>
  );
}

/** Before a challenge vault exists on this network: say so plainly, nothing to try yet. */
function NotOpenYet() {
  const net = NETWORK.charAt(0).toUpperCase() + NETWORK.slice(1);
  return (
    <div className="mx-auto max-w-[1240px] px-5 pt-14 sm:px-8">
      <SectionHead eyebrow={`Open Key Challenge · ${net}`} title="Here is the owner key. Take the money." />
      <div className="porcelain ambient mt-10 flex flex-col items-start gap-5 p-8 sm:p-10">
        <span className="rounded-full border border-key-a-line/40 bg-surface/80 px-3 py-1 text-[11px] font-medium uppercase tracking-[0.12em] text-key-a">{net}</span>
        <h2 className="display text-[clamp(28px,3vw,38px)] leading-tight">The {net} challenge opens soon.</h2>
        <p className="max-w-[620px] text-[15.5px] leading-relaxed text-muted">
          A real vault will hold SOL with its owner&apos;s Ed25519 private key published here. Its post-quantum seed stays private, so the program should refuse every withdrawal. The balance and every refused attempt will be shown live.
        </p>
        <Link href="/proofs" className="btn btn-secondary btn-md">
          Meanwhile, read the proofs
        </Link>
      </div>
    </div>
  );
}
