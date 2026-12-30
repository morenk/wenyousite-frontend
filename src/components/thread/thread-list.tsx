/** 主题帖列表组件：无限滚动加载 */

"use client";

import { useMemo } from "react";
import { isListAccessError } from "@/lib/list-query-state";
import { Loader2 } from "lucide-react";
import { ThreadCard, type ThreadCardViewData } from "./thread-card";
import { EmptyState } from "@/components/shared/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { LoadError } from "@/components/shared/load-error";
import { useInfiniteScroll } from "@/hooks/use-infinite-scroll";
import { Panel } from "@/components/ui/panel";
import { StackList, StackListRow } from "@/components/ui/stack-list";
import { NavigationProgress } from "@/components/layout/navigation-progress";
import { ListRefreshIndicator } from "@/components/shared/list-refresh-indicator";

interface ThreadListProps {
  threads: ThreadCardViewData[];
  searchKeyword?: string;
  prioritizeFirstCover?: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isLoading: boolean;
  isRefreshing?: boolean;
  error: unknown;
  onLoadMore: () => void;
  onRetry: () => void;
  emptyTitle?: string;
  errorTitle?: string;
}

export function ThreadList({
  threads,
  searchKeyword,
  prioritizeFirstCover = false,
  hasNextPage,
  isFetchingNextPage,
  isLoading,
  isRefreshing = false,
  error,
  onLoadMore,
  onRetry,
  emptyTitle = "还没有主题帖",
  errorTitle = "加载失败",
}: ThreadListProps) {
  const sentinelRef = useInfiniteScroll({
    hasNextPage: hasNextPage && !isRefreshing && !error,
    isFetchingNextPage: isFetchingNextPage || isRefreshing,
    onLoadMore,
  });

  // 同一游标可能包含已出现的帖子，保留首次排序位置和最新内容。
  const cards = useMemo(() => {
    const unique = new Map(threads.map((thread) => [thread.id, thread]));
    return Array.from(unique.values(), (thread, index) => (
      <ThreadCard key={thread.id} thread={thread} searchKeyword={searchKeyword} prioritizeCover={prioritizeFirstCover && index === 0} />
    ));
  }, [threads, prioritizeFirstCover, searchKeyword]);

  if (isLoading) {
    return (
      <>
        <NavigationProgress />
        <ThreadListSkeleton />
      </>
    );
  }

  if (error && (threads.length === 0 || isListAccessError(error))) {
    return (
      <Panel padding="none" className="rounded-[var(--radius-card)] border-0">
        <LoadError
          title={errorTitle}
          onRetry={onRetry}
          className="py-20"
        />
      </Panel>
    );
  }

  if (threads.length === 0) {
    return (
      <Panel padding="none" className="rounded-[var(--radius-card)] border-0">
        <EmptyState title={emptyTitle} />
      </Panel>
    );
  }

  return (
    <div className="relative w-full" aria-busy={isRefreshing || undefined}>
      {isRefreshing && <ListRefreshIndicator />}
      <StackList role="list" aria-label="主题帖列表" className="border-0 divide-y-0 [&>article]:after:absolute [&>article]:after:inset-x-5 [&>article]:after:bottom-0 [&>article]:after:border-b [&>article]:after:border-border/60">
        {cards}

        {/* 加载更多 sentinel；占位数据展示期间暂停，避免请求旧筛选的下一页。 */}
        <div ref={sentinelRef} className="flex min-h-14 items-center justify-center px-5 py-3">
          {!isRefreshing && isFetchingNextPage && (
            <span className="inline-flex items-center gap-2 text-sm text-muted-foreground" role="status">
              <Loader2 className="h-5 w-5 animate-spin" />
              正在加载更多
            </span>
          )}
          {!error && !isRefreshing && !hasNextPage && (
            <p className="text-xs text-muted-foreground">没有更多了</p>
          )}
        </div>
      </StackList>
      {error ? <LoadError title={errorTitle} onRetry={onRetry} className="py-6" /> : null}
    </div>
  );
}

function ThreadListSkeleton() {
  return (
    <StackList role="status" aria-label="正在加载主题帖" className="border-0 divide-y-0 [&>div:not(:last-child)]:after:absolute [&>div:not(:last-child)]:after:inset-x-5 [&>div:not(:last-child)]:after:bottom-0 [&>div:not(:last-child)]:after:border-b [&>div:not(:last-child)]:after:border-border/60">
      {Array.from({ length: 3 }, (_, index) => (
        <StackListRow key={index} className="max-[479px]:px-3">
          <Skeleton className="h-7 w-2/3" />
          <div className="mt-2 flex items-center gap-2">
            <Skeleton className="size-8 shrink-0 rounded-full" />
            <div className="flex min-w-0 flex-1 items-center justify-between gap-4">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-5 w-28 rounded-full" />
            </div>
          </div>
          <Skeleton className="mt-2 h-4 w-full" />
          <Skeleton className="mt-2 h-4 w-4/5" />
          <Skeleton className="mt-4 h-4 w-28" />
        </StackListRow>
      ))}
    </StackList>
  );
}
