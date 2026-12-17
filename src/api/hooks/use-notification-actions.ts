/** 通知操作 API hooks：标记已读 / 删除 / 全部已读 */

import { useMutation, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { apiClient } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import { useAuth } from "@/lib/auth";
import type { NotificationsResponse } from "@/api/hooks/use-notifications";

type NotificationCacheSnapshot = Array<[readonly unknown[], unknown]>;

function useInvalidateNotifications() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all });
  };
}

export function useNotificationActions() {
  const invalidate = useInvalidateNotifications();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const isCurrentUserNotificationKey = (queryKey: readonly unknown[]) =>
    queryKey[0] === "notifications" && queryKey[2] === user?.id;

  const snapshot = (): NotificationCacheSnapshot =>
    queryClient.getQueriesData({ queryKey: queryKeys.notifications.all }).filter(
      ([queryKey]) => isCurrentUserNotificationKey(queryKey),
    );

  const prepareRollback = (snapshots: NotificationCacheSnapshot) => {
    const changes = snapshots.map(([key, previous]) => ({ key, previous, optimistic: queryClient.getQueryData(key) }));
    return () => {
      // 只回滚自己留下的值，不能复活已删除、失效或切换账号后清除的通知。
      for (const { key, previous, optimistic } of changes) {
        if (optimistic !== undefined && optimistic !== previous && queryClient.getQueryData(key) === optimistic) {
          queryClient.setQueryData(key, previous);
        }
      }
    };
  };

  const updateNotificationLists = (update: (notification: { id: string; isRead: boolean }) => { id: string; isRead: boolean }) => {
    queryClient.setQueriesData<InfiniteData<NotificationsResponse>>(
      { predicate: (query) => isCurrentUserNotificationKey(query.queryKey) && query.queryKey[1] !== "unread" },
      (cached) => cached
        ? {
            ...cached,
            pages: cached.pages.map((page) => ({
              ...page,
              data: page.data.map((notification) => ({ ...notification, ...update(notification) })),
            })),
          }
        : cached,
    );
  };

  const markRead = useMutation({
    mutationKey: queryKeys.notifications.actions(user?.id),
    mutationFn: async (id: string) => {
      const { error } = await apiClient.PATCH("/api/v1/notifications/{id}", {
        params: { path: { id } },
        body: { isRead: true },
      });
      if (error) throw error;
    },
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.notifications.all });
      const snapshots = snapshot();
      updateNotificationLists((notification) => notification.id === id ? { ...notification, isRead: true } : notification);
      queryClient.setQueriesData<number>(
        { predicate: (query) => isCurrentUserNotificationKey(query.queryKey) && query.queryKey[1] === "unread" },
        (count) => Math.max(0, (count ?? 0) - 1),
      );
      return prepareRollback(snapshots);
    },
    onError: (_error, _id, rollback) => rollback?.(),
    onSettled: invalidate,
  });

  const remove = useMutation({
    mutationKey: queryKeys.notifications.actions(user?.id),
    mutationFn: async (id: string) => {
      const { error } = await apiClient.DELETE("/api/v1/notifications/{id}", {
        params: { path: { id } },
      });
      if (error) throw error;
    },
    onSuccess: (_, id) => {
      // 服务端已经删除，刷新失败时也不能重新展示或再次删除。
      let seenUnread = false;
      let seenRead = false;
      queryClient.setQueriesData<InfiniteData<NotificationsResponse>>(
        { predicate: ({ queryKey }) => isCurrentUserNotificationKey(queryKey) && queryKey[1] !== "unread" },
        cached => {
          if (!cached) return;
          let found = false;
          const pages = cached.pages.map(page => {
            const item = page.data.find(entry => entry.id === id);
            if (!item) return page;
            found = true;
            if (item.isRead) seenRead = true;
            else seenUnread = true;
            return { ...page, data: page.data.filter(entry => entry.id !== id) };
          });
          return found ? { ...cached, pages } : undefined;
        },
      );
      // 同一条可能存在于多个筛选，只扣一次。不同步的旧分组不能覆盖已读回执。
      if (seenUnread && !seenRead) {
        queryClient.setQueryData<number>(queryKeys.notifications.unread(user?.id),
          count => count === undefined ? undefined : Math.max(0, count - 1));
      }
      invalidate();
    },
    onError: () => {
      // 删除期间未读增加才需要补读失效的首屏。回顶时由列表处理，多页保持原位置。
      if (window.scrollY > 0 || queryClient.isMutating({ mutationKey: queryKeys.notifications.actions(user?.id) }) > 1) return;
      void queryClient.refetchQueries({
        queryKey: queryKeys.notifications.all,
        type: "active",
        predicate: ({ queryKey, state }) => isCurrentUserNotificationKey(queryKey) &&
          queryKey[1] !== "unread" && state.isInvalidated &&
          (state.data as InfiniteData<NotificationsResponse> | undefined)?.pages.length === 1,
      }, { cancelRefetch: false });
    },
  });

  const markAllRead = useMutation({
    mutationKey: queryKeys.notifications.actions(user?.id),
    mutationFn: async () => {
      const { error } = await apiClient.POST("/api/v1/notifications/read-all");
      if (error) throw error;
    },
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: queryKeys.notifications.all });
      const snapshots = snapshot();
      updateNotificationLists((notification) => ({ ...notification, isRead: true }));
      queryClient.setQueriesData<number>(
        { predicate: (query) => isCurrentUserNotificationKey(query.queryKey) && query.queryKey[1] === "unread" },
        () => 0,
      );
      return prepareRollback(snapshots);
    },
    onError: (_error, _variables, rollback) => rollback?.(),
    onSettled: invalidate,
  });

  return { markRead, remove, markAllRead };
}
