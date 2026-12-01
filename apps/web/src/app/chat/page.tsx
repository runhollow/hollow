import type { Metadata } from "next";
import { ChatApp } from "@/components/chat/chat-app";

export const metadata: Metadata = {
  title: "Chat",
  description: "Chat with AI models without a wallet. Free prompts every day; connect a wallet for every model. History stays in your browser.",
};

export default function ChatPage() {
  return <ChatApp />;
}
