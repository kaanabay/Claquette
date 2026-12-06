import type { MetadataRoute } from "next";

// Lets phones add Claquette to the home screen as an app (and on iPhone, get notifications: Safari
// pushes only to web apps on the home screen). The icons are drawn from src/app/icon.svg.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Claquette",
    short_name: "Claquette",
    description: "Arkadaşlarınla ortak kitap ve film listeleri; kişisel listelerin ve günlüğün.",
    lang: "tr",
    dir: "ltr",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#faf8f3",
    theme_color: "#faf8f3",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
