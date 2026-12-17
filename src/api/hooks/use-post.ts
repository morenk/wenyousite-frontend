/** 单帖详情查询：为通知精确跳转提供主题、子贴和父楼上下文 */

import { useAuth } from "@/lib/auth";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/api/client";
import { activeQuerySignal } from "@/api/hooks/active-query-signal";
import { queryKeys } from "@/api/query-keys";
import type { components } from "@/api/types";
import { useViewerScope } from "@/api/use-viewer-scope";
import { shouldRetryContentQuery } from "@/api/errors";

type GeneratedPostDetail = components["schemas"]["PostDetailResponseDto"];
export type PostDetail = Omit<GeneratedPostDetail, "diceRolls"> & {
  diceRolls?: components["schemas"]["DiceRollResponseDto"][];
};

/** 查询一个未删除且当前用户可访问的帖子 */
export function usePost(id?: string) {
  const viewerScope = useViewerScope();
  const { isInitialized } = useAuth();
  return useQuery({
    queryKey: queryKeys.posts.detailForViewer(id, viewerScope),
    queryFn: async ({ signal }) => {
      if (!id) throw new Error("缺少帖子 ID");
      const { data, error } = await apiClient.GET("/api/v1/posts/{id}", {
        signal: await activeQuerySignal(signal),
        params: { path: { id } },
      });
      if (error) throw error;
      if (!data) throw new Error("帖子详情响应为空");
      return data.data;
    },
    enabled: isInitialized && !!id,
    // 在同一楼中楼切换目标时观察者没有重挂，也要重新校验刚缓存的目标。
    staleTime: 0,
    refetchOnMount: "always",
    retry: shouldRetryContentQuery,
  });
}
