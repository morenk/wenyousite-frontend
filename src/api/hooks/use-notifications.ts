/** 通知列表 API hook（GET /notifications，cursor 分页，可选 type 过滤，按用户隔离缓存） */

import { useCallback, useEffect, useRef } from "react";
import { type InfiniteData, useInfiniteQuery, useIsMutating, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/api/client";
import { activeQuerySignal } from "@/api/hooks/active-query-signal";
import { API_ERROR_CODE, hasApiErrorCode } from "@/api/errors";
import { isListAccessError } from "@/lib/list-query-state";
import { queryKeys } from "@/api/query-keys";
import type { components, operations } from "@/api/types";

type GeneratedNotificationItem =
  components["schemas"]["NotificationResponseDto"];
type NotificationPost = NonNullable<GeneratedNotificationItem["post"]>;
type NotificationThread = NonNullable<GeneratedNotificationItem["thread"]>;
type NotificationMoment = NonNullable<GeneratedNotificationItem["moment"]>;
type NotificationMomentComment = NonNullable<GeneratedNotificationItem["momentComment"]>;
type NotificationTarget = GeneratedNotificationItem["target"];
type GeneratedNotificationFromUser = NonNullable<
  GeneratedNotificationItem["fromUser"]
>;
/** UI 不依赖接收者 ID 和服务端幂等键，组件只消费展示字段。 */
export type NotificationItem = Omit<
  GeneratedNotificationItem,
  "userId" | "eventKey" | "post" | "thread" | "momentId" | "momentCommentId" | "moment" | "momentComment" | "target" | "fromUser"
> & {
  momentId?: string | null;
  momentCommentId?: string | null;
  target: Omit<NotificationTarget, "momentId" | "momentCommentId"> & {
    momentId?: string | null;
    momentCommentId?: string | null;
  };
  post: (Omit<NotificationPost, "deletedAt"> & {
    deletedAt?: NotificationPost["deletedAt"];
  }) | null;
  thread: (Omit<NotificationThread, "deletedAt"> & {
    deletedAt?: NotificationThread["deletedAt"];
  }) | null;
  moment?: (Omit<NotificationMoment, "deletedAt"> & {
    deletedAt?: NotificationMoment["deletedAt"];
  }) | null;
  momentComment?: (Omit<NotificationMomentComment, "deletedAt"> & {
    deletedAt?: NotificationMomentComment["deletedAt"];
  }) | null;
  fromUser: (Omit<GeneratedNotificationFromUser, "deletedAt"> & {
    deletedAt?: GeneratedNotificationFromUser["deletedAt"];
  }) | null;
};
export type NotificationFromUser = NonNullable<NotificationItem["fromUser"]>;
export type NotificationsResponse =
  operations["notificationsFindAll"]["responses"][200]["content"]["application/json"];

interface UseNotificationsParams {
  type?: string;
  userId?: string;
  unreadCount?: number;
  unreadOnly?: boolean;
}

export function useNotifications({ type, userId, unreadCount, unreadOnly = false }: UseNotificationsParams = {}) {
  const client = useQueryClient();
  const previous = useRef({ type, userId, unreadCount, unreadOnly });
  const enabled = !!userId;
  const updating = useIsMutating({ mutationKey: queryKeys.notifications.actions(userId) }) > 0;
  const query = useInfiniteQuery({
    queryKey: queryKeys.notifications.list(type, userId, unreadOnly),
    queryFn: async ({ pageParam, queryKey, signal }) => {
      const queryParams: Record<string, string> = { limit: "20" };
      if (pageParam) queryParams.cursor = pageParam;
      if (type) queryParams.type = type;

      try {
        const { data, error } = await apiClient.GET("/api/v1/notifications", {
          signal: await activeQuerySignal(signal),
          params: { query: { ...queryParams, ...(unreadOnly ? { unreadOnly: true } : {}) } },
        });
        if (error) throw error;
        if (data?.data) return data;
        return {
          code: 0,
          message: "ok",
          data: [],
          meta: { cursor: null, hasMore: false },
        } satisfies NotificationsResponse;
      } catch (error) {
        // 旧页已无权读取或无法续读。即使随后断网，也不能用旧内容兜底。
        if ((isListAccessError(error) || hasApiErrorCode(error, API_ERROR_CODE.INVALID_CURSOR)) && !signal.aborted) {
          client.setQueryData<InfiniteData<NotificationsResponse>>(queryKey,
            current => current && { pages: [], pageParams: [] });
        }
        throw error;
      }
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => {
      if (!lastPage?.meta?.hasMore) return undefined;
      return lastPage.meta.cursor ?? undefined;
    },
    enabled,
    retry: false,
    staleTime: 10 * 1000,
  });

  const { data, refetch, isFetching, isError, isFetchNextPageError } = query;
  const refresh = useCallback(() => {
    if (!userId || isFetching || isFetchNextPageError ||
      client.isMutating({ mutationKey: queryKeys.notifications.actions(userId) })) return;
    void refetch({ cancelRefetch: false });
  }, [client, userId, isFetching, isFetchNextPageError, refetch]);

  useEffect(() => {
    if (!userId) return;
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [userId, refresh]);

  useEffect(() => {
    const last = previous.current;
    const increased = last.userId === userId && last.type === type && last.unreadOnly === unreadOnly && unreadCount !== undefined &&
      last.unreadCount !== undefined && unreadCount > last.unreadCount;
    // 未读和列表各自请求，先等正在读取的一页返回，再判断这页是否已经包含新通知。
    if (increased && isFetching) return;
    previous.current = { type, userId, unreadCount, unreadOnly };
    if (!userId || !increased) return;

    // 只让本人的列表过期，未读数仍由 AppChrome 订阅。用户已翻页时不遍历旧游标。
    void client.invalidateQueries({
      queryKey: queryKeys.notifications.all,
      predicate: entry => entry.queryKey[2] === userId && entry.queryKey[1] !== "unread",
      refetchType: "none",
    });
    if (!data || data.pages.length !== 1 || isError) return;
    if (data.pages[0].data.filter(item => !item.isRead).length >= unreadCount) return;

    // 离开顶部后保留阅读位置，回顶才更新。切换用户、筛选或收到更新时撤销旧等待。
    if (window.scrollY <= 0) return refresh();
    const atTop = () => {
      if (window.scrollY > 0) return;
      window.removeEventListener("scroll", atTop);
      refresh();
    };
    window.addEventListener("scroll", atTop, { passive: true });
    return () => window.removeEventListener("scroll", atTop);
  }, [client, type, userId, unreadCount, unreadOnly, data, isError, isFetching, refresh]);

  // 未读项乐观消失会使末尾哨兵立刻可见。提交结束前不翻页，避免覆盖回滚快照。
  return { ...query, paginationPaused: unreadOnly && updating };
}
