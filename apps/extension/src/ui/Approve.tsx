/** The approval window for requests from web pages: clear signing, then Approve or Reject. */
import { useEffect, useState } from "react";
import { Connection, PublicKey } from "@solana/web3.js";
import { ACTION_NAME, Action, PROGRAM_ID, formatUnits, getMint, getVault, rpcConnection } from "@twokey/core";
import type { DappRequest, State } from "../lib/types";
import type { TxSummary } from "../lib/describe";
import { Address, bg, Button, Card, ErrorText, Input, Label, Microtext, NetworkBadge, Rosette, useAsync } from "./kit";

export function Approve() {
  const id = location.hash.slice(1);
  const [req, setReq] = useState<DappRequest | null | undefined>(undefined);
  const [state, setState] = useState<State | null>(null);
  const [pw, setPw] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    bg<{ request: DappRequest } | null>("approvalGet", { id }).then((r) => setReq(r?.request ?? null));
    bg<State>("state").then(setState);
  }, [id]);
  const answer = async (approved: boolean) => {
    await bg("approvalResolve", { id, approved });
    window.close();
  };
  if (req === undefined || !state) return <div className="p-6 text-sm text-muted">Loading…</div>;
  if (req === null) return <div className="p-6 text-sm text-muted">This request is gone (answered, or the page closed it).</div>;
  return (
    <div className="flex min-h-screen flex-col bg-bg">
      <div className="border-b border-line px-4 pt-3 pb-2">
        <div className="flex items-center gap-2">
          <Rosette size={24} />
          <span className="display whitespace-nowrap text-base">Lean Key</span>
          <NetworkBadge network={state.settings.network} />
        </div>
        <div className="mt-2"><Microtext /></div>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        <div>
          <Label>Request from</Label>
          <div className="mono break-all text-[13px] text-ink">{req.origin}</div>
        </div>
        {!state.unlocked ? (
          <form className="space-y-2" onSubmit={async (e) => {
            e.preventDefault();
            try { await bg("unlock", { password: pw }); setState(await bg<State>("state")); setError(null); } catch { setError("Wrong password."); }
          }}>
            <p className="text-[13px] text-muted">Unlock Lean Key to see and answer this request.</p>
            <Input type="password" value={pw} onChange={setPw} autoFocus ariaLabel="Password" placeholder="Password" />
            <ErrorText error={error} />
            <Button full type="submit">Unlock</Button>
          </form>
        ) : (
          <Body id={id} req={req} state={state} />
        )}
      </div>
      {state.unlocked && (
        <div className="flex gap-2 border-t border-line p-4">
          <Button full kind="secondary" onClick={() => answer(false)}>Reject</Button>
          <Button full onClick={() => answer(true)}>{req.kind === "connect" ? "Connect" : req.kind === "openVault" ? "Create" : "Approve"}</Button>
        </div>
      )}
    </div>
  );
}

function Body(p: { id: string; req: DappRequest; state: State }) {
  const r = p.req;
  if (r.kind === "connect") {
    return (
      <Card className="space-y-2 p-4 text-[13px]">
        <div className="display text-lg">Connect this site</div>
        <p className="text-muted">It will see {p.state.hotAddress ? <>your hot account <Address value={p.state.hotAddress} tone="a" /></> : "that Lean Key is installed (there is no hot account)"} and the list of vaults this extension knows on the selected network. It can ask for signatures; each one opens this window.</p>
        <p className="text-muted">It never sees your seed or your keys.</p>
      </Card>
    );
  }
  if (r.kind === "signMessage") {
    const bytes = Uint8Array.from(atob(r.message), (c) => c.charCodeAt(0));
    const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    const printable = /^[\x09\x0a\x0d\x20-\x7e -￿]*$/.test(text);
    return (
      <Card className="space-y-2 p-4 text-[13px]">
        <div className="display text-lg">Sign a message</div>
        <p className="text-muted">With the hot account. A message signature moves no funds.</p>
        <pre className="mono max-h-60 overflow-auto whitespace-pre-wrap break-all rounded-[10px] border border-line bg-bg p-3 text-[12px]">{printable ? text : Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}</pre>
      </Card>
    );
  }
  if (r.kind === "signTransaction") return <TxBody req={r} />;
  if (r.kind === "openVault") {
    return (
      <Card tone="b" className="space-y-2 p-4 text-[13px]">
        <div className="display text-lg">Create a vault</div>
        <p className="text-muted">The site's wallet will be the Ed25519 owner of vault #{r.vaultId}; this extension gives it its first post-quantum key. Nothing is signed here.</p>
        <Label>Owner</Label>
        <Address value={r.owner} tone="a" full />
        <div className="text-muted">Network: {r.network}</div>
      </Card>
    );
  }
  return <IntentBody id={p.id} req={r} />;
}

