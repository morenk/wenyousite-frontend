"use client";

import { Download } from "lucide-react";
import { useRef, useState } from "react";

import { getApiErrorMessage } from "@/api/errors";
import {
  isThreadExportMediaLimitError,
  useThreadExport,
  type ThreadExportOptions,
} from "@/api/hooks/use-thread-export";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogCloseButton,
  DialogFooter,
  DialogPopup,
  DialogPortal,
  DialogTitle,
  DialogViewport,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

interface ThreadExportDialogProps {
  threadId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const FORMAT_OPTIONS = [
  { value: "HTML", label: "HTML" },
  { value: "TXT", label: "TXT" },
  { value: "MARKDOWN", label: "Markdown" },
] as const satisfies ReadonlyArray<{ value: ThreadExportOptions["format"]; label: string }>;

export function ThreadExportDialog({
  threadId,
  open,
  onOpenChange,
}: ThreadExportDialogProps) {
  const [format, setFormat] = useState<ThreadExportOptions["format"]>("HTML");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [canRetryWithoutMedia, setCanRetryWithoutMedia] = useState(false);
  const submitting = useRef(false);
  const exportMutation = useThreadExport();

  const submit = async (includeMedia = true) => {
    if (submitting.current) return;
    submitting.current = true;
    setErrorMessage(null);
    setCanRetryWithoutMedia(false);
    try {
      const { blob, filename } = await exportMutation.mutateAsync({
        threadId,
        options: {
          format,
          includeAuthors: true,
          includeTimestamps: true,
          includeFloorNumbers: true,
          includeReplyTargets: true,
          includeSourceLinks: false,
          includeMedia,
        },
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      try {
        anchor.href = url;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
      } finally {
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
      }
      onOpenChange(false);
    } catch (error) {
      const mediaLimit = includeMedia && isThreadExportMediaLimitError(error);
      setCanRetryWithoutMedia(mediaLimit);
      setErrorMessage(mediaLimit
        ? "图片超过打包上限，可不含图片重试。"
        : getApiErrorMessage(error, "导出失败，请稍后重试。"));
    } finally {
      submitting.current = false;
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !submitting.current && onOpenChange(next)}>
      <DialogPortal>
        <DialogBackdrop />
        <DialogViewport>
          <DialogPopup className="flex max-w-md flex-col !overflow-hidden">
            <div className="flex shrink-0 items-center justify-between gap-4 border-b border-border px-6 py-5">
              <DialogTitle>导出帖子</DialogTitle>
              <DialogCloseButton label="关闭导出帖子" disabled={exportMutation.isPending} />
            </div>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
              className="flex min-h-0 flex-1 flex-col"
            >
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-6 py-5">
                <fieldset disabled={exportMutation.isPending} className="space-y-2 disabled:opacity-60">
                  <legend className="text-sm font-medium text-foreground">格式</legend>
                  <div className="grid grid-cols-1 gap-2 min-[460px]:grid-cols-3">
                    {FORMAT_OPTIONS.map((option) => (
                      <label
                        key={option.value}
                        className={cn(
                          "flex min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-border px-2 py-3 text-sm focus-within:ring-2 focus-within:ring-ring/30",
                          format === option.value && "border-brand-strong/40 bg-brand-strong/5",
                          exportMutation.isPending && "cursor-wait",
                        )}
                      >
                        <input
                          type="radio"
                          name="thread-export-format"
                          value={option.value}
                          checked={format === option.value}
                          onChange={() => {
                            setFormat(option.value);
                            setErrorMessage(null);
                            setCanRetryWithoutMedia(false);
                          }}
                          className="size-4 shrink-0 accent-[var(--brand-strong)]"
                        />
                        {option.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
                {errorMessage ? (
                  <div className="space-y-2">
                    <p role="alert" className="rounded-[var(--radius-compact)] bg-destructive-soft px-3 py-2 text-sm text-destructive">
                      {errorMessage}
                    </p>
                    {canRetryWithoutMedia ? (
                      <Button type="button" variant="outline" size="compact" disabled={exportMutation.isPending} onClick={() => void submit(false)}>
                        不含图片重试
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>
              <DialogFooter className="shrink-0 border-t border-border px-6 py-4">
                <DialogClose type="button" disabled={exportMutation.isPending} className={buttonVariants({ variant: "ghost", size: "compact" })}>
                  取消
                </DialogClose>
                <Button type="submit" size="compact" pending={exportMutation.isPending} pendingLabel="正在导出…">
                  <Download className="size-4" aria-hidden="true" />
                  下载 ZIP
                </Button>
              </DialogFooter>
            </form>
          </DialogPopup>
        </DialogViewport>
      </DialogPortal>
    </Dialog>
  );
}
