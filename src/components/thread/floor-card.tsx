/** 连续楼层条目：Markdown 渲染、作者、时间及编辑/删除操作。 */

"use client";

import { authorShortcut } from "./author-shortcut";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { getPostDiscussionHref, getPostHref } from "@/lib/post-navigation";
import { useAuth } from "@/lib/auth";
import { useDeletePost } from "@/api/hooks/use-delete-post";
import { usePinPost } from "@/api/hooks/use-pin-post";
import { getApiErrorMessage } from "@/api/errors";
import { MarkdownContent } from "@/components/thread/markdown-content";
import { ThreadComposerOutlet } from "@/components/thread/thread-composer";
import { useThreadComposerSession } from "@/components/thread/thread-composer-context";
import { useThreadPermissions } from "@/components/thread/thread-permissions-context";
import { ThreadPostAuthor } from "@/components/thread/thread-post-author";
import { threadAppearance } from "@/lib/thread-identity";
import { WenyouTime } from "@/components/shared/wenyou-time";
import { ReplyActionButton } from "@/components/shared/reply-action-button";
import { buttonVariants } from "@/components/ui/button";
import { useConfirmedDelete } from "@/hooks/use-confirmed-delete";
import type { FloorDisplayData } from "@/api/hooks/use-floors";
import { LevelBadge } from "@/components/shared/level-badge";
import { Badge } from "@/components/ui/badge";
import { WenyouIcon } from "@/components/ui/wenyou-icon";
import {
  getVisibleContentText,
  PostActionsMenu,
} from "@/components/thread/post-actions-menu";
import { ReplyCard } from "@/components/thread/reply-card";
import { useTransientTargetHighlight } from "@/hooks/use-transient-target-highlight";

interface FloorCardProps {
  floor: FloorDisplayData;
  newBoundary?: "before" | "after";
  selectedAuthorId?: string;
  onOnlyAuthor?: (id?: string) => void;
  focused?: boolean;
  focusActivationKey?: string | number;
}

/** 楼层卡片内联楼中楼预览的数量上限。 */
export const INLINE_REPLY_LIMIT = 3;

