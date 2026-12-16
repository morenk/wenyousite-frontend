"use client";

import { useCallback, useLayoutEffect, useRef } from "react";
import { getAuthSnapshot, subscribeAuthStore } from "./auth-store";

/** 等待确认或异步回执时，绑定发起人、目标和当前挂载周期。 */
export function useRelationshipActionScope(targetKey: string) {
  const generation = useRef<{ targetKey: string } | undefined>(undefined);
  useLayoutEffect(() => {
    generation.current = { targetKey };
    return () => { generation.current = undefined; };
  }, [targetKey]);
  return useCallback(() => {
    const opened = generation.current;
    const viewer = getAuthSnapshot().user?.id;
    let valid = !!viewer && opened?.targetKey === targetKey;
    const dispose = subscribeAuthStore(() => {
      if (getAuthSnapshot().user?.id !== viewer) valid = false;
    });
    return {
      isCurrent: () => valid && generation.current === opened && getAuthSnapshot().user?.id === viewer,
      dispose,
    };
  }, [targetKey]);
}
