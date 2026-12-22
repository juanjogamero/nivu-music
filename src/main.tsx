import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";
import "./design/corporate.css";
import "./design/wave.css";
import "./design/spotify.css";
import "./design/admin.css";
// Applies the Interface font setting to <html> in both windows.
import "./lib/interface-font";

// Solo en la web publicada: ni en desarrollo ni dentro de la app de escritorio.
if (
  import.meta.env.PROD &&
  !("__TAURI__" in window) &&
  "serviceWorker" in navigator
) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch((error: unknown) => {
      console.error("Service worker registration failed:", error);
    });
  });
}

// Suppress the WebView2 / Chromium native right-click menu (Back,
// Refresh, Save as, Inspect, …). Our Radix ContextMenu triggers run
// their own `preventDefault` first to open custom menus, so this
// global handler only fires for clicks on areas without a custom menu.
// DevTools stay reachable via F12 / Ctrl+Shift+I.
window.addEventListener("contextmenu", (e) => e.preventDefault());

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// Comportamiento de app en el móvil: sin zoom por pellizco ni por doble toque
// (iOS ignora `user-scalable=no`, por eso también se bloquea el gesto).
for (const ev of ["gesturestart", "gesturechange", "gestureend"]) {
  document.addEventListener(ev, (e) => e.preventDefault());
}
document.addEventListener(
  "touchmove",
  (e) => {
    if (e.touches.length > 1) e.preventDefault();
  },
  { passive: false },
);
