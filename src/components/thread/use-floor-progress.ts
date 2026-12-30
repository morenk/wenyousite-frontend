import { useCallback, useEffect, useRef, useState } from "react";

import type { DiscussionPosition } from "@/components/shared/discussion-virtual-list";
import { getDiscussionReadingTop } from "@/lib/discussion-target-reveal";

interface Progress {
  position?: DiscussionPosition;
  latest: number;
}
interface Scope {
  accountId?: string;
  threadId: string;
  subthreadId?: string;
  enabled: boolean;
  targeted: boolean;
  latest: number;
  paused?: boolean;
  revoked?: boolean;
}

function read(key: string): Progress | undefined {
  if (!key || typeof window === "undefined") return;
  try {
    const value = JSON.parse(window.localStorage.getItem(key) ?? "null");
    if (!Number.isSafeInteger(value?.latest) || value.latest < 0) return;
    const p = value.position;
    const position = typeof p?.id === "string" && p.id && p.id.length <= 128 &&
      Number.isSafeInteger(p.number) && p.number > 0 && p.number <= value.latest && Number.isFinite(p.offset)
      ? { id: p.id, number: p.number, offset: Math.min(0, p.offset) } : undefined;
    return { position, latest: value.latest };
  } catch { /* 禁用存储或损坏的记录不影响阅读。 */ }
}

function save(key: string, progress: Progress) {
  try { window.localStorage.setItem(key, JSON.stringify(progress)); } catch { /* 仅放弃本次写入。 */ }
}

function clearThreadProgress(prefix: string) {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const name = localStorage.key(i);
      if (name?.startsWith(prefix)) localStorage.removeItem(name);
    }
  } catch { /* 撤权时页面仍立即隐藏入口。 */ }
}

// 不把预取页、屏外缓冲行或置顶区当作自然阅读位置。
function sample(position: DiscussionPosition) {
  if (document.visibilityState === "hidden") return;
  const top = getDiscussionReadingTop();
  for (const row of document.querySelectorAll<HTMLElement>("#thread-floor-list-start [data-discussion-item][data-index]")) {
    if (row.dataset.discussionItem !== position.id || Number(row.dataset.discussionNumber) !== position.number) continue;
    const rect = row.getBoundingClientRect();
    if (rect.bottom <= top || rect.top >= window.innerHeight || rect.height <= 0 || row.closest("[inert]")) return;
    const offset = Math.min(0, Math.round(rect.top - top));
    if (Math.abs(offset - Math.min(0, position.offset)) > 2) return;
    return { id: position.id, number: position.number, offset };
  }
}

/** 本次访问的分界固定下来。位置可以回看，已见编号只向前推进。 */
export function useFloorProgress({ accountId, threadId, subthreadId, enabled, targeted, latest, paused, revoked }: Scope) {
  const prefix = accountId ? "wenyou:floor-progress:v1:" + JSON.stringify([accountId, threadId]) + ":" : "";
  const key = prefix && subthreadId && !revoked ? prefix + subthreadId : "";
  const [visit, setVisit] = useState(() => ({ key, previous: read(key) }));
  if (visit.key !== key) setVisit({ key, previous: read(key) });
  const previous = visit.key === key ? visit.previous : undefined;
  const manual = useRef(false);
  const timer = useRef<number | undefined>(undefined);

  // 短帖可能没有滚动事件。上界取未筛选窗口的固定最大楼号，与页大小、读到的位置无关。
  useEffect(() => {
    if (revoked && prefix) clearThreadProgress(prefix);
    if (!key || !enabled || !Number.isSafeInteger(latest) || latest < 0) return;
    const confirm = () => {
      if (document.visibilityState === "hidden") return;
      const saved = read(key);
      if (!saved || saved.latest < latest) save(key, { latest, position: saved?.position });
    };
    confirm();
    document.addEventListener("visibilitychange", confirm);
    return () => document.removeEventListener("visibilitychange", confirm);
  }, [enabled, key, latest, prefix, revoked]);

  const record = useCallback((position: DiscussionPosition) => {
    window.clearTimeout(timer.current);
    if (!key || !enabled || paused || !latest || (previous?.position && !manual.current && !targeted)) return;
    timer.current = window.setTimeout(() => {
      const current = sample(position);
      if (!current || current.number > latest) return;
      save(key, { position: current, latest: Math.max(latest, read(key)?.latest ?? 0) });
    }, 700);
  }, [enabled, key, previous, targeted, latest, paused]);

  useEffect(() => {
    const cancel = () => window.clearTimeout(timer.current);
    document.addEventListener("visibilitychange", cancel);
    return () => {
      cancel();
      document.removeEventListener("visibilitychange", cancel);
    };
  }, [record]);

  useEffect(() => {
    manual.current = false;
    if (!key || !enabled) return;
    const takeOver = () => { manual.current = true; };
    const options = { passive: true };
    window.addEventListener("wheel", takeOver, options);
    window.addEventListener("touchmove", takeOver, options);
    window.addEventListener("keydown", takeOver);
    window.addEventListener("pointerdown", takeOver, options);
    return () => {
      window.removeEventListener("wheel", takeOver);
      window.removeEventListener("touchmove", takeOver);
      window.removeEventListener("keydown", takeOver);
      window.removeEventListener("pointerdown", takeOver);
    };
  }, [enabled, key]);

  const forget = () => {
    const saved = read(key);
    if (saved && saved.position?.id === previous?.position?.id) save(key, { latest: saved.latest });
    setVisit((current) => current.key === key && current.previous
      ? { key, previous: { latest: current.previous.latest } } : current);
  };
  return { previous: enabled ? previous?.position : undefined, boundary: enabled ? previous?.latest : undefined, record, forget };
}

export function firstNewFloor(
  floors: readonly { id: string; floorNumber: number | null }[], latest: number | undefined, hasLower: boolean,
) {
  if (latest === undefined) return;
  let first: { id: string; number: number } | undefined;
  let crossed = !hasLower;
  for (const floor of floors) {
    const number = floor.floorNumber;
    if (!number) continue;
    if (number <= latest) crossed = true;
    else if (!first || number < first.number) first = { id: floor.id, number };
  }
  // 不能把尚未加载下界的中段窗口误标成新增起点。删除造成的编号间隙允许跨越。
  if (crossed || first?.number === latest + 1) return first?.id;
}
