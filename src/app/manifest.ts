import type { MetadataRoute } from "next";

// Permite "Agregar a la pantalla principal" en tablet/celular y que se abra como una app, sin navegador.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CarInventory",
    short_name: "CarInventory",
    description: "Inventario, ventas y finanzas para desarmaduría de vehículos",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      // el ?v= obliga a la tablet a pedir el icono nuevo cuando se cambia
      { src: "/icon-192.png?v=2", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png?v=2", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png?v=2", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
