"use client";

import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";
import { observeInstallPrompt } from "@/lib/pwa-install";

/** 仅缓存无用户内容的离线说明；网络状态不驱动业务写入或自动重放。 */
export function PwaStatus() {
  useEffect(observeInstallPrompt, []);
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    if ("serviceWorker" in navigator && window.isSecureContext) {
      void navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {
        // 不支持或禁止安装时继续提供普通网页，安装入口保留浏览器说明。
      });
    }
    const viewport = window.visualViewport;
    const resize = () => {
      const height = viewport?.height ?? window.innerHeight;
      const keyboard = !!document.activeElement?.matches("input, textarea, [contenteditable=true]") && window.innerHeight - height > 120;
      document.documentElement.style.setProperty("--app-viewport-height", `${height}px`);
      document.documentElement.style.setProperty("--app-viewport-offset-top", `${viewport?.offsetTop ?? 0}px`);
      document.documentElement.dataset.keyboard = String(keyboard);
    };
    resize();
    viewport?.addEventListener("resize", resize);
    viewport?.addEventListener("scroll", resize);
    window.addEventListener("resize", resize);
    document.addEventListener("focusin", resize);
    document.addEventListener("focusout", resize);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      viewport?.removeEventListener("resize", resize);
      viewport?.removeEventListener("scroll", resize);
      window.removeEventListener("resize", resize);
      document.removeEventListener("focusin", resize);
      document.removeEventListener("focusout", resize);
      document.documentElement.style.removeProperty("--app-viewport-height");
      document.documentElement.style.removeProperty("--app-viewport-offset-top");
      delete document.documentElement.dataset.keyboard;
    };
  }, []);
  return offline ? <div role="status" className="flex items-center justify-center gap-2 bg-warning-soft px-3 py-2 text-sm text-warning"><WifiOff className="size-4 shrink-0" aria-hidden />网络已断开，请联网后重试</div> : null;
}
