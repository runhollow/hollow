import { AppShell } from "@/components/app/shell";

export const metadata = { title: { default: "App", template: "%s · Hollow app" } };

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
