"use client";

import { useCallback, useEffect, useRef } from "react";
import { usePrefetchFloors } from "@/api/hooks/use-floors";

// 快速穿过列表不抢占正在阅读的请求，明确按下或聚焦时无需等待。
const HOVER_INTENT_MS = 80;

export function useThreadPrefetchIntent(subthreadId?: string) {
  const prefetchFloors = usePrefetchFloors();
  const hoverTimer = useRef<number | undefined>(undefined);
  const cancelHover = useCallback(() => {
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = undefined;
  }, []);
  useEffect(() => cancelHover, [cancelHover, prefetchFloors, subthreadId]);

  const prefetch = () => {
    cancelHover();
    // 主题详情会记录浏览量，只能在实际进入后读取。
    if (subthreadId) prefetchFloors(subthreadId);
  };

  return {
    onMouseEnter: () => {
      cancelHover();
      if (subthreadId) hoverTimer.current = window.setTimeout(prefetch, HOVER_INTENT_MS);
    },
    onMouseLeave: cancelHover,
    onFocus: prefetch,
    onPointerDown: prefetch,
  };
}
