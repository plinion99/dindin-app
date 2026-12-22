import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Din Din",
    short_name: "Din Din",
    description: "Painel financeiro pessoal",
    start_url: "/",
    display: "standalone",
    background_color: "#0c0d0b",
    theme_color: "#0c0d0b",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
