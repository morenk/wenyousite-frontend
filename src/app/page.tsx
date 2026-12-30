/** 首页：主题帖列表，支持分类筛选和滚动加载 */

"use client";

import { useMemo } from "react";
import { useQueryStates } from "nuqs";
import { useThreads } from "@/api/hooks/use-threads";
import type { ThreadSort, ThreadStatusFilter } from "@/api/hooks/use-threads";
import { HomeRelationships } from "@/components/thread/thread-card";
import { useViewerScope } from "@/api/use-viewer-scope";
import { useReadingViewer } from "@/components/layout/reading-viewer";
import { ThreadList } from "@/components/thread/thread-list";
import { CategoryTabs } from "@/components/thread/category-tabs";
import { ThreadFilters } from "@/components/thread/thread-filters";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/layout/page-header";
import { homeFilterParsers } from "@/lib/url-state";
import { MobileHomeHeader } from "@/components/layout/mobile-navigation";

export default function HomePage() {
  const viewer = useReadingViewer();
  const scope = useViewerScope();
  const [{ category, sort, status }, setFilters] = useQueryStates(
    homeFilterParsers,
    { history: "push", shallow: true },
  );

  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading,
    isPlaceholderData,
    error,
    refetch,
  } = useThreads({
    category: category ?? undefined,
    sort,
    status: status ?? undefined,
  });

  const threads = useMemo(
    () => data?.pages.flatMap((page) => page?.data ?? []) ?? [],
    [data],
  );

  return (
    <PageShell width="feed" className="py-8">
      <main data-slot="home-feed" className="min-w-0">
        <MobileHomeHeader />
        <PageHeader
          className="mobile-feed-header"
          title="发现主题帖"
          variant="compact"
          purpose="functional"
          toolbar={
            <div className="flex flex-col gap-1 md:flex-row md:items-center md:gap-2.5">
              <CategoryTabs
                selected={category ?? undefined}
                onChange={(nextCategory) => setFilters({ category: nextCategory ?? null })}
              />

              <ThreadFilters
                sort={sort}
                status={status ?? undefined}
                onSortChange={(nextSort: ThreadSort) => setFilters({ sort: nextSort })}
                onStatusChange={(nextStatus: ThreadStatusFilter | undefined) =>
                  setFilters({ status: nextStatus ?? null })
                }
              />
            </div>
          }
        />

        <HomeRelationships.Provider value={!!viewer && viewer === scope}>
          <ThreadList
            prioritizeFirstCover
            threads={threads}
            hasNextPage={!!hasNextPage}
            isFetchingNextPage={isFetchingNextPage}
            isLoading={isLoading}
            isRefreshing={isPlaceholderData}
            error={error}
            onLoadMore={() => fetchNextPage()}
            onRetry={() => refetch()}
          />
        </HomeRelationships.Provider>
      </main>
    </PageShell>
  );
}
