/** 全站与帖内楼层搜索共用的结果列表和精确定位入口。 */

"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import type { useSearchPosts } from "@/api/hooks/use-search";
import { API_ERROR_CODE, hasApiErrorCode } from "@/api/errors";
import { isListAccessError } from "@/lib/list-query-state";
import { LoadingState } from "@/components/shared/loading-state";
import { EmptyState } from "@/components/shared/empty-state";
import { LoadError } from "@/components/shared/load-error";
import { getPostHref, getSubthreadHref } from "@/lib/post-navigation";
import { threadAppearance } from "@/lib/thread-identity";
import { formatMarkdownPreview } from "@/lib/markdown-preview";
import { Button } from "@/components/ui/button";

interface PostSearchResultListProps {
  query: ReturnType<typeof useSearchPosts>;
  context?: "global" | "thread";
  onSelect?: () => void;
}

export function PostSearchResultList({
  query,
  context = "global",
  onSelect,
}: PostSearchResultListProps) {
  const { data, isFetchingNextPage, isPlaceholderData, error } = query;
  const links = useMemo(
    () => data?.pages.flatMap((page) =>
      page.data.map((post) => (
        <Link
          key={post.id}
          href={post.kind === "BODY" ? getSubthreadHref(post.thread.id, post.subthread.id) : getPostHref({
            threadId: post.thread.id,
            postId: post.id,
            parentPostId: post.parentPostId,
          })}
          onClick={onSelect}
          className="block w-full rounded-[var(--radius-card)] border border-border bg-card p-4 transition-colors hover:bg-accent/20"
        >
          <p className="mb-1.5 line-clamp-2 text-sm text-foreground/90">
            {formatMarkdownPreview(post.content, { mentionIdentities: post.mentionIdentities })}
          </p>
          <p className="text-xs text-muted-foreground">
            {threadAppearance(post.author).name} · {post.kind === "BODY" ? "正文" : post.floorNumber != null
              ? `#${post.floorNumber}`
              : "楼中楼"} · {post.subthread.title}
            {context === "global" ? ` · ${post.thread.title}` : ""}
          </p>
        </Link>
      )),
    ),
    [data, context, onSelect],
  );

  if (query.isLoading) {
    return <LoadingState label="" className="min-h-0 py-16" />;
  }
  const canRetryPage = query.isFetchNextPageError && query.hasNextPage &&
    !!links?.length && !isPlaceholderData && !isListAccessError(error) &&
    !hasApiErrorCode(error, API_ERROR_CODE.INVALID_CURSOR);
  if (query.isError && !canRetryPage) {
    return <LoadError title="搜索失败" onRetry={() => void query.refetch()} />;
  }
  if (!links?.length) {
    return <EmptyState title={context === "thread" ? "本帖没有匹配的楼层" : "没有匹配的楼层内容"} />;
  }

  return (
    <div className="flex w-full flex-col gap-[var(--collection-card-gap)]">
      {links}
      {!isPlaceholderData && query.hasNextPage && (
        <div className="flex justify-center pt-2">
          <Button
            type="button"
            variant="outline"
            disabled={isFetchingNextPage}
            aria-live="polite"
            onClick={() => void query.fetchNextPage({ cancelRefetch: false })}
          >
            {isFetchingNextPage && (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            )}
            {canRetryPage && !isFetchingNextPage ? "加载失败，重试" : "加载更多楼层"}
          </Button>
        </div>
      )}
    </div>
  );
}
