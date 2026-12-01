// OpenAI-style errors: { error: { message, type, code } }. Codes are stable; clients may switch on them.
export const ERR = {
  invalid_request: { status: 400, type: "invalid_request_error" },
  unauthenticated: { status: 401, type: "authentication_error" },
  invalid_key: { status: 401, type: "authentication_error" },
  insufficient_balance: { status: 402, type: "insufficient_balance" },
  trial_exhausted: { status: 402, type: "trial_exhausted" },
  payment_required: { status: 402, type: "payment_required" },
  forbidden: { status: 403, type: "permission_error" },
  key_cap_reached: { status: 403, type: "permission_error" },
  model_not_allowed: { status: 403, type: "permission_error" },
  not_found: { status: 404, type: "not_found_error" },
  model_not_found: { status: 404, type: "not_found_error" },
  conflict: { status: 409, type: "conflict_error" },
  gone: { status: 410, type: "not_found_error" },
  rate_limited: { status: 429, type: "rate_limit_error" },
  internal: { status: 500, type: "api_error" },
  upstream_error: { status: 502, type: "upstream_error" },
  model_paused: { status: 503, type: "service_unavailable" },
  unavailable: { status: 503, type: "service_unavailable" },
} as const;
export type ErrCode = keyof typeof ERR;

export class ApiError extends Error {
  readonly code: ErrCode;
  readonly status: number;
  readonly type: string;
  readonly extra?: Record<string, unknown>;
  constructor(code: ErrCode, message: string, extra?: Record<string, unknown>, status?: number) {
    super(message);
    this.code = code;
    this.status = status ?? ERR[code].status;
    this.type = ERR[code].type;
    this.extra = extra;
  }
  toJSON() {
    return { error: { message: this.message, type: this.type, code: this.code, ...this.extra } };
  }
}

export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError;
