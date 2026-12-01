"use client";
// Console shell. Nothing is gated as a whole: guests can open the playground, models, media, sealed chat and
// the proof explorer (free models run on the trial), and pages that need an account show a sign-in panel in
// place. Left rail with search (⌘K), quick actions with one-key shortcuts and a foldable width; on phones a
// bottom tab bar and a "More" sheet.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useConnection, useSwitchChain } from "wagmi";
import { ApiError, setActingAs } from "@/lib/api/client";
import { CHAINS } from "@/lib/chains";
import { useBalance, useMe, useModels } from "@/lib/queries";
import { useGuestTrial } from "@/lib/trial";
import { BetaNote, Wordmark } from "../brand";
import { betaFeature } from "@/lib/beta";
import { Money, short } from "../ui/bits";
import { ConnectWalletButton, SignInDialog, SignInFlow, useSignOut } from "../wallet";
import { Icon, type IconName } from "./icons";

type Item = { label: string; href: string; icon: IconName; open?: boolean };
const NAV: { group: string; items: Item[] }[] = [
  { group: "Menu", items: [
    { label: "Dashboard", href: "/app", icon: "dashboard", open: true },
    { label: "Playground", href: "/app/playground", icon: "playground", open: true },
    { label: "Models", href: "/app/models", icon: "models", open: true },
    { label: "Media studio", href: "/app/media", icon: "media", open: true },
    { label: "Sealed", href: "/app/sealed", icon: "sealed", open: true },
  ] },
  { group: "Money", items: [
    { label: "Credit", href: "/app/credit", icon: "credit" }, { label: "Deposit", href: "/app/deposit", icon: "deposit" }, { label: "Withdraw", href: "/app/withdraw", icon: "withdraw" },
    { label: "Usage", href: "/app/usage", icon: "usage" }, { label: "Stake & rewards", href: "/app/rewards", icon: "stake" }, { label: "Ledger", href: "/app/ledger", icon: "ledger" },
  ] },
  { group: "Verify", items: [{ label: "Logs", href: "/app/logs", icon: "activity" }, { label: "Proof", href: "/app/proof", icon: "proof", open: true }] },
  { group: "Build", items: [
    { label: "API keys", href: "/app/keys", icon: "keys" }, { label: "Webhooks", href: "/app/webhooks", icon: "webhooks" },
    { label: "Organizations", href: "/app/orgs", icon: "orgs" }, { label: "Settings", href: "/app/settings", icon: "settings" },
  ] },
];
const ADMIN: Item = { label: "Admin", href: "/app/admin", icon: "admin" };
// [label, href, key, icon]
const QUICK: [string, string, string, IconName][] = [
  ["New key", "/app/keys?new=1", "n", "plus"], ["Deposit", "/app/deposit", "a", "deposit"],
  ["Withdraw", "/app/withdraw", "w", "withdraw"], ["Redeem a code", "/app/credit?redeem=1", "r", "credit"], ["Open playground", "/app/playground", "p", "playground"],
];
// Tell a page that is already open to act (open the key dialog, focus the code box): a same-URL push does not remount it.
const signal = (k: string) => { const ev = ({ n: "hollow:new-key", r: "hollow:redeem" } as Record<string, string>)[k]; if (ev) window.dispatchEvent(new Event(ev)); };
const TABS = ["/app", "/app/playground", "/app/models", "/app/keys"];
const ALL = NAV.flatMap((g) => g.items);

const ACT_KEY = "hollow.actingAs";
const FOLD_KEY = "hollow.rail";

