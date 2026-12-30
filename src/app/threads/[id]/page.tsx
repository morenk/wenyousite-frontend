/** 主题帖详情页：主题文档卡 + 清晰分区的楼层讨论 + 发布。 */

"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQueryStates } from "nuqs";
import { AlertCircle } from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/lib/auth";
import { getPostHref } from "@/lib/post-navigation";
import { useResolveThreadSubthread, useThreadDetail } from "@/api/hooks/use-thread-detail";
import { usePrefetchFloors } from "@/api/hooks/use-floors";
import { useFloorWindow } from "@/api/hooks/use-discussion-window";
import { useDiscussionReading } from "@/hooks/use-discussion-reading";
import type { DiscussionPosition } from "@/components/shared/discussion-virtual-list";
import { DiscussionJump } from "@/components/shared/discussion-jump";
import { DiscussionPositionBar, DiscussionReturnButton } from "@/components/shared/discussion-position-bar";
import { usePost } from "@/api/hooks/use-post";
import {
  API_ERROR_CODE,
  getApiErrorMessage,
  hasApiErrorCode,
  isContentUnavailableError,
} from "@/api/errors";
import { useContentAccessCache } from "@/api/hooks/use-content-access-cache";
import { useFloorAuthors } from "@/api/hooks/use-discussion-authors";
import { useLatestThreadPost } from "@/api/hooks/use-latest-thread-post";
import type { FloorFilters } from "@/api/floor-query";
import { ThreadDetailHeader } from "@/components/thread/thread-detail-header";
import { ThreadReadingBar } from "@/components/thread/thread-reading-bar";
import { rememberSearchMatch } from "@/hooks/use-search-match";
import { ThreadPostSearch } from "@/components/thread/thread-post-search";
import { SubthreadBody } from "@/components/thread/subthread-body";
import { checkAuthor } from "@/components/thread/author-shortcut";
import { ContinueReading } from "@/components/thread/continue-reading";
import { firstNewFloor, useFloorProgress } from "@/components/thread/use-floor-progress";
import { FloorList } from "@/components/thread/floor-list";
import { FloorListControls } from "@/components/thread/floor-list-controls";
import { DiscussionTargetRouteFallback } from "@/components/thread/discussion-target-mask";
import {
  FloorForm,
  getFloorComposerAnchorId,
} from "@/components/thread/floor-form";
import { FloatingComposerDock } from "@/components/thread/floating-composer-dock";
import { ThreadComposerProvider } from "@/components/thread/thread-composer-context";
import { useThreadComposerNavigation } from "@/components/thread/use-thread-composer-navigation";
import {
  ThreadPermissionsProvider,
  useThreadPermissions,
} from "@/components/thread/thread-permissions-context";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/empty-state";
import { PageShell } from "@/components/layout/page-shell";
import { ThreadReadingSurface } from "@/components/thread/thread-reading-surface";
import { PageRouteFallback } from "@/components/layout/page-route-fallback";
import { threadContentCoordinateParsers } from "@/lib/thread-url-state";

function useThreadCoordinates() {
  const [contentCoordinate, setContentCoordinate] = useQueryStates(threadContentCoordinateParsers, {
    history: "replace",
    shallow: true,
    clearOnDefault: true,
  });
  // 进入精确链接或历史返回都重新校验。仅在当前正文手动切序/筛选时
  // 同步解除目标，不让短骨架替换长正文、把滚动位置挤回页首。
  const { post } = contentCoordinate;
  const [session, setSession] = useState({ post, key: 0 });
  if (session.post !== post) setSession({ post, key: session.key + 1 });
  const releaseTarget = () => setSession({ post: null, key: session.key });
  return { contentCoordinate, setContentCoordinate, releaseTarget, sessionKey: session.key };
}

export default function ThreadDetailPage() {
  const params = useParams();
  const threadId = params.id as string;
  const coordinates = useThreadCoordinates();
  const pendingBodyRef = useRef<string | null>(null);
  return (
    <ThreadComposerProvider threadId={threadId}>
      <ThreadPermissionsProvider threadId={threadId}>
        <ThreadDetailPageContent
          key={`${threadId}:${coordinates.sessionKey}`}
          threadId={threadId}
          coordinates={coordinates}
          pendingBodyRef={pendingBodyRef}
        />
      </ThreadPermissionsProvider>
    </ThreadComposerProvider>
  );
}

