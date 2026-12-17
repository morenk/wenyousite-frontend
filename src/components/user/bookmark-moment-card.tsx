"use client";

import { useMomentBookmark, type MomentBookmarkCard } from "@/api/hooks/use-moments";
import { useMoveMomentBookmark } from "@/api/hooks/use-bookmark-folders";
import { MomentCard } from "@/components/moment/moment-card";
import { WenyouIcon } from "@/components/ui/wenyou-icon";
import { BookmarkActionsMenu } from "@/components/user/bookmark-actions-menu";

export function BookmarkMomentCard({ moment, folderName }: {
  moment: MomentBookmarkCard;
  folderName?: string;
}) {
  const move = useMoveMomentBookmark();
  const remove = useMomentBookmark(moment.id, true);
  const restore = useMomentBookmark(moment.id, false);

  return (
    <div className="min-w-0 pb-2 text-xs">
      <MomentCard moment={moment} compactTextCover>
        <div className="flex items-center justify-end gap-2">
          {folderName ? (
            <span className="flex min-w-0 flex-1 items-center gap-1 text-xs text-muted-foreground">
              <WenyouIcon id="content.folder" className="size-3.5 shrink-0" />
              <span className="[overflow-wrap:anywhere]">{folderName}</span>
            </span>
          ) : null}
          <BookmarkActionsMenu
            title={moment.title}
            folderId={moment.bookmarkFolderId}
            kind="moments"
            pending={move.isPending || remove.isPending || restore.isPending}
            canMove={moment.canInteract !== false}
            onMove={(folderId) => move.mutateAsync({ momentId: moment.id, folderId })}
            onRemove={() => remove.mutateAsync(undefined)}
            onRestore={() => restore.mutateAsync(moment.bookmarkFolderId)}
          />
        </div>
      </MomentCard>
    </div>
  );
}
