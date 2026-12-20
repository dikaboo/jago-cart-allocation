"use client";

import { useEffect } from "react";

/**
 * WhatsApp / iOS 26 Safari-style scroll auto-hide for the floating Liquid Glass
 * bottom navbar on iPhone (`html[data-platform="ios"]`).
 *
 * Uses a direct `data-nav-hidden` attribute on <html> with passive scroll + rAF
 * coalescing so scrolling triggers ZERO React re-renders (120Hz GPU smooth).
 */
export function useIosScrollHideNav(resetKey: string) {
  useEffect(() => {
    const root = document.documentElement;
    delete root.dataset.navHidden;

    if (root.dataset.platform !== "ios") return;

    let lastY = Math.max(0, window.scrollY);
    let ticking = false;

    const update = () => {
      ticking = false;
      const y = Math.max(0, window.scrollY);
      const docHeight = document.documentElement.scrollHeight;
      const viewHeight = window.innerHeight;
      const maxScroll = Math.max(0, docHeight - viewHeight);

      // Keep navbar visible on short pages, near the top, or at the very bottom
      if (maxScroll < 140 || y <= 32 || y >= maxScroll - 24) {
        if (root.dataset.navHidden) delete root.dataset.navHidden;
        lastY = y;
        return;
      }

      const delta = y - lastY;

      // Downward scroll past deadzone -> smoothly tuck capsule away
      if (delta > 12 && y > 72) {
        if (root.dataset.navHidden !== "1") {
          root.dataset.navHidden = "1";
        }
        lastY = y;
      } else if (delta < -8) {
        // Gentle upward flick -> spring capsule back immediately
        if (root.dataset.navHidden) {
          delete root.dataset.navHidden;
        }
        lastY = y;
      }
    };

    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(update);
      }
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      delete root.dataset.navHidden;
    };
  }, [resetKey]);
}
