/** 分类搜索 hooks：各 Tab 独立请求，楼层正文使用游标分页。 */

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { apiClient } from "@/api/client";
import { activeQuerySignal } from "@/api/hooks/active-query-signal";
import { BROWSING_RETURN_GC_TIME } from "@/api/query-policy";
import { queryKeys } from "@/api/query-keys";
import { isListAccessError } from "@/lib/list-query-state";
import type { components } from "@/api/types";

export type SearchUser = components["schemas"]["SearchUserResponseDto"];
export type SearchThread = components["schemas"]["SearchThreadResponseDto"];
export type SearchPost = components["schemas"]["SearchPostResponseDto"];
export type SearchMoment = components["schemas"]["MomentSearchResponseDto"];

interface SearchPostPage {
  data: SearchPost[];
  meta: components["schemas"]["ApiPaginationMeta"];
}

interface SearchThreadPage {
  data: SearchThread[];
  meta: components["schemas"]["ApiPaginationMeta"];
}

function usePostSearchPages(
  scope: "global" | "thread",
  queryKey: readonly unknown[],
  enabled: boolean,
  fetchPage: (cursor: string | undefined, signal: AbortSignal) => Promise<SearchPostPage>,
) {
  return useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam, signal }) => fetchPage(pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.meta.hasMore ? (lastPage.meta.cursor ?? undefined) : undefined,
    enabled,
    placeholderData: (previousData, previousQuery) =>
      scope === "global" &&
      previousQuery?.queryKey.at(-1) === queryKey.at(-1) &&
      !isListAccessError(previousQuery?.state.error)
        ? previousData
        : undefined,
    staleTime: 30 * 1000,
    gcTime: BROWSING_RETURN_GC_TIME,
  });
}

export const isPostSearchKeywordValid = (q: string) =>
  Array.from(q.trim()).length >= 2;

export function useSearchThreads(q: string, enabled: boolean, viewerId?: string) {
  const keyword = q.trim();
  return useInfiniteQuery({
    queryKey: queryKeys.search.threads(keyword, viewerId),
    queryFn: async ({ pageParam, signal }) => {
      const { data, error } = await apiClient.GET("/api/v1/search/threads", {
        signal: await activeQuerySignal(signal),
        params: {
          query: {
            q: keyword,
            limit: 20,
            ...(pageParam ? { cursor: pageParam } : {}),
          },
        },
      });
      if (error) throw error;
      return {
        data: data?.data ?? [],
        meta: data?.meta ?? { cursor: null, hasMore: false },
      } satisfies SearchThreadPage;
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.meta.hasMore ? (lastPage.meta.cursor ?? undefined) : undefined,
    enabled: enabled && keyword.length > 0,
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey.at(-1) === (viewerId ?? "anonymous") ? previousData : undefined,
    staleTime: 30 * 1000,
    gcTime: BROWSING_RETURN_GC_TIME,
  });
}

export function useSearchUsers(q: string, enabled: boolean, viewerId?: string) {
  const keyword = q.trim();
  return useQuery({
    queryKey: queryKeys.search.users(keyword, viewerId),
    queryFn: async ({ signal }) => {
      const { data, error } = await apiClient.GET("/api/v1/search/users", {
        signal: await activeQuerySignal(signal),
        params: { query: { q: keyword } },
      });
      if (error) throw error;
      return data?.data ?? [];
    },
    enabled: enabled && keyword.length > 0,
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey.at(-1) === (viewerId ?? "anonymous") ? previousData : undefined,
    staleTime: 30 * 1000,
    gcTime: BROWSING_RETURN_GC_TIME,
  });
}

export function useSearchPosts(q: string, enabled: boolean, viewerId?: string) {
  const keyword = q.trim();
  return usePostSearchPages(
    "global",
    queryKeys.search.posts(keyword, viewerId),
    enabled && isPostSearchKeywordValid(keyword),
    async (pageParam, signal) => {
      const query = pageParam
        ? { q: keyword, limit: 20, includeBody: true, cursor: pageParam }
        : { q: keyword, limit: 20, includeBody: true };
      const { data, error } = await apiClient.GET("/api/v1/search/posts", {
        signal: await activeQuerySignal(signal),
        params: { query },
      });
      if (error) throw error;
      return {
        data: data?.data ?? [],
        meta: data?.meta ?? { cursor: null, hasMore: false },
      } satisfies SearchPostPage;
    },
  );
}

export function useSearchMoments(
  q: string,
  enabled: boolean,
  viewerId?: string,
) {
  const keyword = q.trim();
  return useInfiniteQuery({
    queryKey: queryKeys.search.moments(keyword, viewerId ?? "anonymous"),
    queryFn: async ({ pageParam, signal }) => {
      const { data, error } = await apiClient.GET("/api/v1/search/moments", {
        signal: await activeQuerySignal(signal),
        params: {
          query: {
            q: keyword,
            limit: 20,
            ...(pageParam ? { cursor: pageParam } : {}),
          },
        },
      });
      if (error) throw error;
      return {
        data: data?.data ?? [],
        meta: data?.meta ?? { cursor: null, hasMore: false },
      };
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.meta.hasMore ? page.meta.cursor ?? undefined : undefined,
    enabled: enabled && isPostSearchKeywordValid(keyword),
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey.at(-1) === (viewerId ?? "anonymous") ? previousData : undefined,
    staleTime: 30_000,
    gcTime: BROWSING_RETURN_GC_TIME,
  });
}

export function useThreadSearchPosts(
  threadId: string,
  q: string,
  enabled: boolean,
  viewerId?: string,
) {
  const keyword = q.trim();
  return usePostSearchPages(
    "thread",
    queryKeys.search.threadPosts(threadId, keyword, viewerId),
    enabled && !!threadId && isPostSearchKeywordValid(keyword),
    async (pageParam, signal) => {
      const query = pageParam
        ? { q: keyword, limit: 20, includeBody: true, cursor: pageParam }
        : { q: keyword, limit: 20, includeBody: true };
      const { data, error } = await apiClient.GET(
        "/api/v1/threads/{threadId}/search/posts",
        {
          signal: await activeQuerySignal(signal),
          params: { path: { threadId }, query },
        },
      );
      if (error) throw error;
      return {
        data: data?.data ?? [],
        meta: data?.meta ?? { cursor: null, hasMore: false },
      } satisfies SearchPostPage;
    },
  );
}
