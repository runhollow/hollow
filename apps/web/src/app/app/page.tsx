"use client";
import Link from "next/link";
import { PageTitle } from "@/components/app/shell";
import { SpendChart } from "@/components/app/spend-chart";
import { Empty, ErrorState, Money, Panel, Rows, Stat, StatusChip, ago } from "@/components/ui/bits";
import { formatMicro, formatTokens, microFrom } from "@/lib/money";
import { useActivity, useBalance, useMe, useModels, useUsage } from "@/lib/queries";
import { useGuestTrial } from "@/lib/trial";
import { SignInFlow } from "@/components/wallet";

export default function Dashboard() {
  const me = useMe();
  if (me.isPending) return <Rows n={4} h={64} />;
  return me.data ? <Overview /> : <GuestDashboard />;
}

function GuestDashboard() {
  const models = useModels();
  const t = useGuestTrial();
  const s = t.status;
  const all = models.data?.data ?? [];
  const free = all.filter((m) => m.hollow.free_trial && m.hollow.available);
  const kinds = ["chat", "embedding", "image", "video", "audio"].map((k) => [k, all.filter((m) => m.hollow.kind === k).length] as const).filter(([, n]) => n > 0);
  const left = s?.started ? s.chat_left : s?.chat_per_day;
  return (
    <>
      <PageTitle title="Dashboard">You are browsing as a guest. Free models run on a daily trial with no wallet; sign in for your balance, keys and usage.</PageTitle>

      <div className="panel grid sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Free prompts left today" value={s?.enabled === false ? "Off" : left ?? "…"} sub={s?.enabled === false ? "the trial is off on this gateway" : s?.started ? `of ${s.chat_per_day} · resets daily` : t.pow ? "preparing your trial…" : "starts on your first prompt"} />
        <div className="sm:rule-l max-sm:rule-t"><Stat label="Free media left" value={s?.enabled === false ? "Off" : (s?.started ? s.media_left : s?.media_per_day) ?? "…"} sub="images, clips and audio" /></div>
        <div className="xl:rule-l max-xl:rule-t"><Stat label="Models online" value={models.data ? all.filter((m) => m.hollow.available).length : "…"} sub={models.data ? `of ${all.length} listed` : undefined} /></div>
        <div className="sm:rule-l max-xl:rule-t"><Stat label="Free to try" value={models.data ? free.length : "…"} sub={<Link href="/app/models" className="underline">see the catalog</Link>} /></div>
      </div>

      <div className="grid xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-6">
        <Panel title="Start without a wallet">
          <div className="grid gap-3">
            <Link className="pill justify-between" href="/app/playground" style={{ "--h": "56px" } as React.CSSProperties}><span><b className="text-strong" style={{ fontWeight: 500 }}>Playground</b> <span className="muted">· see what the host receives, then send it</span></span><span className="arrow">→</span></Link>
            <Link className="pill justify-between" href="/chat" style={{ "--h": "56px" } as React.CSSProperties}><span><b className="text-strong" style={{ fontWeight: 500 }}>Chat</b> <span className="muted">· history stays in this browser</span></span><span className="arrow">→</span></Link>
            <Link className="pill justify-between" href="/app/proof" style={{ "--h": "56px" } as React.CSSProperties}><span><b className="text-strong" style={{ fontWeight: 500 }}>Proof explorer</b> <span className="muted">· check any receipt against the chain</span></span><span className="arrow">→</span></Link>
          </div>
          {free.length > 0 && (
            <div className="grid gap-2 mt-6">
              <p className="label" style={{ color: "var(--fg-muted)" }}>Free models</p>
              <div className="flex flex-wrap gap-2">{free.map((m) => <Link key={m.id} href={`/app/models/${encodeURIComponent(m.id)}`} className="chip">{m.hollow.name}</Link>)}</div>
            </div>
          )}
          {kinds.length > 0 && (
            <div className="grid gap-2 mt-6">
              <p className="label" style={{ color: "var(--fg-muted)" }}>The catalog</p>
              <div className="mdl-kinds">{kinds.map(([k, n]) => <Link key={k} href="/app/models" className="mdl-kind"><b className="num">{n}</b><span>{k}</span></Link>)}</div>
            </div>
          )}
        </Panel>
        <Panel title="Sign in for the rest">
          <div className="grid gap-4">
            <p className="muted" style={{ fontSize: "var(--step-small)" }}>One signed message, no gas. You get a balance for paid models, API keys, usage and every receipt you made.</p>
            <SignInFlow />
          </div>
        </Panel>
      </div>
    </>
  );
}