const itemFor = (path: string) => [...ALL, ADMIN].filter((i) => (i.href === "/app" ? path === "/app" : path === i.href || path.startsWith(i.href + "/"))).sort((a, b) => b.href.length - a.href.length)[0];

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const beta = betaFeature(path);
  const router = useRouter();
  const qc = useQueryClient();
  const [acting, setActing] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => { const v = sessionStorage.getItem(ACT_KEY); setActingAs(v); setActing(v); setReady(true); }, []);
  const me = useMe();
  // only block on the very first answer; later refetches keep the page mounted
  const [known, setKnown] = useState(false);
  useEffect(() => { if (!me.isPending) setKnown(true); }, [me.isPending]);
  const signOut = useSignOut();
  const models = useModels();
  const [folded, setFolded] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [signIn, setSignIn] = useState(false);
  const [q, setQ] = useState("");
  const railSearch = useRef<HTMLInputElement>(null);
  const sheetSearch = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const read = () => setFolded(localStorage.getItem(FOLD_KEY) === "folded");
    read();
    window.addEventListener("hollow:rail", read); // Settings can change it
    return () => window.removeEventListener("hollow:rail", read);
  }, []);
  useEffect(() => { setSheet(false); setQ(""); }, [path]);
  const fold = (v: boolean) => { setFolded(v); localStorage.setItem(FOLD_KEY, v ? "folded" : "open"); };

  const switchTo = async (id: string | null) => {
    if (id) sessionStorage.setItem(ACT_KEY, id); else sessionStorage.removeItem(ACT_KEY);
    setActingAs(id); setActing(id);
    await qc.invalidateQueries();
  };

  const authErr = me.error instanceof ApiError && me.error.isAuth;
  // acting as an org you no longer belong to: drop back to yourself
  useEffect(() => {
    if (acting && me.error instanceof ApiError && (me.error.status === 403 || me.error.status === 404)) switchTo(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me.error, acting]);
  const m = me.data;
  const signedIn = !!m;
  const isAdmin = !!m?.admin_role;
  const actingOrg = m?.orgs.find((o) => o.id === acting);
  const here = itemFor(path);
  const gated = !!here && !here.open;

  /* ── search: pages, models, or ask the playground ── */
  const results = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    const pages = [...ALL, ...(isAdmin ? [ADMIN] : [])].filter((i) => i.label.toLowerCase().includes(t)).map((i) => ({ label: i.label, href: i.href, note: "Page" }));
    const ms = (models.data?.data ?? []).filter((x) => `${x.hollow.name} ${x.id} ${x.owned_by} ${x.hollow.kind}`.toLowerCase().includes(t)).map((x) => ({ label: x.hollow.name, href: `/app/models/${encodeURIComponent(x.id)}`, note: x.hollow.kind }));
    return [...pages, ...ms, { label: `Ask “${q.trim()}” in the playground`, href: `/app/playground?q=${encodeURIComponent(q.trim())}`, note: "↵" }].slice(0, 10);
  }, [q, models.data, isAdmin]);

  const focusSearch = () => {
    if (matchMedia("(min-width: 1024px)").matches) { fold(false); setTimeout(() => railSearch.current?.focus()); }
    else { setSheet(true); setTimeout(() => sheetSearch.current?.focus()); }
  };

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); focusSearch(); return; }
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const t = e.target;
      if ((t instanceof Element && t.closest("input, textarea, select, [contenteditable='true']")) || document.querySelector("[role=dialog]")) return;
      const hit = QUICK.find((x) => x[2] === e.key.toLowerCase());
      if (hit) { e.preventDefault(); router.push(hit[1]); signal(hit[2]); }
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  const searchBox = (ref: React.RefObject<HTMLInputElement | null>, id: string) => (
    <div className="con-search" role="search">
      <label className="con-search-box">
        <Icon name="search" />
        <span className="sr-only">Search pages and models, or ask</span>
        <input id={id} ref={ref} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search or ask" autoComplete="off" spellCheck={false}
          onKeyDown={(e) => {
            if (e.key === "Enter" && results[0]) { router.push(results[0].href); setQ(""); ref.current?.blur(); setSheet(false); }
            if (e.key === "Escape") { setQ(""); ref.current?.blur(); }
          }} />
        <kbd>⌘K</kbd>
      </label>
      {results.length > 0 && (
        <div className="con-results">
          {results.map((r, i) => <Link key={r.href} href={r.href} data-first={i === 0 || undefined} onClick={() => { setQ(""); setSheet(false); }}><span>{r.label}</span><span>{r.note}</span></Link>)}
        </div>
      )}
    </div>
  );

  const navLink = (i: Item) => {
    const on = here?.href === i.href;
    return (
      <Link key={i.href} href={i.href} className="con-item" aria-current={on ? "page" : undefined} title={folded ? i.label : undefined}>
        <Icon name={i.icon} /><span className="con-l">{i.label}</span>
        {i.href === "/app/models" && models.data && <span className="con-n num">{models.data.data.length}</span>}
        {!i.open && !signedIn && <span className="con-lock" aria-label="needs sign-in">·</span>}
      </Link>
    );
  };

  if (!ready || (!known && me.isPending)) return <div data-theme="scout" style={{ minHeight: "100vh" }} aria-busy="true" />;

  return (
    <div data-theme="scout" data-ui className={`con ${folded ? "folded" : ""}`}>
      <header className="con-mtop">
        <Link href="/app" aria-label="Hollow console, dashboard" className="flex items-center gap-2"><Wordmark /><span className="con-suffix">beta</span></Link>
        <button className="pill pill-sm" onClick={() => { setSheet(true); setTimeout(() => sheetSearch.current?.focus()); }} aria-label="Search or ask"><Icon name="search" /></button>
      </header>

      <nav className="con-rail" aria-label="Console">
        <div className="con-head">
          <Link href="/app" aria-label="Hollow console, dashboard" className="con-brand"><Wordmark /><span className="con-suffix">beta</span></Link>
          <button className="con-fold" onClick={() => fold(!folded)} aria-label={folded ? "Open the menu" : "Fold the menu"} aria-pressed={folded}><Icon name={folded ? "unfold" : "fold"} /></button>
        </div>
        {folded ? <button className="con-item" onClick={focusSearch} title="Search (⌘K)" aria-label="Search"><Icon name="search" /></button> : searchBox(railSearch, "rail-search")}
        <div className="con-scroll">
          {NAV.concat(isAdmin ? [{ group: "Operate", items: [ADMIN] }] : []).map((g) => (
            <div key={g.group} className="con-group">
              <p className="con-gl">{g.group}</p>
              {g.items.map(navLink)}
            </div>
          ))}
          <div className="con-group">
            <p className="con-gl">Quick actions</p>
            {QUICK.map(([label, href, k, icon]) => (
              <Link key={label} href={href} className="con-item con-qa" title={folded ? `${label} (${k.toUpperCase()})` : undefined}
                onClick={() => signal(k)} aria-label={`${label}, key ${k.toUpperCase()}`}>
                <Icon name={icon} /><span className="con-l">{label}</span><kbd className="con-l">{k.toUpperCase()}</kbd>
              </Link>
            ))}
          </div>
        </div>
        <Wallet signedIn={signedIn} address={m?.wallets[0]?.address ?? m?.id} onSignIn={() => setSignIn(true)} onSignOut={() => signOut()} />
      </nav>

      <div className="con-main">
        <header className="con-top">
          {signedIn ? (
            <>
              <label className="flex items-center gap-2 min-w-0 flex-1 max-w-[300px]" style={{ fontSize: "var(--step-micro)" }}>
                <span className="label hidden sm:inline shrink-0" style={{ color: "var(--fg-muted)" }}>Acting as</span>
                <select aria-label="Acting as" className="select" style={{ minHeight: 32, padding: "0.2rem 0.5rem", width: "100%", minWidth: 0 }} value={acting ?? ""} onChange={(e) => switchTo(e.target.value || null)}>
                  <option value="">Me · {short(m!.wallets[0]?.address ?? m!.id, 6, 4)}</option>
                  {m!.orgs.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.role})</option>)}
                </select>
              </label>
              <div className="ml-auto flex items-center gap-2 shrink-0"><BalancePill /><NetworkBadge /></div>
            </>
          ) : <GuestBar onSignIn={() => setSignIn(true)} />}
        </header>
        {m?.frozen && <div role="alert" className="px-[var(--gutter)] py-2" style={{ background: "var(--alert-700)", color: "#fff", fontSize: "var(--step-small)" }}>This account is frozen. You can read everything, but calls, keys and withdrawals are paused. Contact support.</div>}
        {actingOrg && <div className="px-[var(--gutter)] py-2" style={{ background: "var(--ink-850)", fontSize: "var(--step-small)" }}>You are acting as <b className="text-strong">{actingOrg.name}</b> ({actingOrg.role}). Balances, keys and calls below are the organization&apos;s.</div>}
        {beta && <BetaNote feature={beta} />}
        <main id="main" className="con-content">
          {gated && !signedIn ? <SignInPanel title={here!.label} error={!authErr && me.error ? (me.error as Error).message : undefined} /> : children}
        </main>
      </div>

      <nav className="con-tabs" aria-label="Console">
        {TABS.map((h) => { const i = ALL.find((x) => x.href === h)!; return <Link key={h} href={h} aria-current={here?.href === h ? "page" : undefined}><Icon name={i.icon} size={18} />{i.label === "API keys" ? "Keys" : i.label}</Link>; })}
        <button onClick={() => setSheet(true)} aria-expanded={sheet} aria-controls="con-more"><Icon name="more" size={18} />More</button>
      </nav>

      {sheet && (
        <div className="con-sheet-wrap" onClick={(e) => e.target === e.currentTarget && setSheet(false)}>
          <div id="con-more" className="con-sheet" role="dialog" aria-modal="true" aria-label="More">
            <div className="flex items-center justify-between"><p className="text-strong">More</p><button className="pill pill-sm pill-ghost" onClick={() => setSheet(false)} aria-label="Close"><Icon name="close" /></button></div>
            {searchBox(sheetSearch, "sheet-search")}
            {NAV.concat(isAdmin ? [{ group: "Operate", items: [ADMIN] }] : []).map((g) => (
              <div key={g.group} className="grid gap-2"><p className="con-gl">{g.group}</p><div className="con-sheet-grid">{g.items.filter((i) => !TABS.includes(i.href)).map((i) => <Link key={i.href} href={i.href} aria-current={here?.href === i.href ? "page" : undefined}><Icon name={i.icon} size={18} />{i.label}</Link>)}</div></div>
            ))}
            <div className="grid gap-2"><p className="con-gl">Account</p><div className="con-sheet-grid">
              {signedIn ? <button onClick={() => signOut()}><Icon name="signout" size={18} />Sign out</button> : <button onClick={() => { setSheet(false); setSignIn(true); }}><Icon name="signin" size={18} />Sign in</button>}
              <Link href="/chat"><Icon name="chat" size={18} />Chat</Link>
            </div></div>
          </div>
        </div>
      )}
      <SignInDialog open={signIn} onOpenChange={setSignIn} />
    </div>
  );
}

