"use client";

import { LoadError } from "@/components/shared/load-error";
import { LoadingState } from "@/components/shared/loading-state";
import { isListAccessError } from "@/lib/list-query-state";
import { ChevronDown, Loader2 } from "lucide-react";
import { startTransition, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  type MomentRootComment,
  useMomentCommentContext,
  useMomentComments,
} from "@/api/hooks/use-moments";
import { FloatingInputDock } from "@/components/shared/floating-input-dock";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { isContentUnavailableError } from "@/api/errors";
import { useContentAccessCache } from "@/api/hooks/use-content-access-cache";
import type { ReplyFilters, ReplyOrder } from "@/api/reply-query";
import { MomentCommentForm } from "@/components/moment/moment-comment-form";
import { MomentCommentThread } from "@/components/moment/moment-comment-thread";
import type { MomentReplyTarget } from "@/components/moment/moment-comment-types";
import { ChronologicalOrderToggle } from "@/components/shared/chronological-order-toggle";

export function MomentComments({
  momentId,
  canInteract = true,
}: {
  momentId: string;
  canInteract?: boolean;
}) {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const { clearMomentComments } = useContentAccessCache();
  const [order, setOrder] = useState<ReplyOrder>("NEWEST");
  const filters = useMemo<ReplyFilters>(() => ({ order }), [order]);
  const commentsQuery = useMomentComments(momentId, user?.id, filters);
  const commentPages = commentsQuery.isRefetching ? undefined : commentsQuery.data?.pages;
  const comments = useMemo(
    () => commentPages?.flatMap((page) => page.data) ?? [],
    [commentPages],
  );
  const [replyTarget, setReplyTarget] = useState<MomentReplyTarget>(null);
  const rootCommentParam = searchParams.get("comment");
  const replyParam = rootCommentParam ? searchParams.get("reply") : null;
  const targetCommentId = replyParam ?? rootCommentParam ?? undefined;
  const contextQuery = useMomentCommentContext(momentId, targetCommentId, user?.id);
  const targetUnavailable = Boolean(
    targetCommentId && isContentUnavailableError(contextQuery.error),
  );
  const contextValidating = Boolean(
    targetCommentId && (contextQuery.isFetching || contextQuery.isLoading),
  );
  const context = contextValidating || targetUnavailable || contextQuery.isError
    ? undefined
    : contextQuery.data;
  const focusedRoot = useMemo<MomentRootComment | null>(() => context ? {
    ...context.root,
    replyCount: context.replyCount,
    replies: context.target.parentCommentId ? [context.target] : [],
  } : null, [context]);
  const displayedComments = useMemo(() => {
    if (!focusedRoot || comments.some((comment) => comment.id === focusedRoot.id)) {
      return comments;
    }
    return [focusedRoot, ...comments];
  }, [comments, focusedRoot]);
  const focusedRootId = context?.root.id;
  const focusedCommentId = context?.target.id;
  const focusedReply = context?.target.parentCommentId ? context.target : undefined;
  const showCommentsLoading = (commentsQuery.isLoading || commentsQuery.isRefetching) &&
    displayedComments.length === 0;
  const accessError = isListAccessError(commentsQuery.error);
  const showCommentsError = commentsQuery.isError && (displayedComments.length === 0 || accessError);

  useEffect(() => {
    if (!targetCommentId || !targetUnavailable) return;
    clearMomentComments(momentId, { preserveActive: true });
  }, [clearMomentComments, momentId, targetCommentId, targetUnavailable]);

  return (
    <section id="comments" className="scroll-mt-6 pt-5" aria-label="动态回复">
      <div className="flex justify-end">
        <ChronologicalOrderToggle
          order={order}
          onOrderChange={(next) => {
            if (!targetCommentId) return setOrder(next);
            // 切序后只展示自然分页，避免旧通知目标被再次插入列表开头。
            const url = new URL(window.location.href);
            url.searchParams.delete("comment");
            url.searchParams.delete("reply");
            if (url.hash === `#moment-comment-${encodeURIComponent(targetCommentId)}`) url.hash = "";
            startTransition(() => {
              window.history.replaceState(null, "", url);
              setOrder(next);
            });
          }}
          accessibleName="评论排序"
        />
      </div>

      {targetCommentId && contextValidating && !targetUnavailable ? (
        <div className="mt-4 flex items-center justify-center gap-2 rounded-[var(--radius-control)] bg-muted/45 px-4 py-3 text-sm text-muted-foreground" role="status">
          <Loader2 className="size-4 animate-spin" />
          正在定位目标回复…
        </div>
      ) : null}

      {targetUnavailable || contextQuery.isError ? (
        <div
          className="mt-4 rounded-[var(--radius-card)] border border-border/70 bg-muted/35 px-4 py-3 text-center text-sm text-muted-foreground"
          role={targetUnavailable ? "status" : "alert"}
        >
          <p>{targetUnavailable ? "目标回复不存在或不可见" : "定位目标回复失败"}</p>
          {!targetUnavailable ? (
            <Button variant="ghost" size="sm" className="mt-1" onClick={() => void contextQuery.refetch()}>
              重试定位
            </Button>
          ) : null}
        </div>
      ) : null}

      {showCommentsLoading ? (
        <LoadingState label="" className="min-h-0 py-14" />
      ) : showCommentsError ? (
        <LoadError title="评论加载失败" onRetry={() => void commentsQuery.refetch()} className="py-10" />
      ) : displayedComments.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted-foreground">还没有评论</p>
      ) : (
        <div className="mt-4 divide-y divide-border/70">
          {displayedComments.map((comment) => (
            <MomentCommentThread
              key={`${comment.id}:${comment.id === focusedRootId ? focusedCommentId ?? "" : ""}`}
              momentId={momentId}
              comment={comment}
              authorId={filters.authorId}
              onReply={setReplyTarget}
              canInteract={canInteract}
              focusedCommentId={comment.id === focusedRootId ? focusedCommentId : undefined}
              focusedReply={comment.id === focusedRootId ? focusedReply : undefined}
            />
          ))}
        </div>
      )}

      {commentsQuery.isError && displayedComments.length > 0 && !accessError ? (
        <LoadError title="评论更新失败" onRetry={() => void commentsQuery.refetch()} className="py-6" />
      ) : null}
      {commentsQuery.hasNextPage && !commentsQuery.isError ? (
        <div className="flex justify-center py-4">
          <Button
            variant="ghost"
            size="sm"
            disabled={commentsQuery.isFetchingNextPage}
            onClick={() => void commentsQuery.fetchNextPage()}
          >
            {commentsQuery.isFetchingNextPage ? <Loader2 className="animate-spin" /> : <ChevronDown />}
            加载更多评论
          </Button>
        </div>
      ) : null}

      <FloatingInputDock slotPrefix="floating-moment-comment">
        {canInteract ? (
          <MomentCommentForm
            momentId={momentId}
            replyTarget={replyTarget}
            onCancelReply={() => setReplyTarget(null)}
          />
        ) : (
          <p className="w-full rounded-[var(--radius-control)] bg-background/95 px-4 py-3 text-sm text-muted-foreground backdrop-blur-xl">
            历史动态仅供阅读，不再接收新评论
          </p>
        )}
      </FloatingInputDock>
    </section>
  );
}
