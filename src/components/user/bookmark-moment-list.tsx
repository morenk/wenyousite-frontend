"use client";

import type { MomentBookmarkCard, useMomentBookmarks } from "@/api/hooks/use-moments";
import { MomentMasonry } from "@/components/moment/moment-masonry";
import { BookmarkMomentCard } from "@/components/user/bookmark-moment-card";

export default function BookmarkMomentList({ query, folderId, folderNames }: {
  query: ReturnType<typeof useMomentBookmarks>;
  folderId?: string;
  folderNames?: ReadonlyMap<string, string>;
}) {
  return (
    <MomentMasonry
      moments={query.data?.pages.flatMap((page) => page.data) ?? []}
      maxLanes={3}
      isLoading={query.isLoading}
      error={query.error}
      hasNextPage={!!query.hasNextPage}
      isFetchingNextPage={query.isFetchingNextPage}
      onLoadMore={() => void query.fetchNextPage()}
      onRetry={() => void query.refetch()}
      emptyTitle={folderId ? "这个收藏夹还没有动态" : "还没有收藏动态"}
      renderMoment={(moment) => {
        const bookmark = moment as MomentBookmarkCard;
        return <BookmarkMomentCard moment={bookmark} folderName={folderNames?.get(bookmark.bookmarkFolderId)} />;
      }}
    />
  );
}
