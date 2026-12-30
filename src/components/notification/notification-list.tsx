/** 通知列表：无限滚动 + 三态 + 全部已读 */

"use client";

import { useRef } from "react";
import { useConfirm } from "@/components/ui/confirm-provider";
import { useRelationshipActionScope } from "@/lib/use-relationship-action-scope";
import { getAuthSnapshot } from "@/lib/auth-store";
import { CheckCheck } from "lucide-react";
import { toast } from "sonner";
import { API_ERROR_CODE, hasApiErrorCode } from "@/api/errors";
import { useNotifications } from "@/api/hooks/use-notifications";
import { useNotificationActions } from "@/api/hooks/use-notification-actions";
import { useAuth } from "@/lib/auth";
import { useUnreadCounts } from "@/components/layout/unread-counts-context";
import { NotificationItem } from "@/components/notification/notification-item";
import { EmptyState } from "@/components/shared/empty-state";
import { LoadError } from "@/components/shared/load-error";
import { LoadingState } from "@/components/shared/loading-state";
import { Button } from "@/components/ui/button";
import { StackList } from "@/components/ui/stack-list";
import { ListPaginationFooter } from "@/components/shared/list-pagination-footer";
import { canRetryNextPage, isListAccessError } from "@/lib/list-query-state";
import { NOTIFICATION_FILTERS } from "@/lib/notification-filters";

interface NotificationListProps {
  type?: string;
  unreadOnly?: boolean;
  onUnreadChange?: (value: boolean) => void;
  onTypeChange: (type: string | undefined) => void;
}

export function NotificationList({ type, onTypeChange, unreadOnly = false, onUnreadChange }: NotificationListProps) {
  const { user } = useAuth();
  const { notificationCount } = useUnreadCounts();
  const query = useNotifications({ type, unreadOnly, userId: user?.id, unreadCount: notificationCount });
  const { data, isLoading, isError, isFetching, error, refetch } = query;
  const { markAllRead } = useNotificationActions();
  const confirm = useConfirm();
  const locked = useRef(false);
  const beginScope = useRelationshipActionScope(JSON.stringify([user?.id, type, unreadOnly, notificationCount > 0]));
  // 保留页和游标，单条/全局乐观标读失败时随原缓存回滚。
  const pageCount = data?.pages.length ?? 0;
  const loaded = data?.pages.flatMap((page) => page?.data ?? []) ?? [];
  const notifications = unreadOnly ? loaded.filter(item => !item.isRead) : loaded;
  const hasUnread = notificationCount > 0;
  const refreshFailed = isError && !!data?.pages.length && !query.isFetchNextPageError &&
    !isListAccessError(error) && !hasApiErrorCode(error, API_ERROR_CODE.INVALID_CURSOR);
  const loadFailed = isError && !refreshFailed && !canRetryNextPage(query, loaded.length);
  const showFooter = !refreshFailed && (query.hasNextPage || (data?.pages.length ?? 0) > 1);

  const handleMarkAllRead = async () => {
    if (locked.current || !user || markAllRead.isPending) return;
    locked.current = true;
    const scope = beginScope();
    try {
      const confirmed = await confirm({
        title: "全部通知标为已读？",
        description: "包括所有分组和未加载的通知。私聊和消息请求不受影响。",
        confirmLabel: "标为已读",
      });
      if (!confirmed || !scope.isCurrent() || getAuthSnapshot().user?.id !== user.id) return;
      if (!navigator.onLine) {
        toast.error("请联网后重试");
        return;
      }
      await markAllRead.mutateAsync();
      if (getAuthSnapshot().user?.id === user.id) toast.success("全部通知已读");
    } catch {
      if (getAuthSnapshot().user?.id === user.id) toast.error("操作失败，请稍后重试");
    } finally {
      locked.current = false;
      scope.dispose();
    }
  };

  return (
    <div className="flex w-full flex-col gap-3">
      <div className="@container flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm">
        <div
          role="group"
          aria-label="通知类型"
          className="flex min-w-0 flex-wrap gap-1 @max-[18rem]:flex-1"
        >
          {NOTIFICATION_FILTERS.map((filter) => (
            <Button
              type="button"
              key={filter.id}
              aria-pressed={type === filter.value}
              variant="ghost"
              size="compact"
              className="px-3 text-muted-foreground hover:bg-accent/25 aria-pressed:bg-accent/60 aria-pressed:text-brand-strong aria-pressed:active:translate-y-0 @max-[22rem]:px-1.5 @max-[18rem]:flex-1 @max-[18rem]:px-0"
              onClick={() => onTypeChange(filter.value)}
            >
              <span className={type === filter.value ? "font-semibold" : undefined}>{filter.label}</span>
            </Button>
          ))}
        </div>
        {onUnreadChange && (
          <Button type="button" size="compact" variant="ghost" aria-pressed={unreadOnly}
            className="px-2 text-muted-foreground aria-pressed:bg-accent/60 aria-pressed:text-brand-strong"
            onClick={() => onUnreadChange(!unreadOnly)}>仅未读</Button>
        )}
        {hasUnread && (
          <Button
            type="button"
            variant="ghost"
            size="compact"
            onClick={handleMarkAllRead}
            disabled={markAllRead.isPending}
            title="所有分组的通知标为已读"
            className="ml-auto shrink-0 px-2 text-muted-foreground hover:text-foreground @max-[18rem]:px-1.5"
          >
            <CheckCheck aria-hidden className="size-4" />
            <span className="@max-[18rem]:sr-only">全部已读</span>
          </Button>
        )}
      </div>

      {refreshFailed && (
        <Button type="button" variant="outline" size="sm" className="self-center text-xs"
          disabled={isFetching} onClick={() => void refetch()}>更新失败，重试</Button>
      )}
      {(isLoading && !pageCount) || (isFetching && (loadFailed || !pageCount)) ? (
        <LoadingState label="" className="min-h-0 py-16" />
      ) : loadFailed ? (
        <LoadError title="通知加载失败" onRetry={() => void refetch()} className="py-16" />
      ) : notifications.length === 0 && !query.hasNextPage ? (
        <EmptyState title={unreadOnly ? "暂无未读通知" : "暂无通知"} />
      ) : (
        <div className="flex flex-col gap-[var(--collection-card-gap)]">
          <StackList role="list" aria-label="通知列表" className="divide-y-0 border-0">
            {notifications.map((notification) => (
              <NotificationItem key={notification.id} notification={notification} />
            ))}
          </StackList>
          {showFooter && <ListPaginationFooter query={query.paginationPaused ? { ...query, isFetching: true } : query} />}
        </div>
      )}
    </div>
  );
}
