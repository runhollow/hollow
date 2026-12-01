import type { MetadataRoute } from "next";

// Makes the site installable as an app (Chrome/Edge "Install", Safari "Add to Dock", Android "Install app").
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Hollow",
    short_name: "Hollow",
    description: "Ask any model. Stay nameless.",
    start_url: "/chat",
    scope: "/",
    display: "standalone",
    background_color: "#000000",
    theme_color: "#000000",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
