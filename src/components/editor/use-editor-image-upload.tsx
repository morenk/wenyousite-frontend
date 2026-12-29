import { useCallback, useEffect, useRef, useState } from "react";
import { Fragment } from "@milkdown/kit/prose/model";
import type { EditorView } from "@milkdown/kit/prose/view";
import { toast } from "sonner";
import { getApiErrorMessage } from "@/api/errors";
import { Button } from "@/components/ui/button";
import { ImageUploadProgress } from "@/components/shared/image-upload-progress";
import type { UploadImageOptions, UploadImageProgress, UploadedImage } from "@/lib/upload-image";

type Item = { file: File; url?: string };
type Batch = { view: EditorView; items: Item[] };
type Progress = { position?: string; progress: UploadImageProgress };

function insertImages({ view, items }: Batch) {
  if (view.isDestroyed || !view.editable || view.composing) return false;
  const { state } = view;
  const type = state.schema.nodes["image-block"];
  if (!type) return false;
  const nodes = items.flatMap(item => item.url ? [type.create({ src: item.url })] : []);
  if (!nodes.length) return false;
  // 等待上传时选区可能已变化，不能用图片替换刚选中的文字。
  const transaction = state.tr.insert(state.selection.to, Fragment.fromArray(nodes));
  if (!transaction.docChanged) return false;
  view.dispatch(transaction.scrollIntoView());
  view.focus();
  return true;
}

export function useEditorImageUpload(
  upload: ((file: File, options?: UploadImageOptions) => Promise<string>) | undefined,
  completed: (image: UploadedImage) => void,
) {
  const active = useRef<AbortController | null>(null);
  const waiting = useRef<Batch | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [retry, setRetry] = useState<Batch | null>(null);
  const hasPending = useCallback(() => Boolean(active.current || waiting.current), []);
  useEffect(() => () => active.current?.abort(), []);

  const cancel = useCallback(() => {
    active.current?.abort();
    active.current = null;
    waiting.current = null;
    setProgress(null);
    setRetry(null);
  }, []);

  const send = useCallback(async (controller: AbortController, file: File, position?: string) => {
    const { signal } = controller;
    if (!upload || signal.aborted) throw new DOMException("上传已取消", "AbortError");
    setProgress({ position, progress: { stage: "preparing", loadedBytes: null, totalBytes: null, percent: null } });
    const url = await upload(file, {
      signal,
      onProgress: value => { if (!signal.aborted && active.current === controller) setProgress({ position, progress: value }); },
      onCompleted: image => { if (!signal.aborted && active.current === controller) completed(image); },
    });
    if (signal.aborted) throw new DOMException("上传已取消", "AbortError");
    return url;
  }, [upload, completed]);

  const single = useCallback(async (file: File) => {
    if (waiting.current) throw new Error("请先处理待插入的图片");
    cancel();
    const controller = new AbortController();
    active.current = controller;
    try {
      return await send(controller, file);
    } catch (error) {
      if (!controller.signal.aborted) toast.error(getApiErrorMessage(error, "上传失败，请稍后重试"));
      throw error;
    } finally {
      if (active.current === controller) cancel();
    }
  }, [cancel, send]);

  const run = useCallback(async (batch: Batch) => {
    if (batch.view.isDestroyed || !batch.view.editable) return;
    if (waiting.current && (waiting.current !== batch || active.current)) return;
    cancel();
    const controller = new AbortController();
    active.current = controller;
    const { items } = batch;
    if (items.length > 1 || items.some(item => item.url)) waiting.current = batch;
    let failure: unknown;
    for (const [index, item] of items.entries()) {
      if (item.url) continue;
      const position = items.length > 1 ? (index + 1) + "/" + items.length : undefined;
      try {
        item.url = await send(controller, item.file, position);
      } catch (error) {
        failure ??= error;
      }
      if (controller.signal.aborted || batch.view.isDestroyed) return;
    }
    active.current = null;
    setProgress(null);
    const failed = items.some(item => !item.url);
    if (failed || !insertImages(batch)) {
      waiting.current = batch;
      setRetry(batch);
      if (failed) toast.error(getApiErrorMessage(failure, "图片上传失败"));
    } else {
      waiting.current = null;
    }
  }, [cancel, send]);

  const pick = useCallback((view: EditorView) => {
    if (waiting.current) { toast.error("请先处理待插入的图片"); return; }
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.multiple = true;
    input.onchange = () => {
      const items = Array.from(input.files ?? [], file => ({ file }));
      if (items.length) void run({ view, items });
    };
    input.click();
  }, [run]);

  const failures = retry?.items.filter(item => !item.url).length ?? 0;
  const feedback = progress ? (
    <ImageUploadProgress progress={progress.progress}
      label={progress.position && ("图片 " + progress.position)} onCancel={cancel}
      className="absolute right-3 top-12 z-[var(--layer-popup)] w-[min(22rem,calc(100%-1.5rem))] bg-background/95 shadow-popover backdrop-blur" />
  ) : retry ? (
    <div className="flex flex-wrap items-center gap-2 border-t border-border p-2 text-xs">
      <span role="status" className="mr-auto text-destructive">{failures ? failures + "/" + retry.items.length + " 张失败" : "图片等待插入"}</span>
      <Button type="button" size="sm" variant="ghost" onClick={cancel}>取消</Button>
      {failures > 0 && failures < retry.items.length &&
        <Button type="button" size="sm" variant="ghost" onClick={() => { if (insertImages(retry)) cancel(); }}>仅插入成功项</Button>}
      <Button type="button" size="sm" variant="outline" onClick={() => void run(retry)}>{failures ? "重试失败项" : "插入图片"}</Button>
    </div>
  ) : null;
  return { single, pick, hasPending, feedback };
}
