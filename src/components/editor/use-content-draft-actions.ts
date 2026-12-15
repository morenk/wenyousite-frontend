"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { getApiErrorMessage } from "@/api/errors";
import { useContentDrafts, type DraftItem } from "@/api/hooks/use-content-drafts";
import { useDeleteContentDraft } from "@/api/hooks/use-delete-content-draft";
import { useSaveDraft, type CreateDraftArgs } from "@/api/hooks/use-save-draft";
import { nextDraftCreation } from "./draft-creation";
import { useConfirm, type ConfirmOptions } from "@/components/ui/confirm-provider";
import type { MarkdownMediaAudio } from "@/lib/markdown-audio";
import type { MarkdownMediaDisplay } from "@/lib/media-display";

export interface ContentDraftsPanelProps {
  open: boolean;
  onClose: () => void;
  /** 恢复草稿：把内容回填给调用方（楼层/回复编辑器）；缺省时复制到剪贴板 */
  onRestore?: (snapshot: EditorDraftSnapshot) => boolean | void;
  /** 当前编辑器全文；托盘打开期间继续编辑时，保存操作始终使用最新内容 */
  initialContent?: string;
  flush?: () => string | null;
  saveDisabled?: boolean;
  autoSaveEnabled?: boolean;
  autoSaveStatus?: "idle" | "saving" | "saved" | "error";
  onAutoSaveChange?: (
    enabled: boolean,
    draft?: Pick<DraftItem, "id" | "version">,
    baseline?: string,
  ) => void;
}

export interface EditorDraftSnapshot {
  content: string;
  mediaDisplays?: readonly MarkdownMediaDisplay[];
  mediaAudios?: readonly MarkdownMediaAudio[];
}

type Action = "restore" | "save" | "delete" | "toggle";
type Active = () => boolean;

function readContent({ flush, initialContent }: ContentDraftsPanelProps) {
  return flush ? flush() : initialContent ?? "";
}

function sameDraft(a: DraftItem, b: DraftItem) {
  return a.id === b.id && a.slot === b.slot && a.userId === b.userId;
}

const failures: Record<Action, string> = {
  restore: "恢复失败，请重试",
  save: "保存失败，请重试",
  delete: "删除失败，请重试",
  toggle: "草稿刷新失败，请重试",
};

