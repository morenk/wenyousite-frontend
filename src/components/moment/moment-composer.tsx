"use client";

import { WritingCount } from "@/components/shared/writing-count";
import { writingLength } from "@/lib/writing-length";
import { useUploadOperation } from "@/hooks/use-upload-operation";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, ArrowRight, ImagePlus, Loader2, Star, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { z } from "zod";
import { useCreateMoment } from "@/api/hooks/use-moments";
import { getApiErrorMessage } from "@/api/errors";
import { ImageUploadProgress } from "@/components/shared/image-upload-progress";
import {
  InternalReferenceEditor,
  type InternalReferenceEditorHandle,
} from "@/components/shared/internal-reference-editor";
import { InternalReferenceInsert } from "@/components/shared/internal-reference-insert";
import { usePublicInviteConfirmation } from "@/components/shared/use-public-invite-confirmation";
import { Tooltip } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBackdrop,
  DialogCloseButton,
  DialogPopup,
  DialogPortal,
  DialogTitle,
  DialogViewport,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { deleteMomentDraft, loadMomentDraft, saveMomentDraft } from "@/lib/moment-draft";
import { compressMomentImage, validateMomentImageFile } from "@/lib/moment-image";
import { markMomentFeedReturn } from "@/lib/moment-navigation";
import {
  isUploadAbortError,
  uploadImageFile,
  type UploadImageProgress as UploadImageProgressValue,
} from "@/lib/upload-image";
import { cn } from "@/lib/utils";

const schema = z.object({
  title: z.string().trim().refine((value) => writingLength(value) >= 2, "标题至少 2 个字").refine((value) => writingLength(value) <= 40, "标题最多 40 个字"),
  content: z.string().refine((value) => writingLength(value) <= 1000, "正文最多 1000 个字"),
});

type FormValues = z.infer<typeof schema>;
type LocalImage = { id: string; file: File; previewUrl: string };

interface MomentComposerProps {
  open: boolean;
  userId: string;
  onClose: () => void;
}

export function MomentComposer(props: MomentComposerProps) {
  return <UserMomentComposer key={props.userId} {...props} />;
}

