/** 独立楼中楼阅读页：加载原楼层上下文与分页回复 */

"use client";

import { useEffect } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { AlertCircle } from "lucide-react";
import { usePost } from "@/api/hooks/use-post";
import { isContentUnavailableError } from "@/api/errors";
import { useContentAccessCache } from "@/api/hooks/use-content-access-cache";
import { ReplyDiscussion } from "@/components/thread/reply-discussion";
import { ThreadComposerProvider } from "@/components/thread/thread-composer-context";
import { useThreadComposerNavigation } from "@/components/thread/use-thread-composer-navigation";
import { ThreadPermissionsProvider } from "@/components/thread/thread-permissions-context";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { PageShell } from "@/components/layout/page-shell";
import { PageRouteFallback } from "@/components/layout/page-route-fallback";
import { DiscussionTargetRouteFallback } from "@/components/thread/discussion-target-mask";

export default function ReplyDiscussionPage() {
  const params = useParams<{ id: string }>();
  return (
    <ThreadComposerProvider threadId={params.id}>
      <ThreadPermissionsProvider threadId={params.id}>
        <ReplyDiscussionPageContent />
      </ThreadPermissionsProvider>
    </ThreadComposerProvider>
  );
}

function ReplyDiscussionPageContent() {
  const params = useParams<{ id: string; postId: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { clearPost, clearThread } = useContentAccessCache();
  const { isInitialized } = useAuth();
  const { close: closeComposer } = useThreadComposerNavigation();
  const focusedReplyId = searchParams.get("post") ?? undefined;
  const rootPostQuery = usePost(params.postId);
  const focusedReplyQuery = usePost(focusedReplyId);
  const { data: rootPost, isLoading, error } = rootPostQuery;
  const { data: focusedReply } = focusedReplyQuery;

  const awaitingRootValidation =
    (rootPostQuery.isFetching || rootPostQuery.isPaused) && !rootPostQuery.isFetchedAfterMount;
  const awaitingFocusedValidation = Boolean(
    focusedReplyId &&
      (focusedReplyQuery.isFetching || focusedReplyQuery.isPaused) &&
      !focusedReplyQuery.isFetchedAfterMount,
  );

  // 详情的两个请求可能先后返回。旧缓存不能替新响应判定归属并清除草稿。
  const rootValidated = isInitialized && !awaitingRootValidation && !error;
  const invalidRoot = Boolean(
    rootValidated && rootPost &&
      (rootPost.id !== params.postId ||
        rootPost.thread.id !== params.id ||
        rootPost.parentPostId !== null ||
        rootPost.kind !== "FLOOR" ||
        rootPost.floorNumber === null),
  );
  const invalidFocusedReply = Boolean(
    rootValidated && !invalidRoot && !awaitingFocusedValidation && !focusedReplyQuery.error &&
      focusedReplyId &&
      focusedReply &&
      rootPost &&
      (focusedReply.id !== focusedReplyId ||
        focusedReply.thread.id !== params.id ||
        focusedReply.subthreadId !== rootPost.subthreadId ||
        focusedReply.parentPostId !== rootPost.id ||
        focusedReply.kind !== "FLOOR" ||
        focusedReply.floorNumber !== null),
  );
  const rootUnavailable = isContentUnavailableError(error) || invalidRoot;
  const focusedReplyUnavailable = Boolean(
    focusedReplyId &&
      (isContentUnavailableError(focusedReplyQuery.error) || invalidFocusedReply),
  );

  useEffect(() => {
    if (!rootUnavailable) return;
    void closeComposer({ force: true });
    clearThread(params.id, { preserveActive: true });
  }, [clearThread, closeComposer, params.id, rootUnavailable]);

  useEffect(() => {
    if (!focusedReplyId || !focusedReplyUnavailable) return;
    void closeComposer({ force: true });
    clearPost(focusedReplyId, { preserveActive: true });
  }, [
    closeComposer,
    clearPost,
    focusedReplyId,
    focusedReplyUnavailable,
  ]);

  if (isLoading || awaitingRootValidation || awaitingFocusedValidation || !isInitialized) {
    return focusedReplyId ? <DiscussionTargetRouteFallback /> : <PageRouteFallback variant="discussion" />;
  }

  if (
    error ||
    invalidRoot ||
    focusedReplyQuery.error ||
    invalidFocusedReply ||
    (focusedReplyId && !focusedReply) ||
    !rootPost
  ) {
    return (
      <PageShell width="content" className="py-12">
        <Card appearance="content">
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <AlertCircle className="h-9 w-9 text-muted-foreground" />
            <h1 className="text-lg font-semibold">讨论不存在或无法访问</h1>
            <p className="text-sm text-muted-foreground">原楼层可能已删除，或你没有查看该主题帖的权限。</p>
            {!rootUnavailable && !focusedReplyUnavailable ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void rootPostQuery.refetch();
                  if (focusedReplyId) void focusedReplyQuery.refetch();
                }}
              >
                重试
              </Button>
            ) : null}
          </CardContent>
        </Card>
      </PageShell>
    );
  }

  return (
    <ReplyDiscussion
      rootPost={rootPost}
      targetReplyId={focusedReplyId}
      targetValidationPending={Boolean(
        focusedReplyId && focusedReplyQuery.isFetching,
      )}
      onTargetRetry={() => Promise.all([
        rootPostQuery.refetch(),
        focusedReplyId ? focusedReplyQuery.refetch() : undefined,
      ])}
      onTargetBack={() => router.back()}
      onClearTarget={() => {
        const url = new URL(window.location.href);
        url.searchParams.delete("post");
        window.history.replaceState(null, "", url);
      }}
    />
  );
}
