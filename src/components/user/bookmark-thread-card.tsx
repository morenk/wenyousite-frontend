"use client";

import Link from "next/link";
import { memo } from "react";
import type { BookmarkedThread } from "@/api/hooks/use-bookmarks";
import { useBookmarkActions } from "@/api/hooks/use-bookmark-actions";
import { useMoveBookmark } from "@/api/hooks/use-bookmark-folders";
import { ThreadCover } from "@/components/thread/thread-cover";
import { ThreadCategoryBadge } from "@/components/thread/thread-category";
import { LevelBadge } from "@/components/shared/level-badge";
import { WenyouTime } from "@/components/shared/wenyou-time";
import { StackListRow } from "@/components/ui/stack-list";
import { WenyouIcon } from "@/components/ui/wenyou-icon";
import { BookmarkActionsMenu } from "@/components/user/bookmark-actions-menu";
import { useThreadPrefetchIntent } from "@/hooks/use-thread-prefetch-intent";

export const BookmarkThreadCard = memo(function BookmarkThreadCard({ thread, folderName }: {
  thread: BookmarkedThread;
  folderName?: string;
}) {
  const { add, remove } = useBookmarkActions(thread.id);
  const move = useMoveBookmark();
  const intent = useThreadPrefetchIntent(thread.defaultSubthread?.id);

  return (
    <StackListRow
      role="listitem"
      className="@container py-4 after:absolute after:inset-x-5 after:bottom-0 after:border-b after:border-border/60 last:after:hidden max-[639px]:px-3 max-[639px]:after:inset-x-3"
    >
      <article className="flex items-start gap-2">
        <Link
          href={`/threads/${thread.id}`}
          aria-label={thread.title}
          {...intent}
          className="group/entry flex min-w-0 flex-1 flex-col gap-2 rounded-[var(--radius-compact)] outline-none focus-visible:ring-2 focus-visible:ring-ring @min-[25rem]:flex-row @min-[25rem]:items-center @min-[25rem]:gap-4"
        >
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-semibold text-foreground [overflow-wrap:anywhere] group-hover/entry:text-brand-strong group-focus-visible/entry:text-brand-strong">
              {thread.title}
            </h3>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
                <span className="min-w-0 truncate">{thread.owner.username}</span>
                <LevelBadge level={thread.owner.level} className="shrink-0" />
              </span>
              <ThreadCategoryBadge
                category={thread.category}
                categoryInfo={thread.categoryInfo}
                size="compact"
                className="max-w-full truncate bg-transparent px-0 font-medium"
              />
              <WenyouTime value={thread.createdAt} />
              {folderName ? (
                <span className="inline-flex min-w-0 max-w-full items-center gap-1">
                  <WenyouIcon id="content.folder" className="size-3.5 shrink-0" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{folderName}</span>
                </span>
              ) : null}
            </div>
          </div>
          <ThreadCover
            image={thread.coverImages?.[0]}
            media={thread.coverMedia}
            className="mt-0 w-36 max-w-full shrink-0"
          />
        </Link>
        <BookmarkActionsMenu
          title={thread.title}
          folderId={thread.bookmarkFolderId}
          pending={add.isPending || remove.isPending || move.isPending}
          onMove={(folderId) => move.mutateAsync({ bookmarkId: thread.bookmarkId, folderId })}
          onRemove={() => remove.mutateAsync(thread.bookmarkId)}
          onRestore={() => add.mutateAsync(thread.bookmarkFolderId)}
        />
      </article>
    </StackListRow>
  );
});
