"use client";

import { memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, ChevronRight, FolderArchive, Inbox, Loader2, MessageCircle } from "lucide-react";
import { useDirectDataGuard } from "./use-direct-data-guard";
import { canRetryNextPage } from "@/lib/list-query-state";
import { useAuth } from "@/lib/auth";
import {
  type DirectConversation,
  useDirectConversations,
} from "@/api/hooks/use-direct-conversations";
import { UserAvatar } from "@/components/shared/user-avatar";
import { WenyouTime } from "@/components/shared/wenyou-time";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Tooltip } from "@/components/ui/tooltip";
import { UnreadCountBadge } from "@/components/ui/unread-count-badge";
import { formatDirectMessagePreview } from "@/lib/internal-reference";

function previewText(conversation: DirectConversation) {
  if (!conversation.lastMessage) return "暂无消息";
  if (conversation.lastMessage.isRecalled) return "消息已撤回";
  if (conversation.lastMessage.contentPreview) {
    return formatDirectMessagePreview(conversation.lastMessage.contentPreview);
  }
  if (conversation.lastMessage.hasImage) return "[图片]";
  return "暂无消息";
}

function conversationTime(conversation: DirectConversation) {
  return new Date(conversation.lastMessageAt ?? conversation.createdAt).getTime();
}

function mergeConversations(...groups: DirectConversation[][]) {
  const unique = new Map<string, DirectConversation>();
  groups.flat().forEach((conversation) => unique.set(conversation.id, conversation));
  return [...unique.values()].sort((left, right) => {
    const timeDifference = conversationTime(right) - conversationTime(left);
    return timeDifference || right.id.localeCompare(left.id);
  });
}

const ConversationLink = memo(function ConversationLink({
  conversation,
  selected,
}: {
  conversation: DirectConversation;
  selected: boolean;
}) {
  const { otherUser, lastMessageAt } = conversation;
  const request = conversation.status === "PENDING"
    ? conversation.requestDirection === "INCOMING" ? "消息请求" : "等待接受"
    : null;
  return (
    <Tooltip content={otherUser.username} side="right">
      <Link
        aria-current={selected ? "page" : undefined}
        href={`/messages/${conversation.id}`}
        className={cn(
          "relative flex w-full flex-wrap gap-2 items-center px-2.5 py-3 motion-safe:transition-colors active:bg-accent/50 hover:bg-accent/25 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring @max-[9rem]:justify-center @max-[9rem]:gap-1 @max-[9rem]:px-1.5",
          selected && "bg-accent/45 before:absolute before:inset-y-3 before:left-0 before:w-0.5 before:bg-brand-strong hover:bg-accent/45",
        )}
      >
        <div className="relative shrink-0">
          <UserAvatar
            name={otherUser.username}
            src={otherUser.avatar}
            display={otherUser.avatarDisplay}
            className="size-8 @max-[9rem]:size-7"
          />
          <UnreadCountBadge count={conversation.unreadCount} className="absolute -right-1 -top-1 ring-1 ring-card" />
        </div>
        <div className="min-w-0 flex-1 @max-[9rem]:basis-full @max-[9rem]:text-center">
          <div className="flex items-baseline gap-1">
            <span className={cn("min-w-0 flex-1 truncate font-semibold", selected && "text-brand-strong")}>
              {otherUser.username}
            </span>
            {lastMessageAt && (
              <WenyouTime value={lastMessageAt} className="shrink-0 text-[0.6875rem] text-muted-foreground @max-[10rem]:sr-only" />
            )}
          </div>
          <p className={cn("mt-0.5 truncate text-xs", request ? "text-brand-strong" : "text-muted-foreground")}>
            {request && `${request} · `}{previewText(conversation)}
          </p>
        </div>
      </Link>
    </Tooltip>
  );
});

