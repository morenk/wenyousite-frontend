"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";

import { getInstallPrompt, getServerInstallPrompt, setInstallPrompt, subscribeInstallPrompt } from "@/lib/pwa-install";

export function PwaInstall() {
  const prompt = useSyncExternalStore(subscribeInstallPrompt, getInstallPrompt, getServerInstallPrompt);
  const [installed, setInstalled] = useState(false);
  const [help, setHelp] = useState(false);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    const mode = window.matchMedia("(display-mode: standalone)");
    const update = () => setInstalled(mode.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
    const done = () => { setInstalled(true); setInstallPrompt(null); };
    update();
    mode.addEventListener("change", update);
    window.addEventListener("appinstalled", done);
    return () => { mode.removeEventListener("change", update); window.removeEventListener("appinstalled", done); };
  }, []);
  if (installed) return null;
  return <div>
    <Button variant="ghost" className="min-h-11 w-full justify-start" disabled={pending} onClick={async () => {
      if (!prompt) { setHelp((value) => !value); return; }
      setPending(true);
      try { await prompt.prompt(); await prompt.userChoice; }
      catch { setHelp(true); }
      finally { setInstallPrompt(null); setPending(false); }
    }}><Download className="size-4" />添加到主屏幕</Button>
    {help ? <p className="px-3 pb-3 text-sm text-muted-foreground" role="status">在浏览器菜单中选择“安装应用”或“添加到主屏幕”。iPhone 请在 Safari 的分享菜单中添加。</p> : null}
  </div>;
}