function BalancePill() {
  const bal = useBalance();
  return (
    <Link href="/app/deposit" className="pill pill-sm" title="Available · held by open calls">
      {bal.data ? <><Money v={bal.data.available} compact /><span className="muted hidden md:inline">· held <Money v={bal.data.held} compact /></span></> : "…"}
    </Link>
  );
}

function GuestBar({ onSignIn }: { onSignIn: () => void }) {
  const t = useGuestTrial();
  const s = t.status;
  return (
    <>
      <p className="muted min-w-0 truncate" style={{ fontSize: "var(--step-small)" }}>
        <span className="text-strong">Guest.</span> {s?.enabled === false ? "The free trial is off here." : s?.started ? <>Free models run on your trial: <b className="text-strong num">{s.chat_left}</b> of {s.chat_per_day} prompts left today.</> : t.pow ? "Preparing your free trial…" : "Free models run without a wallet."}
      </p>
      <div className="ml-auto flex items-center gap-2 shrink-0">
        <Link href="/chat" className="pill pill-sm hidden sm:inline-flex">Chat</Link>
        <button className="pill pill-sm pill-primary" onClick={onSignIn}>Sign in</button>
      </div>
    </>
  );
}

function Wallet({ signedIn, address, onSignIn, onSignOut }: { signedIn: boolean; address?: string; onSignIn: () => void; onSignOut: () => void }) {
  return (
    <div className="con-wallet">
      {signedIn ? (
        <>
          <div className="con-acct con-l" title={address}><span className="dot live" style={{ color: "var(--signal-600)" }} aria-hidden /><span className="num truncate">{short(address ?? "", 6, 4)}</span><b className="num"><WalletBalance /></b></div>
          <div className="con-wrow">
            <Link href="/app/deposit" className="pill pill-sm pill-primary" title="Deposit" aria-label="Deposit"><Icon name="plus" /><span className="con-l">Deposit</span></Link>
            <button className="pill pill-sm" onClick={onSignOut} title="Sign out" aria-label="Sign out"><Icon name="signout" /><span className="con-l">Sign out</span></button>
          </div>
        </>
      ) : (
        <>
          <p className="con-l" style={{ fontSize: "var(--step-micro)" }}><b className="text-strong">Not signed in</b><br /><span className="muted">Sign in with a wallet for your balance, keys and usage.</span></p>
          <button className="pill pill-sm pill-primary w-full justify-center" onClick={onSignIn} title="Sign in" aria-label="Sign in"><Icon name="signin" /><span className="con-l">Sign in</span></button>
        </>
      )}
    </div>
  );
}
function WalletBalance() { const b = useBalance(); return b.data ? <Money v={b.data.available} compact /> : <>…</>; }

