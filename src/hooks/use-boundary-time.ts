import { useEffect, useState } from "react";

/** 只在下一个已知生效或过期时刻更新界面，不请求接口或延长站务会话。 */
export function useBoundaryTime(timestamps: Array<string | null | undefined>) {
  const [now, setNow] = useState(() => Date.now());
  const next = timestamps.reduce((earliest, value) => {
    const at = value ? Date.parse(value) : NaN;
    return at > now && at < earliest ? at : earliest;
  }, Infinity);
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const refresh = () => setNow(Date.now());
    const timer = window.setTimeout(refresh, Math.min(Math.max(next - Date.now(), 0) + 1, 2_147_483_647));
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [next, now]);
  return now;
}
