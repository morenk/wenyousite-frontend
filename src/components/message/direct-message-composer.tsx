"use client";

import { useEffect, useRef, useState } from "react";
import { ImagePlus, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ImageUploadProgress } from "@/components/shared/image-upload-progress";
import { getApiErrorMessage } from "@/api/errors";
import {
  isUploadAbortError,
  uploadImageFile,
  validateImageFile,
  type UploadedImage,
  type UploadImageProgress as UploadImageProgressValue,
} from "@/lib/upload-image";
import { normalizeDirectMessageContent } from "@/lib/direct-message-content";
import {
  insertTextAtSelection,
  resolveInternalReferencePaste,
} from "@/lib/internal-reference";
import { StickerPickerPopover } from "@/components/sticker/sticker-picker-popover";
import type {
  DirectMessagePendingDraft,
  DirectMessageSendInput,
} from "@/lib/direct-message";
import type { UserSticker } from "@/api/hooks/use-stickers";

export type DirectMessageComposerValue = DirectMessageSendInput;

interface DirectMessageComposerProps {
  onSend: (value: DirectMessageComposerValue) => Promise<unknown>;
  reply?: { id: string; preview: string | null; cancel: () => void };
  submitLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  requestHint?: boolean | string;
  onPendingChange?: (draft: DirectMessagePendingDraft) => void;
  onPendingRemove?: (clientRequestId: string) => void;
}

