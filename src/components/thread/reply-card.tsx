/** 共享楼中楼回复条目：作者信息、正文、原位回复与低频操作。 */

"use client";

import { authorShortcut } from "./author-shortcut";
import { useState } from "react";
import { toast } from "sonner";
import { getApiErrorMessage, isContentUnavailableError } from "@/api/errors";
import { getDiscussionReadingTop } from "@/lib/discussion-target-reveal";
import type { DiscussionPosition } from "@/components/shared/discussion-virtual-list";
import Link from "next/link";
import { useDeletePost } from "@/api/hooks/use-delete-post";
import type { ReplyData, ReplyDisplayData } from "@/api/hooks/use-floors";
import { ReplyActionButton } from "@/components/shared/reply-action-button";
import { ThreadPostAuthor } from "@/components/thread/thread-post-author";
import { threadAppearance } from "@/lib/thread-identity";
import { WenyouTime } from "@/components/shared/wenyou-time";
import { LevelBadge } from "@/components/shared/level-badge";
import { MarkdownContent } from "@/components/thread/markdown-content";
import {
  getVisibleContentText,
  PostActionsMenu,
} from "@/components/thread/post-actions-menu";
import { ThreadComposerOutlet } from "@/components/thread/thread-composer";
import { useThreadComposerSession } from "@/components/thread/thread-composer-context";
import { useThreadPermissions } from "@/components/thread/thread-permissions-context";
import { useConfirmedDelete } from "@/hooks/use-confirmed-delete";
import { useAuth } from "@/lib/auth";
import { getPostHref } from "@/lib/post-navigation";
import { cn } from "@/lib/utils";
import { useTransientTargetHighlight } from "@/hooks/use-transient-target-highlight";

type ReplyCardVariant = "preview" | "embedded" | "discussion";

interface ReplyCardProps {
  reply: ReplyData | ReplyDisplayData;
  parentPostId: string;
  parentFloorNumber?: number | null;
  onLocate?: (postId: string, offset?: number, from?: DiscussionPosition) => Promise<boolean | undefined>;
  variant?: ReplyCardVariant;
  ordinal?: number;
  selectedAuthorId?: string;
  onOnlyAuthor?: (id?: string) => void;
  focused?: boolean;
  focusActivationKey?: string | number;
}