export function FloorCard({
  floor,
  newBoundary,
  selectedAuthorId,
  onOnlyAuthor,
  focused = false,
  focusActivationKey,
}: FloorCardProps) {
  const { user } = useAuth();
  const shortcut = authorShortcut(floor.authorId, selectedAuthorId, onOnlyAuthor);
  const deletePost = useDeletePost();
  const pinPost = usePinPost();
  const deletion = useConfirmedDelete();
  const { session, open } = useThreadComposerSession();
  const { isManager } = useThreadPermissions();

  const isAuthor = !!user && user.id === floor.authorId;
  const canDelete = isAuthor || isManager;
  const isPinned = Boolean(floor.pinnedAt);
  const editAnchorId = `floor-edit:${floor.id}`;
  const replyAnchorId = `reply:${floor.id}`;
  const isEditing = session?.key === `edit:${floor.id}`;
  const isReplying = session?.anchorId === replyAnchorId && session.type === "reply";
  const discussionHref = getPostDiscussionHref(floor.threadId, floor.id);
  const floorHref = getPostHref({ threadId: floor.threadId, postId: floor.id });
  const inlineReplies = (floor.replies ?? []).slice(0, INLINE_REPLY_LIMIT);
  const highlightVisible = useTransientTargetHighlight(
    focused ? floor.id : undefined,
    focusActivationKey,
  );

  const handleStartEdit = () => {
    open({
      key: `edit:${floor.id}`,
      anchorId: editAnchorId,
      type: "edit",
      subthreadId: floor.subthreadId,
      postId: floor.id,
      version: floor.version,
      label: `编辑 #${floor.floorNumber ?? ""}`,
      initialContent: floor.content,
      diceRolls: floor.diceRolls,
      mediaDisplays: floor.mediaDisplays,
      mediaAudios: floor.mediaAudios,
    });
  };

  const handleStartReply = () => {
    void open({
      key: replyAnchorId,
      anchorId: replyAnchorId,
      type: "reply",
      subthreadId: floor.subthreadId,
      parentPostId: floor.id,
      replyToPostId: floor.id,
      label: `回复 #${floor.floorNumber ?? ""} ${threadAppearance(floor.author).name}`.trim(),
      initialContent: "",
    });
  };

  const handleDelete = () => deletion.run({
    title: "删除楼层",
    description: "确定要删除这条楼层吗？删除后无法恢复。",
    successMessage: "楼层已删除",
  }, () => deletePost.mutateAsync(floor.id));

  const handlePin = async () => {
    try {
      await pinPost.mutateAsync({ postId: floor.id, pinned: !isPinned });
      toast.success(isPinned ? "已取消置顶" : "已置顶到当前子贴");
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, "置顶操作失败，请稍后重试"));
    }
  };

  const boundary = newBoundary ? (
    <div className="flex items-center gap-3 text-xs font-medium text-brand-strong">
      <span className="h-px flex-1 bg-primary/50" />
      上次访问后新增
      <span className="h-px flex-1 bg-primary/50" />
    </div>
  ) : null;

  return (
    <div
      id={`post-${floor.id}`}
      data-slot="discussion-row"
      tabIndex={focused ? -1 : undefined}
      className={cn(
        "scroll-mt-6 border-b border-border/60 bg-transparent px-4 py-4 sm:px-6 sm:py-5 transition-[border-color,background-color] duration-[var(--motion-slow)] ease-[var(--ease-standard)]",
        highlightVisible && "border-primary bg-primary/10",
      )}
    >
      {newBoundary === "before" && <div className="mb-4">{boundary}</div>}
      {/* 楼层头部 */}
      <div className="mb-2 flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          <ThreadPostAuthor shortcut={shortcut} author={floor.author} threadId={floor.threadId} avatarClassName="h-8 w-8" />
          <LevelBadge level={floor.author.level} />
          {isPinned ? (
            <Badge tone="brand" size="compact" className="gap-1">
              <WenyouIcon id="status.pinned" className="size-3" />
              置顶
            </Badge>
          ) : null}
          {floor.floorNumber != null && (
            <span className="text-xs text-muted-foreground">
              #{floor.floorNumber}
            </span>
          )}
        </div>
        {!isEditing ? (
          <PostActionsMenu
            postId={floor.id}
            shortcut={shortcut}
            triggerLabel="更多楼层操作"
            menuLabel="楼层操作"
            copyText={() => getVisibleContentText(`floor-content-${floor.id}`, floor.content)}
            copyContentId={`floor-content-${floor.id}`}
            copyHref={floorHref}
            onEdit={isAuthor ? handleStartEdit : undefined}
            onPin={isManager ? () => void handlePin() : undefined}
            pinned={isPinned}
            pinPending={pinPost.isPending}
            deletePending={deletion.pending}
            onDelete={canDelete ? () => void handleDelete() : undefined}
            moderationTarget={{ type: "post", id: floor.id, label: `楼层 #${floor.floorNumber ?? ""}`.trim() }}
          />
        ) : null}
      </div>

      {/* 楼层正文 / 编辑态 */}
      {isEditing ? (
        <ThreadComposerOutlet mentionIdentities={floor.mentionIdentities} anchorId={editAnchorId} />
      ) : (
        <div id={`floor-content-${floor.id}`}>
          <MarkdownContent allowTextFont mentionIdentities={floor.mentionIdentities} mediaDisplays={floor.mediaDisplays} mediaAudios={floor.mediaAudios} content={floor.content} diceRolls={floor.diceRolls} sourcePostId={floor.id} />
        </div>
      )}

      {/* 内容时间与直接回复入口：承接正文，并保持在楼中楼预览上方。 */}
      <div
        data-testid="floor-card-meta"
        className="mt-2 flex min-h-6 items-center justify-between gap-3 text-sm"
      >
        <WenyouTime value={floor.editedAt ?? floor.createdAt} labelPrefix={floor.editedAt ? "编辑于" : undefined} className="text-xs text-muted-foreground" />
        {!isEditing && user ? (
          <div data-testid="floor-card-actions" className="ml-auto flex items-center gap-1">
            <ReplyActionButton presentation="labeled" onClick={handleStartReply} />
          </div>
        ) : null}
      </div>

      {isReplying ? (
        <div className="mt-3">
          <ThreadComposerOutlet anchorId={replyAnchorId} />
        </div>
      ) : null}

      {/* 楼中楼固定预览前三条；只要存在回复就始终提供独立阅读入口。 */}
      {!isEditing && floor._count.replies > 0 && (
        <div
          data-testid="inline-replies"
          className="mt-2 ml-3 rounded-[var(--radius-card)] bg-muted/55 px-3 py-1"
        >
          <div>
            {inlineReplies.map((reply) => (
              <ReplyCard
                key={reply.id}
                reply={reply}
                parentPostId={floor.id}
                parentFloorNumber={floor.floorNumber}
                selectedAuthorId={selectedAuthorId}
                onOnlyAuthor={onOnlyAuthor}
                variant="preview"
              />
            ))}
          </div>
          <Link
            href={discussionHref}
            className={cn(
              buttonVariants({ variant: "ghost", size: "sm" }),
              "h-8 px-2 text-xs font-medium text-muted-foreground",
            )}
          >
            展开楼中楼（{floor._count.replies} 条）
            <ArrowRight className="ml-1 h-3.5 w-3.5" />
          </Link>
        </div>
      )}
      {newBoundary === "after" && <div className="mt-4">{boundary}</div>}
    </div>
  );
}
