import type { Metadata, Viewport } from "next";
import { Scout } from "@/components/scout/scout";
import "./scout.css";

export const metadata: Metadata = {
  title: { absolute: "Hollow: ask any model, stay nameless" },
  description: "A private gateway to AI models. Your IP, key and wallet are stripped from every call, and chats aren't stored. In public beta, free on a daily trial.",
};

export const viewport: Viewport = { themeColor: "#000000", colorScheme: "dark" };

export default function Home() {
  return <Scout fontClass="" />;
}