export function ReplyCard({
  reply,
  parentPostId,
  parentFloorNumber,
  onLocate,
  variant = "embedded",
  ordinal,
  selectedAuthorId,
  onOnlyAuthor,
  focused = false,
  focusActivationKey,
}: ReplyCardProps) {
  const { user } = useAuth();
  const shortcut = authorShortcut(reply.authorId, selectedAuthorId, onOnlyAuthor);
  const deletePost = useDeletePost();
  const deletion = useConfirmedDelete();
  const { session, open } = useThreadComposerSession();
  const { isManager } = useThreadPermissions();
  const isDiscussion = variant === "discussion";
  const isPreview = variant === "preview";
  const isAuthor = user?.id === reply.authorId;
  const canDelete = isAuthor || isManager;
  const anchorId = `reply:${reply.id}`;
  const isEditing = session?.key === `edit:${reply.id}`;
  const replyHref = getPostHref({
    threadId: reply.threadId,
    postId: reply.id,
    parentPostId,
  });
  const replyToUser = reply.replyToPost?.author ? threadAppearance(reply.replyToPost.author).name : undefined;
  const replyToId = reply.replyToPostId ?? reply.replyToPost?.id;
  const highlightVisible = useTransientTargetHighlight(focused ? reply.id : undefined, focusActivationKey);

  const [locating, setLocating] = useState(false);
  const locateOriginal = async (postId: string) => {
    if (locating || !onLocate) return;
    const row = document.getElementById(`post-${reply.id}`);
    const origin = row && reply.replyNumber ? {
      id: reply.id, number: reply.replyNumber, offset: row.getBoundingClientRect().top - getDiscussionReadingTop(),
    } : undefined;
    setLocating(true);
    try {
      await onLocate(postId, undefined, origin);
    } catch (error) {
      toast.error(isContentUnavailableError(error)
        ? "原回复已不可用" : getApiErrorMessage(error, "原回复加载失败，请重试"));
    } finally { setLocating(false); }
  };

  const handleStartReply = () => {
    void open({
      key: `reply:${reply.id}`,
      anchorId,
      type: "reply",
      subthreadId: reply.subthreadId,
      parentPostId,
      replyToPostId: reply.id,
      label: [
        parentFloorNumber && `#${parentFloorNumber} 楼 ·`,
        reply.replyNumber ? `回复 #${reply.replyNumber}` : "回复",
        `@${threadAppearance(reply.author).name}`,
      ].filter(Boolean).join(" "),
      initialContent: "",
    });
  };

  const handleStartEdit = () => {
    void open({
      key: `edit:${reply.id}`,
      anchorId,
      type: "edit",
      subthreadId: reply.subthreadId,
      postId: reply.id,
      parentPostId,
      version: reply.version,
      label: `编辑 @${threadAppearance(reply.author).name} 的回复`,
      initialContent: reply.content,
      diceRolls: reply.diceRolls,
      mediaDisplays: reply.mediaDisplays,
      mediaAudios: reply.mediaAudios,
    });
  };

  const handleDelete = () => deletion.run({
    title: "删除回复",
    description: "确定要删除这条回复吗？删除后无法恢复。",
    successMessage: "回复已删除",
  }, () => deletePost.mutateAsync(reply.id));

  return (
    <div
      id={`post-${reply.id}`}
      data-slot="discussion-row"
      tabIndex={focused ? -1 : undefined}
      data-testid={isPreview ? "inline-reply" : undefined}
      className={cn(
        "scroll-mt-6 bg-transparent transition-[border-color,background-color] duration-[var(--motion-slow)] ease-[var(--ease-standard)]",
        isDiscussion ? "border-b border-border/60 px-4 py-4 sm:px-6 sm:py-5" : "py-2",
        highlightVisible && "border-primary bg-primary/10",
      )}
    >
      <div className={cn("flex items-start justify-between gap-2", isPreview ? "mb-1" : "mb-2")}>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          <ThreadPostAuthor shortcut={shortcut} author={reply.author} threadId={reply.threadId} avatarClassName={isDiscussion ? "h-8 w-8" : isPreview ? "h-5 w-5" : "h-6 w-6"} avatarTextClassName={isDiscussion ? "text-xs" : isPreview ? "text-[9px]" : "text-[10px]"} textClassName={isDiscussion ? "text-sm" : "text-xs"} />
          <LevelBadge level={reply.author.level} />
          {isDiscussion && ordinal != null ? (
            <span className="font-utility text-xs tabular-nums text-muted-foreground">
              #{ordinal}
            </span>
          ) : null}
          {replyToUser && replyToId && reply.replyToPost?.id === replyToId && replyToId !== parentPostId ? (
            <span className="min-w-0 text-xs text-muted-foreground [overflow-wrap:anywhere]">
              回复{" "}
              <Link
                href={getPostHref({ threadId: reply.threadId, postId: replyToId, parentPostId })}
                title="定位原回复"
                aria-description="定位原回复"
                aria-busy={locating || undefined}
                aria-disabled={locating || undefined}
                onClick={(event) => {
                  if (!onLocate || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  event.preventDefault();
                  void locateOriginal(replyToId);
                }}
                className="text-brand-strong hover:underline aria-busy:cursor-progress aria-busy:opacity-60"
              >
                @{replyToUser}
              </Link>
            </span>
          ) : null}
        </div>
        {!isEditing ? (
          <PostActionsMenu
            postId={reply.id}
            shortcut={shortcut}
            triggerLabel="更多回复操作"
            menuLabel="回复操作"
            copyText={() => getVisibleContentText(
              `reply-content-${reply.id}`,
              reply.content,
            )}
            copyContentId={`reply-content-${reply.id}`}
            copyHref={replyHref}
            onEdit={isAuthor ? handleStartEdit : undefined}
            deletePending={deletion.pending}
            onDelete={canDelete ? () => void handleDelete() : undefined}
            moderationTarget={{ type: "post", id: reply.id, label: "回复" }}
          />
        ) : null}
      </div>

      {!isEditing ? (
        <div id={`reply-content-${reply.id}`}>
          <MarkdownContent allowTextFont mentionIdentities={reply.mentionIdentities} mediaDisplays={reply.mediaDisplays} mediaAudios={reply.mediaAudios}
            content={reply.content}
            diceRolls={reply.diceRolls}
            sourcePostId={reply.id}
            size={isPreview ? "compact" : undefined}
          />
        </div>
      ) : null}

      <div
        data-testid="reply-card-meta"
        className={cn(
          "flex min-h-8 items-center justify-between gap-3",
          isPreview ? "mt-0.5 text-xs" : "mt-2 text-sm",
        )}
      >
        <WenyouTime value={reply.editedAt ?? reply.createdAt} labelPrefix={reply.editedAt ? "编辑于" : undefined} className="text-xs text-muted-foreground" />
        {!isEditing && user ? (
          <ReplyActionButton
            presentation="labeled"
            onClick={handleStartReply}
          />
        ) : null}
      </div>
      <ThreadComposerOutlet mentionIdentities={reply.mentionIdentities} anchorId={anchorId} />
    </div>
  );
}
