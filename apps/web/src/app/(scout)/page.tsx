import type { Metadata, Viewport } from "next";
import { SmoothScroll } from "@/components/site/motion";
import { V2 } from "@/components/v2/v2";
import "@/components/v2/v2.css";

export const metadata: Metadata = {
  title: { absolute: "Hollow: ask any model, stay nameless" },
  description: "A private gateway to AI models. Your IP, key and wallet are stripped from every call, and chats aren't stored. In public beta, free on a daily trial.",
};

export const viewport: Viewport = { themeColor: "#050607", colorScheme: "dark" };

export default function Home() {
  return <SmoothScroll><V2 fontClass="" /></SmoothScroll>;
}
