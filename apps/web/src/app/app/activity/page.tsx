"use client";
// Activity moved to Logs; keep old links (and ?call=) working.
import { useRouter } from "next/navigation";
import { useEffect } from "react";

export default function Activity() {
  const router = useRouter();
  useEffect(() => { router.replace(`/app/logs${window.location.search}`); }, [router]);
  return null;
}