function TxBody(p: { req: Extract<DappRequest, { kind: "signTransaction" }> }) {
  const d = useAsync(() => bg<TxSummary[]>("describeTransactions", { transactions: p.req.transactions, chain: p.req.chain }), []);
  return (
    <div className="space-y-3">
      <div className="display text-lg">{p.req.send ? "Sign and send" : "Sign"} {p.req.transactions.length > 1 ? `${p.req.transactions.length} transactions` : "a transaction"}</div>
      {d.loading && <div className="text-[13px] text-muted">Decoding and simulating…</div>}
      <ErrorText error={d.error} />
      {d.data?.map((t, i) => (
        <Card key={i} className="space-y-2 p-3 text-[12px]">
          {t.instructions.map((ix, j) => (
            <div key={j}>
              <div className={ix.known ? "font-medium" : "font-medium text-danger"}>{ix.program}</div>
              <div className="text-muted">{ix.text}</div>
            </div>
          ))}
          <div className="border-t border-line pt-2">
            {t.simulation.ok ? (
              <span>Simulation: succeeds{t.simulation.solChange ? `, hot account ${t.simulation.solChange} SOL` : ""}{t.simulation.units ? `, ${t.simulation.units.toLocaleString("en-US")} CU` : ""}.</span>
            ) : (
              <span className="text-danger">Simulation fails: {t.simulation.error}</span>
            )}
          </div>
          {t.warnings.map((w) => <div key={w} className="text-danger">{w}</div>)}
        </Card>
      ))}
    </div>
  );
}

type Preview =
  | { ok: true; vaultLamports: string; available: string; destinationLamports: string; ownerLamports: string; createsTokenAccount: boolean; keyAlreadySigned: boolean }
  | { ok: false; error: string };

