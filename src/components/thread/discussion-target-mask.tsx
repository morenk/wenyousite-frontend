/** 精确楼层定位遮罩：在完整分页列表后查找、稳定目标，再一次揭开阅读区。 */

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

import { getDiscussionReadingTop, startDiscussionTargetReveal } from "@/lib/discussion-target-reveal";
import { useSearchMatch } from "@/hooks/use-search-match";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { DiscussionRowsSkeleton } from "@/components/shared/discussion-rows-skeleton";
import { PageShell } from "@/components/layout/page-shell";

type TargetPhase = "locating" | "revealed";

const interactiveSurface = [
  "input", "textarea", "select", '[contenteditable]:not([contenteditable="false"])',
  '[role="textbox"]', '[role="searchbox"]', '[role="combobox"]',
  '[role="dialog"]', '[role="alertdialog"]', '[role="menu"]', '[role="listbox"]',
].join(",");

function isInteracting(target: EventTarget | null) {
  return Boolean((target instanceof Element ? target : document.activeElement)?.closest(interactiveSurface));
}

interface DiscussionTargetMaskProps {
  targetId?: string;
  activationKey?: string | number;
  restoreOffset?: number;
  subject: "楼层" | "回复";
  loadedIds: string[];
  hasNextPage: boolean;
  isLoading: boolean;
  isFetchingNextPage: boolean;
  validationPending?: boolean;
  error: unknown;
  onLoadMore: () => unknown;
  onRetry: () => unknown;
  onBack: () => void;
  onMaskChange?: (masked: boolean) => void;
  children: React.ReactNode;
}

