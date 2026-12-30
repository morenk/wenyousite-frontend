/** 主题帖卡片组件：展示标题、分类、状态、作者、预览、成员/楼层数 */

"use client";

import { createContext, memo, useContext } from "react";
import { SearchText } from "@/components/search/search-text";
import { rememberSearchMatch } from "@/hooks/use-search-match";
import Link from "next/link";
import { CONTENT_PRESENTATION } from "@wenyousite/foundation/collections";
import { WenyouIcon } from "@/components/ui/wenyou-icon";
import { formatMarkdownPreview } from "@/lib/markdown-preview";
import { THREAD_STATUS_META } from "@/lib/thread-presentation";
import { UserAvatar } from "@/components/shared/user-avatar";
import { WenyouTime } from "@/components/shared/wenyou-time";
import { WenyouCount } from "@/components/shared/wenyou-count";
import type { ThreadCardData } from "@/api/hooks/use-threads";
import { useThreadPrefetchIntent } from "@/hooks/use-thread-prefetch-intent";
import { TopicTagLink } from "./topic-tag-link";
import { LevelBadge } from "@/components/shared/level-badge";
import { formatWenyou } from "@/lib/wenyou";
import { Badge } from "@/components/ui/badge";
import { stackListRowVariants } from "@/components/ui/stack-list";
import { ThreadCategoryBadge } from "./thread-category";
import { ThreadCover } from "./thread-cover";
import { cn } from "@/lib/utils";
import styles from "./thread-card.module.css";

export type ThreadCardViewData = ThreadCardData;

export const HomeRelationships = createContext(false);

function ThreadRelationships({ thread }: { thread: ThreadCardData }) {
  const enabled = useContext(HomeRelationships);
  if (!enabled) return null;
  return <>
    {thread.isParticipating && <Badge tone="brand" size="compact">已参与</Badge>}
    {thread.isSubscribed && <Badge tone="brand" size="compact">已订阅</Badge>}
  </>;
}

interface ThreadCardProps {
  thread: ThreadCardViewData;
  searchKeyword?: string;
  prioritizeCover?: boolean;
}

export const ThreadCard = memo(function ThreadCard({ thread, prioritizeCover, searchKeyword }: ThreadCardProps) {
  const prefetchIntent = useThreadPrefetchIntent(thread.defaultSubthread?.id);
  const coverImage = thread.coverImages[0] ?? null;
  const formattedPreview = formatMarkdownPreview(thread.preview);
  const preview = coverImage
    ? formattedPreview.replace(/\[图片\]/gu, " ").replace(/\s{2,}/gu, " ").trim()
    : formattedPreview;
  const topicTags = thread.topicTags;

  return (
    <article
      role="listitem"
      data-category={thread.category}
      data-content-purpose={CONTENT_PRESENTATION.list.purpose}
      data-content-surface={CONTENT_PRESENTATION.list.surface}
      className={cn(stackListRowVariants(), styles.container)}
    >
      <div className="flex gap-3.5">
        <div className={cn("min-w-0 flex-1", styles.content)}>
          <div className={cn("flex flex-wrap items-center justify-between gap-x-3 gap-y-2", styles.metadata)}>
            <div className="flex min-w-0 flex-1 basis-56 items-center gap-2 font-utility text-xs text-muted-foreground">
              <UserAvatar
                name={thread.owner.username}
                src={thread.owner.avatar} display={thread.owner.avatarDisplay}
                className="size-8 shrink-0"
                textClassName="text-xs"
              />
              <span className="truncate text-sm font-medium text-foreground">
                {thread.owner.username}
              </span>
              <LevelBadge level={thread.owner.level} className="shrink-0 rounded-[var(--radius-compact)] px-1" />
              <WenyouTime value={thread.updatedAt} className="shrink-0" />
            </div>

            <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-x-3 gap-y-1">
              <ThreadCategoryBadge
                category={thread.category}
                categoryInfo={thread.categoryInfo}
                size="compact"
                className="max-w-full truncate bg-transparent px-0 font-medium"
              />
              <Badge
                tone={THREAD_STATUS_META[thread.status].badgeTone}
                className="gap-1.5 bg-transparent px-0 font-medium before:size-1.5 before:rounded-full before:bg-current"
                size="compact"
              >
                {THREAD_STATUS_META[thread.status].label}
              </Badge>
              <ThreadRelationships thread={thread} />
              {thread.visibility === "PRIVATE" && (
                <Badge tone="warning" size="compact" className="gap-1">
                  <WenyouIcon id="action.lock" className="h-3 w-3" />
                  私密帖
                </Badge>
              )}
              {thread.pinned && (
                <Badge tone="brand" size="compact" className="bg-transparent px-0 text-brand-strong">
                  置顶
                </Badge>
              )}
            </div>
          </div>

          <h3 className="mt-3 break-words text-lg font-semibold leading-7 text-foreground line-clamp-2">
            <Link
              href={`/threads/${thread.id}`}
              aria-label={`查看主题帖：${thread.title}`}
              {...prefetchIntent}
              onNavigate={searchKeyword ? () => rememberSearchMatch("thread", thread.id, searchKeyword) : undefined}
              className="after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring/40"
            >
              <SearchText text={thread.title} keyword={searchKeyword} context={7} />
            </Link>
          </h3>

          {coverImage && (
            <ThreadCover image={coverImage} media={thread.coverMedia} prioritizePoster={prioritizeCover} />
          )}

          {preview && (
            <p className="mt-3 text-sm leading-6 text-muted-foreground line-clamp-2">
              <SearchText text={preview} keyword={searchKeyword} context={7} />
            </p>
          )}

          {topicTags.length > 0 && (
            <div data-slot="thread-card-tags" className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
              {topicTags.map(({ tag }) => (
                <TopicTagLink key={tag.id} tag={tag} className="relative z-10" />
              ))}
            </div>
          )}

          <div data-slot="thread-card-metrics" className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 font-utility text-xs tabular-nums text-muted-foreground">
            <span className="flex items-center gap-1">
              <WenyouIcon id="metric.players" className="size-4" />
              <WenyouCount value={thread._count.players} label="玩家" />
            </span>
            <span className="flex items-center gap-1">
              <WenyouIcon id="metric.replies" className="size-4" />
              <WenyouCount value={thread._count.posts} label="楼层" />
            </span>
            <span className="flex items-center gap-1" title="累计获得温油">
              <WenyouIcon id="metric.tips" className="size-4" />
              {formatWenyou(thread.tipTotal)} 升
            </span>
          </div>
        </div>
      </div>
    </article>
  );
});