function ThreadDetailPageContent({ threadId, coordinates, pendingBodyRef }: {
  pendingBodyRef: RefObject<string | null>;
  threadId: string;
  coordinates: ReturnType<typeof useThreadCoordinates>;
}) {
  const router = useRouter();
  const { clearPost, clearThread } = useContentAccessCache();
  const { contentCoordinate, setContentCoordinate, releaseTarget } = coordinates;
  const targetPostId = contentCoordinate.post ?? undefined;
  const querySubthreadId = contentCoordinate.subthread ?? undefined;
  const floorOrder = contentCoordinate.order;
  const { user, isInitialized } = useAuth();
  const { close: closeComposer, session: composerSession } = useThreadComposerNavigation();
  const latestPost = useLatestThreadPost();
  const { authorFilter: floorAuthorSelection, setAuthorFilter: setFloorAuthorSelection } = useThreadPermissions();
  const [latestFloorActivationKey, setLatestFloorActivationKey] = useState(0);

  const {
    data: thread,
    isLoading,
    isFetching,
    isPaused,
    isFetchedAfterMount,
    error,
    refetch,
  } = useThreadDetail(threadId);

  const resolveSubthread = useResolveThreadSubthread(threadId);
  const [isSearching, setIsSearching] = useState(false);
  const targetPostQuery = usePost(targetPostId);
  const { data: targetPost } = targetPostQuery;
  const parentFloorId = targetPost?.parentPostId ?? undefined;
  const targetFloorQuery = usePost(parentFloorId);
  const targetFloor = parentFloorId ? targetFloorQuery.data : targetPost;

  // 离线时请求可能处于暂停状态，尚未完成本次校验，仍不能展示旧缓存。
  const awaitingThreadValidation = (isFetching || isPaused) && !isFetchedAfterMount;
  const awaitingTargetValidation = Boolean(
    targetPostId &&
      (((targetPostQuery.isFetching || targetPostQuery.isPaused) && !targetPostQuery.isFetchedAfterMount) ||
        (parentFloorId &&
          (targetFloorQuery.isFetching || targetFloorQuery.isPaused) &&
          !targetFloorQuery.isFetchedAfterMount)),
  );

  // 主题目录与目标并行刷新，先返回的目标可能属于缓存中尚不存在的子贴。
  // 未复核的归属冲突不能触发强制关闭和清稿，明确的权限错误仍独立处理。
  const directoryReady = isInitialized && !!thread && !error && isFetchedAfterMount;
  const targetContextInvalid = Boolean(
    targetPostId && targetPost && directoryReady && !awaitingTargetValidation &&
      !targetPostQuery.error && !targetFloorQuery.error &&
      (targetPost.id !== targetPostId ||
        targetPost.thread.id !== threadId ||
        !thread.subthreads.some((subthread) => subthread.id === targetPost.subthreadId) ||
        (targetPost.parentPostId
          ? targetFloor &&
            (targetFloor.id !== targetPost.parentPostId ||
              targetFloor.thread.id !== threadId ||
              targetFloor.subthreadId !== targetPost.subthreadId ||
              targetFloor.parentPostId !== null ||
              targetFloor.kind !== "FLOOR" ||
              targetFloor.floorNumber === null)
          : targetPost.kind !== "FLOOR" || targetPost.floorNumber === null)),
  );
  const threadUnavailable = isContentUnavailableError(error);
  const targetUnavailable = Boolean(
    targetPostId &&
      (isContentUnavailableError(targetPostQuery.error) ||
        isContentUnavailableError(targetFloorQuery.error) ||
        targetContextInvalid),
  );

  useEffect(() => {
    if (!threadUnavailable) return;
    void closeComposer({ force: true });
    clearThread(threadId, { preserveActive: true });
  }, [clearThread, closeComposer, threadId, threadUnavailable]);

  useEffect(() => {
    if (!targetPostId || !targetUnavailable) return;
    void closeComposer({ force: true });
    clearPost(targetPostId, { preserveActive: true });
    if (parentFloorId) {
      clearPost(parentFloorId, { preserveActive: true });
    }
  }, [
    closeComposer,
    clearPost,
    parentFloorId,
    targetPostId,
    targetUnavailable,
  ]);

  const querySubthread = thread?.subthreads.find(
    (subthread) => subthread.id === querySubthreadId,
  );
  // 精确楼层定位优先级高于目录选择；无效目录只回落，不发起额外探测请求。
  const effectiveSubthreadId = targetPostId
    ? targetPost?.subthreadId ?? thread?.defaultSubthreadId
    : querySubthread?.id ?? thread?.defaultSubthreadId;

  const targetPostValidated = Boolean(
    targetPostId &&
      targetPost &&
      targetPostQuery.isFetchedAfterMount &&
      !targetPostQuery.isFetching &&
      directoryReady &&
      !isFetching &&
      !targetPostQuery.error &&
      !targetContextInvalid,
  );
  const floorListSubthreadId = targetPostId
    ? targetPostValidated && !parentFloorId
      ? targetPost?.subthreadId
      : undefined
    : querySubthreadId && !querySubthread && !directoryReady ? undefined : effectiveSubthreadId;
  const requestedFloorAuthorId = !targetPostId && !floorAuthorSelection?.parentPostId && floorAuthorSelection &&
    floorAuthorSelection.subthreadId === effectiveSubthreadId
    ? floorAuthorSelection.authorId
    : undefined;
  // 先读取当前窗口，用户打开筛选或恢复既有选择时才加载发言者。
  const [authorScope, setAuthorScope] = useState<string>();
  const wantAuthors = Boolean(requestedFloorAuthorId || (authorScope && authorScope === floorListSubthreadId));
  const floorAuthorsQuery = useFloorAuthors(floorListSubthreadId, user?.id, wantAuthors);
  const floorAuthorId = requestedFloorAuthorId && (
    !floorAuthorsQuery.isSuccess ||
    floorAuthorsQuery.data.some((author) => author.id === requestedFloorAuthorId)
  )
    ? requestedFloorAuthorId
    : undefined;
  const floorFilters = useMemo<FloorFilters>(() => ({
    order: floorOrder,
    ...(floorAuthorId ? { authorId: floorAuthorId } : {}),
  }), [floorAuthorId, floorOrder]);

  const [selectedFloorIds, setSelectedFloorIds] = useState<string[]>([]);
  const [visibleFloorId, setVisibleFloorId] = useState<string>();
  const preserveFloorId = composerSession?.type === "edit" ? composerSession.postId : composerSession?.type === "reply" ? composerSession.replyToPostId : undefined;
  const {
    total: floorTotal, maxNumber: floorMaxNumber, pinnedItems, locate, prepareFirstPage, viewerScope,
    fetchPreviousPage, hasPreviousPage, isFetchingPreviousPage,
    data: floorsData,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading: isFloorsLoading,
    error: floorsError,
    refetch: refetchFloors,
  } = useFloorWindow(floorListSubthreadId, floorFilters, targetPostId, [...selectedFloorIds, ...(preserveFloorId ? [preserveFloorId] : []), ...(visibleFloorId ? [visibleFloorId] : [])]);

  const reading = useDiscussionReading({
    scope: `${viewerScope}:${floorListSubthreadId ?? ""}:${targetPostId ?? ""}`, subject: "楼层", filters: floorFilters, initialTarget: targetPostId, locate,
    beforeJump: closeComposer, filteredErrorCode: API_ERROR_CODE.DISCUSSION_TARGET_FILTERED,
    onFiltersChange: async (next) => {
      setFloorAuthorSelection(next.authorId && effectiveSubthreadId ? { subthreadId: effectiveSubthreadId, authorId: next.authorId } : undefined);
      if (next.order !== floorOrder) await setContentCoordinate({ order: next.order }, { history: "push", shallow: true });
    },
  });

  const progress = useFloorProgress({
    accountId: user?.id, threadId, subthreadId: effectiveSubthreadId,
    enabled: directoryReady && viewerScope === user?.id && !!floorListSubthreadId && !floorAuthorId &&
      !!floorsData && !floorsError && !isFloorsLoading && !targetUnavailable,
    paused: Boolean(composerSession) || isSearching,
    revoked: threadUnavailable,
    latest: Math.max(floorMaxNumber, ...(floorsData?.pages.map((page) => page.window?.maxNumber ?? 0) ?? [])),
    targeted: Boolean(reading.targetId),
  });
  const recordProgress = progress.record;
  const onReadingPosition = reading.onPosition;
  const handleFloorPosition = useCallback((position: DiscussionPosition) => {
    setVisibleFloorId((old) => old === position.id ? old : position.id);
    onReadingPosition(position);
    recordProgress(position);
  }, [onReadingPosition, recordProgress]);

  const floors = floorsData?.pages.flatMap((page) => page?.data ?? []) ?? [];
  const hasLowerFloors = floorOrder === "NEWEST"
    ? floorsData?.pages.at(-1)?.window?.hasAfter
    : floorsData?.pages[0]?.window?.hasBefore;

  // 兼容历史通知/动态链接，等待目标和父楼的新鲜校验全部通过。
  const canRedirectReply = targetPostValidated && targetFloorQuery.isFetchedAfterMount &&
    !targetFloorQuery.isFetching && !targetFloorQuery.error;
  useEffect(() => {
    if (!targetPost?.parentPostId || !targetFloor || !canRedirectReply) return;
    router.replace(getPostHref({
      threadId,
      postId: targetPost.id,
      parentPostId: targetPost.parentPostId,
    }));
  }, [canRedirectReply, router, targetFloor, targetPost, threadId]);

  useEffect(() => {
    if (!directoryReady) return;
    if (targetPostId && querySubthreadId) {
      void setContentCoordinate({ subthread: null });
      return;
    }
    if (
      !targetPostId &&
      querySubthreadId &&
      (!querySubthread || querySubthreadId === thread.defaultSubthreadId)
    ) {
      void setContentCoordinate({ subthread: null });
    }
  }, [
    directoryReady,
    querySubthread,
    querySubthreadId,
    setContentCoordinate,
    targetPostId,
    thread,
  ]);

  const selectedSubthread = thread?.subthreads.find(
    (s) => s.id === effectiveSubthreadId,
  );
  // 到达后再交接焦点，兼容定位链接清除后阅读区重新校验、挂载。
  const focusBody = useCallback((node: HTMLElement | null) => {
    if (!node || targetPostId || isSearching || pendingBodyRef.current !== effectiveSubthreadId) return;
    const frame = requestAnimationFrame(() => {
      if (pendingBodyRef.current !== effectiveSubthreadId) return;
      pendingBodyRef.current = null;
      node.scrollIntoView({ behavior: "instant", block: "start" });
      node.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [effectiveSubthreadId, isSearching, pendingBodyRef, targetPostId]);
  const { isThreadManager } = useThreadPermissions();
  const canManageThread = isThreadManager || user?.id === thread?.ownerId;
  const prefetchFloors = usePrefetchFloors(floorOrder);

  const prefetchSubthread = useCallback((subthreadId: string) => {
    if (!subthreadId || subthreadId === effectiveSubthreadId) return;
    prefetchFloors(subthreadId);
  }, [effectiveSubthreadId, prefetchFloors]);

  useEffect(() => {
    if (targetPostId || !directoryReady || !effectiveSubthreadId || thread.subthreads.length <= 1) return;
    const selectedIndex = thread.subthreads.findIndex(
      (subthread) => subthread.id === effectiveSubthreadId,
    );
    if (selectedIndex < 0) return;
    const adjacentIds = new Set([
      thread.subthreads[
        (selectedIndex - 1 + thread.subthreads.length) % thread.subthreads.length
      ]?.id,
      thread.subthreads[(selectedIndex + 1) % thread.subthreads.length]?.id,
    ]);
    adjacentIds.forEach((subthreadId) => {
      if (subthreadId) prefetchSubthread(subthreadId);
    });
  }, [directoryReady, effectiveSubthreadId, prefetchSubthread, targetPostId, thread]);

  if (
    targetPostId &&
    (isLoading || awaitingThreadValidation || awaitingTargetValidation || !isInitialized)
  ) {
    return <DiscussionTargetRouteFallback />;
  }

  if (!targetPostId && (isLoading || awaitingThreadValidation || !isInitialized)) {
    return <PageRouteFallback variant="discussion" />;
  }

  if (error || targetPostQuery.error || targetFloorQuery.error || targetContextInvalid) {
    const unavailable = threadUnavailable || targetUnavailable;
    const retry = targetPostQuery.error || targetFloorQuery.error || targetContextInvalid
      ? () => {
          void targetPostQuery.refetch();
          if (parentFloorId) void targetFloorQuery.refetch();
        }
      : () => void refetch();
    return (
      <PageShell width="feed" className="py-12">
        <Card appearance="content">
          <CardContent className="pt-6">
            <div className="flex flex-col items-center gap-4 py-8">
              <AlertCircle className="h-10 w-10 text-muted-foreground" />
              {unavailable ? (
                <EmptyState
                  title={targetUnavailable ? "内容不存在或已被删除" : "主题帖不存在或已被删除"}
                  description="内容可能已被删除、尚未发布，或你没有访问权限"
                />
              ) : (
                <>
                  <EmptyState title="加载失败" />
                  <Button variant="outline" size="sm" onClick={retry}>
                    重试
                  </Button>
                </>
              )}
            </div>
          </CardContent>
        </Card>
      </PageShell>
    );
  }

  if (!thread) return null;

  if (targetPost?.parentPostId) return <DiscussionTargetRouteFallback />;

  const handleSubthreadChange = async (
    subthreadId: string,
    source: "header" | "reading" | "search" = "header",
    request = reading.beginNavigation(),
    searchKeyword?: string,
  ) => {
    const sameBody = subthreadId === effectiveSubthreadId;
    if (sameBody && source !== "search") return;
    const missing = source === "search" && !thread.subthreads.some((item) => item.id === subthreadId);
    const apply = missing ? await resolveSubthread(subthreadId, request.signal) : undefined;
    if (!request.live()) return;
    if (missing && !apply) {
      toast.error("该子贴已不可用");
      return;
    }
    if (!(await closeComposer()) || !request.live()) return;
    const directory = apply ? apply() : thread;
    if (!directory) {
      toast.error("目录已更新，请重新选择");
      return;
    }

    // 排头目录保留原位，长帖中段和正文搜索则从新正文开头读起。
    if (searchKeyword) rememberSearchMatch("body", subthreadId, searchKeyword);
    pendingBodyRef.current = source === "header" ? null : subthreadId;
    setIsSearching(false);
    if (sameBody && !targetPostId) return;
    setFloorAuthorSelection(undefined);
    await setContentCoordinate(
      { post: null, subthread: subthreadId === directory.defaultSubthreadId ? null : subthreadId },
      source === "search" ? { history: "push", shallow: true } : undefined,
    );
  };

  const handleFloorFiltersChange = async (next: FloorFilters, quick = false) => {
    const sorting = next.order !== floorOrder;
    if (!sorting && next.authorId === floorAuthorId) return;
    const request = reading.beginNavigation();
    if (!(await closeComposer()) || !request.live()) return;
    if (quick) {
      if (next.authorId && !await checkAuthor(next.authorId, () => floorAuthorsQuery.refetch(), request.live)) return;
      document.getElementById("thread-floor-list-start")?.scrollIntoView({ behavior: "instant" });
    }
    prepareFirstPage(next);
    setFloorAuthorSelection(
      next.authorId && effectiveSubthreadId
        ? { subthreadId: effectiveSubthreadId, authorId: next.authorId }
        : undefined,
    );
    // 同一次浅路由更新清除深链并保留实际子贴，避免新顺序再次定位旧楼层。
    if (sorting || targetPostId) {
      if (targetPostId) releaseTarget();
      await setContentCoordinate(
        {
          order: next.order,
          post: null,
          subthread: effectiveSubthreadId === thread.defaultSubthreadId ? null : effectiveSubthreadId,
        },
        sorting ? { history: "push", shallow: true } : undefined,
      );
    }
  };

  const openPost = async (
    target: { id: string; parentPostId: string | null },
    request: ReturnType<typeof reading.beginNavigation>,
    searchKeyword?: string,
  ) => {
    // 最新发言、搜索及按编号定位共用取消机制。慢响应不能覆盖更晚的选择。
    if (!request.live() || !(await closeComposer()) || !request.live()) return;
    if (searchKeyword) rememberSearchMatch("post", target.id, searchKeyword);
    pendingBodyRef.current = null;
    setFloorAuthorSelection(undefined);
    setIsSearching(false);
    if (target.parentPostId) {
      router.push(getPostHref({ threadId, postId: target.id, parentPostId: target.parentPostId }));
    } else if (targetPostId !== target.id) {
      await setContentCoordinate(
        { post: target.id, subthread: null },
        { history: "push", shallow: true },
      );
    } else if (reading.targetId === target.id && floors.some((floor) => floor.id === target.id)) {
      setLatestFloorActivationKey((key) => key + 1);
    } else {
      await reading.reopenTarget(request);
    }
  };

  const handleSearch = () => {
    reading.cancelNavigation();
    setIsSearching(true);
  };

  const handleJumpToLatest = async () => {
    const request = reading.beginNavigation();
    try {
      const target = await latestPost.mutateAsync({ threadId: thread.id, signal: request.signal });
      await openPost(target, request);
    } catch (error: unknown) {
      if (!request.live()) return;
      toast.error(
        hasApiErrorCode(error, API_ERROR_CODE.POST_NOT_FOUND)
          ? "当前主题还没有楼层或回复"
          : getApiErrorMessage(error, "最新发言加载失败，请稍后重试"),
      );
    }
  };

  const latestAvailable = thread._count.posts > 0 || floors.length > 0;

  return (
    <ThreadReadingSurface width="feed">
      <ThreadReadingBar
        subthreads={thread.subthreads}
        selectedSubthreadId={effectiveSubthreadId}
        onSubthreadChange={(subthreadId) =>
          void handleSubthreadChange(subthreadId, "reading")
        }
        onSubthreadPrefetch={prefetchSubthread}
        onSearch={handleSearch}
        isSearchOpen={isSearching}
        onJumpToLatest={() => void handleJumpToLatest()}
        latestPending={latestPost.isPending}
        latestAvailable={latestAvailable}
        positionControl={
          <>
            {floorTotal > 1 || (floorAuthorId && floorMaxNumber > 0) ? (
              <DiscussionJump
                key={`${viewerScope}:${effectiveSubthreadId}:${targetPostId ?? ""}`}
                subject="楼层"
                current={reading.current}
                maxNumber={floorMaxNumber}
                total={floorTotal}
                compact
                onJump={reading.jump}
                onOpen={reading.cancelPending}
              />
            ) : null}
            {reading.returnToPrevious ? <DiscussionReturnButton onReturn={reading.returnToPrevious} compact /> : null}
          </>
        }
      />

      {/* 主题身份、目录与当前子贴正文共用同一个文档容器。 */}
      <ThreadDetailHeader
        thread={thread}
        isSearchOpen={isSearching}
        onSearch={handleSearch}
        onJumpToLatest={() => void handleJumpToLatest()}
        latestPending={latestPost.isPending}
        latestAvailable={latestAvailable}
        subthreads={thread.subthreads}
        selectedSubthreadId={effectiveSubthreadId}
        defaultSubthreadId={thread.defaultSubthreadId}
        onSubthreadChange={handleSubthreadChange}
        onSubthreadPrefetch={prefetchSubthread}
        onManage={
          canManageThread
            ? async () => {
                if (await closeComposer()) {
                  router.push(`/threads/${thread.id}/edit`);
                }
              }
            : undefined
        }
      >
        {!targetPostId && !reading.targetId && floorTotal > 1 && progress.previous && progress.previous.number <= floorMaxNumber ? (
          <ContinueReading position={progress.previous} onResume={reading.jumpToPost} onUnavailable={progress.forget} />
        ) : null}
        {selectedSubthread ? (
          <SubthreadBody
            ref={focusBody}
            threadId={threadId}
            subthread={selectedSubthread}
            isDefault={selectedSubthread.id === thread.defaultSubthreadId}
            threadTitle={thread.title}
          />
        ) : null}
      </ThreadDetailHeader>

      {isSearching && (
        <ThreadPostSearch
          threadId={thread.id}
          viewerId={user?.id}
          onClose={() => {
            reading.cancelNavigation();
            setIsSearching(false);
          }}
          onQueryChange={reading.cancelNavigation}
          floorOrder={floorOrder}
          onSelect={(post, event, keyword) => {
            event.preventDefault();
            const request = reading.beginNavigation();
            if (post.thread.id !== threadId) {
              toast.error("该结果不属于当前主题帖");
              return;
            }
            const navigate = post.kind === "BODY"
              ? handleSubthreadChange(post.subthread.id, "search", request, keyword)
              : openPost(post, request, keyword);
            void navigate.catch((error) => {
              if (!request.live()) return;
              toast.error(getApiErrorMessage(error, "未能定位该内容，请稍后重试"));
            });
          }}
        />
      )}

      <div className="mt-2 space-y-4">
        {effectiveSubthreadId && (
          <section
            id="thread-floor-list-start"
            className="scroll-mt-20"
            aria-label="帖子回复"
          >
            <DiscussionPositionBar
              key={`${viewerScope}:${effectiveSubthreadId}:${targetPostId ?? ""}`}
              subject="楼层"
              current={reading.current}
              maxNumber={floorMaxNumber}
              total={floorTotal}
              filtered={Boolean(floorAuthorId)}
              pending={isFloorsLoading && (Boolean(floorAuthorId) || (selectedSubthread?._count.posts ?? 0) > 1)}
              onJump={reading.jump}
              onOpen={reading.cancelPending}
              onReturn={reading.returnToPrevious}
              showCompact={false}
            >
              <FloorListControls
                order={floorOrder}
                canSort={floorTotal > 1 || isFloorsLoading}
                onOrderChange={(nextOrder) => void handleFloorFiltersChange({ ...floorFilters, order: nextOrder })}
                authorId={floorAuthorId}
                onAuthorChange={(nextAuthorId) => void handleFloorFiltersChange({ order: floorOrder, authorId: nextAuthorId })}
                authors={floorAuthorsQuery.data ?? []}
                authorsLoading={!wantAuthors || floorAuthorsQuery.isLoading}
                authorsError={floorAuthorsQuery.isError}
                onRequestAuthors={() => setAuthorScope(floorListSubthreadId)}
                onRetryAuthors={() => void floorAuthorsQuery.refetch()}
              />
            </DiscussionPositionBar>
            {/* 只在同一列表内补偿前插和裁剪。深链后台复核暂时停查时不重挂定位遮罩。 */}
            <FloorList
              key={JSON.stringify([viewerScope, effectiveSubthreadId, floorFilters])}
              windowed pinnedItems={pinnedItems} hasPreviousPage={hasPreviousPage} isFetchingPreviousPage={isFetchingPreviousPage}
              onLoadPrevious={fetchPreviousPage} onPosition={handleFloorPosition} onProtectedIdsChange={setSelectedFloorIds}
              preserveId={preserveFloorId} restoreOffset={reading.restoreOffset}
              floors={floors}
              selectedAuthorId={floorAuthorId}
              onOnlyAuthor={(authorId) => void handleFloorFiltersChange({ order: floorOrder, authorId }, true)}
              firstNewId={firstNewFloor(floors, progress.boundary, Boolean(hasLowerFloors))}
              newestFirst={floorOrder === "NEWEST"}
              hasNextPage={!!hasNextPage}
              isFetchingNextPage={isFetchingNextPage}
              isLoading={isFloorsLoading}
              error={floorsError}
              onLoadMore={() => fetchNextPage()}
              onRetry={() => refetchFloors()}
              targetFloorId={reading.targetId}
              targetActivationKey={`${latestFloorActivationKey}:${reading.activation}`}
              targetValidationPending={Boolean(
                targetPostId && targetPostQuery.isFetching,
              )}
              onTargetRetry={() => targetPostId
                ? Promise.all([targetPostQuery.refetch(), refetchFloors()])
                : refetchFloors()}
              onTargetBack={() => router.back()}
              emptyTitle={floorAuthorId ? "这位成员在当前子贴还没有楼层" : undefined}
            />
          </section>
        )}

        {/* 发布楼层 */}
        {effectiveSubthreadId && thread.published && (
          <FloatingComposerDock
            sessionAnchorId={getFloorComposerAnchorId(effectiveSubthreadId)}
          >
            <FloorForm
              subthreadId={effectiveSubthreadId}
            />
          </FloatingComposerDock>
        )}
      </div>
    </ThreadReadingSurface>
  );
}