function SignInPanel({ title, error }: { title: string; error?: string }) {
  return (
    <div className="grid gap-6">
      <PageTitle title={title}>Sign in to see your balance, keys, usage and every call you made.</PageTitle>
      <div className="panel grid lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="panel-b grid gap-6 content-start" style={{ padding: "clamp(20px, 3vw, 40px)" }}>
          <h2 className="display display-3">Sign in with your wallet</h2>
          <p className="muted" style={{ maxWidth: "52ch" }}>One signed message. No gas, no transaction, and no email or password to remember.</p>
          {error && <p role="alert" style={{ color: "var(--bad)" }}>{error}</p>}
          <div style={{ maxWidth: 460 }}><SignInFlow /></div>
          <p className="muted rule-t pt-4" style={{ fontSize: "var(--step-micro)" }}>Hollow keeps your wallet address and one billing row per call. It never stores a prompt or a reply.</p>
        </div>
        <div className="panel-b grid gap-3 content-start lg:rule-l max-lg:rule-t" style={{ padding: "clamp(20px, 3vw, 32px)" }}>
          <p className="label" style={{ color: "var(--fg-muted)" }}>No wallet needed for</p>
          <Link className="pill justify-between" href="/app/playground">Playground on free models <span className="arrow">→</span></Link>
          <Link className="pill justify-between" href="/app/models">Models and prices <span className="arrow">→</span></Link>
          <Link className="pill justify-between" href="/chat">Chat <span className="arrow">→</span></Link>
          <Link className="pill justify-between" href="/app/proof">Proof explorer <span className="arrow">→</span></Link>
        </div>
      </div>
    </div>
  );
}

function NetworkBadge() {
  const c = useConnection();
  const { mutate: switchChain } = useSwitchChain();
  if (!c.isConnected) return <ConnectWalletButton label="Connect wallet" className="chip hidden md:inline-flex" />;
  const known = CHAINS.find((x) => x.id === c.chainId);
  if (CHAINS.length && !known) return <button className="chip" data-tone="bad" onClick={() => switchChain({ chainId: CHAINS[0]!.id })}>wrong network · switch</button>;
  return <span className="chip hidden md:inline-flex" data-tone="ok"><span className="dot" aria-hidden />{known?.name ?? `chain ${c.chainId}`}</span>;
}

export function PageTitle({ title, children, aside }: { title: string; children?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="pt grid gap-2">
        <p className="pt-rail" aria-hidden><b>Hollow</b> / {title}</p>
        <h1 className="display" style={{ fontSize: "clamp(2.25rem, 1.4rem + 2.6vw, 3.75rem)" }}>{title}</h1>
        {children && <p className="muted max-w-[70ch]">{children}</p>}
      </div>
      {aside}
    </div>
  );
}
