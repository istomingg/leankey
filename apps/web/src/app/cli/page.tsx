import type { Metadata } from "next";
import { SectionHead } from "@/components/Brand";
import { Terminal } from "@/components/Terminal";
import { CopyButton } from "@/components/ui";
import { cli, cliExamples, example } from "@/lib/server/release";
import { SITE_URL } from "@/lib/server/config";
import { kb } from "@/lib/format";

export const metadata: Metadata = { title: "CLI", description: "The leankey command line: a local validator, an encrypted post-quantum seed, vaults, deposits and withdrawals." };

const COMMANDS: [string, string, string][] = [
  ["keygen", "leankey keygen [--out pq.seed] [--import]", "Creates the post-quantum seed: prints 24 words once and saves the seed encrypted (scrypt N=32768, AES-256-GCM, file mode 600). --import restores from your 24 words."],
  ["open", "leankey open --owner <keypair.json|PUBKEY> --pq pq.seed [--id N]", "Opens vault #N (default: the next free one) of the owner. The owner signs InitVault; the seed gives the first one-time key's hash."],
  ["status", "leankey status <VAULT> [--pq pq.seed]", "Balance, tokens, current key, pending intent and the history decoded from the chain."],
  ["deposit", "leankey deposit <VAULT> <AMOUNT> [--mint MINT] --from <keypair.json> [--pq pq.seed]", "Sends SOL, or tokens of a mint (SPL or Token-2022), into the vault. Anyone can deposit. With --pq it first checks that the vault's key comes from your seed."],
  ["send", "leankey send <VAULT> <TO> <AMOUNT|max> [--mint MINT] --owner <keypair.json> --pq pq.seed", "Withdraws with both signatures. Simulates with a placeholder signature first, signs one intent per key, retries only that intent."],
  ["close-token", "leankey close-token <VAULT> --mint MINT --to <ADDR> --owner <keypair.json> --pq pq.seed", "Closes the vault's empty token account and returns its rent."],
  ["close", "leankey close <VAULT> --to <ADDR> --owner <keypair.json> --pq pq.seed", "Sweeps everything above rent and closes the vault. The address stays as a tombstone and can never be opened again."],
  ["pending", "leankey pending <VAULT> --owner <keypair.json> --pq pq.seed [--send]", "Shows the intent the current key already signed, if any; --send sends exactly that intent again."],
  ["vaults", "leankey vaults <OWNER> [--pq pq.seed]", "Every vault of an owner (getProgramAccounts on the owner field). With --pq it marks which hold a key of your seed: anyone with the owner key can open look-alikes with a seed of their own."],
  ["verify", "leankey verify <VAULT|PROGRAM_ID>", "For a program: executable, upgrade authority, sha256 of the deployed bytes against the release. For a vault: PDA, program, state."],
  ["proofs", "leankey proofs [--all]", "The theorems and the axioms they rest on, from the proofs.json embedded in the binary."],
  ["localnet", "leankey localnet [--detach] [--reset] [--stop]", "A local validator (Agave 4 or later) with the embedded release build of the program and a funded wallet."],
];

const FLAGS: [string, string][] = [
  ["--network localnet|devnet|mainnet", "Which cluster. Default: mainnet, or LEANKEY_NETWORK."],
  ["--rpc URL", "Your own RPC endpoint."],
  ["--program ID", "Another deployment of the program."],
  ["--payer <keypair.json>", "Who pays fees, if not the owner."],
  ["--priority <micro-lamports per CU>", "A priority fee."],
  ["--skip-preflight", "Send even if the simulation fails (the program still checks everything)."],
  ["--json", "Machine-readable output on stdout."],
  ["LEANKEY_PASSWORD", "The seed password for scripts; otherwise it is asked on the terminal, hidden."],
];

