/** 安装事件由应用壳接收；切换到“我的”或设置后仍可由用户主动使用。 */
export type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let prompt: InstallPrompt | null = null;
const listeners = new Set<() => void>();
export const getInstallPrompt = () => prompt;
export const getServerInstallPrompt = () => null;
export function subscribeInstallPrompt(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function setInstallPrompt(value: InstallPrompt | null) { prompt = value; listeners.forEach((listener) => listener()); }
export function observeInstallPrompt() {
  const before = (event: Event) => { event.preventDefault(); setInstallPrompt(event as InstallPrompt); };
  const installed = () => setInstallPrompt(null);
  window.addEventListener("beforeinstallprompt", before);
  window.addEventListener("appinstalled", installed);
  return () => { window.removeEventListener("beforeinstallprompt", before); window.removeEventListener("appinstalled", installed); };
}
