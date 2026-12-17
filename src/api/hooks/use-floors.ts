/** 楼层列表 API hook（cursor 分页） */

import { floorWindowQueryOptions } from "./use-discussion-window";
import { useViewerScope } from "@/api/use-viewer-scope";
import { useCallback } from "react";
import { useInfiniteQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { apiClient } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import {
  DEFAULT_FLOOR_FILTERS,
  DEFAULT_FLOOR_ORDER,
  type FloorFilters,
  type FloorOrder,
} from "@/api/floor-query";
import type { components, operations } from "@/api/types";

export type PostAuthor = components["schemas"]["PostAuthorResponseDto"];
export type ReplyToTarget = components["schemas"]["ReplyTargetResponseDto"];
type DiceRoll = components["schemas"]["DiceRollResponseDto"];
type CompatiblePost<T> = Omit<T, "diceRolls"> & {
  diceRolls?: DiceRoll[];
};
export type ReplyData = CompatiblePost<components["schemas"]["ReplyResponseDto"]>;
export type PostData = CompatiblePost<components["schemas"]["FloorResponseDto"]>;
export type FloorDisplayData = CompatiblePost<components["schemas"]["PostResponseDto"]> & {
  _count: components["schemas"]["PostCountResponseDto"];
  replies?: ReplyData[];
};
export type ReplyDisplayData = CompatiblePost<components["schemas"]["PostResponseDto"]> & {
  replyToPost?: ReplyData["replyToPost"];
};
export type FloorListResponse = operations["postsFindFloors"]["responses"][200]["content"]["application/json"];

export const FLOORS_STALE_TIME = 30 * 1000;

export function floorsQueryOptions(
  subthreadId: string,
  filters: FloorFilters = DEFAULT_FLOOR_FILTERS,
) {
  return {
    queryKey: queryKeys.floors.list(subthreadId, filters),
    queryFn: async ({ pageParam }: { pageParam: string | undefined }) => {
      const queryParams = {
        limit: 20,
        order: filters.order,
        ...(filters.authorId ? { authorId: filters.authorId } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      };

      const { data, error } = await apiClient.GET(
        "/api/v1/subthreads/{subthreadId}/posts",
        {
          params: { path: { subthreadId }, query: queryParams },
        },
      );
      if (error) throw error;

      if (!data?.data) {
        return {
          code: 0,
          message: "ok",
          data: [],
          meta: { cursor: null, hasMore: false },
        } satisfies FloorListResponse;
      }
      return data;
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage: FloorListResponse) => {
      if (!lastPage?.meta?.hasMore) return undefined;
      return lastPage.meta.cursor ?? undefined;
    },
    staleTime: FLOORS_STALE_TIME,
  };
}

export function useFloors(
  subthreadId: string | undefined,
  filters: FloorFilters = DEFAULT_FLOOR_FILTERS,
) {
  return useInfiniteQuery({
    ...floorsQueryOptions(subthreadId ?? "", filters),
    enabled: !!subthreadId,
  });
}

/** 预取子贴首屏楼层；调用方只表达阅读意图，不直接编排 QueryClient。 */
export function usePrefetchFloors(
  order: FloorOrder = DEFAULT_FLOOR_ORDER,
) {
  const queryClient = useQueryClient();
  const viewerScope = useViewerScope();
  return useCallback((subthreadId: string) => {
    if (!subthreadId) return;
    const options = floorWindowQueryOptions(subthreadId, { order }, viewerScope);
    const cached = queryClient.getQueryState<InfiniteData<unknown>>(options.queryKey);
    // InfiniteQuery 对过期缓存会从旧游标开始逐页重取。预取只处理首屏，
    // 不替换用户已经翻页、裁剪或按编号跳转后的阅读窗口。
    if (cached && cached.fetchStatus !== "idle") return;
    if (cached?.data && (cached.data.pages.length > 1 || cached.data.pageParams[0] != null)) return;
    void queryClient.prefetchInfiniteQuery(options);
  }, [order, queryClient, viewerScope]);
}
