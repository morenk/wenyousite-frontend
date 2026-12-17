import { zodResolver } from "@hookform/resolvers/zod";
import { Send } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { getApiError } from "@/api/errors";
import { useNotificationCampaignActions, type RecipientPreview } from "@/api/hooks/use-admin";
import { WenyouTime } from "@/components/shared/wenyou-time";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogBackdrop, DialogCloseButton, DialogPopup, DialogPortal, DialogTitle, DialogViewport,
} from "@/components/ui/dialog";
import { useSubmissionLock } from "@/hooks/use-submission-lock";
import { isFutureLocalMinute } from "@/lib/admin-time";
import { parseNotificationThreadId } from "@/lib/admin-content-reference";
import {
  announcementSchema, audienceItems, campaignAudience, initialAnnouncement, type AnnouncementDraft,
} from "@/lib/announcement-form";
import { AnnouncementContent } from "./announcement-content";
import { AnnouncementEditor } from "./announcement-editor";

function toRequest(draft: AnnouncementDraft) {
  const { title, content, recipients, audience, destinationId } = draft;
  const threadId = parseNotificationThreadId(destinationId);
  if (destinationId && !threadId) throw new Error("无效主题");
  if (audience === "DIRECT") return {
    direct: true as const,
    body: { content, payload: { title }, recipientIds: recipients.map(user => user.id), ...(threadId ? { threadId } : {}) },
  };
  const target = threadId ? { destinationType: "THREAD" as const, destinationId: threadId } : {};
  return { direct: false as const, audience: campaignAudience(audience), target };
}

type Review = { draft: AnnouncementDraft; preview: RecipientPreview; request: ReturnType<typeof toRequest> };

