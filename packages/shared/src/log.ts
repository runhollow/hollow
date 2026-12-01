// Structured logger with a hard redaction list. Prompts, responses, IPs, keys and signatures must never reach a log.
export const REDACT_KEYS = [
  "authorization", "cookie", "set-cookie", "x-api-key", "x-payment", "password", "secret", "mnemonic", "privateKey",
  "private_key", "signature", "messages", "prompt", "content", "input", "ip", "x-forwarded-for", "remoteAddress", "key", "token",
];
const REDACT = new Set(REDACT_KEYS.map((k) => k.toLowerCase()));

export function redact(v: unknown, depth = 0): unknown {
  if (depth > 6 || v == null || typeof v !== "object") return typeof v === "bigint" ? v.toString() : v;
  if (Array.isArray(v)) return v.map((x) => redact(x, depth + 1));
  if (v instanceof Error) return { name: v.name, message: v.message };
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) out[k] = REDACT.has(k.toLowerCase()) ? "[redacted]" : redact(x, depth + 1);
  return out;
}

export type Level = "debug" | "info" | "warn" | "error";
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
export type Logger = Record<Level, (msg: string, fields?: Record<string, unknown>) => void> & { child(f: Record<string, unknown>): Logger };

export function createLogger(opts: { name: string; level?: Level; sink?: (line: string) => void; base?: Record<string, unknown> }): Logger {
  const min = ORDER[opts.level ?? "info"];
  const sink = opts.sink ?? ((l: string) => process.stdout.write(l + "\n"));
  const base = { svc: opts.name, ...opts.base };
  const emit = (level: Level) => (msg: string, fields?: Record<string, unknown>) => {
    if (ORDER[level] < min) return;
    sink(JSON.stringify({ t: new Date().toISOString(), level, msg, ...(redact({ ...base, ...fields }) as object) }));
  };
  return {
    debug: emit("debug"), info: emit("info"), warn: emit("warn"), error: emit("error"),
    child: (f) => createLogger({ ...opts, base: { ...opts.base, ...f } }),
  };
}

export const silentLogger: Logger = createLogger({ name: "test", level: "error", sink: () => {} });
