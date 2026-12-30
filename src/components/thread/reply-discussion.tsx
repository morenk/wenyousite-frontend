/** 独立楼中楼阅读主体：原楼层作为讨论正文，回复作为连续楼层 */

"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { MarkdownContent } from "@/components/thread/markdown-content";
import { ReplyList } from "@/components/thread/reply-list";
import { ThreadComposerOutlet } from "@/components/thread/thread-composer";
import { useThreadComposerSession } from "@/components/thread/thread-composer-context";
import {
  getReplyComposerAnchorId,
  ReplyForm,
} from "@/components/thread/reply-form";
import { FloatingComposerDock } from "@/components/thread/floating-composer-dock";
import { ThreadPostAuthor } from "@/components/thread/thread-post-author";
import { threadAppearance } from "@/lib/thread-identity";
import { WenyouTime } from "@/components/shared/wenyou-time";
import { LevelBadge } from "@/components/shared/level-badge";
import { getPostHref } from "@/lib/post-navigation";
import type { PostDetail } from "@/api/hooks/use-post";
import { ThreadReadingSurface } from "@/components/thread/thread-reading-surface";
import {
  getVisibleContentText,
  PostActionsMenu,
} from "@/components/thread/post-actions-menu";
import { useAuth } from "@/lib/auth";
import { useThreadPermissions } from "@/components/thread/thread-permissions-context";
import { usePinPost } from "@/api/hooks/use-pin-post";
import { getApiErrorMessage } from "@/api/errors";
import { Badge } from "@/components/ui/badge";
import { WenyouIcon } from "@/components/ui/wenyou-icon";

interface ReplyDiscussionProps {
  rootPost: PostDetail;
  targetReplyId?: string;
  targetValidationPending?: boolean;
  onTargetRetry?: () => unknown;
  onTargetBack?: () => void;
  onClearTarget?: () => void;
}

export function ReplyDiscussion({
  rootPost,
  targetReplyId,
  targetValidationPending,
  onTargetRetry,
  onTargetBack,
  onClearTarget,
}: ReplyDiscussionProps) {
  const { user } = useAuth();
  const { isManager } = useThreadPermissions();
  const pinPost = usePinPost();
  const { session, open } = useThreadComposerSession();
  const originalFloorHref = getPostHref({
    threadId: rootPost.thread.id,
    postId: rootPost.id,
  });
  const composerAnchorId = getReplyComposerAnchorId(rootPost.id);
  const editAnchorId = `floor-edit:${rootPost.id}`;
  const rootContentId = `discussion-root-content-${rootPost.id}`;
  const isAuthor = user?.id === rootPost.authorId;
  const isEditing = session?.key === `edit:${rootPost.id}`;
  const isPinned = Boolean(rootPost.pinnedAt);

  const handleStartEdit = () => {
    void open({
      key: `edit:${rootPost.id}`,
      anchorId: editAnchorId,
      type: "edit",
      subthreadId: rootPost.subthreadId,
      postId: rootPost.id,
      version: rootPost.version,
      label: `编辑 #${rootPost.floorNumber ?? ""}`.trim(),
      initialContent: rootPost.content,
      diceRolls: rootPost.diceRolls,
      mediaDisplays: rootPost.mediaDisplays,
      mediaAudios: rootPost.mediaAudios,
    });
  };

  const handlePin = async () => {
    try {
      await pinPost.mutateAsync({ postId: rootPost.id, pinned: !isPinned });
      toast.success(isPinned ? "已取消置顶" : "已置顶到当前子贴");
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, "置顶操作失败，请稍后重试"));
    }
  };

  return (
    <ThreadReadingSurface id="reply-discussion-start" width="feed" className="scroll-mt-6">
      <h1 className="sr-only">{rootPost.thread.title}的楼层回复</h1>
      <div className="mx-3 flex min-w-0 items-center gap-2 text-sm text-muted-foreground sm:mx-6">
        <Link href={originalFloorHref} className="inline-flex min-h-8 shrink-0 items-center gap-1 hover:text-foreground">
          <ArrowLeft className="h-4 w-4" />
          返回原楼层
        </Link>
        <span aria-hidden="true">·</span>
        <Link href={`/threads/${rootPost.thread.id}`} className="truncate hover:text-foreground">
          {rootPost.thread.title}
        </Link>
        {rootPost.subthread.title.trim() !== rootPost.thread.title.trim() ? (
          <>
            <span aria-hidden="true">·</span>
            <span className="truncate" title={rootPost.subthread.title}>{rootPost.subthread.title}</span>
          </>
        ) : null}
      </div>

      <section className="px-4 py-4 sm:px-6 sm:py-5">
        <div className="mb-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              <ThreadPostAuthor author={rootPost.author} threadId={rootPost.thread.id} avatarClassName="h-9 w-9" />
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <div className="flex items-center gap-1.5">
                  <LevelBadge level={rootPost.author.level} />
                  {isPinned ? (
                    <Badge tone="brand" size="compact" className="gap-1">
                      <WenyouIcon id="status.pinned" className="size-3" />
                      置顶
                    </Badge>
                  ) : null}
                </div>
                <p className="text-xs text-muted-foreground">
                  #{rootPost.floorNumber} · <WenyouTime value={rootPost.editedAt ?? rootPost.createdAt} labelPrefix={rootPost.editedAt ? "编辑于" : undefined} />
                </p>
              </div>
            </div>
            {!isEditing ? (
              <PostActionsMenu
                postId={rootPost.id}
                triggerLabel="更多原楼层操作"
                menuLabel="原楼层操作"
                copyText={() => getVisibleContentText(rootContentId, rootPost.content)}
                copyContentId={rootContentId}
                copyHref={originalFloorHref}
                onEdit={isAuthor ? handleStartEdit : undefined}
                onPin={isManager ? () => void handlePin() : undefined}
                pinned={isPinned}
                pinPending={pinPost.isPending}
                moderationTarget={{
                  type: "post",
                  id: rootPost.id,
                  label: `楼层 #${rootPost.floorNumber ?? ""}`.trim(),
                }}
              />
            ) : null}
          </div>
        </div>
        <div>
          {isEditing ? (
            <ThreadComposerOutlet mentionIdentities={rootPost.mentionIdentities} anchorId={editAnchorId} />
          ) : (
            <div id={rootContentId}>
              <MarkdownContent allowTextFont mentionIdentities={rootPost.mentionIdentities} mediaDisplays={rootPost.mediaDisplays} mediaAudios={rootPost.mediaAudios}
                content={rootPost.content}
                diceRolls={rootPost.diceRolls}
                sourcePostId={rootPost.id}
              />
            </div>
          )}
        </div>
      </section>

      <section
        id="thread-reply-list-start"
        className="mt-2 scroll-mt-6"
        aria-label={`楼层回复，共 ${rootPost._count.replies} 条`}
      >
        <ReplyList
          postId={rootPost.id}
          parentFloorNumber={rootPost.floorNumber}
          variant="discussion"
          initialReplyCount={rootPost._count.replies}
          targetReplyId={targetReplyId}
          targetValidationPending={targetValidationPending}
          onTargetRetry={onTargetRetry}
          onTargetBack={onTargetBack}
          onClearTarget={onClearTarget}
        />
        <FloatingComposerDock sessionAnchorId={composerAnchorId}>
          <ReplyForm
            subthreadId={rootPost.subthreadId}
            parentPostId={rootPost.id}
            replyToPostId={rootPost.id}
            label={`回复 #${rootPost.floorNumber} ${threadAppearance(rootPost.author).name}`}
          />
        </FloatingComposerDock>
      </section>
    </ThreadReadingSurface>
  );
}