export default function CliPage() {
  const c = cli();
  const ex = cliExamples();
  const show = ["localnet", "open", "deposit", "send", "status", "vaults", "verify-vault", "refused"].map(example).filter((e) => !!e);
  const json = example("send-json");
  const v = c?.version ?? "0.1.0";
  const install = `curl -fsSL ${SITE_URL}/install.sh | sh`;
  return (
    <div className="mx-auto max-w-[1280px] px-5 pt-14 sm:px-8">
      <SectionHead eyebrow="Command line" title="leankey" lead="One binary. It keeps your post-quantum seed encrypted on disk, talks to any Solana RPC, and can run a local validator with the release build of the program." />

      <section className="mt-12 grid gap-6 lg:grid-cols-2">
        <div className="rounded-[14px] border border-line bg-surface p-6">
          <div className="eyebrow">Install</div>
          <div className="mt-4 flex items-center gap-2 rounded-[10px] border border-line bg-bg px-3 py-2.5">
            <code className="mono flex-1 overflow-x-auto whitespace-nowrap text-[12.5px]">{install}</code>
            <CopyButton text={install} />
          </div>
          <p className="mt-3 text-[13px] text-muted">The script picks the binary for your system, checks its sha256 against the one below, and puts it in ~/.local/bin. Or download a binary directly:</p>
          <ul className="mt-4 divide-y divide-line border-y border-line">
            {(c?.files ?? []).map((b) => (
              <li key={b.file} className="py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <a className="draw text-[14px] font-medium" href={`/${b.file}`} download>{b.file.split("/").pop()}</a>
                  <span className="mono text-[11px] text-muted">{kb(b.bytes)} · {b.target}</span>
                </div>
                <div className="mono mt-1 break-all text-[10.5px] text-muted">sha256 {b.sha256}</div>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[13px] text-muted">From source, with Bun: <code className="mono text-[12px]">bun apps/cli/src/main.ts</code> in the repository. The package is not published to npm, so there is no bunx yet.</p>
        </div>
        <div>
          <Terminal title="first run · localnet" lines={["$ leankey localnet --detach", ...(example("localnet")?.output.split("\n").slice(0, 3) ?? [])]} />
          <p className="mt-3 text-[13px] text-muted">Version {v}. Binaries are compiled with Bun for macOS (arm64, x64) and Linux x64, with the program, its proofs.json and the release hashes embedded. Windows: use WSL.</p>
        </div>
      </section>

      <section className="pt-20">
        <h2 className="display text-[34px]">Commands</h2>
        <div className="mt-6 overflow-hidden rounded-[14px] border border-line bg-surface">
          {COMMANDS.map(([name, usage, what]) => (
            <div key={name} id={name} className="grid gap-2 border-b border-line px-5 py-4 last:border-0 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] md:gap-8">
              <code className="mono break-words text-[12.5px] text-ink">{usage}</code>
              <p className="text-[14px] text-muted">{what}</p>
            </div>
          ))}
        </div>
        <h3 className="mt-10 text-[18px] font-semibold">Global flags and environment</h3>
        <dl className="mt-4 grid gap-x-8 gap-y-3 md:grid-cols-2">
          {FLAGS.map(([f, d]) => (
            <div key={f} className="border-b border-line pb-3">
              <dt className="mono text-[12.5px]">{f}</dt>
              <dd className="mt-1 text-[13px] text-muted">{d}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="pt-20">
        <h2 className="display text-[34px]">What it prints</h2>
        <p className="mt-2 max-w-[720px] text-[15px] text-muted">
          Recorded from a run on a fresh local validator{ex ? ` (${ex.generatedAt.slice(0, 10)})` : ""}: nothing below is edited except the 24 words, which are not kept, and the data directory, shown as ~/.leankey/localnet.
        </p>
        <div className="mt-8 space-y-5">
          {show.map((e) => (
            <Terminal key={e.id} title={e.id === "refused" ? "a seed that is not the vault's: refused" : e.id} lines={[e.command, ...e.output.split("\n")]} />
          ))}
        </div>
      </section>

      {json && (
        <section className="pt-20">
          <h2 className="display text-[34px]">JSON mode</h2>
          <p className="mt-2 max-w-[720px] text-[15px] text-muted">Add --json to any command for one JSON object on stdout. An error is printed as <code className="mono text-[13px]">{'{"error": "…"}'}</code> and the exit code is 1.</p>
          <div className="mt-6">
            <Terminal title="--json" lines={[json.command, ...json.output.split("\n")]} />
          </div>
        </section>
      )}
    </div>
  );
}
