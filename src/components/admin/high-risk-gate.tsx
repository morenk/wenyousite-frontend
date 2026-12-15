"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { addSeconds, format } from "date-fns";
import { useId, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { API_ERROR_CODE, getApiError } from "@/api/errors";
import { AdminStepUpLimit } from "@/api/admin-step-up-limit";
import { useAdminSession, useAdminStepUp } from "@/api/hooks/use-admin";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { useBoundaryTime } from "@/hooks/use-boundary-time";
import { useSubmissionLock } from "@/hooks/use-submission-lock";

const schema = z.object({ code: z.string().trim().regex(/^\d{6}$/, "请输入 6 位数字验证码") });

export function HighRiskGate({ children, superOnly = false }: { children: React.ReactNode; superOnly?: boolean }) {
  const session = useAdminSession();
  const elevatedUntil = session.data?.session.elevatedUntil;
  const now = useBoundaryTime([elevatedUntil]);
  if (!session.data) return null;
  if (superOnly && session.data.user.role !== "SUPER_ADMIN") {
    return <p role="alert" className="py-8 text-center text-sm text-muted-foreground">仅超级管理员可访问</p>;
  }
  if (elevatedUntil && Date.parse(elevatedUntil) > now) return children;
  return <EmailChallenge key={session.data.session.id} available={session.sessionStatus === "authenticated"} />;
}

function message(error: unknown, fallback: string) {
  return getApiError(error).code === API_ERROR_CODE.RATE_LIMITED ? "请求过于频繁，请稍后再试" : fallback;
}

function EmailChallenge({ available }: { available: boolean }) {
  const id = useId();
  const stepUp = useAdminStepUp();
  const submission = useSubmissionLock();
  const [challenge, setChallenge] = useState<{ id: string; expiresAt: string }>();
  const [sendAfter, setSendAfter] = useState<string>();
  const [verifyAfter, setVerifyAfter] = useState<string>();
  const now = useBoundaryTime([challenge?.expiresAt, sendAfter, verifyAfter]);
  const nextSend = sendAfter && Date.parse(sendAfter) > now ? sendAfter : undefined;
  const nextVerify = verifyAfter && Date.parse(verifyAfter) > now ? verifyAfter : undefined;
  const expired = Boolean(challenge && Date.parse(challenge.expiresAt) <= now);
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { code: "" } });
  const { errors, isSubmitting } = form.formState;
  const busy = submission.pending || isSubmitting || stepUp.challenge.isPending || stepUp.verify.isPending;
  const request = submission.guard(async () => {
    if (!available || nextSend) return;
    form.clearErrors();
    try {
      const result = await stepUp.challenge.mutateAsync();
      if (!result.challengeId || !(result.expiresIn > 0)) throw new Error();
      form.reset();
      setChallenge({ id: result.challengeId, expiresAt: addSeconds(new Date(), result.expiresIn).toISOString() });
    } catch (error) {
      if (error instanceof AdminStepUpLimit && error.retryAt) setSendAfter(error.retryAt);
      else form.setError("root", { message: message(error, "验证码发送失败，请重试") });
    }
  });

  const verify = form.handleSubmit(submission.guard(async ({ code }) => {
    if (!available || !challenge || expired || nextVerify) return;
    try {
      await stepUp.verify.mutateAsync({ challengeId: challenge.id, code });
      form.reset();
    } catch (error) {
      form.resetField("code");
      if (error instanceof AdminStepUpLimit && error.retryAt) setVerifyAfter(error.retryAt);
      else form.setError("code", { message: message(error, "验证码无效或已过期") }, { shouldFocus: true });
    } finally {
      stepUp.verify.reset();
    }
  }));

  return (
    <section aria-label="邮箱验证" className="mx-auto my-6 max-w-sm rounded-[var(--radius-panel)] border border-border bg-card p-5">
      <h2 className="text-base font-semibold">{challenge && !expired ? "查收邮箱验证码" : "邮箱验证"}</h2>
      {errors.root ? <p role="alert" className="mt-2 text-sm text-destructive">{errors.root.message}</p> : null}
      {nextSend && (
        <p role="alert" className="mt-2 text-sm text-destructive">{format(nextSend, "HH:mm:ss")} 后可发送</p>
      )}
      {nextVerify && !expired && (
        <p role="alert" className="mt-2 text-sm text-destructive">{format(nextVerify, "HH:mm:ss")} 后可确认</p>
      )}
      {expired ? <p role="status" className="mt-2 text-sm text-muted-foreground">验证码已过期</p> : null}
      {challenge && !expired ? (
        <form className="mt-4 space-y-4" onSubmit={verify}>
          <FormField id={id} label="邮箱验证码" labelClassName="sr-only" errorRole="alert" error={errors.code?.message}>
            {props => <Input {...props} inputMode="numeric" autoComplete="one-time-code" maxLength={6}
              placeholder="6 位验证码" readOnly={busy || !available} className="font-utility text-center tracking-[0.2em]"
              {...form.register("code")} />}
          </FormField>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" disabled={busy || !available || Boolean(nextSend)} onClick={request}>重新发送</Button>
            <Button type="submit" pending={stepUp.verify.isPending} pendingLabel="正在确认…" disabled={busy || !available || Boolean(nextVerify)}>确认验证码</Button>
          </div>
        </form>
      ) : (
        <Button type="button" className="mt-4" pending={stepUp.challenge.isPending} pendingLabel="正在发送…"
          disabled={busy || !available || Boolean(nextSend)} onClick={request}>发送邮箱验证码</Button>
      )}
    </section>
  );
}
