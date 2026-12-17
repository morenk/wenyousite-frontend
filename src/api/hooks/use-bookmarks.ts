/** 我的收藏列表 API hook（GET /bookmarks，cursor 分页，含 bookmarkId） */

import { useInfiniteQuery } from "@tanstack/react-query";
import { emptyCursorPage, getNextCursor } from "@/api/cursor-page";
import { apiClient } from "@/api/client";
import { activeQuerySignal } from "@/api/hooks/active-query-signal";
import { queryKeys } from "@/api/query-keys";
import type { components, operations } from "@/api/types";

export type BookmarkedThread =
  components["schemas"]["OwnBookmarkThreadResponseDto"];
export type BookmarksResponse =
  operations["bookmarksFindAll"]["responses"][200]["content"]["application/json"];

export function useBookmarks(folderId?: string) {
  return useInfiniteQuery({
    queryKey: queryKeys.bookmarks.list(folderId),
    queryFn: async ({ pageParam, signal }: { pageParam: string | undefined; signal: AbortSignal }) => {
      const queryParams: Record<string, string> = { limit: "10" };
      if (pageParam) queryParams.cursor = pageParam;
      if (folderId) queryParams.folderId = folderId;

      const { data, error } = await apiClient.GET("/api/v1/bookmarks", {
        signal: await activeQuerySignal(signal),
        params: { query: queryParams },
      });
      if (error) throw error;

      if (!data?.data) {
        return emptyCursorPage<BookmarksResponse["data"][number]>() satisfies BookmarksResponse;
      }
      return data;
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: getNextCursor,
    staleTime: 10 * 1000,
  });
}
