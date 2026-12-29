"use client";

import { createContext, useContext } from "react";
import { useApiMeta } from "@/api/hooks/use-api-meta";
import { useAuth } from "@/lib/auth";

export function supportsPersonalReading(version?: string) {
  const match = /^5\.(\d+)\.\d+(?:-[\w.-]+)?$/.exec(version ?? "");
  return !!match && Number(match[1]) >= 47;
}

export const ReadingViewer = createContext<string | undefined>(undefined);

// 旧服务拒绝未知参数，未确认契约时只走旧路径。
export function useReadingAccess() {
  const { user, isInitialized } = useAuth();
  const viewer = isInitialized ? user?.id : undefined;
  const meta = useApiMeta(!!viewer);
  return { viewer, enabled: !!viewer && !meta.isError && supportsPersonalReading(meta.data?.contractVersion) };
}

export function useReadingViewer() {
  return useContext(ReadingViewer);
}
