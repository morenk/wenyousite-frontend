/** 我的收藏管理列表：无限滚动 + 取消收藏 */

"use client";

import { useBookmarks } from "@/api/hooks/use-bookmarks";
import { BookmarkThreadCard } from "@/components/user/bookmark-thread-card";
import { EmptyState } from "@/components/shared/empty-state";
import { LoadError } from "@/components/shared/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { ListPaginationFooter } from "@/components/shared/list-pagination-footer";
import { canRetryNextPage } from "@/lib/list-query-state";
import type { BookmarkFolder } from "@/api/hooks/use-bookmark-folders";

export function BookmarkList({
  folderId,
  folders = [],
}: {
  folderId?: string;
  folders?: BookmarkFolder[];
}) {
  const query = useBookmarks(folderId);
  const { data, isLoading, isError, refetch } = query;

  const bookmarks = data?.pages.flatMap((page) => page?.data ?? []) ?? [];

  if (isLoading) {
    return <div aria-label="正在加载收藏" role="status" className="divide-y divide-border py-5">{[0, 1, 2].map((item) => <Skeleton key={item} className="h-20 w-full rounded-none" />)}</div>;
  }

  if (isError && !canRetryNextPage(query, bookmarks.length)) {
    return <LoadError title="收藏加载失败" onRetry={() => void refetch()} className="py-16" />;
  }

  if (bookmarks.length === 0) {
    return (
      <EmptyState title={folderId ? "这个收藏夹还是空的" : "还没有收藏"} />
    );
  }

  return (
    <div className="w-full">
      {bookmarks.map((bookmark) => (
        <BookmarkThreadCard
          key={bookmark.id}
          thread={bookmark}
          folders={folders}
          showFolder={!folderId}
        />
      ))}

      <ListPaginationFooter query={query} />
    </div>
  );
}
