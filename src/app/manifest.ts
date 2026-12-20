import type { MetadataRoute } from "next";

/** PWA instalable en la tableta de caseta (D-048). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SCA · Control de Accesos",
    short_name: "SCA Caseta",
    description: "SCA by IN-HSE Solutions · Registro de accesos en caseta, con operación sin conexión.",
    lang: "es-MX",
    start_url: "/caseta",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#16204A",
    theme_color: "#1F2E6E",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
