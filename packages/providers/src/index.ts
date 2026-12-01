import type { Config } from "@hollow/shared";
import type { Hex } from "viem";
import { keccak256, toHex } from "viem";
import { MockChat } from "./adapters/mock";
import { OpenAICompatChat, thinkAllowance, withRouteOpts } from "./adapters/openai";
import { AnthropicChat } from "./adapters/anthropic";
import { KieMedia, MagicHourMedia, MockMedia, NvidiaMedia } from "./adapters/media";
import { MockTee } from "./adapters/sealed";
import { ProviderRouter } from "./router";

export * from "./types";
export * from "./upstream";
export * from "./router";
export { thinkAllowance, withRouteOpts };
export { MockChat, OpenAICompatChat, AnthropicChat, KieMedia, MockMedia, MockTee };
export { toAnthropicParams } from "./adapters/anthropic";
export { kieTask, kieResultUrl, nvidiaImageBody, NvidiaMedia, MagicHourMedia, magicHourBody } from "./adapters/media";

/** Dev-only mock TEE identity: a fixed test vendor key and measurement. Never trusted in production. */
export const MOCK_TEE_VENDOR_KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as Hex;
export const MOCK_TEE_MEASUREMENT = keccak256(toHex("static-mock-tee-image-v1"));

export function routerFromConfig(c: Config) {
  const chat: Record<string, import("./types").ChatAdapter> = {
    openai: new OpenAICompatChat(c.OPENAI_COMPAT_BASE_URL, c.OPENAI_COMPAT_API_KEY, c.UPSTREAM_TIMEOUT_MS, c.UPSTREAM_FIRST_BYTE_MS),
    // ChatGPT models (api.openai.com) and Gemini (Google's OpenAI-compatible endpoint), each on its own key.
    chatgpt: new OpenAICompatChat(c.OPENAI_BASE_URL, c.OPENAI_API_KEY, c.UPSTREAM_TIMEOUT_MS, c.UPSTREAM_FIRST_BYTE_MS, "chatgpt"),
    gemini: new OpenAICompatChat(c.GEMINI_BASE_URL, c.GEMINI_API_KEY, c.UPSTREAM_TIMEOUT_MS, c.UPSTREAM_FIRST_BYTE_MS, "gemini"),
    anthropic: new AnthropicChat(c.ANTHROPIC_API_KEY, c.MAX_REQUEST_SECONDS * 1000),
  };
  // NVIDIA image models use NVIDIA_API_KEY, or the chat key when the chat host is NVIDIA's.
  const nvKey = c.NVIDIA_API_KEY || (c.OPENAI_COMPAT_BASE_URL.includes("api.nvidia.com") ? c.OPENAI_COMPAT_API_KEY : "");
  const media: Record<string, import("./types").MediaAdapter> = { kie: new KieMedia(c.KIE_API_KEY), nvidia: new NvidiaMedia(nvKey), magichour: new MagicHourMedia(c.MAGIC_HOUR_API_KEY) };
  const sealed: Record<string, import("./types").SealedAdapter> = {};
  if (c.MOCK_PROVIDERS) {
    chat.mock = new MockChat();
    media.mockmedia = new MockMedia();
    sealed.sealed = new MockTee(MOCK_TEE_VENDOR_KEY, MOCK_TEE_MEASUREMENT);
  }
  return new ProviderRouter(chat, media, sealed);
}
