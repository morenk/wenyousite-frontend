"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { elementScroll, useVirtualizer } from "@tanstack/react-virtual";
import { Archive, ArchiveRestore, ArrowDown, Ban, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { useDirectConversation } from "@/api/hooks/use-direct-conversations";
import { useDirectMessages } from "@/api/hooks/use-direct-messages";
import { useDirectMessageActions } from "@/api/hooks/use-direct-message-actions";
import { useBlockActions } from "@/api/hooks/use-block-actions";
import { getApiErrorMessage } from "@/api/errors";
import { DirectMessageBubble } from "@/components/message/direct-message-bubble";
import { ConversationLoading } from "@/components/message/conversation-loading";
import { DirectMessageComposer } from "@/components/message/direct-message-composer";
import { UserAvatar } from "@/components/shared/user-avatar";
import { WenyouTime } from "@/components/shared/wenyou-time";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { canRetryNextPage } from "@/lib/list-query-state";
import { useRelationshipActionScope } from "@/lib/use-relationship-action-scope";
import { useConfirm } from "@/components/ui/confirm-provider";
import {
  shouldShowDirectMessageTime,
} from "@/lib/direct-message-timeline";

const LATEST_THRESHOLD = 80;

export function DirectConversationPanel({ conversationId }: { conversationId: string }) {
  const { user } = useAuth();
  const confirmAction = useConfirm();
  const conversationQuery = useDirectConversation(conversationId, user?.id);
  const history = useDirectMessages(conversationId, user?.id);
  const targetScope = JSON.stringify([user?.id, conversationId]);
  const observedTarget = conversationQuery.data?.otherUser.id;
  const [knownTarget, setKnownTarget] = useState({ scope: targetScope, id: observedTarget ?? "" });
  if (knownTarget.scope !== targetScope || (observedTarget && knownTarget.id !== observedTarget)) {
    setKnownTarget({ scope: targetScope, id: observedTarget ?? "" });
  }
  // 仅保留本会话的目标 ID；缓存重置失败时仍能只读核实，不保留被屏蔽内容。
  const otherUserId = observedTarget ?? (knownTarget.scope === targetScope ? knownTarget.id : "");
  const actions = useDirectMessageActions(conversationId, user?.id, otherUserId);
  const blockActions = useBlockActions(otherUserId);
  const beginActionScope = useRelationshipActionScope(JSON.stringify([user?.id, conversationId, otherUserId]));
  const [now, setNow] = useState(0);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const showJumpToLatestRef = useRef(false);
  const expectedTopRef = useRef<number | undefined>(undefined);
  const hasScrolledRef = useRef(false);
  const activeConversationIdRef = useRef(conversationId);
  const previousLatestMessageIdRef = useRef<string | undefined>(undefined);
  const markedReadRef = useRef<string | undefined>(undefined);

  const conversation = conversationQuery.data;
  const historyOffset = history.hasNextPage ? 1 : 0;
  const getScrollElement = useCallback(() => scrollContainerRef.current, []);
  const getItemKey = useCallback((index: number) => {
    if (historyOffset && index === 0) return "load-older-messages";
    return history.messages[index - historyOffset]?.id ?? index;
  }, [history.messages, historyOffset]);
  const estimateMessageSize = useCallback(
    (index: number) => historyOffset && index === 0 ? 48 : 96,
    [historyOffset],
  );
  const setJumpToLatestVisibility = useCallback((visible: boolean) => {
    if (showJumpToLatestRef.current === visible) return;
    showJumpToLatestRef.current = visible;
    setShowJumpToLatest(visible);
  }, []);
  // 行高与视口可能先后变化。记住虚拟列表请求的偏移，避免把它的校准误判成上翻。
  const scrollToMessage = useCallback<typeof elementScroll<HTMLDivElement>>((offset, options, instance) => {
    elementScroll(offset, options, instance);
    // 估算偏移可能超出当前可滚动范围，记录浏览器实际接受的位置。
    if (options.behavior !== "smooth") expectedTopRef.current = instance.scrollElement?.scrollTop;
  }, []);
  const syncJumpToLatest = useCallback((resized = false) => {
    const log = scrollContainerRef.current;
    if (!log) return;
    const end = log.scrollHeight - log.clientHeight;
    const expected = expectedTopRef.current;
    const following = !showJumpToLatestRef.current && (expected === undefined ? resized : log.scrollTop >= expected - 1);
    expectedTopRef.current = end;
    if (following && end - log.scrollTop > 1) log.scrollTop = end;
    setJumpToLatestVisibility(end - log.scrollTop > LATEST_THRESHOLD);
  }, [setJumpToLatestVisibility]);
  // Virtualizer owns mutable measurement functions; it already performs its own render minimization.
  // eslint-disable-next-line react-hooks/incompatible-library
  const messageVirtualizer = useVirtualizer({
    count: history.messages.length + historyOffset,
    getScrollElement,
    scrollToFn: scrollToMessage,
    getItemKey,
    estimateSize: estimateMessageSize,
    overscan: 8,
    gap: 16,
    anchorTo: "end",
    followOnAppend: "auto",
    scrollEndThreshold: LATEST_THRESHOLD,
    useFlushSync: false,
    directDomUpdates: true,
    directDomUpdatesMode: "transform",
  });

  // 虚拟列表完成测量、输入框换行或视口变高时，滚动范围可能改变而不触发 scroll。
  const { containerRef } = messageVirtualizer;
  const attachTimeline = useCallback((timeline: HTMLDivElement | null) => {
    containerRef(timeline);
    if (!timeline || !timeline.parentElement || typeof ResizeObserver === "undefined") return;
    const log = timeline.parentElement;
    expectedTopRef.current = undefined;
    const resize = new ResizeObserver(() => syncJumpToLatest(true));
    resize.observe(timeline);
    resize.observe(log);
    return () => {
      resize.disconnect();
      containerRef(null);
    };
  }, [containerRef, syncJumpToLatest]);

  useEffect(() => {
    const initial = window.setTimeout(() => setNow(Date.now()), 0);
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, []);

  const retryEarlier = canRetryNextPage(history, history.messages.length);
  const timelineReady = conversation && !conversation.isBlocked && !conversationQuery.isLoading && !conversationQuery.isError
    && !history.isLoading && (!history.isError || retryEarlier);
  const latestMessage = timelineReady ? history.messages.at(-1) : undefined;
  const latestMessageId = latestMessage?.id;
  useLayoutEffect(() => {
    if (activeConversationIdRef.current !== conversationId) {
      activeConversationIdRef.current = conversationId;
      hasScrolledRef.current = false;
      previousLatestMessageIdRef.current = undefined;
      expectedTopRef.current = undefined;
      markedReadRef.current = undefined;
      setJumpToLatestVisibility(false);
    }
    if (!latestMessageId) return;
    const isInitialScroll = !hasScrolledRef.current;
    const isNewOwnMessage = previousLatestMessageIdRef.current !== latestMessageId
      && latestMessage?.senderId === user?.id;

    if (isInitialScroll || isNewOwnMessage) {
      messageVirtualizer.scrollToEnd({ behavior: isInitialScroll ? "auto" : "smooth" });
      setJumpToLatestVisibility(false);
    }
    hasScrolledRef.current = true;
    previousLatestMessageIdRef.current = latestMessageId;
  }, [
    conversationId,
    latestMessage?.senderId,
    latestMessageId,
    messageVirtualizer,
    setJumpToLatestVisibility,
    user?.id,
  ]);

  useEffect(() => {
    if (!timelineReady || !conversation?.unreadCount) return;
    const latestIncoming = history.messages.findLast((message) => message.senderId !== user?.id);
    if (!latestIncoming || markedReadRef.current === latestIncoming.id) return;
    markedReadRef.current = latestIncoming.id;
    actions.markRead.mutate(latestIncoming.id, {
      onError: () => {
        markedReadRef.current = undefined;
      },
    });
  }, [actions.markRead, conversation?.unreadCount, history.messages, timelineReady, user?.id]);

  const handleRequest = async (action: "ACCEPT" | "DECLINE") => {
    const scope = beginActionScope();
    try {
      if (action === "DECLINE") {
        const confirmed = await confirmAction({
          title: "拒绝消息请求",
          description: "拒绝后，此请求中的首条消息会被删除，对方不能再次向你发起请求。",
          confirmLabel: "拒绝",
          destructive: true,
        });
        if (!confirmed) return;
      }
      if (!scope.isCurrent()) return;
      await actions.handleRequest.mutateAsync(action);
      if (scope.isCurrent()) toast.success(action === "ACCEPT" ? "已接受消息请求" : "已拒绝消息请求");
    } catch (error) {
      if (scope.isCurrent()) toast.error(getApiErrorMessage(error, "操作失败，请稍后重试"));
    } finally {
      scope.dispose();
    }
  };

  const handleArchive = async () => {
    if (!conversation) return;
    try {
      await actions.setArchived.mutateAsync(!conversation.archivedAt);
    } catch (error) {
      toast.error(getApiErrorMessage(error, "归档操作失败"));
    }
  };

  const handleBlock = async () => {
    if (!otherUserId || blockActions.isPending) return;
    const scope = beginActionScope();
    try {
      if (blockActions.needsReconciliation) {
        await blockActions.reconcile.mutateAsync();
        return;
      }
      if (!conversation) return;
      const confirmed = await confirmAction({
        title: "拉黑用户",
        description: "拉黑后，双方内容和私聊将互相隐藏，历史记录保留。可在账号安全页解除拉黑。",
        confirmLabel: "拉黑",
        destructive: true,
      });
      if (!confirmed || !scope.isCurrent()) return;
      await blockActions.block.mutateAsync();
    } catch (error) {
      if (scope.isCurrent()) toast.error(getApiErrorMessage(error, "操作失败，请稍后重试"));
    } finally { scope.dispose(); }
  };

  const recallMessage = actions.recall.mutateAsync;
  const handleRecall = useCallback(async (messageId: string) => {
    const scope = beginActionScope();
    try {
      const confirmed = await confirmAction({
        title: "撤回消息",
        description: conversation?.status === "PENDING"
          ? "撤回首条消息将同时取消这次消息请求。"
          : "确定撤回这条消息吗？",
        confirmLabel: "撤回",
      });
      if (!confirmed || !scope.isCurrent()) return;
      await recallMessage(messageId);
      if (scope.isCurrent()) toast.success("消息已撤回");
    } catch (error) {
      if (scope.isCurrent()) toast.error(getApiErrorMessage(error, "撤回失败"));
    } finally {
      scope.dispose();
    }
  }, [beginActionScope, confirmAction, conversation?.status, recallMessage]);

  if (conversationQuery.isLoading) {
    return <ConversationLoading />;
  }

  if (conversationQuery.isError || !conversation || conversation.isBlocked) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
        无法加载该会话
        {blockActions.needsReconciliation ? <Button variant="outline" size="sm" disabled={blockActions.isPending}
          onClick={() => void handleBlock()}>刷新核实</Button> : <Button variant="outline" size="sm" onClick={() => conversationQuery.refetch()}>重试</Button>}
      </div>
    );
  }

  const requestIncoming = conversation.status === "PENDING" && conversation.requestDirection === "INCOMING";
  const requestOutgoing = conversation.status === "PENDING" && conversation.requestDirection === "OUTGOING";
  const sendingDisabledReason = conversation.otherUser.isDeactivated
      ? "该用户已注销，历史消息仅供查看。"
      : requestOutgoing
        ? "对方接受消息请求后才能继续发送。"
        : conversation.status === "DECLINED"
          ? "该消息请求已被拒绝。"
          : conversation.status === "CANCELED"
            ? "该消息请求已取消。"
            : null;

  const archiveLabel = conversation.archivedAt ? "取消归档" : "归档";

  return (
    <section className="@container flex min-h-0 min-w-0 flex-col bg-card">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/70 px-4 py-3 text-sm @max-[18rem]:px-2 @max-[10rem]:flex-col @max-[10rem]:gap-0 @max-[10rem]:py-1">
        <Link
          href={`/users/${conversation.otherUser.id}`}
          className="flex min-w-0 max-w-full flex-1 items-center gap-2.5 rounded-[var(--radius-compact)] hover:text-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <UserAvatar
            name={conversation.otherUser.username}
            src={conversation.otherUser.avatar}
            display={conversation.otherUser.avatarDisplay}
            className="size-8 @max-[12rem]:hidden"
          />
          <span className="truncate font-semibold" title={conversation.otherUser.username}>
            {conversation.otherUser.username}
          </span>
        </Link>
        <div className="flex items-center gap-0.5 text-muted-foreground">
          <Tooltip content={archiveLabel}>
            <Button
              type="button"
              variant="ghost"
              size="icon-compact"
              title={archiveLabel}
              aria-label={archiveLabel}
              className="text-muted-foreground hover:text-foreground"
              onClick={() => void handleArchive()}
              disabled={actions.setArchived.isPending}
            >
              {conversation.archivedAt ? <ArchiveRestore /> : <Archive />}
            </Button>
          </Tooltip>
          {blockActions.needsReconciliation ? (
            <Button
              type="button" variant="outline" size="compact"
              onClick={() => void handleBlock()} disabled={blockActions.isPending}
            >
              刷新核实
            </Button>
          ) : (
            <Tooltip content="拉黑">
              <Button
                type="button"
                variant="ghost"
                size="icon-compact"
                aria-label="拉黑"
                className="text-muted-foreground hover:bg-destructive-soft hover:text-destructive focus-visible:text-destructive"
                onClick={() => void handleBlock()}
                disabled={blockActions.isPending || blockActions.block.isPending}
              >
                <Ban />
              </Button>
            </Tooltip>
          )}
        </div>
      </header>

      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollContainerRef}
          role="log"
          aria-label="消息记录"
          className="h-full overflow-y-auto overscroll-contain p-4 @max-[20rem]:p-2.5"
          onScroll={() => syncJumpToLatest()}
        >
          {history.isLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : history.isError && !retryEarlier ? (
            <div className="flex flex-col items-center gap-2 py-10 text-sm text-muted-foreground">
              消息加载失败
              <Button type="button" variant="outline" size="compact" onClick={() => void history.refetch()} disabled={history.isFetching}>
                重试
              </Button>
            </div>
          ) : history.messages.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">暂无可显示的消息</div>
          ) : (
            <div
              ref={attachTimeline}
              className="relative w-full"
            >
              {messageVirtualizer.getVirtualItems().map((virtualRow) => {
                if (historyOffset && virtualRow.index === 0) {
                  return (
                    <div
                      key={virtualRow.key}
                      data-index={virtualRow.index}
                      ref={messageVirtualizer.measureElement}
                      className="absolute left-0 top-0 w-full text-center"
                    >
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={history.isFetchingNextPage}
                        onClick={() => history.fetchNextPage()}
                      >
                        {history.isFetchingNextPage ? "加载中…" : retryEarlier ? "重试加载更早消息" : "查看更早消息"}
                      </Button>
                    </div>
                  );
                }

                const messageIndex = virtualRow.index - historyOffset;
                const message = history.messages[messageIndex];
                if (!message) return null;
                const mine = message.senderId === user?.id;
                const canRecall = mine && now > 0 && !message.deliveryState && !message.recalledAt
                  && now - new Date(message.createdAt).getTime() <= 10 * 60 * 1000;
                const showTime = shouldShowDirectMessageTime(
                  message.createdAt,
                  history.messages[messageIndex - 1]?.createdAt,
                );
                return (
                  <div
                    key={virtualRow.key}
                    data-index={virtualRow.index}
                    ref={messageVirtualizer.measureElement}
                    className="absolute left-0 top-0 w-full"
                  >
                    {showTime && now > 0 && (
                      <WenyouTime
                        value={message.createdAt}
                        reference={new Date(now)}
                        className="mb-3 block text-center text-xs text-muted-foreground"
                      />
                    )}
                    <DirectMessageBubble
                      message={message}
                      mine={mine}
                      hideRequestImage={requestIncoming && !mine}
                      canRecall={canRecall}
                      recalling={actions.recall.isPending}
                      onRecall={handleRecall}
                      onDiscardPending={message.deliveryState === "failed"
                        ? (messageId) => actions.removePending(messageId.replace(/^optimistic:/, ""))
                        : undefined}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {showJumpToLatest && latestMessage && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-[var(--radius-control)] bg-accent text-accent-foreground shadow-floating hover:bg-accent @max-[14rem]:px-2"
            onClick={() => {
              // Dynamic message heights make a long smooth virtual scroll repeatedly
              // correct its target. Land once, then let appended messages follow at end.
              messageVirtualizer.scrollToEnd({ behavior: "auto" });
              setJumpToLatestVisibility(false);
              void history.refetchLatest();
            }}
          >
            <ArrowDown aria-hidden className="size-4" />
            <span className="text-sm @max-[14rem]:sr-only">回到最新消息</span>
          </Button>
        )}
      </div>

      {requestIncoming ? (
        <div role="group" aria-label="消息请求" className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border/70 px-4 py-3 text-sm @max-[18rem]:px-2">
          <p className="text-muted-foreground">发来的消息请求</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button" variant="ghost" size="compact"
              disabled={actions.handleRequest.isPending}
              onClick={() => void handleRequest("DECLINE")}
            >
              拒绝
            </Button>
            <Button
              type="button" size="compact"
              disabled={actions.handleRequest.isPending}
              onClick={() => void handleRequest("ACCEPT")}
            >
              接受
            </Button>
          </div>
        </div>
      ) : conversation.canSend ? (
        <DirectMessageComposer
          onSend={(value) => actions.send.mutateAsync(value)}
          onPendingChange={actions.setPending}
          onPendingRemove={actions.removePending}
        />
      ) : (
        <div className="border-t border-border px-4 py-4 text-center text-sm text-muted-foreground">
          {sendingDisabledReason ?? "当前无法发送消息。"}
        </div>
      )}
    </section>
  );
}
