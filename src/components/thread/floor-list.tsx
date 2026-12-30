/** 楼层列表组件：无限滚动加载 */

"use client";

import { useCallback, useState } from "react";
import { Loader2 } from "lucide-react";
import { getDiscussionReadingTop } from "@/lib/discussion-target-reveal";
import { isContentUnavailableError } from "@/api/errors";
import type { PostData } from "@/api/hooks/use-floors";
import { FloorCard } from "./floor-card";
import { Button } from "@/components/ui/button";
import { DiscussionRowsSkeleton } from "@/components/shared/discussion-rows-skeleton";
import { useInfiniteScroll } from "@/hooks/use-infinite-scroll";
import { DiscussionVirtualList, type DiscussionPosition } from "@/components/shared/discussion-virtual-list";
import { DiscussionTargetMask } from "@/components/thread/discussion-target-mask";

interface FloorListProps {
  selectedAuthorId?: string;
  onOnlyAuthor?: (id?: string) => void;
  floors: PostData[];
  firstNewId?: string;
  newestFirst?: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isLoading: boolean;
  error: unknown;
  onLoadMore: () => void;
  onRetry: () => void;
  targetFloorId?: string;
  targetActivationKey?: string | number;
  targetValidationPending?: boolean;
  onTargetRetry?: () => unknown;
  onTargetBack?: () => void;
  emptyTitle?: string;
  windowed?: boolean;
  pinnedItems?: PostData[];
  hasPreviousPage?: boolean;
  isFetchingPreviousPage?: boolean;
  onLoadPrevious?: () => unknown;
  onPosition?: (position: DiscussionPosition) => void;
  onProtectedIdsChange?: (ids: string[]) => void;
  preserveId?: string;
  restoreOffset?: number;
}

/** 普通行已经到达阅读线时，排在它前面的置顶区一定已经离屏。 */
function visiblePinnedFloor(pins?: PostData[], position?: DiscussionPosition): DiscussionPosition | undefined {
  if (!pins?.length || (position && position.offset <= 0)) return;
  const top = position?.viewportTop === undefined
    ? getDiscussionReadingTop()
    : position.viewportTop - position.offset;
  for (const floor of pins) {
    const rect = document.getElementById(`post-${floor.id}`)?.getBoundingClientRect();
    if (rect && rect.bottom > top && rect.top < window.innerHeight) {
      return { id: floor.id, number: floor.floorNumber ?? 0, offset: rect.top - top };
    }
  }
}

