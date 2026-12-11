"use client";

import { useEffect } from "react";

// Registra el service worker que permite instalar la página como app en la tablet.
export function RegisterServiceWorker() {
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  return null;
}
