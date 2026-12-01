"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Wordmark } from "@/components/brand";
import { SignInFlow } from "@/components/wallet";
import { HollowField } from "@/components/site/hollow-field";

const lift = { current: 0.15 };

function Inner() {
  const router = useRouter();
  const next = useSearchParams().get("next");
  const dest = next && next.startsWith("/") && !next.startsWith("//") ? next : "/app";
  return (
    <div data-theme="scout" className="min-h-screen grid lg:grid-cols-2">
      <div className="relative hidden lg:block"><HollowField lift={lift} className="absolute inset-0" /></div>
      <main id="main" className="grid content-center gap-10 p-[var(--gutter)] lg:p-16">
        <Link href="/" aria-label="Hollow home"><Wordmark /></Link>
        <h1 className="display display-2"><span className="line">Sign in</span><span className="line">with a wallet</span></h1>
        <div style={{ maxWidth: 460 }}><SignInFlow onDone={() => router.push(dest)} /></div>
        <p className="muted" style={{ fontSize: "var(--step-small)" }}>No wallet? <Link className="underline" href="/chat">Chat free without one</Link>.</p>
      </main>
    </div>
  );
}

export default function SignIn() {
  return <Suspense><Inner /></Suspense>;
}