export function FloorList({
  selectedAuthorId,
  onOnlyAuthor,
  floors,
  firstNewId,
  newestFirst,
  hasNextPage,
  isFetchingNextPage,
  isLoading,
  error,
  onLoadMore,
  onRetry,
  targetFloorId,
  targetActivationKey,
  targetValidationPending = false,
  onTargetRetry = onRetry,
  onTargetBack = () => window.history.back(),
  emptyTitle = "暂无回复",
  windowed = false,
  pinnedItems,
  hasPreviousPage,
  isFetchingPreviousPage,
  onLoadPrevious,
  onPosition,
  onProtectedIdsChange,
  preserveId,
  restoreOffset,
}: FloorListProps) {
  const targetMaskKey = `${targetFloorId ?? ""}:${targetActivationKey ?? ""}`;
  const [targetMaskState, setTargetMaskState] = useState({
    key: targetMaskKey,
    masked: Boolean(targetFloorId),
  });
  const targetMasked = targetMaskState.key === targetMaskKey
    ? targetMaskState.masked
    : Boolean(targetFloorId);
  const handleTargetMaskChange = useCallback((masked: boolean) => {
    setTargetMaskState({ key: targetMaskKey, masked });
  }, [targetMaskKey]);
  const sentinelRef = useInfiniteScroll({
    hasNextPage: hasNextPage && !targetMasked && !windowed,
    isFetchingNextPage,
    onLoadMore,
  });

  const handlePosition = useCallback((position: DiscussionPosition) => {
    onPosition?.(visiblePinnedFloor(pinnedItems, position) ?? position);
  }, [onPosition, pinnedItems]);

  const loadPrevious = () => {
    // 回到置顶区阅读时不让自然窗口前插把用户带离置顶内容。
    if (!visiblePinnedFloor(pinnedItems)) return onLoadPrevious?.();
  };

  let content: React.ReactNode;
  if (isLoading) {
    content = (
      <div role="status" aria-label="正在加载楼层">
        <DiscussionRowsSkeleton />
      </div>
    );
  } else if (error && (floors.length === 0 || isContentUnavailableError(error))) {
    content = (
      <div role="alert" className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
        加载失败
        <Button variant="outline" size="sm" onClick={onRetry}>
          重试
        </Button>
      </div>
    );
  } else if (floors.length === 0) {
    content = <p data-feedback-state="empty" className="py-6 text-center text-sm text-muted-foreground">{emptyTitle}</p>;
  } else {
    const pinnedFloors = pinnedItems ?? floors.filter((floor) => Boolean(floor.pinnedAt));
    const pinnedIds = new Set(pinnedFloors.map((floor) => floor.id));
    const ordinaryFloors = floors.filter((floor) => !pinnedIds.has(floor.id));
    const renderFloor = (floor: PostData) => (
      <FloorCard
        key={floor.id}
        floor={floor}
        selectedAuthorId={selectedAuthorId}
        onOnlyAuthor={onOnlyAuthor}
        newBoundary={firstNewId === floor.id ? (newestFirst ? "after" : "before") : undefined}
        focused={floor.id === targetFloorId}
        focusActivationKey={targetActivationKey}
      />
    );
    content = (
      <div className="flex flex-col">
        {pinnedFloors.length > 0 ? (
          <section data-testid="pinned-floors" aria-label="置顶楼层" className="contents">
            {pinnedFloors.map((floor) => <div key={floor.id} data-discussion-item={floor.id} data-discussion-number={floor.floorNumber}>{renderFloor(floor)}</div>)}
          </section>
        ) : null}
        {windowed ? <DiscussionVirtualList items={ordinaryFloors} numberOf={(floor) => floor.floorNumber ?? 0} renderItem={renderFloor}
          targetId={targetFloorId} activationKey={targetActivationKey} preserveId={preserveId} restoreOffset={restoreOffset} leadingContentKey={pinnedFloors.map((floor) => floor.id).join(",")}
          hasBefore={hasPreviousPage && !targetMasked && !error} hasAfter={hasNextPage && !targetMasked && !error}
          fetching={isFetchingNextPage || isFetchingPreviousPage} onBefore={loadPrevious} onAfter={onLoadMore} onPosition={handlePosition} onProtectedIdsChange={onProtectedIdsChange} /> : ordinaryFloors.map(renderFloor)}

        {error ? <div role="alert" className="flex items-center justify-center gap-2 py-3 text-sm text-muted-foreground">继续加载失败<Button variant="ghost" size="sm" onClick={onRetry}>重试</Button></div> : null}
        {hasNextPage || isFetchingNextPage ? (
          <div
            ref={sentinelRef}
            data-slot="floor-list-sentinel"
            className="flex items-center justify-center py-4"
          >
            {isFetchingNextPage ? (
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <DiscussionTargetMask
      key={targetMaskKey}
      targetId={targetFloorId}
      activationKey={targetActivationKey}
      restoreOffset={restoreOffset}
      subject="楼层"
      loadedIds={floors.map((floor) => floor.id)}
      hasNextPage={windowed ? false : hasNextPage}
      isLoading={isLoading}
      isFetchingNextPage={isFetchingNextPage}
      validationPending={targetValidationPending}
      error={error}
      onLoadMore={onLoadMore}
      onRetry={onTargetRetry}
      onBack={onTargetBack}
      onMaskChange={handleTargetMaskChange}
    >
      {content}
    </DiscussionTargetMask>
  );
}
