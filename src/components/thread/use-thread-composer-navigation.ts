"use client";

import { useNavigationGuard } from "@/hooks/use-navigation-guard";
import { useThreadComposerSession } from "./thread-composer-context";

/** 浏览器遍历和普通链接沿用编辑器的关闭流程。正文同步与刷新保护由编辑器负责。 */
export function useThreadComposerNavigation() {
  const composer = useThreadComposerSession();
  const { session, close, pending } = composer;
  useNavigationGuard({
    dirty: !!session,
    busy: pending,
    confirmLeave: async () => {
      // 链接可能在最后一次输入的同一任务中触发，先让 ProseMirror 的 DOM 观察器提交变更。
      await Promise.resolve();
      return close({ sessionKey: session?.key });
    },
    guardDocument: false,
    // 帖内搜索会先确认编辑状态，再原地定位、交接焦点。
    shouldGuardLink: (link) => !link.hasAttribute("data-thread-search-result"),
  });
  return composer;
}
