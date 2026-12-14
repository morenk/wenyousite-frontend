"use client";

import { useCallback, useEffect, useState } from "react";

interface CursorState {
  scope: string;
  cursors: Array<string | undefined>;
}

const retained = new Map<string, CursorState>();

export function clearAdminListPagination() { retained.clear(); }

export function useCursorPagination(scope: string, retentionKey?: string) {
  const [state, setState] = useState<CursorState>(() =>
    (retentionKey ? retained.get(retentionKey) : undefined) ?? { scope, cursors: [undefined] });
  useEffect(() => {
    if (retentionKey) retained.set(retentionKey, state.scope === scope ? state : { scope, cursors: [undefined] });
  }, [retentionKey, scope, state]);
  if (state.scope !== scope) setState({ scope, cursors: [undefined] });
  const active = state.scope === scope ? state : { scope, cursors: [undefined] };
  const cursor = active.cursors.at(-1);

  const next = useCallback((nextCursor: string) => {
    setState((current) => {
      // 事件必须来自仍在显示的页，重复响应的游标不能再次入栈。
      if (current.scope !== scope || current.cursors.at(-1) !== cursor ||
        !nextCursor || current.cursors.includes(nextCursor)) return current;
      return { scope, cursors: [...current.cursors, nextCursor] };
    });
  }, [scope, cursor]);

  const previous = useCallback(() => {
    setState((current) => {
      if (current.scope !== scope || current.cursors.at(-1) !== cursor || current.cursors.length < 2) return current;
      return { scope, cursors: current.cursors.slice(0, -1) };
    });
  }, [scope, cursor]);

  return {
    cursor,
    page: active.cursors.length,
    hasPrevious: active.cursors.length > 1,
    next,
    previous,
  };
}
