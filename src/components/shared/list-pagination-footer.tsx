"use client";

import { useCallback } from "react";
import type { UseInfiniteQueryResult } from "@tanstack/react-query";
import { ChevronDown, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useInfiniteScroll } from "@/hooks/use-infinite-scroll";

type Pagination = Pick<UseInfiniteQueryResult,
  "hasNextPage" | "isFetching" | "isFetchingNextPage" | "isFetchNextPageError" | "fetchNextPage"
>;

export function ListPaginationFooter({ query }: { query: Pagination }) {
  const { hasNextPage, isFetching, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = query;
  const loadMore = useCallback(() => {
    void fetchNextPage({ cancelRefetch: false });
  }, [fetchNextPage]);
  const sentinelRef = useInfiniteScroll({
    hasNextPage: hasNextPage && !isFetchNextPageError,
    isFetchingNextPage: isFetching || isFetchingNextPage,
    onLoadMore: loadMore,
  });

  return (
    <div ref={sentinelRef} className="flex items-center justify-center py-2" aria-live="polite">
      {!hasNextPage ? (
        <span className="text-xs text-muted-foreground">没有更多了</span>
      ) : (
        <Button
          type="button"
          variant={isFetchNextPageError ? "outline" : "ghost"}
          size="sm"
          onClick={loadMore}
          disabled={isFetching || isFetchingNextPage}
          className="text-xs"
        >
          {isFetchingNextPage ? (
            <><Loader2 className="mr-1 h-4 w-4 animate-spin" />正在加载更多</>
          ) : isFetchNextPageError ? "加载失败，重试" : (
            <><ChevronDown className="mr-1 h-3.5 w-3.5" />加载更多</>
          )}
        </Button>
      )}
    </div>
  );
}
