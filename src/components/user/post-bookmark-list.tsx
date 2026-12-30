"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { usePostBookmarkAction, usePostBookmarks } from "@/api/hooks/use-post-bookmarks";
import { getApiErrorMessage } from "@/api/errors";
import { getPostHref } from "@/lib/post-navigation";
import { getAuthSnapshot } from "@/lib/auth-store";
import { canRetryNextPage } from "@/lib/list-query-state";
import { Button } from "@/components/ui/button";
import { StackList, StackListRow } from "@/components/ui/stack-list";
import { EmptyState } from "@/components/shared/empty-state";
import { ListPaginationFooter } from "@/components/shared/list-pagination-footer";
import { LoadError } from "@/components/shared/load-error";
import { LoadingState } from "@/components/shared/loading-state";
import { WenyouTime } from "@/components/shared/wenyou-time";

export function PostBookmarkList({ viewer }: { viewer: string }) {
  const router = useRouter();
  const query = usePostBookmarks(viewer);
  const action = usePostBookmarkAction(viewer);
  const rows = query.data?.pages.flatMap(page => page.data) ?? [];
  const busy = query.isFetching || action.isPending;
  if (query.isError && !canRetryNextPage(query, rows.length)) {
    return <LoadError title="楼层收藏加载失败" onRetry={() => void query.refetch()} />;
  }
  if (!query.isFetchedAfterMount || query.isLoading) return <LoadingState label="加载楼层收藏" />;
  if (!rows.length && !query.hasNextPage) return <EmptyState title="暂无楼层收藏" />;
  return <section aria-label="楼层收藏">
    <StackList role="list" aria-label="收藏的楼层和回复">
      {rows.map(row => {
        const number = row.floorNumber == null ? "楼层" : `第 ${row.floorNumber} 楼`;
        const reply = row.parentPostId ? (row.replyNumber == null ? " · 回复" : ` · 第 ${row.replyNumber} 条回复`) : "";
        const onError = (error: unknown) => toast.error(getApiErrorMessage(error, "操作失败，请重试"));
        return <StackListRow key={row.postId} role="listitem" className="flex flex-col gap-2">
          <button type="button" disabled={busy} className="min-w-0 text-left [overflow-wrap:anywhere] focus-visible:outline-ring"
            onClick={() => action.mutate({ postId: row.postId, action: "verify" }, {
              onError,
              onSuccess: state => {
                if (getAuthSnapshot().user?.id !== viewer) return;
                if (state.isBookmarked) router.push(getPostHref(row));
                else toast.error("该收藏已失效");
              },
            })}>
            <span className="block text-sm font-semibold">{row.threadTitle}</span>
            <span className="block text-xs text-muted-foreground">{row.subthreadTitle} · {number}{reply}</span>
            {row.preview && <span className="mt-2 line-clamp-3 text-sm">{row.preview}</span>}
          </button>
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <WenyouTime value={row.createdAt} />
            <Button size="compact" variant="ghost" disabled={busy}
              onClick={() => action.mutate({ postId: row.postId, action: "remove" }, { onError })}>取消收藏</Button>
          </div>
        </StackListRow>;
      })}
    </StackList>
    {(query.hasNextPage || (query.data?.pages.length ?? 0) > 1) && <ListPaginationFooter query={query} />}
  </section>;
}
