/** 正文草稿面板：全局 5 槽位草稿池（楼层/回复内容暂存，与主题帖草稿隔离） */

"use client";

import {
  X,
  Trash2,
  RotateCcw,
  StickyNote,
  Loader2,
  Save,
  Inbox,
} from "lucide-react";
import { useDraftSlots } from "@/api/hooks/use-draft-slots";
import { useContentDraftActions, type ContentDraftsPanelProps } from "./use-content-draft-actions";
import { Button } from "@/components/ui/button";
import { WenyouTime } from "@/components/shared/wenyou-time";
import { parseInlineDiceNodes } from "@/lib/dice-inline";
import { memo } from "react";
import { writingLength } from "@/lib/writing-length";
import { parseMarkdownPreviewTokens } from "@/lib/markdown-block-boundaries";
import { formatMarkdownPreview } from "@/lib/markdown-preview";

export type { ContentDraftsPanelProps, EditorDraftSnapshot } from "./use-content-draft-actions";

const DraftStats = memo(function DraftStats({ content }: { content: string }) {
  const images = parseMarkdownPreviewTokens(content).reduce((total, token) =>
    total + (token.children?.filter((child) => child.type === "image").length ?? 0), 0);
  return <span className="mr-auto text-[11px] tabular-nums text-muted-foreground">{writingLength(content)} 字 · {images} 图</span>;
});

export function ContentDraftsPanel(props: ContentDraftsPanelProps) {
  return props.open ? <OpenDraftsPanel {...props} /> : null;
}

function OpenDraftsPanel(props: ContentDraftsPanelProps) {
  const { initialContent = "", saveDisabled, autoSaveEnabled = false, autoSaveStatus, onAutoSaveChange } = props;
  const { drafts, pending, isLoading, error, refetch, close, restore, remove, save, toggle } = useContentDraftActions(props);
  const { data: slots } = useDraftSlots();
  const usedSlots = slots?.usedSlots ?? drafts.length;
  const maxSlots = slots?.maxSlots ?? 5;
  const draftBySlot = new Map(drafts.map((draft) => [draft.slot, draft]));
  const diceCount = parseInlineDiceNodes(initialContent).length;
  const empty = !initialContent.trim();
  const busy = pending !== null;
  const cannotSave = saveDisabled || empty || busy;

  return (
    <section
      data-slot="content-drafts-panel"
      className="@container border-t border-border bg-muted/20"
      role="region"
      aria-label="正文草稿"
      aria-busy={busy}
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-foreground">
          <StickyNote className="size-4 shrink-0 text-brand-strong" />
          正文草稿
        </h2>
        <span className="text-xs tabular-nums text-muted-foreground">{usedSlots}/{maxSlots}</span>
        {busy && <Loader2 role="status" aria-label="处理中" className="size-3.5 animate-spin text-muted-foreground" />}
        <Button type="button" size="icon-compact" variant="ghost" className="ml-auto text-muted-foreground"
          onClick={close} aria-label="收起正文草稿">
          <X />
        </Button>
      </div>

      <div className="max-h-[min(22rem,52vh)] overflow-y-auto overscroll-contain px-3 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
            <button
              type="button"
              data-slot="content-drafts-autosave-switch"
              role="switch"
              aria-checked={autoSaveEnabled}
              aria-label="自动保存到草稿 1"
              onClick={toggle}
              disabled={busy || !onAutoSaveChange || (!autoSaveEnabled && (saveDisabled || isLoading || !!error))}
              className={`relative h-6 w-11 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50 ${
                autoSaveEnabled ? "bg-brand-strong" : "bg-muted-foreground/30"
              }`}
            >
              <span
                data-slot="content-drafts-autosave-thumb"
                aria-hidden="true"
                className={`pointer-events-none absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-card shadow transition-transform ${
                  autoSaveEnabled ? "translate-x-5" : "translate-x-0"
                }`}
              />
            </button>
            <div className="min-w-0">
              <p className="text-xs font-medium text-foreground">自动保存到草稿 1</p>
              {autoSaveStatus === "error" ? (
                <p role="status" className="text-xs text-destructive">保存失败，请重新开启</p>
              ) : empty || diceCount > 0 ? (
                <p className="text-xs text-muted-foreground">{empty ? "正文为空" : diceCount + " 个待掷骰子"}</p>
              ) : null}
            </div>
          </div>
          {!isLoading && !error && usedSlots < maxSlots && (
            <Button type="button" size="compact" variant="outline" className="gap-1.5 px-2.5 text-xs"
              disabled={cannotSave} onClick={() => save()}>
              <Save />
              <span className="text-xs font-medium">保存到空闲位</span>
            </Button>
          )}
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-3 py-10">
            <Inbox className="h-9 w-9 text-muted-foreground/50" />
            <p className="text-sm text-muted-foreground">草稿加载失败</p>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => refetch()}>
              重试
            </Button>
          </div>
        ) : (
          <ol className="grid grid-cols-1 gap-2 @min-[34rem]:grid-cols-2">
            {Array.from({ length: maxSlots }, (_, i) => i + 1).map((slot) => {
              const draft = draftBySlot.get(slot);
              if (!draft) {
                return (
                  <li
                    key={slot}
                    className="flex min-h-16 flex-wrap items-center gap-x-3 gap-y-1 rounded-[var(--radius-card)] border border-dashed border-border bg-background/60 px-3 py-2.5"
                  >
                    <span className="font-utility text-base font-medium tabular-nums text-muted-foreground">
                      {String(slot).padStart(2, "0")}
                    </span>
                    <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2">
                      <p className="text-xs text-muted-foreground">未保存</p>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="px-0 text-xs text-brand-strong hover:bg-transparent hover:text-brand-strong"
                        onClick={() => save(slot)}
                        disabled={cannotSave}
                      >
                        <span className="text-xs font-medium">保存当前正文</span>
                      </Button>
                    </div>
                  </li>
                );
              }
              return (
                <li
                  key={draft.id}
                  className="relative min-h-28 overflow-hidden rounded-[var(--radius-card)] border border-border bg-background px-3 py-2.5 pl-12"
                >
                  <span className="absolute inset-y-0 left-0 flex w-9 items-start justify-center border-r border-border bg-muted/35 pt-2.5 font-utility text-base font-medium tabular-nums text-brand-strong">
                    {String(slot).padStart(2, "0")}
                  </span>
                  <div className="flex flex-wrap items-center justify-end gap-x-2">
                    <DraftStats content={draft.content} />
                    {slot === 1 && autoSaveEnabled ? (
                      <span className="text-[11px] font-medium text-muted-foreground">
                        自动保存
                      </span>
                    ) : null}
                    <WenyouTime value={draft.updatedAt} className="text-[11px] text-muted-foreground" />
                  </div>
                  <p className="mt-1 line-clamp-2 min-h-8 whitespace-pre-wrap break-words text-xs leading-4 text-foreground">
                    {formatMarkdownPreview(draft.content) || "（无正文）"}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-1 px-2 text-xs"
                      onClick={() => restore(draft)}
                      disabled={busy}
                    >
                      <RotateCcw className="size-3.5" />
                      <span className="text-xs font-medium">恢复</span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="gap-1 px-2 text-xs"
                      onClick={() => save(slot)}
                      disabled={cannotSave}
                      aria-label={`覆盖草稿 ${slot}`}
                    >
                      <Save className="size-3.5" />
                      <span className="text-xs font-medium">覆盖</span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="ml-auto px-2 text-muted-foreground hover:text-destructive"
                      onClick={() => remove(draft)}
                      disabled={busy}
                      aria-label="删除草稿"
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}