export function DirectConversationList({ selectedId, overview = false, children }: {
  selectedId?: string;
  overview?: boolean;
  children?: ReactNode;
}) {
  const { user } = useAuth();
  const [showArchived, setShowArchived] = useState(false);
  const folderButton = useRef<HTMLButtonElement>(null);
  const returnButton = useRef<HTMLButtonElement>(null);
  const listPane = useRef<HTMLDivElement>(null);
  const switchFolder = useRef(false);

  const openFolder = (archived: boolean) => {
    switchFolder.current = true;
    setShowArchived(archived);
  };

  useLayoutEffect(() => {
    if (!switchFolder.current) return;
    switchFolder.current = false;
    const trigger = showArchived ? returnButton.current : folderButton.current;
    if (listPane.current) listPane.current.scrollTop = 0;
    (trigger ?? listPane.current)?.focus({ preventScroll: true });
  }, [showArchived]);
  const inboxQuery = useDirectConversations("INBOX", user?.id, { poll: !showArchived });
  const requestsQuery = useDirectConversations("REQUESTS", user?.id, { poll: !showArchived });
  // 隐藏时仍首查一次以决定是否展示“已归档”入口，但不持续轮询。
  const archivedQuery = useDirectConversations("ARCHIVED", user?.id, { poll: showArchived });
  const scope = user?.id ?? "";
  const hideInbox = useDirectDataGuard(scope, inboxQuery);
  const hideRequests = useDirectDataGuard(scope, requestsQuery);
  const hideArchived = useDirectDataGuard(scope, archivedQuery);
  const inboxConversations = useMemo(
    () => hideInbox ? [] : inboxQuery.data?.pages.flatMap((page) => page.data) ?? [],
    [hideInbox, inboxQuery.data?.pages],
  );
  const requestConversations = useMemo(
    () => hideRequests ? [] : requestsQuery.data?.pages.flatMap((page) => page.data) ?? [],
    [hideRequests, requestsQuery.data?.pages],
  );
  const archivedConversations = useMemo(
    () => hideArchived ? [] : archivedQuery.data?.pages.flatMap((page) => page.data) ?? [],
    [hideArchived, archivedQuery.data?.pages],
  );
  const mainConversations = useMemo(
    () => mergeConversations(inboxConversations, requestConversations),
    [inboxConversations, requestConversations],
  );
  const hasArchivedFolder = archivedConversations.length > 0;
  const archiveFailed = !showArchived && !hasArchivedFolder && archivedQuery.isError;
  // 只有私聊首页需要合并空面板。首聊和详情即使列表为空也要保留右栏。
  const singlePane = overview && !showArchived && !mainConversations.length && !hasArchivedFolder;
  const activeQueries = showArchived
    ? [archivedQuery]
    : [inboxQuery, requestsQuery];
  const visibleQueries = singlePane ? [...activeQueries, archivedQuery] : activeQueries;
  const conversations = showArchived ? archivedConversations : mainConversations;
  const hasContent = conversations.length > 0 || (!showArchived && hasArchivedFolder);
  const isLoading = visibleQueries.some((query) => query.isLoading) ||
    (!showArchived && !mainConversations.length && archivedQuery.isLoading);
  const isError = visibleQueries.some((query) => query.isError);
  const hasNextPage = activeQueries.some((query) => query.hasNextPage);
  const isFetching = activeQueries.some((query) => query.isFetching);
  const isFetchingNextPage = activeQueries.some((query) => query.isFetchingNextPage);

  const retryFailed = () => {
    visibleQueries.forEach((query) => {
      if (!query.isError || query.isFetching) return;
      if (canRetryNextPage(query, query.data?.pages.length ?? 0)) void query.fetchNextPage();
      else void query.refetch();
    });
  };

  const fetchMore = () => {
    activeQueries.forEach((query) => {
      if (query.hasNextPage) void query.fetchNextPage();
    });
  };

  const list = (
    <aside
      aria-label={showArchived ? "已归档私聊" : "私聊列表"}
      className={cn(
        "@container flex min-h-0 w-full flex-col text-sm",
        !overview && "max-md:hidden",
        singlePane ? "col-span-full" : "border-r border-border/70 bg-muted/30",
      )}
    >
      {showArchived && (
        <Button
          ref={returnButton}
          type="button"
          variant="ghost"
          aria-label="返回聊天列表"
          className="h-11 w-full justify-start border-b border-border/60 px-3 text-muted-foreground @max-[9rem]:justify-center @max-[9rem]:px-1"
          onClick={() => openFolder(false)}
        >
          <ArrowLeft aria-hidden />
          <span>返回<span className="@max-[9rem]:sr-only">聊天列表</span></span>
        </Button>
      )}

      <div
        ref={listPane}
        tabIndex={-1}
        className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain focus-visible:outline-ring", singlePane && "grid place-items-center")}
      >
        {isLoading && !hasContent ? (
          <div role="status" aria-label="正在加载会话" className="flex justify-center py-12">
            <Loader2 aria-hidden className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : isError && !hasContent ? (
          <div className="flex flex-col items-center gap-2 px-1 py-10 text-center text-xs text-muted-foreground">
            <AlertCircle className="h-6 w-6" />
            会话加载失败
            <Button variant="outline" size="sm" onClick={retryFailed} disabled={visibleQueries.some((query) => query.isError && query.isFetching)}>
              重试
            </Button>
          </div>
        ) : singlePane ? (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-muted-foreground">
            <MessageCircle aria-hidden className="mb-1 size-10 opacity-40" />
            <p className="font-medium text-foreground">暂无私聊</p>
            <p className="text-pretty text-xs">在对方主页点击「私聊」即可开始对话</p>
          </div>
        ) : conversations.length === 0 && !hasArchivedFolder && !archiveFailed ? (
          <div className="flex flex-col items-center gap-2 px-1 py-10 text-center text-xs text-muted-foreground">
            <Inbox className="h-7 w-7" />
            {showArchived ? "暂无归档会话" : "暂无私聊"}
          </div>
        ) : (
          <div>
            {archiveFailed && (
              <button
                type="button"
                aria-label="重试加载已归档私聊"
                disabled={archivedQuery.isFetching}
                onClick={() => void archivedQuery.refetch()}
                className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-1 border-b border-border/60 px-3 py-2 hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring @max-[9rem]:justify-center @max-[9rem]:px-1"
              >
                <span className="text-xs text-muted-foreground">归档加载失败</span>
                <span className="text-xs text-brand-strong">重试</span>
              </button>
            )}
            {!showArchived && hasArchivedFolder && (
              <button
                ref={folderButton}
                type="button"
                className="flex min-h-11 w-full items-center gap-2 border-b border-border/60 px-3 text-left text-muted-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring @max-[9rem]:justify-center @max-[9rem]:gap-1 @max-[9rem]:px-1"
                onClick={() => openFolder(true)}
              >
                <FolderArchive aria-hidden className="size-4 shrink-0" />
                <span className="whitespace-nowrap">已归档</span>
                <span className="ml-auto whitespace-nowrap text-xs tabular-nums @max-[9rem]:sr-only">
                  {archivedConversations.length}{archivedQuery.hasNextPage ? "+" : ""}<span className="sr-only"> 个会话</span>
                </span>
                <ChevronRight aria-hidden className="size-3.5 shrink-0 @max-[9rem]:hidden" />
              </button>
            )}
            {conversations.map((conversation) => (
              <ConversationLink
                key={conversation.id}
                conversation={conversation}
                selected={selectedId === conversation.id}
              />
            ))}
            {isError && (
              <Button variant="ghost" size="sm" className="w-full px-1" onClick={retryFailed} disabled={isFetching}>
                更新失败，重试
              </Button>
            )}
            {isLoading && <div role="status" className="py-2 text-center text-xs text-muted-foreground">加载中…</div>}
          </div>
        )}
      </div>

      {hasNextPage && !isError && (
        <div className="border-t border-border/60 p-1 text-xs">
          <Button
            variant="ghost"
            size="sm"
            className="w-full px-1"
            disabled={isFetching}
            onClick={fetchMore}
          >
            {isFetchingNextPage ? "加载中…" : "加载更多"}
          </Button>
        </div>
      )}
    </aside>
  );
  return <>{list}{!singlePane && <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col [&>*]:flex-1", overview && "max-md:hidden")}>{children}</div>}</>;
}
