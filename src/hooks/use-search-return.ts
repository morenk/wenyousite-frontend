"use client";

import { useEffect, type MouseEvent } from "react";

type Position = { key: string; top: number; momentId?: string; offset?: number };
let saved: Position | undefined;

function historyKey(keyword: string, tab: string, viewer?: string) {
  const entry = window.history.state?.__wenyouHistory;
  return JSON.stringify([entry?.session, entry?.index, viewer, tab, keyword]);
}

/** 只还原从该条历史记录打开详情前的位置；不写入路由状态或长期存储。 */
export function useSearchReturn(keyword: string, tab: string, viewer: string | undefined, ready: boolean) {
  useEffect(() => {
    const position = saved;
    if (!ready || !position || position.key !== historyKey(keyword, tab, viewer)) return;
    let frame: number;
    let attempts = 0;
    let stable = 0;
    const controller = new AbortController();
    const stop = () => {
      controller.abort();
      cancelAnimationFrame(frame);
      if (saved === position) saved = undefined;
    };
    const restore = () => {
      if (position !== saved) return;
      // 瀑布流虚拟行的估算高度可能变化。先回到原位置，再用卡片校准。
      const anchor = position.momentId && Array.from(document.querySelectorAll<HTMLElement>("[data-moment-id]"))
        .find((item) => item.dataset.momentId === position.momentId);
      const delta = anchor && position.offset !== undefined
        ? anchor.getBoundingClientRect().top - position.offset
        : position.top - window.scrollY;
      if (Math.abs(delta) > 1) {
        window.scrollBy({ top: delta, behavior: "instant" });
        stable = 0;
      } else if (!position.momentId || anchor) stable++;
      if (++attempts >= 60 || stable >= (position.momentId ? 4 : 1)) stop();
      else frame = requestAnimationFrame(restore);
    };
    frame = requestAnimationFrame(restore);
    for (const event of ["wheel", "touchstart", "pointerdown", "keydown"]) {
      window.addEventListener(event, stop, { passive: true, signal: controller.signal });
    }
    return () => {
      controller.abort();
      cancelAnimationFrame(frame);
    };
  }, [keyword, tab, viewer, ready]);

  return (event: MouseEvent) => {
    if (event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const link = event.target instanceof Element && event.target.closest("a[href]");
    if (!link) return;
    const moment = link.closest<HTMLElement>("[data-moment-id]");
    saved = {
      key: historyKey(keyword, tab, viewer),
      top: window.scrollY,
      momentId: moment?.dataset.momentId,
      offset: moment?.getBoundingClientRect().top,
    };
  };
}