function Overview() {
  const bal = useBalance();
  const usage = useUsage(30);
  const act = useActivity(8);
  const rows = usage.data?.data ?? [];
  const spent = rows.reduce((a, r) => a + microFrom(r.cost), 0n);
  const list = rows.reduce((a, r) => a + (r.list_cost ? microFrom(r.list_cost) : 0n), 0n);
  const calls = rows.reduce((a, r) => a + r.calls, 0);
  const tokens = rows.reduce((a, r) => a + BigInt(r.tokens_in) + BigInt(r.tokens_out), 0n);
  const byModel = Object.values(rows.reduce<Record<string, { model: string; cost: bigint; calls: number }>>((m, r) => {
    const x = (m[r.model] ??= { model: r.model, cost: 0n, calls: 0 });
    x.cost += microFrom(r.cost); x.calls += r.calls; return m;
  }, {})).sort((a, b) => (b.cost > a.cost ? 1 : -1));

  return (
    <>
      <PageTitle title="Dashboard" aside={<div className="flex gap-2"><Link className="pill" href="/app/keys?new=1">New API key</Link><Link className="pill pill-primary" href="/app/deposit">Deposit</Link></div>}>
        Your balance, what you spent this month and your latest calls. Amounts are exact to the micro-dollar.
      </PageTitle>

      <div className="panel grid sm:grid-cols-2 xl:grid-cols-4">
        {bal.error ? <div className="col-span-full"><ErrorState error={bal.error} retry={() => bal.refetch()} /></div> : <>
          <Stat label="Available" value={bal.data ? <Money v={bal.data.available} compact /> : "…"} sub={bal.data ? formatMicro(bal.data.available) : undefined} />
          <div className="rule-l"><Stat label="Held by open calls" value={bal.data ? <Money v={bal.data.held} compact /> : "…"} sub="returns when each call settles" /></div>
          <div className="xl:rule-l max-xl:rule-t"><Stat label="Withdrawing" value={bal.data ? <Money v={bal.data.withdrawing} compact /> : "…"} sub="vouchers not yet sent on-chain" /></div>
          <div className="rule-l max-xl:rule-t"><Stat label="Staking discount" value={bal.data ? `${(bal.data.discount_bps / 100).toFixed(bal.data.discount_bps % 100 ? 2 : 0)}%` : "…"} sub={<Link href="/app/rewards" className="underline">from your HOLLOW stake</Link>} /></div>
        </>}
      </div>

      <div className="grid xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-6">
        <Panel title="Spend, last 30 days" aside={usage.data && <span className="muted num" style={{ fontSize: "var(--step-micro)" }}>{calls.toLocaleString()} calls · {formatTokens(tokens)} tokens</span>}>
          {usage.error ? <ErrorState error={usage.error} retry={() => usage.refetch()} /> : !usage.data ? <Rows n={5} /> : calls === 0 ? (
            <Empty title="No calls yet" action={<Link className="pill pill-primary" href="/app/playground">Open the playground</Link>}>Make a call from the playground or with an API key and it shows up here within seconds.</Empty>
          ) : (
            <div className="grid gap-4">
              <p className="text-strong" style={{ fontFamily: "var(--font-sans)", fontSize: "1.5rem", letterSpacing: "-0.02em" }}><Money v={spent} /> spent{list > 0n && <span className="muted" style={{ fontSize: "var(--step-small)" }}> · list price for the same calls <Money v={list} /></span>}</p>
              <SpendChart rows={rows} />
            </div>
          )}
        </Panel>
        <Panel title="By model" pad={false} aside={<Link className="pill pill-sm" href="/app/usage">Usage →</Link>}>
          {!usage.data ? <Rows n={4} /> : byModel.length === 0 ? <Empty title="Nothing yet" /> : (
            <table className="table"><thead><tr><th>Model</th><th className="r">Calls</th><th className="r">Spend</th></tr></thead>
              <tbody>{byModel.map((m) => <tr key={m.model}><td className="text-strong">{m.model}</td><td className="r num">{m.calls.toLocaleString()}</td><td className="r num"><Money v={m.cost} /></td></tr>)}</tbody></table>
          )}
        </Panel>
      </div>

      <Panel title="Latest calls" aside={<Link className="pill pill-sm" href="/app/logs">All logs →</Link>} pad={false}>
        {act.error ? <ErrorState error={act.error} retry={() => act.refetch()} /> : !act.data ? <Rows n={5} /> : act.data.data.length === 0 ? <Empty title="No calls yet" /> : (
          <div className="overflow-x-auto"><table className="table" style={{ minWidth: 640 }}>
            <thead><tr><th>When</th><th>Model</th><th>Source</th><th className="r">Tokens</th><th className="r">Cost</th><th>Status</th><th>Receipt</th></tr></thead>
            <tbody>{act.data.data.map((c) => (
              <tr key={c.id}>
                <td className="muted">{ago(c.created_at)}</td><td className="text-strong">{c.model_id}</td><td>{c.key_name ?? c.source}</td>
                <td className="r num">{formatTokens(c.tok_in)} / {formatTokens(c.tok_out)}</td><td className="r"><Money v={c.cost_micro} /></td>
                <td><StatusChip s={c.status} /></td>
                <td><Link className="pill pill-sm" href={`/app/logs?call=${c.id}`}>Verify</Link></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Panel>
    </>
  );
}