/** 同一编辑器只执行一个手动动作。跨请求和确认框的操作始终校验当前输入。 */
export function useContentDraftActions(props: ContentDraftsPanelProps) {
  const { data: drafts = [], isLoading, error, refetch, currentDraft } = useContentDrafts();
  const saveDraft = useSaveDraft();
  const deleteDraft = useDeleteContentDraft();
  const confirm = useConfirm();
  const [pending, setPending] = useState<Action | null>(null);
  const current = useRef(props);
  const operation = useRef<symbol | null>(null);
  const confirming = useRef(false);
  const trigger = useRef<HTMLElement | null>(null);
  const createAttempt = useRef<CreateDraftArgs | null>(null);

  useLayoutEffect(() => { current.current = props; });
  useLayoutEffect(() => () => { operation.current = null; }, []);
  useEffect(() => {
    if (pending !== null) return;
    // 等待时按钮暂时禁用。只在焦点丢失时归还，避免抢走用户已移到编辑器的焦点。
    const button = trigger.current;
    trigger.current = null;
    if (!button?.isConnected) return;
    const frame = requestAnimationFrame(() => {
      if (button.isConnected && document.activeElement === document.body) {
        button.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [pending]);

  const close = useCallback(() => {
    operation.current = null;
    setPending(null);
    current.current.onClose();
  }, []);

  useEffect(() => {
    // 已有请求时复用，不随上层每次输入创建的 onClose 重取。
    void refetch({ cancelRefetch: false });
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.repeat ||
          event.isComposing || confirming.current) return;
      if (event.target instanceof Element && event.target.closest('[role="alertdialog"]')) return;
      close();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [close, refetch]);

  async function run(action: Action, work: (active: Active) => Promise<void>) {
    if (operation.current !== null) return;
    const ticket = Symbol(action);
    operation.current = ticket;
    const active = () => operation.current === ticket;
    const button = document.activeElement;
    trigger.current = button instanceof HTMLButtonElement ? button : null;
    setPending(action);
    try {
      await work(active);
    } catch (err) {
      if (active()) toast.error(getApiErrorMessage(err, failures[action]));
    } finally {
      if (active()) {
        operation.current = null;
        setPending(null);
      }
    }
  }

  async function ask(options: ConfirmOptions) {
    confirming.current = true;
    try { return await confirm(options); }
    finally { confirming.current = false; }
  }

  async function refresh() {
    // TanStack Query 刷新失败时可能仍带 data，取消或失败均不可把缓存当作最新快照。
    const result = await refetch({ throwOnError: true });
    if (result.error || result.isError || !result.data) {
      throw result.error ?? new Error("草稿刷新失败，请重试");
    }
    return result.data;
  }

  function unchanged(before: string) {
    const after = readContent(current.current);
    if (after === null || (!props.saveDisabled && current.current.saveDisabled)) return false;
    if (after === before) return true;
    toast.error("正文已变化，请重试");
    return false;
  }

  function restore(draft: DraftItem) {
    return run("restore", async active => {
      const before = props.onRestore ? readContent(props) : "";
      if (before === null) return;
      const list = await refresh();
      if (!active()) return;
      const fresh = list.find(item => sameDraft(item, draft));
      if (!fresh) {
        toast.error("草稿已删除或替换");
        return;
      }
      if (!props.onRestore) {
        if (!navigator.clipboard) throw new Error("复制失败，请手动复制");
        await navigator.clipboard.writeText(fresh.content);
        if (active()) toast.success("已复制正文");
        return;
      }
      if (!unchanged(before)) return;
      if (props.saveDisabled || (before.trim() && before !== fresh.content)) {
        if (!await ask({
          title: "恢复草稿 " + fresh.slot + "？",
          description: "仅替换正文。",
          confirmLabel: "覆盖并恢复",
          destructive: true,
        }) || !active() || !unchanged(before)) return;
      }
      const { content, mediaDisplays, mediaAudios } = currentDraft(fresh);
      const apply = current.current.onRestore;
      if (apply && apply({ content, mediaDisplays, mediaAudios }) !== false) close();
    });
  }

  function remove(draft: DraftItem) {
    return run("delete", async active => {
      const deletingAutoSave = draft.slot === 1 && props.autoSaveEnabled;
      if (!await ask({
        title: "删除草稿 " + draft.slot + "？",
        description: deletingAutoSave
          ? "删除后无法恢复，自动保存也将关闭。当前正文不变。"
          : "删除后无法恢复。当前正文不变。",
        confirmLabel: "删除",
        destructive: true,
      }) || !active()) return;
      await deleteDraft.mutateAsync({ id: draft.id, version: draft.version });
      if (!active()) return;
      if (deletingAutoSave) current.current.onAutoSaveChange?.(false);
      toast.success("已删除草稿");
    });
  }

  function save(slot?: number) {
    return run("save", async active => {
      const content = readContent(props);
      if (props.saveDisabled || !content?.trim()) return;
      const occupied = drafts.find(item => item.slot === slot);
      if (occupied) {
        if (!await ask({
          title: "覆盖草稿 " + slot + "？",
          description: "将用当前正文替换此草稿。",
          confirmLabel: "确认覆盖",
          destructive: true,
        }) || !active() || current.current.saveDisabled || !unchanged(content)) return;
      }
      const request = occupied
        ? { draftId: occupied.id, content, version: occupied.version }
        : nextDraftCreation(createAttempt.current, content, slot);
      if ("clientRequestId" in request) createAttempt.current = request;
      const saved = await saveDraft.mutateAsync(request);
      if (!active()) return;
      createAttempt.current = null;
      if (saved.slot === 1 && current.current.autoSaveEnabled) {
        current.current.onAutoSaveChange?.(true, { id: saved.id, version: saved.version }, content);
      }
      toast.success("已保存到草稿 " + saved.slot);
    });
  }

  function toggle() {
    return run("toggle", async active => {
      if (props.autoSaveEnabled) {
        props.onAutoSaveChange?.(false);
        return;
      }
      const before = readContent(props);
      if (before === null) return;
      const list = await refresh();
      if (!active() || current.current.saveDisabled || !unchanged(before)) return;
      const first = list.find(item => item.slot === 1);
      if (first && (!await ask({
        title: "开启自动保存？",
        description: props.autoSaveStatus === "error" && before.trim() && before !== first.content
          ? "将用当前正文覆盖草稿 1。"
          : "修改正文时将自动覆盖草稿 1。",
        confirmLabel: "开启",
      }) || !active() || current.current.saveDisabled || !unchanged(before))) return;
      if (first) currentDraft(first);
      current.current.onAutoSaveChange?.(true, first && { id: first.id, version: first.version }, before);
    });
  }

  return { drafts, pending, isLoading, error, refetch, close, restore, remove, save, toggle };
}
