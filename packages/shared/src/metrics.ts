// Minimal Prometheus text-format registry (counters, gauges, histograms). No labels with user data, ever.
type Labels = Record<string, string>;
const key = (l: Labels) => Object.keys(l).sort().map((k) => `${k}="${String(l[k]).replace(/"/g, "'")}"`).join(",");

class Series {
  values = new Map<string, number>();
  constructor(readonly name: string, readonly help: string, readonly type: "counter" | "gauge") {}
  inc(l: Labels = {}, v = 1) { const k = key(l); this.values.set(k, (this.values.get(k) ?? 0) + v); }
  set(l: Labels, v: number) { this.values.set(key(l), v); }
  render() {
    const lines = [`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} ${this.type}`];
    for (const [k, v] of this.values) lines.push(`${this.name}${k ? `{${k}}` : ""} ${v}`);
    return lines.join("\n");
  }
}

class Histogram {
  private data = new Map<string, { buckets: number[]; sum: number; count: number }>();
  constructor(readonly name: string, readonly help: string, readonly bounds: number[]) {}
  observe(l: Labels, v: number) {
    const k = key(l);
    const d = this.data.get(k) ?? { buckets: this.bounds.map(() => 0), sum: 0, count: 0 };
    this.bounds.forEach((b, i) => { if (v <= b) d.buckets[i]++; });
    d.sum += v;
    d.count++;
    this.data.set(k, d);
  }
  render() {
    const lines = [`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} histogram`];
    for (const [k, d] of this.data) {
      const p = k ? `${k},` : "";
      this.bounds.forEach((b, i) => lines.push(`${this.name}_bucket{${p}le="${b}"} ${d.buckets[i]}`));
      lines.push(`${this.name}_bucket{${p}le="+Inf"} ${d.count}`, `${this.name}_sum${k ? `{${k}}` : ""} ${d.sum}`, `${this.name}_count${k ? `{${k}}` : ""} ${d.count}`);
    }
    return lines.join("\n");
  }
}

export class Registry {
  private all: (Series | Histogram)[] = [];
  counter(name: string, help: string) { const s = new Series(name, help, "counter"); this.all.push(s); return s; }
  gauge(name: string, help: string) { const s = new Series(name, help, "gauge"); this.all.push(s); return s; }
  histogram(name: string, help: string, bounds = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30]) {
    const h = new Histogram(name, help, bounds); this.all.push(h); return h;
  }
  render() { return this.all.map((s) => s.render()).join("\n\n") + "\n"; }
}

export const metrics = new Registry();
export const M = {
  requests: metrics.counter("hollow_http_requests_total", "HTTP requests by route and status"),
  latency: metrics.histogram("hollow_http_request_seconds", "HTTP latency by route"),
  ttfb: metrics.histogram("hollow_upstream_ttfb_seconds", "Time to first upstream byte by provider"),
  calls: metrics.counter("hollow_calls_total", "Billed calls by model, kind and outcome"),
  revenueMicro: metrics.counter("hollow_revenue_micro_total", "Settled revenue in micro-USD by model"),
  overageMicro: metrics.counter("hollow_overage_micro_total", "Usage above the hold absorbed by the platform"),
  circuit: metrics.gauge("hollow_provider_circuit_open", "1 when a provider circuit is open"),
  deposits: metrics.counter("hollow_deposits_total", "Deposits by chain and status"),
  reorgs: metrics.counter("hollow_reorgs_total", "Reorgs handled by chain"),
  queue: metrics.counter("hollow_queue_jobs_total", "Queue jobs by queue and outcome"),
};
