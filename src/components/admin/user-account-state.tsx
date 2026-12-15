"use client";
import { useSubmissionLock } from "@/hooks/use-submission-lock";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { Dialog, DialogBackdrop, DialogCloseButton, DialogPopup, DialogPortal, DialogTitle, DialogViewport } from "@/components/ui/dialog";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { getApiErrorMessage } from "@/api/errors";
import { type AdminUser, useAdminSession, useAdminUserActions } from "@/api/hooks/use-admin";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/ui/form-field";
import { Textarea } from "@/components/ui/textarea";
import { WenyouTime } from "@/components/shared/wenyou-time";
import { useConfirm } from "@/components/ui/confirm-provider";
import { isFutureLocalMinute } from "@/lib/admin-time";

export const sanctionSchema = z.object({
  reason: z.string().trim().min(1, "请填写理由").refine((value) => Array.from(value).length <= 500, "最多 500 个字符"),
  endsAt: z.string(),
});
type SanctionValues = z.infer<typeof sanctionSchema>;

type Change = "SUSPENSION" | "BAN" | "REVOKE";

export function UserAccountState({ user }: { user: AdminUser }) {
  const session = useAdminSession();
  const actor = session.data?.user;
  const canChange = actor && actor.id !== user.id && (user.role === "USER" ||
    (user.role === "ADMIN" && actor.role === "SUPER_ADMIN"));
  return (
    <section className="rounded-[var(--radius-card)] border border-border bg-card p-4">
      <h2 className="mb-3 text-base font-semibold">账号状态</h2>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span>{user.moderationStatus === "ACTIVE" ? "正常" : user.moderationStatus === "SUSPENDED" ? "暂停" : "永久封禁"}</span>
        {user.currentSanction?.endsAt ? <WenyouTime mode="exact" value={user.currentSanction.endsAt} labelPrefix="至 " /> : null}
        {canChange && (user.moderationStatus === "ACTIVE" || user.currentSanction) ? (
          <AccountChangeDialog key={`${user.id}:${user.currentSanction?.id ?? "active"}`} user={user} available={session.sessionStatus === "authenticated"} />
        ) : null}
      </div>
      {user.currentSanction ? <p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted-foreground">{user.currentSanction.reason}</p> : null}
    </section>
  );
}

function AccountChangeDialog({ user, available }: { user: AdminUser; available: boolean }) {
  const actions = useAdminUserActions();
  const confirm = useConfirm();
  const submission = useSubmissionLock();
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState<Change | null>(null);
  const form = useForm<SanctionValues>({
    resolver: zodResolver(sanctionSchema),
    defaultValues: { reason: "", endsAt: "" },
  });
  const pending = submission.pending || form.formState.isSubmitting || actions.sanction.isPending || actions.revoke.isPending;
  const change = (type: Change) => form.handleSubmit(submission.guard(async ({ reason, endsAt }) => {
    if (!available) return;
    if (type === "SUSPENSION" && !isFutureLocalMinute(endsAt)) {
      form.setError("endsAt", { message: endsAt ? "暂停结束时间必须晚于现在" : "暂停账号需要结束时间" }, { shouldFocus: true });
      return;
    }
    if (type === "BAN" && !await confirm({
      title: "永久封禁账号？", description: `「${user.username}」将无法继续使用该账号。`, confirmLabel: "确认封禁", destructive: true,
    })) return;
    if (type === "REVOKE" && !await confirm({
      title: "解除处罚？", description: `「${user.username}」将恢复正常使用。`, confirmLabel: "确认解除",
    })) return;
    setSubmitting(type);
    try {
      if (type === "REVOKE") {
        await actions.revoke.mutateAsync({ id: user.id, reason });
        toast.success("处罚已解除");
      } else {
        await actions.sanction.mutateAsync({
          id: user.id, type, reason,
          ...(type === "SUSPENSION" ? { endsAt: new Date(endsAt).toISOString() } : {}),
        });
        toast.success(type === "BAN" ? "账号已永久封禁" : "账号已暂停");
      }
      setOpen(false);
    } catch (error) {
      form.setError("root", { message: getApiErrorMessage(error, type === "REVOKE" ? "解除失败" : "修改失败") });
    } finally { setSubmitting(null); }
  }));

  return (
    <>
      <Button size="compact" variant="outline" disabled={!available} onClick={() => { form.reset(); setOpen(true); }}>修改状态</Button>
      <Dialog open={open} onOpenChange={(next) => { if (!pending) setOpen(next); }}>
        <DialogPortal><DialogBackdrop /><DialogViewport>
          <DialogPopup data-admin-action-dialog className="max-w-xl p-4">
            <div className="mb-4 flex items-center justify-between gap-3">
              <DialogTitle className="break-all">账号状态 · {user.username}</DialogTitle>
              <DialogCloseButton label="关闭账号状态" disabled={pending} />
            </div>
            <form className="space-y-4" onSubmit={(event) => event.preventDefault()}>
              {user.currentSanction ? (
                <div className="rounded-[var(--radius-compact)] bg-destructive-soft p-3 text-sm text-destructive">
                  <p className="font-semibold">{user.currentSanction.type === "SUSPENSION" ? "暂停账号" : "永久封禁"}</p>
                  <p className="mt-1 whitespace-pre-wrap break-words">{user.currentSanction.reason}</p>
                </div>
              ) : null}
              <FormField id="sanction-reason" label={user.currentSanction ? "解除理由" : "处罚理由"} error={form.formState.errors.reason?.message}>
                {(props) => <Textarea {...props} rows={4} readOnly={pending} {...form.register("reason")} />}
              </FormField>
              {!user.currentSanction ? (
                <FormField id="sanction-until" label="暂停至" error={form.formState.errors.endsAt?.message}>
                  {(props) => <Input {...props} type="datetime-local" readOnly={pending} {...form.register("endsAt")} />}
                </FormField>
              ) : null}
              {form.formState.errors.root ? <p role="alert" className="text-sm text-destructive">{form.formState.errors.root.message}</p> : null}
              <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
                {user.currentSanction ? (
                  <Button type="button" disabled={!available || pending} pending={submitting === "REVOKE"} onClick={change("REVOKE")}>解除处罚</Button>
                ) : (
                  <>
                    <Button type="button" variant="outline" disabled={!available || pending} pending={submitting === "SUSPENSION"} onClick={change("SUSPENSION")}>暂停账号</Button>
                    <Button type="button" variant="destructive" disabled={!available || pending} pending={submitting === "BAN"} onClick={change("BAN")}>永久封禁</Button>
                  </>
                )}
              </div>
            </form>
          </DialogPopup>
        </DialogViewport></DialogPortal>
      </Dialog>
    </>
  );
}
