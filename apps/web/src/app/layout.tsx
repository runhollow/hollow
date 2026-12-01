import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { Inter, Newsreader, Silkscreen, Space_Grotesk } from "next/font/google";
import { Providers } from "@/components/providers";
import "./globals.css";
import "./scout-theme.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-sc-body", display: "swap" });
// the serif display face for headlines across the site
const serif = Newsreader({ subsets: ["latin"], variable: "--font-sc-serif", display: "swap", style: ["normal", "italic"] });
// the pixel face for the landing's headline and numbers
// the homepage face, used across the app through the scout theme
const grotesk = Space_Grotesk({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--v2-font", display: "swap" });
const pixel = Silkscreen({ subsets: ["latin"], weight: ["400", "700"], variable: "--font-px", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: { default: "Hollow: private access to every model, paid in stablecoins", template: "%s · Hollow" },
  description: "One OpenAI- and Anthropic-compatible API for Claude, Llama, image, video and audio models. Identity stripped from every request. In public beta.",
  icons: { icon: [{ url: "/favicon.ico", sizes: "any" }, { url: "/icon.png", type: "image/png" }], apple: "/apple-icon.png" },
  openGraph: { title: "Hollow", description: "Ask any model. Stay nameless.", images: ["/og.png"] },
};

export const viewport: Viewport = { themeColor: "#fafaf7", colorScheme: "light" };

const MIGRATE = "try{for(const s of [localStorage,sessionStorage])for(let i=s.length-1;i>=0;i--){const k=s.key(i);const m=k&&/^(veil|static)\\./.exec(k);if(m){const n='hollow.'+k.slice(m[0].length);if(s.getItem(n)===null)s.setItem(n,s.getItem(k));s.removeItem(k)}}}catch(e){}";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${GeistSans.variable} ${GeistMono.variable} ${inter.variable} ${serif.variable} ${pixel.variable} ${grotesk.variable}`}>
      <body>
        {/* keys saved under the old names (veil.*, static.*) are copied to hollow.* once, before anything reads them */}
        <script dangerouslySetInnerHTML={{ __html: MIGRATE }} />
        <a href="#main" className="skip-link">Skip to content</a>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
