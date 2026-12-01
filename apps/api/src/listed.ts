import { parseRoute } from "@hollow/providers";
import type { Ctx } from "./context";

const isMockRoute = (r: string) => { const x = parseRoute(r); return x.adapter.startsWith("mock") || (x.adapter === "sealed" && x.model.startsWith("mock")); };

/** Whether a model shows in public lists: enabled, and not a dev stand-in that only runs on mock hosts when mocks are off. */
export const listed = (ctx: Ctx, m: { enabled: boolean; routes: string[] }) => m.enabled && (ctx.cfg.MOCK_PROVIDERS || m.routes.some((r) => !isMockRoute(r)));
