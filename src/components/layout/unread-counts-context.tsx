"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";

interface UnreadCountsValue {
  notificationCount: number;
  directMessageCount: number;
  pendingRequestCount?: number;
  countsReady?: boolean;
}

const UnreadCountsContext = createContext<UnreadCountsValue>({
  notificationCount: 0,
  directMessageCount: 0,
});

export function UnreadCountsProvider({
  notificationCount,
  directMessageCount,
  pendingRequestCount = 0,
  countsReady = true,
  children,
}: UnreadCountsValue & { children: ReactNode }) {
  const value = useMemo(
    () => ({ notificationCount, directMessageCount, pendingRequestCount, countsReady }),
    [directMessageCount, notificationCount, pendingRequestCount, countsReady],
  );

  return (
    <UnreadCountsContext.Provider value={value}>
      {children}
    </UnreadCountsContext.Provider>
  );
}

export function useUnreadCounts() {
  return useContext(UnreadCountsContext);
}