export function DirectMessageComposer({
  onSend,
  reply,
  submitLabel = "发送",
  placeholder = "输入消息…",
  disabled = false,
  requestHint = false,
  onPendingChange,
  onPendingRemove,
}: DirectMessageComposerProps) {
  const [content, setContent] = useState("");
  const [image, setImage] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef<string | null>(null);
  const replyId = reply?.id;
  const previousReply = useRef(replyId);
  const uploadedImageRef = useRef<{ file: File; uploaded: UploadedImage } | null>(null);
  const restoreFocusRef = useRef(false);
  const objectUrlsRef = useRef(new Set<string>());
  const [uploadProgress, setUploadProgress] = useState<UploadImageProgressValue | null>(null);

  useEffect(() => () => {
    uploadAbortRef.current?.abort();
    for (const url of objectUrlsRef.current) URL.revokeObjectURL(url);
    objectUrlsRef.current.clear();
  }, []);

  useEffect(() => {
    if (isSending || disabled || !restoreFocusRef.current) return;
    restoreFocusRef.current = false;
    textareaRef.current?.focus();
  }, [disabled, isSending]);

  useEffect(() => {
    if (previousReply.current === replyId) return;
    previousReply.current = replyId;
    if (requestIdRef.current) onPendingRemove?.(requestIdRef.current);
    requestIdRef.current = null;
    if (replyId) textareaRef.current?.focus({ preventScroll: true });
  }, [onPendingRemove, replyId]);

  const clearImage = () => {
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;
    setUploadProgress(null);
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      objectUrlsRef.current.delete(previewUrl);
    }
    setPreviewUrl(null);
    setImage(null);
    uploadedImageRef.current = null;
    if (imageInputRef.current) imageInputRef.current.value = "";
    if (requestIdRef.current) onPendingRemove?.(requestIdRef.current);
    requestIdRef.current = null;
  };

  const createPreviewUrl = (file: File) => {
    const url = URL.createObjectURL(file);
    objectUrlsRef.current.add(url);
    return url;
  };

  const resetPendingRequest = () => {
    if (requestIdRef.current) onPendingRemove?.(requestIdRef.current);
    requestIdRef.current = null;
  };

  const handleImage = (file: File | undefined) => {
    if (!file) return;
    const error = validateImageFile(file);
    if (error) {
      toast.error(error);
      if (imageInputRef.current) imageInputRef.current.value = "";
      return;
    }
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      objectUrlsRef.current.delete(previewUrl);
    }
    if (requestIdRef.current) onPendingRemove?.(requestIdRef.current);
    setImage(file);
    uploadedImageRef.current = null;
    setPreviewUrl(createPreviewUrl(file));
    requestIdRef.current = null;
  };

  const handleSubmit = async () => {
    if (disabled || isSending || reply?.preview === null) return;
    const normalized = normalizeDirectMessageContent(content);
    if (!normalized && !image) {
      toast.error("请输入消息或选择一张图片");
      return;
    }
    restoreFocusRef.current = true;
    setIsSending(true);
    const submittedContent = content;
    const submittedImage = image;
    const submittedPreviewUrl = previewUrl;
    const clientRequestId = requestIdRef.current ??= crypto.randomUUID();
    const uploadController = image ? new AbortController() : null;
    uploadAbortRef.current = uploadController;
    const stagedBeforeUpload = !!image && !!submittedPreviewUrl && !!onPendingChange;
    let clearedComposer = stagedBeforeUpload;
    const pendingMedia = submittedImage && submittedPreviewUrl
      ? {
          id: `local:${clientRequestId}`,
          url: submittedPreviewUrl,
          thumbnailUrl: null,
          mediumUrl: null,
          contentType: submittedImage.type || null,
          width: null,
          height: null,
          animated: submittedImage.type === "image/gif",
        }
      : null;

    if (stagedBeforeUpload && pendingMedia) {
      onPendingChange({
        ...(normalized ? { content: normalized } : {}),
        clientRequestId,
        optimisticMedia: pendingMedia,
        deliveryState: "uploading",
        uploadProgress: null,
      });
      setContent("");
      setImage(null);
      setPreviewUrl(null);
      if (imageInputRef.current) imageInputRef.current.value = "";
    }

    try {
      const uploaded = image
        ? uploadedImageRef.current?.file === image
          ? uploadedImageRef.current.uploaded
          : await uploadImageFile(image, {
              signal: uploadController?.signal,
              purpose: "DIRECT_MESSAGE",
              onProgress: (progress) => {
                setUploadProgress(progress);
                if (stagedBeforeUpload && pendingMedia) {
                  onPendingChange?.({
                    ...(normalized ? { content: normalized } : {}),
                    clientRequestId,
                    optimisticMedia: pendingMedia,
                    deliveryState: "uploading",
                    uploadProgress: progress.percent,
                  });
                }
              },
            }).then((result) => {
              uploadedImageRef.current = { file: image, uploaded: result };
              return result;
            })
        : undefined;
      setUploadProgress(null);
      const sendPromise = onSend({
        ...(replyId ? { replyToMessageId: replyId } : {}),
        ...(normalized ? { content: normalized } : {}),
        ...(uploaded ? { mediaId: uploaded.mediaId } : {}),
        ...(uploaded ? {
          optimisticMedia: {
            id: uploaded.mediaId,
            url: uploaded.url,
            display: uploaded.display,
            thumbnailUrl: uploaded.thumbnailUrl ?? null,
            mediumUrl: uploaded.mediumUrl ?? null,
            contentType: uploaded.contentType ?? image?.type ?? null,
            width: uploaded.width ?? null,
            height: uploaded.height ?? null,
            animated: uploaded.animated,
          },
        } : {}),
        clientRequestId,
        ...(stagedBeforeUpload ? { optimisticAlreadyStaged: true } : {}),
      });
      if (!stagedBeforeUpload) {
        clearedComposer = true;
        setContent("");
        setImage(null);
        setPreviewUrl(null);
        if (imageInputRef.current) imageInputRef.current.value = "";
      }
      await sendPromise;
      if (submittedPreviewUrl) {
        URL.revokeObjectURL(submittedPreviewUrl);
        objectUrlsRef.current.delete(submittedPreviewUrl);
      }
      requestIdRef.current = null;
      uploadedImageRef.current = null;
    } catch (error) {
      if (stagedBeforeUpload && pendingMedia) {
        onPendingChange?.({
          ...(normalized ? { content: normalized } : {}),
          clientRequestId,
          optimisticMedia: pendingMedia,
          deliveryState: "failed",
          uploadProgress: null,
        });
      }
      if (clearedComposer) {
        setContent(submittedContent);
        if (submittedImage) {
          setImage(submittedImage);
          setPreviewUrl(submittedPreviewUrl);
        }
      }
      if (!isUploadAbortError(error)) {
        toast.error(getApiErrorMessage(error, "发送失败，请稍后重试"));
      }
    } finally {
      if (uploadAbortRef.current === uploadController) uploadAbortRef.current = null;
      setUploadProgress(null);
      setIsSending(false);
    }
  };

  const isPending = disabled || isSending || reply?.preview === null;
  const characterCount = Array.from(content).length;

  const handleSticker = async (sticker: UserSticker) => {
    setIsSending(true);
    try {
      await onSend({
        ...(replyId ? { replyToMessageId: replyId } : {}),
        stickerAssetId: sticker.asset.id,
        clientRequestId: crypto.randomUUID(),
        optimisticSticker: {
          ...sticker.asset,
          mediumUrl: null,
          contentType: null,
        },
      });
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="@container max-h-[min(55dvh,calc(var(--app-viewport-height,100dvh)*0.55))] min-w-0 shrink-0 overflow-y-auto overscroll-contain bg-card px-4 pb-3 pt-1 text-sm @max-[20rem]:px-2 @max-[10rem]:px-1">
      <div className="rounded-[var(--radius-card)] border border-border bg-muted/30 p-2 @max-[10rem]:p-1 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/15">
        {reply && (
          <div className="mb-1 flex items-center gap-2 border-l-2 border-brand-strong pl-2">
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{reply.preview ?? "引用已失效"}</span>
            <Button type="button" size="compact" variant="ghost" disabled={isSending} onClick={reply.cancel}>取消引用</Button>
          </div>
        )}
        {requestHint && (
          <p className="mb-1 px-1 text-xs text-muted-foreground">
            {typeof requestHint === "string"
              ? requestHint
              : "这是首条消息。对方接受前，你不能继续发送。"}
          </p>
        )}
        {previewUrl && (
          <div className="relative mb-2 w-fit max-w-full">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewUrl}
              alt="待发送图片预览"
              className="max-h-24 max-w-full rounded-[var(--radius-compact)] border border-border object-contain"
            />
            <button
              type="button"
              onClick={clearImage}
              disabled={isPending}
              aria-label="移除图片"
              className="absolute -right-1 -top-1 rounded-[var(--radius-control)] bg-foreground p-1.5 text-background shadow focus-visible:outline-2 focus-visible:outline-ring"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}
        <textarea
          ref={textareaRef}
          value={content}
          onChange={(event) => {
            setContent(Array.from(event.target.value).slice(0, 1000).join(""));
            resetPendingRequest();
          }}
          onPaste={(event) => {
            const textarea = event.currentTarget;
            const start = textarea.selectionStart ?? content.length;
            const end = textarea.selectionEnd ?? start;
            const paste = resolveInternalReferencePaste({
              clipboardText: event.clipboardData.getData("text/plain"),
              selectedText: content.slice(start, end),
            });
            if (!paste) return;
            const inserted = insertTextAtSelection(content, paste.serialized, start, end);
            if (Array.from(inserted.value).length > 1000) {
              event.preventDefault();
              toast.error("消息最多 1000 个字");
              return;
            }
            event.preventDefault();
            setContent(inserted.value);
            resetPendingRequest();
            window.requestAnimationFrame(() => {
              textareaRef.current?.setSelectionRange(inserted.cursor, inserted.cursor);
            });
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void handleSubmit();
            }
          }}
          rows={2}
          aria-label="消息内容"
          aria-keyshortcuts="Enter"
          disabled={isPending}
          placeholder={placeholder}
          className="block max-h-36 min-h-12 w-full resize-none bg-transparent px-1 py-1 outline-none placeholder:text-muted-foreground disabled:opacity-60 [field-sizing:content]"
        />
        {uploadProgress ? (
          <ImageUploadProgress
            progress={uploadProgress}
            onCancel={() => uploadAbortRef.current?.abort()}
            className="mt-2"
            compact
          />
        ) : null}
        <div className="mt-1 flex flex-wrap items-center justify-between gap-1.5 @max-[14rem]:gap-1">
          <div className="flex min-w-0 flex-wrap items-center gap-0.5 text-muted-foreground [&>button]:px-2 [&>button]:text-muted-foreground [&>button]:hover:text-foreground @max-[20rem]:[&>button]:px-1">
            <input
              ref={imageInputRef}
              type="file"
              accept="image/jpeg,image/png,image/gif,image/webp,image/avif"
              className="hidden"
              onChange={(event) => handleImage(event.target.files?.[0])}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isPending || !!image}
              onClick={() => imageInputRef.current?.click()}
            >
              <ImagePlus aria-hidden className="size-4" />
              <span className="@max-[14rem]:sr-only">图片</span>
            </Button>
            <StickerPickerPopover
              label={<span className="@max-[14rem]:sr-only">表情</span>}
              disabled={isPending}
              onSelect={handleSticker}
            />
          </div>
          <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2">
            {characterCount >= 900 && (
              <span className="text-xs tabular-nums text-muted-foreground">
                {characterCount}/1000
              </span>
            )}
            <Button
              type="button"
              size="compact"
              className="min-h-8 h-auto max-w-full whitespace-normal px-3 py-1 @max-[14rem]:px-1.5"
              onClick={() => void handleSubmit()}
              disabled={isPending}
            >
              {isSending && <Loader2 aria-hidden className="size-4 animate-spin" />}
              {uploadProgress?.stage === "uploading" && uploadProgress.percent !== null
                ? `上传 ${uploadProgress.percent}%`
                : submitLabel}
            </Button>
          </div>
        </div>
      </div>
      {image && (
        <p className="mt-2 text-xs text-warning">
          {image.type === "image/gif" && "GIF 动图会保留动画效果；"}
          图片链接无需登录即可打开，请勿发送敏感内容。
        </p>
      )}
    </div>
  );
}