function IntentBody(p: { id: string; req: Extract<DappRequest, { kind: "signIntent" }> }) {
  const r = p.req;
  const pv = useAsync(() => bg<Preview>("previewIntent", { id: p.id }), []);
  const d = useAsync(async () => {
    const rpc = await bg<string>("rpcFor", { network: r.network });
    const c = rpcConnection(rpc);
    const v = await getVault(c, new PublicKey(PROGRAM_ID[r.network]), new PublicKey(r.vault));
    const mint = r.mint ? await getMint(c, new PublicKey(r.mint)).catch(() => null) : null;
    return { v, mint };
  }, []);
  const action = r.action as Action;
  const decimals = action === Action.WithdrawSol ? 9 : d.data?.mint?.decimals ?? 0;
  const amount = action === Action.CloseVault ? `everything above rent${d.data?.v ? `: ${formatUnits(d.data.v.available, 9)} SOL` : ""}` : action === Action.CloseTokenAccount ? "the account's rent" : `${formatUnits(BigInt(r.amount), decimals)} ${action === Action.WithdrawSol ? "SOL" : ""}`;
  return (
    <div className="space-y-3">
      <div className="display text-lg">Sign with one-time key #{r.keyIndex}</div>
      <Card tone="b" className="space-y-2 p-4 text-[12px]">
        <Line k="Action" v={ACTION_NAME[action]} />
        <Line k="Asset" v={r.mint ? `mint ${r.mint}` : "SOL"} mono={!!r.mint} />
        <Line k="Amount" v={amount} />
        <Line k="To" v={r.destination} mono />
        <Line k="Vault" v={r.vault} mono />
        <Line k="Owner (signs next)" v={r.owner} mono />
        <Line k="Key" v={`#${r.keyIndex} → #${BigInt(r.keyIndex) + 1n}`} />
      </Card>
      {d.data?.v && BigInt(r.keyIndex) !== d.data.v.state.keyIndex && <div className="text-[12px] text-danger">The vault is at key #{d.data.v.state.keyIndex.toString()}, not #{r.keyIndex}: this request is stale.</div>}
      {d.data?.mint?.transferHook && <div className="text-[12px] text-danger">This mint has a transfer hook: Lean Key refuses it.</div>}
      <Card className="space-y-1.5 p-3 text-[12px]">
        <div className="text-muted">Checked on {r.network} now, before any key is used</div>
        {!pv.data ? (
          <div className={pv.error ? "text-danger" : "text-muted"}>{pv.error ?? "Simulating with a placeholder signature…"}</div>
        ) : pv.data.ok ? (
          <>
            <div className="text-key-b">✓ Every check except the hash signature passes.</div>
            {action === Action.WithdrawSol && (
              <>
                <Line k="Vault" v={`${formatUnits(BigInt(pv.data.vaultLamports), 9)} → ${formatUnits(BigInt(pv.data.vaultLamports) - BigInt(r.amount), 9)} SOL`} />
                <Line k="Recipient" v={`${formatUnits(BigInt(pv.data.destinationLamports), 9)} → ${formatUnits(BigInt(pv.data.destinationLamports) + BigInt(r.amount), 9)} SOL`} />
              </>
            )}
            {action === Action.CloseVault && <Line k="Recipient gets" v={`${formatUnits(BigInt(pv.data.available), 9)} SOL`} />}
            {pv.data.createsTokenAccount && <div className="text-muted">The recipient has no account for this token yet: the transaction creates it, paid by the owner.</div>}
            <Line k="Owner balance (pays the fee)" v={`${formatUnits(BigInt(pv.data.ownerLamports), 9)} SOL`} />
            {pv.data.keyAlreadySigned && <div className="text-danger">Key #{r.keyIndex} already signed an intent that has not landed. If this is that same intent, approving sends it again; anything else is refused.</div>}
            <div className="text-muted">Balance changes follow from the intent; the real transfer is simulated again after signing.</div>
          </>
        ) : (
          <div className="space-y-1.5">
            <div className="text-danger">✕ {rateLimited(pv.data.error) ? `The ${r.network} RPC is limiting requests right now (HTTP 429), so the check could not run. Nothing was signed.` : pv.data.error}</div>
            <div className="flex items-center gap-3">
              <button type="button" onClick={pv.reload} disabled={pv.loading} className="rounded-md border border-line-strong px-2.5 py-1 text-[12px] hover:border-key-a disabled:opacity-50">
                {pv.loading ? "Checking…" : "Check again"}
              </button>
              {rateLimited(pv.data.error) && <span className="text-muted">A private RPC can be set in Settings.</span>}
            </div>
          </div>
        )}
      </Card>
      <p className="text-[12px] text-muted">Approving runs the program on a simulator with a placeholder signature first. Only if everything but the signature passes does Lean Key sign, and key #{r.keyIndex} can then sign nothing but exactly this. Your wallet ({r.owner.slice(0, 4)}…) signs the transaction after.</p>
    </div>
  );
}

const rateLimited = (e: string) => /\b429\b|too many requests/i.test(e);

function Line(p: { k: string; v: string; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="shrink-0 text-muted">{p.k}</span>
      <span className={`break-all text-right ${p.mono ? "mono text-[11px]" : ""}`}>{p.v}</span>
    </div>
  );
}
