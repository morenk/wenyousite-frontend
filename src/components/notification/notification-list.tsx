/** 通知列表：无限滚动 + 三态 + 全部已读 */

"use client";

import { useEffect } from "react";
import { CheckCheck } from "lucide-react";
import { toast } from "sonner";
import { useNotifications } from "@/api/hooks/use-notifications";
import { useNotificationActions } from "@/api/hooks/use-notification-actions";
import { useAuth } from "@/lib/auth";
import { useUnreadCounts } from "@/components/layout/unread-counts-context";
import { NotificationItem } from "@/components/notification/notification-item";
import { EmptyState } from "@/components/shared/empty-state";
import { LoadError } from "@/components/shared/load-error";
import { LoadingState } from "@/components/shared/loading-state";
import { Button } from "@/components/ui/button";
import { ListPaginationFooter } from "@/components/shared/list-pagination-footer";
import { canRetryNextPage } from "@/lib/list-query-state";
import { NOTIFICATION_FILTERS } from "@/lib/notification-filters";

interface NotificationListProps {
  type?: string;
  onTypeChange: (type: string | undefined) => void;
}

export function NotificationList({ type, onTypeChange }: NotificationListProps) {
  const { user } = useAuth();
  const query = useNotifications({ type, userId: user?.id });
  const { data, isLoading, isError, refetch } = query;
  const { notificationCount } = useUnreadCounts();
  const { markAllRead } = useNotificationActions();
  const notifications = data?.pages.flatMap((page) => page?.data ?? []) ?? [];
  const hasUnread = notificationCount > 0;

  useEffect(() => {
    const refresh = () => refetch();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refetch]);

  const handleMarkAllRead = async () => {
    try {
      await markAllRead.mutateAsync();
      toast.success("已全部标记为已读");
    } catch {
      toast.error("操作失败，请稍后重试");
    }
  };

  return (
    <div className="flex w-full flex-col gap-3">
      <div className="@container flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <div className="flex flex-wrap gap-1 @max-[14rem]:w-full">
          {NOTIFICATION_FILTERS.map((filter) => (
            <Button
              key={filter.id}
              variant={type === filter.value ? "secondary" : "ghost"}
              size="sm"
              className="h-7 px-2 text-xs @max-[14rem]:flex-1 @max-[14rem]:px-0"
              onClick={() => onTypeChange(filter.value)}
            >
              {filter.label}
            </Button>
          ))}
        </div>
        {hasUnread && (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleMarkAllRead}
            disabled={markAllRead.isPending}
            className="ml-auto shrink-0 text-xs"
          >
            <CheckCheck className="mr-1.5 h-3.5 w-3.5" />
            全部已读
          </Button>
        )}
      </div>

      {isLoading ? (
        <LoadingState label="" className="min-h-0 py-16" />
      ) : isError && !canRetryNextPage(query, notifications.length) ? (
        <LoadError title="通知加载失败" onRetry={() => void refetch()} className="py-16" />
      ) : notifications.length === 0 ? (
        <EmptyState title="暂无通知" />
      ) : (
        <div className="flex flex-col gap-[var(--collection-card-gap)]">
          {notifications.map((notification) => (
            <NotificationItem key={notification.id} notification={notification} />
          ))}

          <ListPaginationFooter query={query} />
        </div>
      )}
    </div>
  );
}
