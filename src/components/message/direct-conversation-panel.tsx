"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { elementScroll, useVirtualizer } from "@tanstack/react-virtual";
import { Archive, ArchiveRestore, ArrowDown, Ban, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { useReadingViewer } from "@/components/layout/reading-viewer";
import { formatDirectMessagePreview } from "@/lib/internal-reference";
import { isRecalled } from "@/lib/direct-message";
import { getAuthSnapshot } from "@/lib/auth-store";
import { readingScrollBehavior } from "@/lib/motion";
import { useDirectConversation } from "@/api/hooks/use-direct-conversations";
import { useDirectMessages } from "@/api/hooks/use-direct-messages";
import { useDirectMessageActions } from "@/api/hooks/use-direct-message-actions";
import { useBlockActions } from "@/api/hooks/use-block-actions";
import { API_ERROR_CODE, getApiErrorMessage, hasApiErrorCode } from "@/api/errors";
import { DirectMessageBubble } from "@/components/message/direct-message-bubble";
import { ConversationLoading } from "@/components/message/conversation-loading";
import { DirectMessageComposer } from "@/components/message/direct-message-composer";
import { UserAvatar } from "@/components/shared/user-avatar";
import { WenyouTime } from "@/components/shared/wenyou-time";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { useDirectDataGuard } from "./use-direct-data-guard";
import { canRetryNextPage } from "@/lib/list-query-state";
import { useRelationshipActionScope } from "@/lib/use-relationship-action-scope";
import { useConfirm } from "@/components/ui/confirm-provider";
import {
  shouldShowDirectMessageTime,
} from "@/lib/direct-message-timeline";

const LATEST_THRESHOLD = 80;

type ReadProgress = {
  initialTail: string | null;
  seenId?: string;
  attempt?: { id: string; refreshedAt: number; failed: boolean };
};

// 虚拟列表会预渲染视口外的行。只看消息气泡，不把行首的时间戳算作消息。
function isMessageVisible(log: HTMLElement, index: number) {
  const row = log.querySelector<HTMLElement>(`[data-index="${index}"]`);
  const bubble = row?.lastElementChild;
  if (!bubble) return false;
  const viewport = log.getBoundingClientRect();
  const message = bubble.getBoundingClientRect();
  return Math.min(message.bottom, viewport.bottom, window.innerHeight) > Math.max(message.top, viewport.top, 0)
    && Math.min(message.right, viewport.right, window.innerWidth) > Math.max(message.left, viewport.left, 0);
}

export function DirectConversationPanel({ conversationId }: { conversationId: string }) {
  const { user } = useAuth();
  const confirmAction = useConfirm();
  const conversationQuery = useDirectConversation(conversationId, user?.id);
  const viewer = useReadingViewer();
  const targetScope = JSON.stringify([user?.id, conversationId]);
  // 每次进入仅锁定一次服务端锚点，后续未读轮询不能重定位。
  const detailReady = conversationQuery.isFetchedAfterMount !== false && !!conversationQuery.data
    && !conversationQuery.data.isBlocked && !conversationQuery.isError;
  const [entry, setEntry] = useState<{ scope: string; first?: string }>();
  const opened = entry?.scope === targetScope ? entry : undefined;
  const firstUnread = opened ? opened.first : detailReady
    ? conversationQuery.data?.firstUnreadMessageId ?? undefined : undefined;
  if (!opened && detailReady) setEntry({ scope: targetScope, first: firstUnread });
  else if (!opened && entry) setEntry(undefined);
  const history = useDirectMessages(conversationId, user?.id, {
    enabled: !!opened || detailReady,
    firstUnread,
    privateSession: true,
  });
  const [reply, setReply] = useState<{ scope: string; id: string; invalid?: boolean }>();
  const allowReply = !!viewer && viewer === user?.id && conversationQuery.data?.status === "ACCEPTED"
    && conversationQuery.data.canSend;
  if (reply && (reply.scope !== targetScope || !allowReply)) setReply(undefined);
  const selectReply = useCallback((id: string) => setReply({ scope: targetScope, id }), [targetScope]);
  const quoted = reply && !reply.invalid && reply.scope === targetScope && allowReply
    ? history.messages.find(message => message.id === reply.id && message.conversationId === conversationId
      && !message.deliveryState && !isRecalled(message)) : undefined;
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
  const activeScopeRef = useRef(targetScope);
  const previousTailRef = useRef<{ id: string; count: number } | undefined>(undefined);
  const readProgressRef = useRef<ReadProgress | undefined>(undefined);
  const checkReadRef = useRef<(() => void) | undefined>(undefined);

  const conversation = conversationQuery.data;
  const historyOffset = history.hasNextPage ? 1 : 0;
  const unreadIndex = firstUnread ? history.messages.findIndex(message => message.id === firstUnread) : -1;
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
    checkReadRef.current?.();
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
  const { containerRef, measureElement } = messageVirtualizer;
  const measureMessage = useCallback((row: HTMLDivElement | null) => {
    measureElement(row);
    // 虚拟行可能比容器晚一帧挂载，且不再改变滚动区域高度。
    if (row) checkReadRef.current?.();
  }, [measureElement]);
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

  const hideConversation = useDirectDataGuard(targetScope, conversationQuery);
  const hideHistory = useDirectDataGuard(targetScope, history);
  const retryEarlier = !hideHistory && canRetryNextPage(history, history.messages.length);
  const historyUnavailable = hideHistory || (history.isError && !history.messages.length);
  const refreshFailed = conversationQuery.isError || history.updatesError || (history.isError && !retryEarlier);
  const retryRefresh = () => {
    if (conversationQuery.isError) void conversationQuery.refetch();
    if (history.isError && !retryEarlier) void history.refetch();
    if (history.updatesError) history.retrySync();
  };
  const refreshing = (conversationQuery.isError && conversationQuery.isFetching)
    || (history.isError && history.isFetching) || (history.updatesError && history.syncing);
  const entering = !opened && !detailReady && !conversationQuery.isError && !conversation?.isBlocked;
  const checkingHistory = history.isFetchedAfterMount === false && !history.isError;
  const timelineReady = !entering && !checkingHistory && conversation && !conversation.isBlocked && !hideConversation && !hideHistory
    && !conversationQuery.isLoading && !history.isLoading && !refreshFailed;
  const latestMessage = timelineReady ? history.messages.at(-1) : undefined;
  const latestMessageId = latestMessage?.id;
  useLayoutEffect(() => {
    if (activeScopeRef.current !== targetScope) {
      activeScopeRef.current = targetScope;
      previousTailRef.current = undefined;
      expectedTopRef.current = undefined;
      readProgressRef.current = undefined;
      setJumpToLatestVisibility(false);
    }
    if (!latestMessageId) return;
    const previous = previousTailRef.current;
    const pending = latestMessage?.deliveryState === "sending" || latestMessage?.deliveryState === "uploading";
    const appended = previous && history.messages.length > previous.count;
    const log = scrollContainerRef.current;
    if (!previous) {
      if (unreadIndex >= 0) {
        setJumpToLatestVisibility(true);
        messageVirtualizer.scrollToIndex(unreadIndex + historyOffset, { align: "start", behavior: "auto" });
      } else {
        messageVirtualizer.scrollToEnd({ behavior: "auto" });
        setJumpToLatestVisibility(false);
      }
    } else if (log && previous.id !== latestMessageId && latestMessage?.senderId === user?.id &&
      (pending || (appended && !showJumpToLatestRef.current))) {
      // 回执只替换临时 ID。按本次滚动距离落点，避免迟到的来信插入时继续追踪原行号。
      messageVirtualizer.scrollToOffset(log.scrollHeight, { behavior: pending ? readingScrollBehavior() : "auto" });
      setJumpToLatestVisibility(false);
    }
    previousTailRef.current = { id: latestMessageId, count: history.messages.length };
  }, [
    history.messages.length,
    historyOffset,
    unreadIndex,
    latestMessage?.deliveryState,
    targetScope,
    latestMessage?.senderId,
    latestMessageId,
    messageVirtualizer,
    setJumpToLatestVisibility,
    user?.id,
  ]);

  const { mutate: markRead, isPending: markingRead } = actions.markRead;
  const refreshedAt = conversationQuery.dataUpdatedAt;
  useLayoutEffect(() => {
    const log = scrollContainerRef.current;
    if (!log || !timelineReady || conversation?.id !== conversationId || !user?.id
      || conversation.status !== "ACCEPTED") return;
    // 消息增量可能先于会话未读数到达，甚至落在自己的发送回执之前。
    // 以首次打开时的已确认尾消息为界，避免把加载的更早记录也当作新增。
    readProgressRef.current ??= {
      initialTail: history.messages.findLast((message) => !message.deliveryState)?.id ?? null,
    };
    const progress: ReadProgress = readProgressRef.current;
    if (markingRead) return;
    const index = history.messages.findLastIndex((message) => message.conversationId === conversationId
      && message.senderId === otherUserId && message.recipientId === user.id && !message.deliveryState);
    if (index < 0) return;
    if (!conversation.unreadCount && progress.initialTail !== null) {
      const initial = history.messages.findLastIndex((message) => message.id === progress.initialTail);
      if (initial < 0 || index <= initial) return;
    }
    const id = history.messages[index].id;
    const scope = beginActionScope();
    let frame: number | undefined;
    const check = () => {
      frame = undefined;
      if (!scope.isCurrent() || getAuthSnapshot().user?.id !== user.id) return;
      if (document.visibilityState !== "visible" || !log.isConnected || !log.clientHeight || !navigator.onLine) return;
      const distance = log.scrollHeight - log.clientHeight - log.scrollTop;
      const last = progress.attempt;
      if (last?.id === id) {
        if (!last.failed) return;
        if (distance > LATEST_THRESHOLD) progress.attempt = undefined;
        // 重绘和细微滚动都不是重试信号。等待重新到底、恢复前台或会话成功刷新。
        if (last.refreshedAt === refreshedAt) return;
      }
      if (progress.seenId !== id && isMessageVisible(log, index + historyOffset)) progress.seenId = id;
      if (progress.seenId !== id || distance > 1) return;
      const attempt = { id, refreshedAt, failed: false };
      progress.attempt = attempt;
      markRead(id, { onError: () => { attempt.failed = true; } });
    };
    const schedule = () => {
      if (progress.attempt?.id === id && !progress.attempt.failed) return;
      if (frame === undefined) frame = window.requestAnimationFrame(check);
    };
    const resume = () => {
      if (document.visibilityState !== "visible") return;
      if (progress.attempt?.failed) progress.attempt = undefined;
      schedule();
    };
    checkReadRef.current = schedule;
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    schedule();
    return () => {
      scope.dispose();
      checkReadRef.current = undefined;
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
      if (frame !== undefined) window.cancelAnimationFrame(frame);
    };
  }, [
    beginActionScope,
    conversation?.id,
    conversation?.unreadCount,
    conversation?.status,
    conversationId,
    history.messages,
    historyOffset,
    markRead,
    markingRead,
    otherUserId,
    refreshedAt,
    timelineReady,
    user?.id,
  ]);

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

  if (entering || (conversationQuery.isLoading && !conversation)) {
    return <ConversationLoading />;
  }

  if (hideConversation || !conversation || conversation.isBlocked) {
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
          {unreadIndex >= 0 && timelineReady && (
            <Button type="button" variant="secondary" size="compact"
              className="text-xs"
              onClick={() => {
                setJumpToLatestVisibility(true);
                messageVirtualizer.scrollToIndex(unreadIndex + historyOffset, { align: "start", behavior: "auto" });
              }}>
              回到首条未读
            </Button>
          )}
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
      {refreshFailed && !historyUnavailable && (
        <Button type="button" variant="ghost" size="compact" className="self-center text-xs"
          disabled={refreshing} onClick={retryRefresh}>更新失败，重试</Button>
      )}

      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollContainerRef}
          role="log"
          aria-label="消息记录"
          className="h-full overflow-y-auto overscroll-contain p-4 @max-[20rem]:p-2.5"
          onScroll={() => syncJumpToLatest()}
        >
          {checkingHistory || (history.isLoading && !history.messages.length) ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : historyUnavailable ? (
            <div className="flex flex-col items-center gap-2 py-10 text-sm text-muted-foreground">
              消息加载失败
              <Button type="button" variant="outline" size="compact" onClick={retryRefresh} disabled={refreshing}>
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
                const canRecall = mine && now > 0 && !message.deliveryState && !isRecalled(message)
                  && now - new Date(message.createdAt).getTime() <= 10 * 60 * 1000;
                const showTime = shouldShowDirectMessageTime(
                  message.createdAt,
                  history.messages[messageIndex - 1]?.createdAt,
                );
                return (
                  <div
                    key={virtualRow.key}
                    data-index={virtualRow.index}
                    ref={measureMessage}
                    className="absolute left-0 top-0 w-full"
                  >
                    {showTime && now > 0 && (
                      <WenyouTime
                        value={message.createdAt}
                        reference={new Date(now)}
                        className="mb-3 block text-center text-xs text-muted-foreground"
                      />
                    )}
                    {messageIndex === unreadIndex && (
                      <div className="mb-2 text-center text-xs text-brand-strong">首条未读</div>
                    )}
                    <DirectMessageBubble
                      onReply={allowReply && !actions.send.isPending ? selectReply : undefined}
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
              checkReadRef.current?.();
              void history.refetchLatest();
            }}
          >
            <ArrowDown aria-hidden className="size-4" />
            <span className="text-sm @max-[14rem]:sr-only">回到最新消息</span>
          </Button>
        )}
      </div>

      {hideHistory ? null : requestIncoming ? (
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
          key={targetScope}
          reply={reply && reply.scope === targetScope && allowReply ? {
            id: reply.id,
            preview: quoted ? (quoted.content ? formatDirectMessagePreview(quoted.content)
              : quoted.sticker ? "[表情]" : "[图片]") : null,
            cancel: () => setReply(undefined),
          } : undefined}
          onSend={async value => {
            if (getAuthSnapshot().user?.id !== user?.id) throw new Error("账号已切换");
            if (value.replyToMessageId && value.replyToMessageId !== quoted?.id) throw new Error("引用已失效");
            try {
              await actions.send.mutateAsync(value);
            } catch (error) {
              if (value.replyToMessageId && reply && hasApiErrorCode(error, API_ERROR_CODE.BAD_REQUEST)) {
                setReply(current => current === reply ? { ...reply, invalid: true } : current);
                void history.refetch();
              }
              throw error;
            }
            if (value.replyToMessageId) setReply(current => current === reply ? undefined : current);
          }}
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
