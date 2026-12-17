"use client";

import { useMemo } from "react";
import { useBookmarks } from "@/api/hooks/use-bookmarks";
import { BookmarkThreadCard } from "@/components/user/bookmark-thread-card";
import { EmptyState } from "@/components/shared/empty-state";
import { LoadError } from "@/components/shared/load-error";
import { ListPaginationFooter } from "@/components/shared/list-pagination-footer";
import { Skeleton } from "@/components/ui/skeleton";
import { StackList, StackListRow } from "@/components/ui/stack-list";
import { canRetryNextPage } from "@/lib/list-query-state";

export function BookmarkList({ folderId, folderNames }: {
  folderId?: string;
  folderNames?: ReadonlyMap<string, string>;
}) {
  const query = useBookmarks(folderId);
  const { data, isLoading, isError, refetch } = query;
  const bookmarks = useMemo(() => data?.pages.flatMap((page) => page.data) ?? [], [data]);

  if (isLoading) {
    return (
      <StackList aria-label="正在加载收藏" role="status" className="border-0">
        {[0, 1, 2].map((item) => (
          <StackListRow key={item} className="space-y-3 py-4">
            <Skeleton className="h-5 w-3/5 rounded-[var(--radius-compact)]" />
            <Skeleton className="h-4 w-2/5 rounded-[var(--radius-compact)]" />
          </StackListRow>
        ))}
      </StackList>
    );
  }

  if (isError && !canRetryNextPage(query, bookmarks.length)) {
    return <LoadError title="收藏加载失败" onRetry={() => void refetch()} className="py-16" />;
  }

  if (bookmarks.length === 0) {
    return <EmptyState title={folderId ? "这个收藏夹还是空的" : "还没有收藏"} />;
  }

  return (
    <div className="w-full">
      <StackList role="list" aria-label="收藏的主题帖" className="divide-y-0 border-0">
        {bookmarks.map((thread) => (
          <BookmarkThreadCard
            key={thread.id}
            thread={thread}
            folderName={folderNames?.get(thread.bookmarkFolderId)}
          />
        ))}
      </StackList>
      <ListPaginationFooter query={query} />
    </div>
  );
}
