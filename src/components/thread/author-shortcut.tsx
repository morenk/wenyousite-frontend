"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { toast } from "sonner";

export interface AuthorShortcut {
  label: string;
  select: () => void;
}

export function authorShortcut(
  id: string, selected: string | undefined, onSelect?: (id?: string) => void,
): AuthorShortcut | undefined {
  if (!id || !onSelect) return;
  return id === selected
    ? { label: "清除发言者筛选", select: () => onSelect() }
    : { label: "只看此账号", select: () => onSelect(id) };
}

/** 发言者投影不含玩家资格，只有作者目录能决定当前范围是否允许筛选。 */
export async function checkAuthor(
  id: string, load: () => Promise<{ data?: { id: string }[]; isError: boolean }>, live: () => boolean,
) {
  const result = await load();
  if (!live()) return false;
  if (result.isError) toast.error("作者加载失败，请重试");
  else if (!result.data?.some((item) => item.id === id)) toast.info("此账号当前不可筛选");
  else return true;
  return false;
}

/** 仅包裹头像，普通点击仍打开账号或该条历史 RP 身份。 */
export function AuthorAvatar({ shortcut, children }: { shortcut?: AuthorShortcut; children: ReactNode }) {
  const start = useRef<{ x: number; y: number; timer: number } | null>(null);
  const consumed = useRef(false);
  const cancel = () => {
    if (start.current) window.clearTimeout(start.current.timer);
    start.current = null;
  };
  useEffect(() => cancel, []);
  if (!shortcut) return children;
  return (
    <span className="inline-flex shrink-0 select-none [-webkit-touch-callout:none]" title={`长按${shortcut.label}`}
      onPointerDown={(event) => {
        cancel();
        consumed.current = false;
        if (event.button !== 0 || !event.isPrimary) return;
        start.current = {
          x: event.clientX, y: event.clientY,
          timer: window.setTimeout(() => {
            consumed.current = true;
            shortcut.select();
          }, 520),
        };
      }}
      onPointerMove={(event) => {
        const point = start.current;
        if (point && Math.hypot(event.clientX - point.x, event.clientY - point.y) > 10) cancel();
      }}
      onPointerLeave={cancel} onPointerCancel={cancel} onPointerUp={cancel}
      onContextMenu={(event) => { if (start.current || consumed.current) event.preventDefault(); }}
      onClickCapture={(event) => {
        if (!consumed.current || event.detail === 0) return;
        consumed.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {children}
    </span>
  );
}