export function AnnouncementComposer({ onClose, onSent }: { onClose: () => void; onSent: (direct: boolean) => void }) {
  const actions = useNotificationCampaignActions();
  const submission = useSubmissionLock();
  const form = useForm<AnnouncementDraft>({
    resolver: zodResolver(announcementSchema), defaultValues: initialAnnouncement, shouldFocusError: false,
  });
  const [review, setReview] = useState<Review>();
  const [checkedThread, setCheckedThread] = useState<RecipientPreview["thread"]>();
  const busy = submission.pending || form.formState.isSubmitting;

  function fail(field: keyof AnnouncementDraft | "root", message: string) {
    setReview(undefined);
    form.setError(field, { message });
  }

  function handleError(error: unknown, writing: boolean) {
    const { code, message = "" } = getApiError(error);
    if (code === 40402 || (code === 40001 && /目标|主题|thread|destination/i.test(message))) {
      return fail("destinationId", "主题帖不可用，请选择已发布的公开主题帖");
    }
    if (code === 40001) {
      if (/标题|title/i.test(message)) return fail("title", "请检查标题");
      if (/正文|content/i.test(message)) return fail("content", "请检查正文");
      if (/收件|recipient/i.test(message)) return fail("recipients", "请重新选择收件人");
      if (/范围|audience|role/i.test(message)) return fail("audience", "请重新选择接收范围");
      if (/时间|scheduled/i.test(message)) {
        return form.getValues("timing") === "SCHEDULED"
          ? fail("scheduledAt", "请重新选择未来的发送时间")
          : fail("root", "请检查设备时间后重试");
      }
      return fail("root", "请核对通知内容与接收范围");
    }
    if (code === 42900) return fail("root", "操作过于频繁，请稍后重试");
    fail("root", writing ? "提交结果暂未确认，请先核对发送记录" : "预览失败，请重试");
  }

  const prepare = form.handleSubmit(submission.guard(async (draft: AnnouncementDraft) => {
    try {
      const request = toRequest(draft);
      const preview = request.direct
        ? await actions.previewDirect.mutateAsync(request.body)
        : await actions.preview.mutateAsync({ ...request.audience, ...request.target });
      if (!Number.isSafeInteger(preview.recipientCount) || preview.recipientCount < 0) {
        return fail("root", "无法核对人数，请重试");
      }
      if (request.direct && preview.recipientCount !== request.body.recipientIds.length) {
        return fail("recipients", "部分用户无法接收，请重新选择");
      }
      if (!preview.recipientCount) return fail("audience", "该范围内暂无可接收的用户");
      const threadId = parseNotificationThreadId(draft.destinationId);
      if (threadId && preview.thread?.id !== threadId) return fail("destinationId", "无法核对主题帖，请重新选择");
      setCheckedThread(threadId ? preview.thread : undefined);
      setReview({ draft, request, preview });
    } catch (error) { handleError(error, false); }
  }));

  const send = submission.guard(async () => {
    if (!review) return;
    const { draft, request, preview } = review;
    if (draft.timing === "SCHEDULED" && !isFutureLocalMinute(draft.scheduledAt)) {
      return fail("scheduledAt", "请选择未来的发送时间");
    }
    try {
      if (request.direct) {
        const { recipientCount } = await actions.sendDirect.mutateAsync(request.body);
        if (recipientCount === 0) return fail("recipients", "没有用户收到通知，请重新选择");
        if (recipientCount !== preview.recipientCount) {
          toast.error("实际发送人数有变，请核对即时记录");
        } else {
          toast.success(`已发送给 ${recipientCount} 人`);
        }
      } else {
        const scheduledAt = draft.timing === "SCHEDULED" ? new Date(draft.scheduledAt) : new Date();
        await actions.create.mutateAsync({
          title: draft.title, content: draft.content, scheduledAt: scheduledAt.toISOString(),
          audience: request.audience, ...request.target,
        });
        toast.success(draft.timing === "SCHEDULED" ? "已安排定时发送" : "已加入发送队列");
      }
      onSent(request.direct);
    } catch (error) { handleError(error, true); }
  });

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <DialogPortal>
        <DialogBackdrop />
        <DialogViewport>
          <DialogPopup data-admin-action-dialog className="max-w-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
              <DialogTitle>{review ? "核对通知" : "新建站内通知"}</DialogTitle>
              <DialogCloseButton label="关闭新建通知" disabled={busy} />
            </div>
            {review ? (
              <div className="space-y-4 p-4">
                <div aria-live="polite" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                  <strong>{audienceItems.find(item => item.value === review.draft.audience)?.label}</strong>
                  <span className="font-utility">预计 {review.preview.recipientCount} 人</span>
                  <span className="text-muted-foreground">
                    {review.draft.timing === "SCHEDULED" ?
                      <WenyouTime mode="exact" value={new Date(review.draft.scheduledAt)} /> :
                      review.request.direct ? "立即发送" : "尽快发送"}
                  </span>
                </div>
                {review.request.direct && (
                  <ul aria-label="收件人" className="flex max-h-28 flex-wrap gap-2 overflow-auto text-sm">
                    {review.draft.recipients.map(person => <li key={person.id}>{person.username}</li>)}
                  </ul>
                )}
                <AnnouncementContent
                  title={review.draft.title} content={review.draft.content}
                  threadId={review.draft.destinationId} threadTitle={review.preview.thread?.title}
                />
                <div className="flex justify-between gap-3 border-t border-border pt-3">
                  <Button type="button" variant="outline" disabled={busy} onClick={() => setReview(undefined)}>返回编辑</Button>
                  <Button type="button" pending={busy} pendingLabel="正在提交…" onClick={send}>
                    <Send />{review.draft.timing === "SCHEDULED" ? "确认定时发送" : "确认发送"}
                  </Button>
                </div>
              </div>
            ) : (
              <form className="p-4" onSubmit={prepare} noValidate>
                <AnnouncementEditor form={form} busy={busy} checkedThread={checkedThread} />
              </form>
            )}
          </DialogPopup>
        </DialogViewport>
      </DialogPortal>
    </Dialog>
  );
}
