"use client";

import { createElement, lazy, useState, type ComponentType, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

/** 仅处理按需导入的失败。组件本身的渲染异常仍交给上层错误边界。 */
export function lazyWithRetry<Props extends object>(
  load: () => Promise<{ default: ComponentType<Props> }>,
  fallback: (props: NoInfer<Props>, action: ReactNode) => ReactNode,
) {
  // lazy 会记住首次失败的结果。显式重试导入后保存模块，重新打开时直接复用。
  type Module = Awaited<ReturnType<typeof load>>;
  let recovered: Module | undefined;
  function Recovery(props: Props) {
    const [loaded, setLoaded] = useState(recovered);
    const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
    if (loaded) return createElement(loaded.default, props);

    async function retry() {
      setState("loading");
      try {
        recovered = await load();
        setLoaded(recovered);
      } catch {
        setState("failed");
      }
    }
    return fallback(props, state === "failed" ? (
      <Button type="button" size="compact" variant="outline" onClick={() => window.location.reload()}>
        刷新页面
      </Button>
    ) : (
      <Button type="button" size="compact" variant="outline" pending={state === "loading"} pendingLabel="加载中" onClick={() => void retry()}>
        重试
      </Button>
    ));
  }

  return lazy<ComponentType<Props>>(() => load().catch(() => ({ default: Recovery })));
}
