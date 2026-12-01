import type { Metadata, Viewport } from "next";
import "../(scout)/scout.css";
import "./admin.css";

export const metadata: Metadata = { title: { absolute: "Admin · Hollow" }, robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: "#f3f3f3", colorScheme: "light" };

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return children;
}
