/** 搜索结果展示：四个 Tab 独立惰性加载，动态与楼层支持游标分页。 */

"use client";

import { useQueryState } from "nuqs";
import { searchTabParser } from "@/lib/url-state";
import { SearchText } from "./search-text";
import { Button } from "@/components/ui/button";
import { useSearchReturn } from "@/hooks/use-search-return";
import { rememberSearchMatch } from "@/hooks/use-search-match";
import Link from "next/link";
import { FileText, Images, MessageSquare, Users } from "lucide-react";
import {
  isPostSearchKeywordValid,
  useSearchPosts,
  useSearchThreads,
  useSearchUsers,
  useSearchMoments,
} from "@/api/hooks/use-search";
import { EmptyState } from "@/components/shared/empty-state";
import { LoadError } from "@/components/shared/load-error";
import { LoadingState } from "@/components/shared/loading-state";
import { UserAvatar } from "@/components/shared/user-avatar";
import { PostSearchResultList } from "@/components/search/post-search-result-list";
import { ListRefreshIndicator } from "@/components/shared/list-refresh-indicator";
import { MomentMasonry } from "@/components/moment/moment-masonry";
import { useAuth } from "@/lib/auth";
import { ThreadList } from "@/components/thread/thread-list";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type SearchTab = "moments" | "threads" | "posts" | "users";

interface SearchResultsProps {
  keyword: string;
}

export function SearchResults({ keyword }: SearchResultsProps) {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useQueryState("tab", searchTabParser);
  const postKeywordValid = isPostSearchKeywordValid(keyword);
  const threadsQuery = useSearchThreads(keyword, activeTab === "threads", user?.id);
  const usersQuery = useSearchUsers(keyword, activeTab === "users", user?.id);
  const postsQuery = useSearchPosts(
    keyword,
    activeTab === "posts" && postKeywordValid,
    user?.id,
  );
  const momentsQuery = useSearchMoments(keyword, activeTab === "moments" && postKeywordValid, user?.id);
  const threads = threadsQuery.data?.pages.flatMap((page) => page.data) ?? [];
  const moments = momentsQuery.data?.pages.flatMap((page) => page.data) ?? [];
  const activeQuery = { moments: momentsQuery, threads: threadsQuery, posts: postsQuery, users: usersQuery }[activeTab];
  const isRefreshing = activeQuery.isPlaceholderData;
  const rememberPosition = useSearchReturn(keyword, activeTab, user?.id, !!activeQuery.data && !isRefreshing);
  const highlight = isRefreshing ? undefined : keyword;

  const shortKeyword = (
    <div className="flex flex-wrap items-center justify-center gap-2 py-12">
      <p className="w-full text-center text-sm text-muted-foreground" role="status">
        {activeTab === "moments" ? "动态" : "正文及楼层"}搜索至少需要 2 个字符
      </p>
      <Button variant="outline" onClick={() => void setActiveTab("threads")}>搜主题</Button>
      <Button variant="outline" onClick={() => void setActiveTab("users")}>搜用户</Button>
    </div>
  );

  const tabs = [
    {
      value: "moments" as const,
      label: "动态",
      icon: Images,
    },
    {
      value: "threads" as const,
      label: "主题",
      icon: MessageSquare,
    },
    {
      value: "posts" as const,
      label: "楼层",
      icon: FileText,
    },
    {
      value: "users" as const,
      label: "用户",
      icon: Users,
    },
  ];

  return (
    <Tabs
      value={activeTab}
      onValueChange={(value) => void setActiveTab(value as SearchTab)}
      onClickCapture={rememberPosition}
      className="relative w-full min-w-0 gap-0"
      aria-busy={isRefreshing || undefined}
    >
      {isRefreshing && activeTab !== "threads" && <ListRefreshIndicator />}
      <TabsList
        aria-label="搜索结果分类"
        className="grid h-10 w-full grid-cols-4 gap-1 rounded-[var(--radius-control)] bg-muted p-1"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <TabsTrigger
              key={tab.value}
              value={tab.value}
              aria-label={tab.value === "posts" ? "楼层，搜索正文及楼层" : tab.label}
              className="min-w-0 gap-0 rounded-[var(--radius-control)] px-0 text-sm sm:gap-1.5 sm:px-2 font-medium data-active:ring-1 data-active:ring-border"
            >
              <Icon aria-hidden className="hidden h-4 w-4 shrink-0 sm:block" />
              <span className="truncate">{tab.label}</span>
            </TabsTrigger>
          );
        })}
      </TabsList>

      {keyword && (
        <>
          <TabsContent value="moments" className="mt-4 w-full min-w-0">
            {!postKeywordValid ? shortKeyword : (
              <MomentMasonry
                searchKeyword={highlight}
                moments={moments}
                maxLanes={3}
                isLoading={momentsQuery.isLoading}
                error={momentsQuery.error}
                hasNextPage={!isRefreshing && !!momentsQuery.hasNextPage}
                isFetchingNextPage={!isRefreshing && momentsQuery.isFetchingNextPage}
                onLoadMore={() => void momentsQuery.fetchNextPage()}
                onRetry={() => void momentsQuery.refetch()}
                emptyTitle="没有匹配的动态"
              />
            )}
          </TabsContent>

          <TabsContent value="threads" className="mt-4 w-full min-w-0">
            <div className="block w-full">
              <ThreadList
                threads={threads}
                searchKeyword={highlight}
                hasNextPage={!isRefreshing && !!threadsQuery.hasNextPage}
                isFetchingNextPage={!isRefreshing && threadsQuery.isFetchingNextPage}
                isLoading={threadsQuery.isLoading}
                isRefreshing={activeTab === "threads" && !!threadsQuery.isPlaceholderData}
                error={threadsQuery.error}
                onLoadMore={() => void threadsQuery.fetchNextPage()}
                onRetry={() => void threadsQuery.refetch()}
                emptyTitle="没有匹配的主题帖"
                errorTitle="搜索失败"
              />
            </div>
          </TabsContent>

          <TabsContent value="posts" className="mt-4 w-full min-w-0">
            {!postKeywordValid ? shortKeyword : (
              <PostSearchResultList keyword={highlight} query={postsQuery} />
            )}
          </TabsContent>

          <TabsContent value="users" className="mt-4 w-full min-w-0">
            {usersQuery.isLoading ? (
              <LoadingState label="" className="min-h-0 py-16" />
            ) : usersQuery.isError ? (
              <LoadError title="搜索失败" onRetry={() => void usersQuery.refetch()} />
            ) : !usersQuery.data || usersQuery.data.length === 0 ? (
              <EmptyState title="没有匹配的用户" />
            ) : (
              <div className="flex w-full flex-col gap-[var(--collection-card-gap)]">
                {usersQuery.data.map((user) => (
                  <Link
                    key={user.id}
                    href={`/users/${user.id}`}
                    onNavigate={() => rememberSearchMatch("user", user.id, highlight)}
                    className="flex w-full items-center gap-3 rounded-[var(--radius-card)] border border-border bg-card p-4 transition-colors hover:bg-accent/20"
                  >
                    <UserAvatar
                      name={user.username}
                      src={user.avatar} display={user.avatarDisplay}
                      className="h-10 w-10"
                    />
                    <div className="min-w-0">
                      <h3 className="break-words text-sm font-semibold text-foreground">
                        <SearchText text={user.username} keyword={highlight} />
                      </h3>
                      {user.bio && (
                        <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                          <SearchText text={user.bio} keyword={highlight} context={5} />
                        </p>
                      )}
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </TabsContent>
        </>
      )}
    </Tabs>
  );
}