export function DiscussionTargetMask({
  targetId,
  activationKey,
  restoreOffset,
  subject,
  loadedIds,
  hasNextPage,
  isLoading,
  isFetchingNextPage,
  validationPending = false,
  error,
  onLoadMore,
  onRetry,
  onBack,
  onMaskChange,
  children,
}: DiscussionTargetMaskProps) {
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<TargetPhase>(targetId ? "locating" : "revealed");
  const [isSlow, setIsSlow] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [pageLoadVersion, setPageLoadVersion] = useState(0);
  const loadMoreInFlight = useRef(false);
  const revealedAttempt = useRef<string | undefined>(undefined);
  const targetLoaded = useMemo(
    () => Boolean(targetId && loadedIds.includes(targetId)),
    [loadedIds, targetId],
  );

  useEffect(() => {
    if (!targetId || phase === "revealed") return;
    const timer = window.setTimeout(() => setIsSlow(true), 5_000);
    return () => window.clearTimeout(timer);
  }, [activationKey, attempt, phase, targetId]);

  useEffect(() => {
    if (
      !targetId ||
      targetLoaded ||
      error ||
      isLoading ||
      isFetchingNextPage ||
      isRetrying ||
      validationPending ||
      loadMoreInFlight.current ||
      phase === "revealed"
    ) return;
    if (hasNextPage) {
      loadMoreInFlight.current = true;
      void Promise.resolve(onLoadMore())
        .catch(() => undefined)
        .finally(() => {
          loadMoreInFlight.current = false;
          setPageLoadVersion((current) => current + 1);
        });
      return;
    }
  }, [
    error,
    hasNextPage,
    isFetchingNextPage,
    isLoading,
    isRetrying,
    onLoadMore,
    pageLoadVersion,
    phase,
    targetId,
    targetLoaded,
    validationPending,
  ]);

  useEffect(() => {
    const revealKey = `${targetId}:${activationKey ?? ""}:${attempt}`;
    if (
      revealedAttempt.current === revealKey ||
      !targetId ||
      !targetLoaded ||
      error ||
      isLoading ||
      isFetchingNextPage ||
      isRetrying ||
      validationPending
    ) return;
    return startDiscussionTargetReveal(`post-${targetId}`, {
      onStable: () => { revealedAttempt.current = revealKey; setPhase("revealed"); },
      offset: restoreOffset,
      holdUntilStable: true,
    }).dispose;
  }, [
    activationKey,
    restoreOffset,
    attempt,
    error,
    isFetchingNextPage,
    isLoading,
    isRetrying,
    targetId,
    targetLoaded,
    validationPending,
  ]);

  useSearchMatch("post", phase === "revealed" ? targetId : undefined);
  const masked = Boolean(targetId && phase !== "revealed");
  const failed = !isRetrying && Boolean(
    error || (
      targetId &&
      !targetLoaded &&
      !hasNextPage &&
      !isLoading &&
      !isFetchingNextPage &&
      !validationPending
    ),
  );
  useEffect(() => {
    onMaskChange?.(masked);
  }, [masked, onMaskChange]);
  useEffect(() => {
    if (!targetId || phase !== "revealed") return;
    if (isInteracting(document.activeElement)) return;
    const controller = new AbortController();
    let waited = false;
    const focus = () => {
      const target = document.getElementById(`post-${targetId}`);
      // 继承的 visibility 可能要到下一帧才生效。只等一帧，期间用户接管就放弃聚焦。
      if (target && getComputedStyle(target).visibility === "hidden") {
        if (waited) controller.abort();
        else {
          waited = true;
          frame = window.requestAnimationFrame(focus);
        }
        return;
      }
      controller.abort();
      target?.focus({ preventScroll: true });
    };
    let frame = window.requestAnimationFrame(focus);
    const cancel = () => {
      controller.abort();
      window.cancelAnimationFrame(frame);
    };
    for (const event of ["wheel", "pointerdown", "touchstart", "touchmove", "keydown", "focusin"]) {
      window.addEventListener(event, cancel, { capture: true, passive: true, signal: controller.signal });
    }
    return cancel;
  }, [phase, targetId]);
  // 长正文可能将整段讨论推到首屏以外。只在恢复入口第一次出现时交接焦点，
  // 后续滚动、图片加载和请求状态变化均不能把读者从上方正文拉回来。
  const recovery = useRef<HTMLDivElement>(null);
  const recoverable = masked && (failed || isSlow || isRetrying);
  useEffect(() => {
    if (!recoverable || !recovery.current) return;
    const actions = recovery.current;
    if (isInteracting(document.activeElement)) return;
    const rect = actions.getBoundingClientRect();
    const dock = document.querySelector('[data-slot="floating-composer-dock"]');
    const bottom = dock?.getBoundingClientRect().top ?? window.innerHeight;
    if (rect.height && (rect.top < getDiscussionReadingTop() || rect.bottom > bottom)) {
      actions.scrollIntoView({ behavior: "instant", block: "center" });
    }
    if (document.activeElement === document.body) {
      actions.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
    }
  }, [recoverable]);

  useEffect(() => {
    if (!masked || recoverable) return;
    // 只锁阅读背景。搜索、菜单、编辑器与浏览器缩放保留原生交互。
    const preventScroll = (event: WheelEvent | TouchEvent) => {
      if (event.defaultPrevented || event.ctrlKey || isInteracting(event.target)) return;
      if ("touches" in event && event.touches.length > 1) return;
      event.preventDefault();
    };
    const preventScrollKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      if (!["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key)) return;
      if (isInteracting(event.target)) return;
      const node = event.target instanceof Element ? event.target : document.activeElement;
      if (event.key === " " && node?.closest('button, a, [role="button"]')) return;
      event.preventDefault();
    };
    window.addEventListener("wheel", preventScroll, { passive: false });
    window.addEventListener("touchmove", preventScroll, { passive: false });
    window.addEventListener("keydown", preventScrollKey);
    return () => {
      window.removeEventListener("wheel", preventScroll);
      window.removeEventListener("touchmove", preventScroll);
      window.removeEventListener("keydown", preventScrollKey);
    };
  }, [masked, recoverable]);

  const handleRetry = async () => {
    setPhase("locating");
    setIsSlow(false);
    setIsRetrying(true);
    try {
      await Promise.resolve(onRetry());
    } finally {
      setAttempt((current) => current + 1);
      setIsRetrying(false);
    }
  };

  return (
    <div className="relative min-h-[28rem]" aria-busy={masked || undefined}>
      <div
        aria-hidden={masked || undefined}
        inert={masked ? true : undefined}
        // 全局减少动效规则不应让遮罩和列表布局额外执行一次 visibility 过渡。
        className={cn("motion-reduce:transition-none motion-reduce:*:transition-none", masked && "invisible")}
      >
        {children}
        {targetId ? (
          <div
            className="h-[calc(100vh-6rem)]"
            data-slot="discussion-target-alignment-runway"
            aria-hidden="true"
          />
        ) : null}
      </div>
      {masked ? (
        <div className="absolute inset-0 z-[var(--layer-sticky)] bg-background" data-testid="discussion-target-mask">
          <div
            className="sticky top-20 flex min-h-[28rem] flex-col items-center justify-start gap-4 px-4 pt-10 text-center"
            role="status"
            aria-live="polite"
            aria-label={`正在定位目标${subject}`}
          >
            {failed ? null : <Loader2 className="size-5 animate-spin text-muted-foreground" />}
            <div>
              <p className="text-sm font-medium text-foreground">
                {failed ? `未能定位目标${subject}` : `正在定位目标${subject}…`}
              </p>
              {failed ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  目标可能已删除、暂时无法访问，或讨论列表加载失败。
                </p>
              ) : null}
            </div>
            {recoverable ? (
              <div ref={recovery} className="flex flex-wrap items-center justify-center gap-2">
                {failed || isRetrying ? (
                  <Button variant="outline" size="sm" disabled={isRetrying} onClick={() => void handleRetry()}>
                    {isRetrying ? "重试中…" : "重试"}
                  </Button>
                ) : null}
                <Button variant="ghost" size="sm" onClick={onBack}>
                  返回上一页
                </Button>
              </div>
            ) : null}
            {!failed ? (
              <div className="w-full max-w-md">
                <DiscussionRowsSkeleton />
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
      {targetId && phase === "revealed" ? (
        <p className="sr-only" role="status" aria-live="polite">
          目标{subject}已定位
        </p>
      ) : null}
    </div>
  );
}

/** 目标与归属重新校验期间的路由级遮罩；不渲染任何缓存正文。 */
export function DiscussionTargetRouteFallback() {
  return (
    <PageShell width="feed">
      <div
        className="min-h-[32rem] space-y-4 bg-background"
        role="status"
        aria-live="polite"
        aria-label="正在定位目标楼层"
      >
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-5 animate-spin" />
          正在定位目标楼层…
        </div>
        <DiscussionRowsSkeleton />
      </div>
    </PageShell>
  );
}
