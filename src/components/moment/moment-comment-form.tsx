"use client";

import { WritingCount } from "@/components/shared/writing-count";
import { writingLength } from "@/lib/writing-length";
import { zodResolver } from "@hookform/resolvers/zod";
import { ImagePlus, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { useCreateMomentComment } from "@/api/hooks/use-moments";
import { getApiErrorMessage, isContentUnavailableError } from "@/api/errors";
import { useContentAccessCache } from "@/api/hooks/use-content-access-cache";
import { ImageUploadProgress } from "@/components/shared/image-upload-progress";
import {
  InternalReferenceEditor,
  type InternalReferenceEditorHandle,
} from "@/components/shared/internal-reference-editor";
import { InternalReferenceInsert } from "@/components/shared/internal-reference-insert";
import { usePublicInviteConfirmation } from "@/components/shared/use-public-invite-confirmation";
import { StickerPickerPopover } from "@/components/sticker/sticker-picker-popover";
import { Button } from "@/components/ui/button";
import type { UserSticker } from "@/api/hooks/use-stickers";
import { useAuth } from "@/lib/auth";
import { compressMomentImage, validateMomentImageFile } from "@/lib/moment-image";
import {
  isUploadAbortError,
  uploadImageFile,
  type UploadImageProgress as UploadImageProgressValue,
  type UploadImageStage,
} from "@/lib/upload-image";
import { getStickerDisplayUrl, STICKER_DISPLAY_STYLE } from "@/lib/sticker-display";
import type { MomentReplyTarget } from "@/components/moment/moment-comment-types";
import { useLoginRedirect } from "@/hooks/use-login-redirect";

const commentSchema = z.object({
  content: z.string().trim().refine((value) => writingLength(value) <= 500, "评论最多 500 个字"),
});
type CommentForm = z.infer<typeof commentSchema>;

export function MomentCommentForm({
  momentId,
  replyTarget,
  onCancelReply,
}: {
  momentId: string;
  replyTarget: MomentReplyTarget;
  onCancelReply: () => void;
}) {
  const { user } = useAuth();
  const { clearMoment } = useContentAccessCache();
  const redirectToLogin = useLoginRedirect();
  const create = useCreateMomentComment(momentId, user?.id);
  const { confirmPublicInvite, resetPublicInviteConfirmation } = usePublicInviteConfirmation();
  const singleImageToastId = useId();
  const contentEditorRef = useRef<InternalReferenceEditorHandle | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const selectingRef = useRef(false);
  const submittingRef = useRef(false);
  const committingRef = useRef(false);
  const [selecting, setSelecting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const uploadedRef = useRef<{ file: File; mediaId: string } | null>(null);
  const preparedImageRef = useRef<{ source: File; file: File } | null>(null);
  const requestRef = useRef<{ signature: string; requestId: string } | null>(null);
  const [image, setImage] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [sticker, setSticker] = useState<UserSticker | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [uploadStage, setUploadStage] = useState<"compressing" | UploadImageStage | null>(null);
  const [uploadProgress, setUploadProgress] = useState<UploadImageProgressValue | null>(null);
  const {
    handleSubmit,
    reset,
    setError,
    clearErrors,
    control,
    formState: { errors },
  } = useForm<CommentForm>({
    resolver: zodResolver(commentSchema),
    defaultValues: { content: "" },
  });
  const comment = useWatch({ control, name: "content" });
  const pending = create.isPending || submitting || selecting || uploadStage !== null;
  const isExpanded = expanded || replyTarget !== null;

  useEffect(() => {
    if (isExpanded) contentEditorRef.current?.focus({ preventScroll: true });
  }, [isExpanded, replyTarget]);

  useEffect(() => {
    const input = imageInputRef.current;
    const cancel = () => { selectingRef.current = false; setSelecting(false); };
    input?.addEventListener("cancel", cancel);
    return () => input?.removeEventListener("cancel", cancel);
  }, [isExpanded, user]);

  useEffect(() => () => {
    uploadAbortRef.current?.abort();
    toast.dismiss(singleImageToastId);
  }, [singleImageToastId]);

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  if (!user) {
    return (
      <button
        type="button"
        onClick={() => redirectToLogin()}
        className="w-full rounded-[var(--radius-control)] bg-background/95 px-4 py-3 text-left text-sm text-muted-foreground backdrop-blur-xl transition-colors hover:bg-muted hover:text-foreground"
      >
        登录后发表评论
      </button>
    );
  }

  if (!isExpanded) {
    return (
      <div className="rounded-[var(--radius-panel)] bg-background/95 p-2 backdrop-blur-xl">
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="w-full rounded-[var(--radius-control)] bg-muted/85 px-4 py-3 text-left text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          {comment || image || sticker ? "继续编辑评论…" : "发表评论…"}
        </button>
      </div>
    );
  }

  const clearMedia = () => {
    if (committingRef.current) return;
    toast.dismiss(singleImageToastId);
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;
    submittingRef.current = false;
    setSubmitting(false);
    uploadedRef.current = null;
    preparedImageRef.current = null;
    requestRef.current = null;
    setUploadStage(null);
    setUploadProgress(null);
    setImage(null);
    setSticker(null);
    setPreviewUrl(null);
    if (imageInputRef.current) imageInputRef.current.value = "";
  };

  const selectImage = (file?: File) => {
    selectingRef.current = false;
    setSelecting(false);
    if (imageInputRef.current) imageInputRef.current.value = "";
    if (submittingRef.current) return;
    if (!file) return;
    if (image) {
      toast.info("评论只能添加一张图片，请先移除已选图片", { id: singleImageToastId });
      return;
    }
    const validationError = validateMomentImageFile(file);
    if (validationError) {
      toast.error(validationError);
      if (imageInputRef.current) imageInputRef.current.value = "";
      return;
    }
    uploadedRef.current = null;
    preparedImageRef.current = null;
    requestRef.current = null;
    setSticker(null);
    setImage(file);
    setPreviewUrl(URL.createObjectURL(file));
    clearErrors("content");
  };

  const selectSticker = (selected: UserSticker) => {
    if (committingRef.current) return;
    toast.dismiss(singleImageToastId);
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;
    submittingRef.current = false;
    setSubmitting(false);
    uploadedRef.current = null;
    preparedImageRef.current = null;
    requestRef.current = null;
    setUploadStage(null);
    setUploadProgress(null);
    setImage(null);
    setPreviewUrl(null);
    if (imageInputRef.current) imageInputRef.current.value = "";
    setSticker(selected);
    clearErrors("content");
  };

  const submit = async ({ content }: CommentForm) => {
    if (submittingRef.current || selectingRef.current) return;
    const normalized = content.trim();
    if (!normalized && !image && !sticker) {
      setError("content", { message: "请输入评论或选择一张图片/表情包" });
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    const controller = new AbortController();
    uploadAbortRef.current = controller;
    const isCurrent = () => uploadAbortRef.current === controller && !controller.signal.aborted;
    const submittedReplyTarget = replyTarget;
    const submittedImage = image;
    const submittedSticker = sticker;
    const signature = JSON.stringify([
      normalized,
      submittedReplyTarget?.id ?? null,
      submittedImage
        ? [submittedImage.name, submittedImage.type, submittedImage.size, submittedImage.lastModified]
        : null,
      submittedSticker?.asset.id ?? null,
    ]);
    const request = requestRef.current?.signature === signature
      ? requestRef.current
      : { signature, requestId: crypto.randomUUID() };
    requestRef.current = request;
    let commentSubmitted = false;
    try {
      if (!(await confirmPublicInvite(normalized)) || !isCurrent()) return;
      let mediaId: string | undefined;
      if (submittedImage) {
        if (uploadedRef.current?.file === submittedImage) {
          mediaId = uploadedRef.current.mediaId;
        } else {
          setUploadStage("compressing");
          setUploadProgress(null);
          let compressed = preparedImageRef.current?.source === submittedImage
            ? preparedImageRef.current.file
            : null;
          if (!compressed) {
            compressed = await compressMomentImage(submittedImage, { signal: controller.signal });
            if (!isCurrent()) return;
            preparedImageRef.current = { source: submittedImage, file: compressed };
          }
          const uploaded = await uploadImageFile(compressed, {
            signal: controller.signal,
            purpose: "MOMENT_COMMENT",
            clientNormalized: true,
            onStage: (stage) => { if (isCurrent()) setUploadStage(stage); },
            onProgress: (progress) => { if (isCurrent()) setUploadProgress(progress); },
          });
          if (!isCurrent()) return;
          mediaId = uploaded.mediaId;
          uploadedRef.current = { file: submittedImage, mediaId };
        }
      }
      if (!isCurrent()) return;
      commentSubmitted = true;
      committingRef.current = true;
      await create.mutateAsync({
        content: normalized,
        ...(mediaId ? { mediaId } : {}),
        ...(submittedSticker ? { stickerAssetId: submittedSticker.asset.id } : {}),
        replyToCommentId: submittedReplyTarget?.id,
        clientRequestId: request.requestId,
      });
      if (!isCurrent()) return;
      committingRef.current = false;
      resetPublicInviteConfirmation();
      requestRef.current = null;
      uploadedRef.current = null;
      reset();
      clearMedia();
      onCancelReply();
      setExpanded(false);
      toast.success(submittedReplyTarget ? "回复已发送" : "评论已发送");
    } catch (error) {
      if (!isCurrent() || isUploadAbortError(error)) return;
      committingRef.current = false;
      if (commentSubmitted && isContentUnavailableError(error)) {
        resetPublicInviteConfirmation();
        requestRef.current = null;
        reset();
        clearMedia();
        onCancelReply();
        setExpanded(false);
        clearMoment(momentId);
        toast.error("目标已删除或当前无法访问");
        return;
      }
      toast.error(getApiErrorMessage(error, commentSubmitted ? "评论发送失败，请稍后重试" : "图片准备或上传失败，请稍后重试"));
    } finally {
      if (uploadAbortRef.current === controller) {
        committingRef.current = false;
        uploadAbortRef.current = null;
        submittingRef.current = false;
        setSubmitting(false);
        setUploadStage(null);
        setUploadProgress(null);
      }
    }
  };

  const pendingLabel = uploadStage === "compressing"
    ? "正在准备"
    : uploadStage === "preparing"
      ? "正在准备"
      : uploadStage === "uploading"
        ? `正在上传${uploadProgress?.percent === null || uploadProgress?.percent === undefined ? "" : ` ${uploadProgress.percent}%`}`
        : uploadStage === "processing"
          ? "正在处理"
          : "发送";

  const insertReference = (markdown: string) => {
    contentEditorRef.current?.insertReference(markdown);
  };

  return (
    <form onSubmit={(event) => void handleSubmit(submit)(event)} className="rounded-[var(--radius-control)] bg-background/95 p-3 backdrop-blur-xl">
      <div className="mb-2 flex items-center justify-between px-1 text-xs text-muted-foreground">
        <span>{replyTarget ? `回复 ${replyTarget.username}` : "发表评论"}</span>
        <button
          type="button"
          disabled={pending}
          onClick={() => { toast.dismiss(singleImageToastId); onCancelReply(); setExpanded(false); }}
          className="rounded-[var(--radius-control)] p-1 hover:bg-muted disabled:opacity-50"
          aria-label="收起评论框"
        >
          <X className="size-3.5" />
        </button>
      </div>
      <Controller
        control={control}
        name="content"
        render={({ field }) => (
          <InternalReferenceEditor
            ref={contentEditorRef}
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            maxLength={500}
            trimForLimit
            ariaLabel={replyTarget ? `回复 ${replyTarget.username}` : "评论内容"}
            ariaInvalid={!!errors.content}
            placeholder={replyTarget ? `回复 ${replyTarget.username}` : "说说你的想法"}
            className="min-h-16 max-h-32 border-transparent bg-muted/70"
            disabled={pending}
            onLimitExceeded={() => setError("content", { message: "评论最多 500 个字" })}
          />
        )}
      />

      {previewUrl || sticker ? (
        <div className="relative mt-3 w-fit rounded-[var(--radius-compact)] bg-background/75 p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={sticker ? getStickerDisplayUrl(sticker.asset) : previewUrl ?? ""}
            alt={sticker ? "待发送表情包" : "待发送评论图片"}
            className={sticker ? "sticker-display object-contain" : "max-h-40 max-w-56 rounded-[var(--radius-compact)] object-contain"}
            style={sticker ? STICKER_DISPLAY_STYLE : undefined}
          />
          <button
            type="button"
            onClick={clearMedia}
            disabled={create.isPending}
            aria-label={sticker ? "移除表情包" : "移除评论图片"}
            className="absolute -right-2 -top-2 rounded-[var(--radius-control)] bg-foreground p-1 text-background shadow-sm disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X className="size-3" />
          </button>
        </div>
      ) : null}

      {uploadProgress ? (
        <ImageUploadProgress progress={uploadProgress} onCancel={clearMedia} className="mt-2" compact />
      ) : null}

      <div className="mt-2 flex items-center justify-between gap-3 px-1">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          <input
            ref={imageInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            aria-label="上传评论图片"
            className="hidden"
            onChange={(event) => selectImage(event.target.files?.[0])}
          />
          <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => {
            if (selectingRef.current || submittingRef.current) return;
            if (image) {
              toast.info("评论只能添加一张图片，请先移除已选图片", { id: singleImageToastId });
              return;
            }
            selectingRef.current = true;
            setSelecting(true);
            imageInputRef.current?.click();
          }}>
            <ImagePlus className="size-4" />图片
          </Button>
          <StickerPickerPopover disabled={pending} label="表情包" onSelect={selectSticker} />
          <InternalReferenceInsert
            disabled={pending}
            getSuggestedLabel={() => contentEditorRef.current?.getSelectedText() ?? ""}
            onInsert={insertReference}
            className="text-muted-foreground"
          />
          <WritingCount value={comment.trim()} limit={500} showCount />
        </div>
        <Button
          type="submit"
          variant="ghost"
          size="sm"
          className="shrink-0 text-brand-strong"
          pending={pending}
          pendingLabel={pendingLabel}
        >
          发送
        </Button>
      </div>
      {errors.content?.message ? <p className="mt-1 px-1 text-xs text-destructive">{errors.content.message}</p> : null}
    </form>
  );
}
