/** 全站与帖内楼层搜索共用的结果列表和精确定位入口。 */

"use client";

import { useMemo, type MouseEvent } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import type { SearchPost, useSearchPosts } from "@/api/hooks/use-search";
import type { FloorOrder } from "@/api/floor-query";
import { API_ERROR_CODE, hasApiErrorCode } from "@/api/errors";
import { isListAccessError } from "@/lib/list-query-state";
import { LoadingState } from "@/components/shared/loading-state";
import { EmptyState } from "@/components/shared/empty-state";
import { LoadError } from "@/components/shared/load-error";
import { getPostHref, getSubthreadHref } from "@/lib/post-navigation";
import { threadAppearance } from "@/lib/thread-identity";
import { formatMarkdownPreview } from "@/lib/markdown-preview";
import { SearchText } from "./search-text";
import { rememberSearchMatch } from "@/hooks/use-search-match";
import { Button } from "@/components/ui/button";

export type PostSearchSelection = (post: SearchPost, event: MouseEvent<HTMLAnchorElement>, keyword: string) => void;

interface PostSearchResultListProps {
  keyword?: string;
  query: ReturnType<typeof useSearchPosts>;
  context?: "global" | "thread";
  onSelect?: PostSearchSelection;
  floorOrder?: FloorOrder;
}

export function PostSearchResultList({
  query,
  keyword,
  context = "global",
  onSelect,
  floorOrder,
}: PostSearchResultListProps) {
  const { data, isFetchingNextPage, isPlaceholderData, error } = query;
  const links = useMemo(
    () => data?.pages.flatMap((page) =>
      page.data.map((post) => (
        <Link
          key={post.id}
          href={post.kind === "BODY" ? getSubthreadHref(post.thread.id, post.subthread.id, undefined, floorOrder) : getPostHref({
            threadId: post.thread.id,
            postId: post.id,
            parentPostId: post.parentPostId,
            floorOrder,
          })}
          data-thread-search-result={context === "thread" && onSelect ? "" : undefined}
          prefetch={context === "thread" && !post.parentPostId ? false : undefined}
          onNavigate={onSelect ? undefined : () => {
            if (post.kind === "BODY") rememberSearchMatch("body", post.subthread.id, keyword);
            else rememberSearchMatch("post", post.id, keyword);
          }}
          onClick={onSelect && ((event) => {
            // 保留系统的新标签页、下载和辅助键行为，不扰动当前阅读位置。
            if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            onSelect(post, event, keyword ?? "");
          })}
          className={context === "thread"
            ? "block w-full min-w-0 px-2 py-3 [overflow-wrap:anywhere] hover:bg-muted focus-visible:bg-muted focus-visible:outline-offset-[-2px]"
            : "block w-full rounded-[var(--radius-card)] border border-border bg-card p-4 transition-colors hover:bg-accent/20"}
        >
          <p className="mb-1.5 line-clamp-2 text-sm text-foreground/90 [overflow-wrap:anywhere]">
            <SearchText
              text={formatMarkdownPreview(post.content, { mentionIdentities: post.mentionIdentities })}
              keyword={keyword}
              context={7}
            />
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
    [data, context, onSelect, floorOrder, keyword],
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
    return <EmptyState title={context === "thread" ? "本帖没有匹配的正文或楼层" : "没有匹配的正文或楼层"} />;
  }

  return (
    <div className={context === "thread"
      ? "flex w-full flex-col divide-y divide-border/60"
      : "flex w-full flex-col gap-[var(--collection-card-gap)]"}>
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