function UserMomentComposer({ open, userId, onClose }: MomentComposerProps) {
  const router = useRouter();
  const pathname = usePathname();
  const createMoment = useCreateMoment();
  const { confirmPublicInvite, resetPublicInviteConfirmation } = usePublicInviteConfirmation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const contentEditorRef = useRef<InternalReferenceEditorHandle>(null);
  const draftReadyRef = useRef(false);
  const quotaWarningRef = useRef(false);
  const composerClosedRef = useRef(!open);
  const upload = useUploadOperation();
  const { cancel: cancelUpload, invalidate: invalidateUpload, isSaving } = upload;
  const previewUrls = useRef(new Set<string>());
  const compressedFilesRef = useRef(new Map<string, File>());
  const uploadedMediaIdsRef = useRef(new Map<string, string>());
  const publishRef = useRef<{ signature: string; requestId: string; mediaIds: string[] } | null>(null);
  const [failedImages, setFailedImages] = useState<string[]>([]);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [images, setImages] = useState<LocalImage[]>([]);
  const [coverFileId, setCoverFileId] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [imageUploadProgress, setImageUploadProgress] = useState<UploadImageProgressValue | null>(null);
  const [activeImagePosition, setActiveImagePosition] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    reset,
    setValue,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { title: "", content: "" },
  });
  const title = useWatch({ control, name: "title" });
  const content = useWatch({ control, name: "content" });
  const isPublishing = createMoment.isPending || upload.phase === "saving";
  const isUploading = upload.pending && !isPublishing;
  const pending = isPublishing || upload.pending;

  const closeComposer = useCallback(() => {
    if (isSaving() || composerClosedRef.current) return;
    composerClosedRef.current = true;
    if (cancelUpload()) {
      setUploadProgress(null);
      setImageUploadProgress(null);
      setActiveImagePosition(null);
      toast.info("已取消上传，草稿仍为你保留");
    }
    onClose();
  }, [isSaving, cancelUpload, onClose]);

  useEffect(() => {
    composerClosedRef.current = !open;
    if (!open) invalidateUpload();
  }, [open, invalidateUpload]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    draftReadyRef.current = false;
    void loadMomentDraft(userId)
      .then((draft) => {
        if (!active) return;
        if (draft) {
          setValue("title", draft.title);
          setValue("content", draft.content);
          previewUrls.current.forEach((url) => URL.revokeObjectURL(url));
          previewUrls.current.clear();
          const restored = draft.files.map(({ id, file }) => {
            const previewUrl = URL.createObjectURL(file);
            previewUrls.current.add(previewUrl);
            return { id, file, previewUrl };
          });
          setImages(restored);
          setCoverFileId(draft.coverFileId && restored.some((image) => image.id === draft.coverFileId) ? draft.coverFileId : restored[0]?.id ?? null);
        }
        draftReadyRef.current = true;
      })
      .catch(() => {
        draftReadyRef.current = true;
      });
    return () => { active = false; };
  }, [open, setValue, userId]);

  useEffect(() => {
    if (!open || !draftReadyRef.current) return;
    const timeout = window.setTimeout(() => {
      void saveMomentDraft({
        userId,
        title,
        content,
        files: images.map(({ id, file }) => ({ id, file })),
        coverFileId,
        updatedAt: Date.now(),
      }).catch(() => {
        if (quotaWarningRef.current) return;
        quotaWarningRef.current = true;
        toast.warning("设备存储空间不足，图片草稿可能无法恢复；文字仍可继续发布");
      });
    }, 600);
    return () => window.clearTimeout(timeout);
  }, [content, coverFileId, images, open, title, userId]);

  useEffect(() => {
    const urls = previewUrls.current;
    return () => { urls.forEach((url) => URL.revokeObjectURL(url)); urls.clear(); };
  }, []);

  if (!open) return null;

  const addFiles = (files: FileList | null) => {
    if (!files) return;
    const selected = Array.from(files);
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (upload.isPending()) return;
    if (images.length + selected.length > 9) {
      toast.error("每条动态最多 9 张图片");
      return;
    }
    for (const file of selected) {
      const error = validateMomentImageFile(file);
      if (error) {
        toast.error(`${file.name}：${error}`);
        return;
      }
    }
    const added = selected.map((file) => {
      const previewUrl = URL.createObjectURL(file);
      previewUrls.current.add(previewUrl);
      return { id: crypto.randomUUID(), file, previewUrl };
    });
    setImages((current) => [...current, ...added]);
    setCoverFileId((current) => current ?? added[0]?.id ?? null);
  };

  const removeImage = (id: string) => {
    if (upload.isPending()) return;
    compressedFilesRef.current.delete(id);
    uploadedMediaIdsRef.current.delete(id);
    setFailedImages(current => current.filter(item => item !== id));
    setImages((current) => {
      const target = current.find((image) => image.id === id);
      if (target) { URL.revokeObjectURL(target.previewUrl); previewUrls.current.delete(target.previewUrl); }
      const next = current.filter((image) => image.id !== id);
      setCoverFileId((cover) => cover === id ? next[0]?.id ?? null : cover);
      return next;
    });
  };

  const moveImage = (index: number, direction: -1 | 1) => {
    if (upload.isPending()) return;
    const target = index + direction;
    if (target < 0 || target >= images.length) return;
    setImages((current) => {
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const clearDraft = async () => {
    images.forEach((image) => { URL.revokeObjectURL(image.previewUrl); previewUrls.current.delete(image.previewUrl); });
    setImages([]);
    setCoverFileId(null);
    compressedFilesRef.current.clear();
    uploadedMediaIdsRef.current.clear();
    setFailedImages([]);
    reset({ title: "", content: "" });
    publishRef.current = null;
    await deleteMomentDraft(userId).catch(() => undefined);
    toast.success("草稿已清空");
  };

  const submit = async (values: FormValues) => {
    if (composerClosedRef.current) return;
    const operation = upload.start();
    if (!operation) return;
    setUploadProgress(null);
    setImageUploadProgress(null);
    setActiveImagePosition(null);
    const signature = JSON.stringify({
      title: values.title.trim(),
      content: values.content,
      files: images.map((image) => [image.id, image.file.name, image.file.size]),
      coverFileId,
    });
    let request = publishRef.current?.signature === signature ? publishRef.current : null;
    try {
      if (!(await confirmPublicInvite(values.content)) || !operation.isCurrent()) return;
      if (!request) {
        const mediaIds: string[] = [];
        const failed: string[] = [];
        let firstError: unknown;
        setFailedImages([]);
        for (let index = 0; index < images.length; index += 1) {
          if (!operation.isCurrent()) return;
          const position = (index + 1) + "/" + images.length;
          const image = images[index];
          const existingMediaId = uploadedMediaIdsRef.current.get(image.id);
          if (existingMediaId) {
            mediaIds.push(existingMediaId);
            continue;
          }
          setActiveImagePosition(position);
          setImageUploadProgress(null);
          setUploadProgress(position);
          try {
            let uploadFile = compressedFilesRef.current.get(image.id);
            if (!uploadFile) {
              setUploadProgress(`正在准备${position}`);
              uploadFile = await compressMomentImage(image.file, {
                signal: operation.signal,
              });
              if (!operation.isCurrent()) return;
              compressedFilesRef.current.set(image.id, uploadFile);
            }
            operation.setPhase("uploading");
            const uploaded = await uploadImageFile(uploadFile, {
              signal: operation.signal,
              purpose: "MOMENT",
              clientNormalized: true,
              onStage: (stage) => {
                if (!operation.isCurrent()) return;
                if (stage === "preparing") setUploadProgress(`正在准备${position}`);
                if (stage === "uploading") setUploadProgress(`正在上传${position}`);
                if (stage === "processing") setUploadProgress(`正在处理${position}`);
              },
              onProgress: (progress) => {
                if (!operation.isCurrent()) return;
                setImageUploadProgress(progress);
                if (progress.stage === "uploading" && progress.percent !== null) {
                  setUploadProgress(`正在上传${position} · ${progress.percent}%`);
                }
              },
            });
            if (!operation.isCurrent()) return;
            mediaIds.push(uploaded.mediaId);
            uploadedMediaIdsRef.current.set(image.id, uploaded.mediaId);
          } catch (error) {
            if (!operation.isCurrent() || isUploadAbortError(error)) throw error;
            firstError ??= error;
            failed.push(image.id);
          }
        }
        if (failed.length) {
          setFailedImages(failed);
          throw firstError;
        }
        if (!operation.isCurrent()) return;
        request = { signature, requestId: crypto.randomUUID(), mediaIds };
        publishRef.current = request;
      }
      if (!operation.isCurrent()) return;
      operation.setPhase("saving");
      setImageUploadProgress(null);
      setUploadProgress("正在发布动态");
      const coverIndex = images.findIndex((image) => image.id === coverFileId);
      const created = await createMoment.mutateAsync({
        title: values.title.trim(),
        content: values.content,
        mediaIds: request.mediaIds,
        coverMediaId: coverIndex >= 0 ? request.mediaIds[coverIndex] : null,
        clientRequestId: request.requestId,
      });
      if (!operation.isCurrent()) return;
      resetPublicInviteConfirmation();
      await deleteMomentDraft(userId).catch(() => undefined);
      if (!operation.isCurrent()) return;
      images.forEach((image) => { URL.revokeObjectURL(image.previewUrl); previewUrls.current.delete(image.previewUrl); });
      reset({ title: "", content: "" });
      setImages([]);
      setCoverFileId(null);
      compressedFilesRef.current.clear();
      uploadedMediaIdsRef.current.clear();
      setFailedImages([]);
      publishRef.current = null;
      toast.success("动态已发布");
      onClose();
      markMomentFeedReturn(created.id, pathname);
      router.push(`/moments/${created.id}`);
    } catch (error) {
      if (operation.isCurrent() && !isUploadAbortError(error)) {
        toast.error(getApiErrorMessage(error, "发布失败，请检查网络后重试"));
      }
    } finally {
      if (operation.isCurrent()) {
        setUploadProgress(null);
        setImageUploadProgress(null);
        setActiveImagePosition(null);
      }
      operation.finish();
    }
  };

  const selectedCover = images.find((image) => image.id === coverFileId);

  const insertReference = (markdown: string) => {
    contentEditorRef.current?.insertReference(markdown);
  };

  const coverPreview = <>
          {selectedCover ? (
            <div className="relative aspect-[3/4] w-full max-w-sm overflow-hidden rounded-[var(--radius-compact)] bg-card">
              {/* eslint-disable-next-line @next/next/no-img-element -- 本地 Blob 草稿预览 */}
              <img src={selectedCover.previewUrl} alt="封面预览" className="h-full w-full object-cover" />
              <span className="absolute bottom-3 left-3 rounded-full bg-foreground/60 px-3 py-1 text-xs font-medium text-background">封面预览</span>
            </div>
          ) : (
            <div
              className="moment-text-cover flex aspect-[3/4] w-full max-w-sm items-center rounded-[var(--radius-compact)] px-9 py-10"
              data-cover-theme="ROSE"
            >
              <p className="line-clamp-5 font-display text-3xl font-medium leading-[1.55] tracking-wide">{title.trim() || "封面预览"}</p>
            </div>
          )}
  </>;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) closeComposer();
      }}
    >
      <DialogPortal>
        <DialogBackdrop />
        <DialogViewport>
          <DialogPopup
            data-slot="moment-composer-shell"
            className="grid h-[min(92dvh,52rem)] max-h-none max-w-5xl grid-cols-1 md:grid-cols-[minmax(18rem,0.8fr)_minmax(0,1.2fr)] overflow-hidden rounded-[var(--radius-panel)] border-0 p-0"
          >
        <div className="hidden min-h-0 items-center justify-center overflow-hidden bg-muted/55 p-8 md:flex">
          {coverPreview}
        </div>

        <form data-slot="moment-composer-form" onSubmit={(event) => void handleSubmit(submit)(event)} className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden">
          <header className="relative z-10 flex items-center justify-between bg-background px-6 py-4">
            <DialogTitle className="text-xl">发布动态</DialogTitle>
            <DialogCloseButton
              disabled={isPublishing}
              label={isUploading ? "取消上传并关闭发布器" : "关闭发布器"}
            />
          </header>

          <div data-slot="moment-composer-scroll" className="moment-composer-scroll min-h-0 space-y-5 overflow-y-auto overscroll-contain px-6 pb-5">
            <div className="space-y-1.5">
              <Label htmlFor="moment-title">标题</Label>
              <Input id="moment-title" readOnly={pending} placeholder="写下这条动态想说的事" aria-invalid={!!errors.title} {...register("title")} />
              <div className="flex justify-between text-xs"><span className="text-destructive">{errors.title?.message}</span><WritingCount value={title.trim()} limit={40} showCount /></div>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-3">
                <Label>正文</Label>
                <InternalReferenceInsert
                  disabled={pending}
                  getSuggestedLabel={() => contentEditorRef.current?.getSelectedText() ?? ""}
                  onInsert={insertReference}
                  className="text-muted-foreground"
                />
              </div>
              <Controller
                control={control}
                name="content"
                render={({ field }) => (
                  <InternalReferenceEditor
                    ref={contentEditorRef}
                    id="moment-content"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    maxLength={1000}
                    ariaLabel="正文"
                    ariaInvalid={!!errors.content}
                    placeholder="补充一些细节（可选，可插入站内传送门）"
                    disabled={pending}
                    className="min-h-36 max-h-72"
                    onLimitExceeded={() => toast.error("正文最多 1000 个字")}
                  />
                )}
              />
              <div className="flex justify-between text-xs"><span className="text-destructive">{errors.content?.message}</span><WritingCount value={content} limit={1000} showCount /></div>
            </div>

            <details onToggle={(event) => setPreviewOpen(event.currentTarget.open)} className="rounded-[var(--radius-control)] bg-muted/50 px-3 md:hidden"><summary className="cursor-pointer py-3 text-sm text-muted-foreground">封面预览</summary><div className="mx-auto w-36 pb-3 [&_p]:text-base [&_.moment-text-cover]:p-3">{previewOpen ? coverPreview : null}</div></details>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>图片</Label>
                <span className="font-utility text-xs text-muted-foreground">{images.length}/9</span>
              </div>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
                {images.map((image, index) => (
                  <div key={image.id} className={cn("group relative aspect-[3/4] overflow-hidden rounded-[var(--radius-compact)] bg-muted", coverFileId === image.id && "ring-2 ring-brand-strong ring-offset-2")}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- 本地 Blob 草稿预览 */}
                    <img src={image.previewUrl} alt={`第 ${index + 1} 张图片`} className="h-full w-full object-cover" />
                    <div className="absolute inset-x-1 bottom-1 flex items-center justify-between rounded-[var(--radius-compact)] bg-foreground/60 p-0.5 opacity-100 transition-opacity md:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
                      <Tooltip content="设为封面"><Button type="button" variant="ghost" size="icon-compact" className="text-background hover:bg-background/15 hover:text-background" disabled={pending} onClick={() => { if (!upload.isPending()) setCoverFileId(image.id); }} aria-label="设为封面"><Star className={cn("size-3.5", coverFileId === image.id && "fill-current")} /></Button></Tooltip>
                      <div className="flex"><Button type="button" variant="ghost" size="icon-compact" className="text-background hover:bg-background/15 hover:text-background disabled:bg-transparent" disabled={pending || index === 0} onClick={() => moveImage(index, -1)} aria-label="向前移动"><ArrowLeft className="size-3.5" /></Button><Button type="button" variant="ghost" size="icon-compact" className="text-background hover:bg-background/15 hover:text-background disabled:bg-transparent" disabled={pending || index === images.length - 1} onClick={() => moveImage(index, 1)} aria-label="向后移动"><ArrowRight className="size-3.5" /></Button></div>
                      <Button type="button" variant="ghost" size="icon-compact" className="text-background hover:bg-background/15 hover:text-background" disabled={pending} onClick={() => removeImage(image.id)} aria-label="删除图片"><Trash2 className="size-3.5" /></Button>
                    </div>
                    {failedImages.includes(image.id) && <span className="absolute right-2 top-2 rounded-full bg-background px-2 py-0.5 text-xs text-destructive">上传失败</span>}
                    {coverFileId === image.id ? <span className="absolute left-2 top-2 rounded-full bg-brand-strong px-2 py-0.5 text-[0.6875rem] font-bold text-background">封面</span> : null}
                  </div>
                ))}
                {images.length < 9 ? (
                  <button type="button" className="flex aspect-[3/4] flex-col items-center justify-center gap-2 rounded-[var(--radius-control)] bg-muted text-muted-foreground transition-colors hover:bg-accent/55 hover:text-foreground" disabled={pending} onClick={() => fileInputRef.current?.click()}><ImagePlus className="size-6" /><span className="text-xs font-medium">添加图片</span></button>
                ) : null}
              </div>
              <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/avif" multiple className="sr-only" onChange={(event) => addFiles(event.target.files)} />
            </div>
          </div>

          <footer data-slot="moment-composer-actions" className="relative z-10 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 bg-background px-6 py-4">
            {isUploading ? (
              <Button type="button" variant="link" size="compact" onClick={closeComposer} className="px-0 text-muted-foreground">取消上传</Button>
            ) : (
              <Button type="button" variant="link" size="compact" onClick={() => void clearDraft()} disabled={pending} className="px-0 text-muted-foreground">清空草稿</Button>
            )}
            {isUploading && imageUploadProgress ? (
              <ImageUploadProgress
                progress={imageUploadProgress}
                label={imageUploadProgress.stage === "processing"
                  ? `${activeImagePosition ?? "图片"}已上传，正在处理`
                  : `${activeImagePosition ?? "图片"}${imageUploadProgress.stage === "preparing" ? "正在准备" : "正在上传"}`}
                className="mx-auto w-full max-w-sm max-sm:col-span-full max-sm:row-start-1"
                compact
              />
            ) : failedImages.length > 0 && !pending ? (
              <span role="status" className="text-center text-xs text-destructive">{failedImages.length}/{images.length} 张失败</span>
            ) : <span />}
            <Button type="submit" variant="ghost" disabled={pending} className="col-start-3 min-w-24 text-brand-strong">
              {pending ? <><Loader2 className="animate-spin" />
                <span role="status" className={cn(activeImagePosition && !isPublishing && "sr-only")}>{uploadProgress ?? "发布中"}</span>
                {activeImagePosition && !isPublishing && <span aria-hidden="true">{activeImagePosition}</span>}
              </> : failedImages.length ? "重试失败项并发布" : "发布动态"}
            </Button>
          </footer>
        </form>
          </DialogPopup>
        </DialogViewport>
      </DialogPortal>
    </Dialog>
  );
}
