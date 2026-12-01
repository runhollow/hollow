// Load test for the chat gateway against mock hosts.
//   k6 run -e BASE=http://127.0.0.1:8080 -e KEY=vl_... load/k6-chat.js
// Fund the key's account first. Checks: p95 latency, error rate, and (after the run) that the ledger is still
// balanced: GET /api/admin/overview -> ledger.ok must be true and open_holds must return to 0.
import http from "k6/http";
import { check } from "k6";

export const options = {
  scenarios: {
    steady: { executor: "constant-arrival-rate", rate: 50, timeUnit: "1s", duration: "2m", preAllocatedVUs: 50, maxVUs: 200 },
    stream: { executor: "constant-vus", vus: 20, duration: "2m", exec: "streaming" },
  },
  thresholds: { http_req_failed: ["rate<0.01"], "http_req_duration{kind:plain}": ["p(95)<400"] },
};

const BASE = __ENV.BASE || "http://127.0.0.1:8080";
const H = { headers: { "content-type": "application/json", authorization: `Bearer ${__ENV.KEY}` } };
const body = (stream) => JSON.stringify({ model: "hollow-echo-pro", stream, max_tokens: 64, messages: [{ role: "user", content: "load test " + Math.random() }] });

export default function () {
  const r = http.post(`${BASE}/v1/chat/completions`, body(false), { ...H, tags: { kind: "plain" } });
  check(r, { "200": (x) => x.status === 200, "has receipt": (x) => !!x.headers["X-Hollow-Receipt-Leaf"] });
}

export function streaming() {
  const r = http.post(`${BASE}/v1/chat/completions`, body(true), { ...H, tags: { kind: "stream" } });
  check(r, { "200": (x) => x.status === 200, "receipt comment": (x) => x.body.includes(": receipt "), "done": (x) => x.body.includes("[DONE]") });
}
