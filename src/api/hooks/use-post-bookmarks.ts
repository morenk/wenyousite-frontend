import { type InfiniteData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/api/client";
import { API_ERROR_CODE, hasApiErrorCode } from "@/api/errors";
import { activeQuerySignal } from "@/api/hooks/active-query-signal";
import { queryKeys } from "@/api/query-keys";
import type { components } from "@/api/types";
import { getAuthSnapshot } from "@/lib/auth-store";
import { isListAccessError } from "@/lib/list-query-state";

type Page = components["schemas"]["PostBookmarksFindAll200Response"];
type Status = components["schemas"]["PostBookmarkStateResponseDto"];

function assertViewer(viewer: string) {
  if (getAuthSnapshot().user?.id !== viewer) throw new Error("账号已切换");
}

export function usePostBookmarks(viewer: string) {
  const client = useQueryClient();
  return useInfiniteQuery({
    queryKey: queryKeys.postBookmarks.list(viewer),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ signal, pageParam, queryKey }) => {
      const active = await activeQuerySignal(signal);
      assertViewer(viewer);
      const { data, error } = await apiClient.GET("/api/v1/post-bookmarks", {
        signal: active, params: { query: { limit: 20, ...(pageParam ? { cursor: pageParam } : {}) } },
      });
      assertViewer(viewer);
      if (error) {
        if (!signal.aborted && (isListAccessError(error) || hasApiErrorCode(error, API_ERROR_CODE.INVALID_CURSOR))) {
          client.setQueryData(queryKey, { pages: [], pageParams: [] });
        }
        throw error;
      }
      if (!data) throw new Error("收藏列表响应为空");
      return data;
    },
    getNextPageParam: page => page.meta.hasMore ? page.meta.cursor ?? undefined : undefined,
    retry: false,
    gcTime: 0,
    refetchOnMount: "always",
  });
}

async function readStatus(viewer: string, postId: string, signal?: AbortSignal) {
  assertViewer(viewer);
  const { data, error } = await apiClient.GET("/api/v1/post-bookmarks/{postId}", { signal, params: { path: { postId } } });
  assertViewer(viewer);
  if (error) throw error;
  if (data?.data.postId !== postId) throw new Error("收藏状态不可用");
  return data.data;
}

export function usePostBookmarkStatus(viewer: string, postId: string) {
  return useQuery({
    queryKey: queryKeys.postBookmarks.status(viewer, postId),
    queryFn: async ({ signal }) => readStatus(viewer, postId, await activeQuerySignal(signal)),
    retry: false, gcTime: 0, refetchOnMount: "always",
  });
}

export function usePostBookmarkAction(viewer: string) {
  const client = useQueryClient();
  const list = queryKeys.postBookmarks.list(viewer);
  const forget = (postId: string) => {
    client.setQueryData<InfiniteData<Page>>(list, cached => cached && ({
      ...cached, pages: cached.pages.map(page => ({ ...page, data: page.data.filter(item => item.postId !== postId) })),
    }));
  };
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async ({ postId, action }: { postId: string; action: "save" | "remove" | "verify" }): Promise<Status> => {
      if (!navigator.onLine) throw new Error("请联网后重试");
      if (action === "verify") return readStatus(viewer, postId);
      assertViewer(viewer);
      const options = { params: { path: { postId } } };
      const { data, error } = action === "save" ? await apiClient.PUT("/api/v1/post-bookmarks/{postId}", options) : await apiClient.DELETE("/api/v1/post-bookmarks/{postId}", options);
      assertViewer(viewer);
      if (error) throw error;
      if (data?.data.postId !== postId) throw new Error("收藏操作失败");
      return data.data;
    },
    onSuccess: async (state, { action, postId }) => {
      if (getAuthSnapshot().user?.id !== viewer) return;
      const key = queryKeys.postBookmarks.status(viewer, postId);
      await client.cancelQueries({ queryKey: key });
      if (getAuthSnapshot().user?.id !== viewer) return;
      client.setQueryData(key, state);
      if (action === "verify" && state.isBookmarked) return;
      if (!state.isBookmarked) forget(postId);
      await client.invalidateQueries({ queryKey: list });
    },
    onError: (error, { postId }) => {
      if (getAuthSnapshot().user?.id !== viewer || !isListAccessError(error)) return;
      forget(postId);
      void client.invalidateQueries({ queryKey: queryKeys.postBookmarks.status(viewer, postId) });
      void client.invalidateQueries({ queryKey: list });
    },
  });
}
