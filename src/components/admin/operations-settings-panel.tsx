"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { addHours } from "date-fns";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type { OperationalSettings } from "@/api/admin-types";
import { API_ERROR_CODE, getApiError, getApiErrorMessage } from "@/api/errors";
import { useAdminSession, useAdminSettings, useUpdateAdminSettings } from "@/api/hooks/use-admin";
import { WenyouTime } from "@/components/shared/wenyou-time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-provider";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useBoundaryTime } from "@/hooks/use-boundary-time";
import { useSubmissionLock } from "@/hooks/use-submission-lock";
import { noticeKeys, noticeStatus, pauseFields, prepareSettings, schema, settingsValues, type SettingsValues } from "@/lib/admin-operations";
import { localMinute } from "@/lib/admin-time";
import { AdminListError } from "./admin-list-controls";
import { HighRiskGate } from "./high-risk-gate";
import { MaintenanceSummary, OperationsReviewDialog } from "./operations-review-dialog";

export { schema };

export function OperationsSettingsPanel() {
  const settings = useAdminSettings();
  const session = useAdminSession();
  const data = settings.data;
  const now = useBoundaryTime([
    data?.registrationPausedUntil, data?.contentWritesPausedUntil, data?.maintenanceStartsAt, data?.maintenanceEndsAt,
  ]);
  if (settings.isLoading) return <p role="status" className="text-sm text-muted-foreground">正在读取运行设置…</p>;
  const failure = <AdminListError message="运行设置加载失败" busy={settings.isFetching} retry={settings.refetch} />;
  if (!data) return failure;
  const editable = session.data?.user.role === "SUPER_ADMIN";

  if (!editable) {
    if (settings.isError) return failure;
    return (
      <section data-slot="admin-operations-workspace" className="@container w-full space-y-4">
        <div className="grid gap-4 @2xl:grid-cols-2">
          {pauseFields.map(({ key, title, status }) => (
            <article key={key} className="rounded-[var(--radius-card)] border border-border bg-card p-4">
              <h2 className="font-semibold">{title}</h2>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                {data[key] && Date.parse(data[key]) > now ? (
                  <><Badge tone="warning">{status}</Badge><WenyouTime value={data[key]} mode="exact" labelPrefix="至 " /></>
                ) : <Badge tone="success">正常</Badge>}
              </div>
            </article>
          ))}
        </div>
        <section className="rounded-[var(--radius-card)] border border-border bg-card p-4">
          <div className="mb-3 flex items-center gap-3">
            <h2 className="font-semibold">维护公告</h2>
            <Badge tone="neutral">{noticeStatus(data, now)}</Badge>
          </div>
          {noticeKeys.some(key => data[key]) ? <MaintenanceSummary data={data} /> : null}
        </section>
      </section>
    );
  }

  return <SettingsEditor data={data} now={now} available={session.sessionStatus === "authenticated"} failed={settings.isError} reload={settings.refetch} />;
}

function SettingsEditor({ data, now, available, failed, reload }: {
  data: OperationalSettings; now: number; available: boolean; failed: boolean;
  reload: ReturnType<typeof useAdminSettings>["refetch"];
}) {
  const update = useUpdateAdminSettings();
  const submission = useSubmissionLock();
  const confirm = useConfirm();
  const [review, setReview] = useState<SettingsValues>();
  const [conflict, setConflict] = useState(false);
  const form = useForm<SettingsValues>({ resolver: zodResolver(schema), defaultValues: settingsValues(data) });
  const { isDirty, errors, isSubmitting, defaultValues } = form.formState;
  const pending = submission.pending || isSubmitting || update.isPending;
  const newer = defaultValues?.expectedUpdatedAt !== data.updatedAt;
  const blocked = conflict || (newer && isDirty) || failed;

  useEffect(() => {
    if (!isDirty && !pending && newer) form.reset(settingsValues(data));
  }, [data, form, isDirty, newer, pending]);

  const refresh = submission.guard(async () => {
    if (isDirty && !await confirm({
      title: "重新载入运行设置？", description: "当前未保存的修改将被替换。", confirmLabel: "重新载入",
    })) return;
    const result = await reload();
    if (!result.data || result.isError) {
      toast.error("重新载入失败");
      return;
    }
    form.reset(settingsValues(result.data));
    setReview(undefined);
    setConflict(false);
  });

  const prepare = (values: SettingsValues) => {
    if (!available || blocked || values.expectedUpdatedAt !== data.updatedAt) return;
    const { patch, errors: issues, changes } = prepareSettings(values, data);
    if (Object.keys(issues).length) {
      for (const [field, message] of Object.entries(issues)) form.setError(field as keyof SettingsValues, { message });
      return;
    }
    if (!changes) {
      form.reset(settingsValues(data));
      return;
    }
    if (!data.updatedAt) {
      setConflict(true);
      return;
    }
    return patch;
  };

  const save = submission.guard(async () => {
    const patch = review && prepare(review);
    if (!patch) return setReview(undefined);
    try {
      const updated = await update.mutateAsync(patch);
      form.reset(settingsValues(updated));
      toast.success("运行设置已更新");
    } catch (error) {
      const { status, code } = getApiError(error);
      if (status === 409 || code === API_ERROR_CODE.CONFLICT) setConflict(true);
      else form.setError("root", { message: getApiErrorMessage(error, "运行设置保存失败") });
    } finally { setReview(undefined); }
  });
  const notice = noticeStatus(data, now);
  return (
    <HighRiskGate>
      <form
        data-slot="admin-operations-workspace"
        className="@container w-full space-y-4"
        noValidate
        onSubmit={form.handleSubmit(values => {
          if (!pending && !review && prepare(values)) setReview(values);
        })}
      >
        <div className="grid gap-4 @2xl:grid-cols-2">
          {pauseFields.map(({ key, id, label, title, status, shortcut }) => {
            const paused = data[key] && Date.parse(data[key]) > now;
            return (
              <section key={key} className="min-w-0 space-y-4 rounded-[var(--radius-card)] border border-border bg-card p-4">
                <div className="flex items-center gap-3">
                  <h2 className="text-base font-semibold">{title}</h2>
                  <Badge tone={paused ? "warning" : "success"}>{paused ? status : "正常"}</Badge>
                </div>
                <FormField id={id} label={label} error={errors[key]?.message}>
                  {props => <Input {...props} type="datetime-local" readOnly={pending} {...form.register(key)} />}
                </FormField>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="compact" variant="outline" disabled={pending}
                    onClick={() => form.setValue(key, localMinute(addHours(new Date(), 1).toISOString()), { shouldDirty: true, shouldValidate: true })}>
                    {shortcut}
                  </Button>
                  <Button type="button" size="compact" variant="ghost" aria-label={`清除${label}`} disabled={pending}
                    onClick={() => form.setValue(key, "", { shouldDirty: true, shouldValidate: true })}>清除时间</Button>
                </div>
              </section>
            );
          })}
        </div>
        <section className="space-y-4 rounded-[var(--radius-card)] border border-border bg-card p-4">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold">维护公告</h2>
            <Badge tone={notice === "展示中" ? "success" : notice === "不完整" ? "warning" : "neutral"}>{notice}</Badge>
            <Button type="button" size="compact" variant="ghost" className="ml-auto" disabled={pending}
              onClick={() => {
                for (const key of noticeKeys) form.setValue(key, "", { shouldDirty: true });
                form.clearErrors([...noticeKeys]);
              }}>清空公告</Button>
          </div>
          <FormField id="maintenance-title" label="公告标题" error={errors.maintenanceTitle?.message}>
            {props => <Input {...props} readOnly={pending} {...form.register("maintenanceTitle")} />}
          </FormField>
          <FormField id="maintenance-content" label="公告正文" error={errors.maintenanceContent?.message}>
            {props => <Textarea {...props} readOnly={pending} rows={4} {...form.register("maintenanceContent")} />}
          </FormField>
          <div className="grid gap-4 @2xl:grid-cols-2">
            <FormField id="maintenance-start" label="开始" error={errors.maintenanceStartsAt?.message}>
              {props => <Input {...props} type="datetime-local" readOnly={pending} {...form.register("maintenanceStartsAt")} />}
            </FormField>
            <FormField id="maintenance-end" label="结束" error={errors.maintenanceEndsAt?.message}>
              {props => <Input {...props} type="datetime-local" readOnly={pending} {...form.register("maintenanceEndsAt")} />}
            </FormField>
          </div>
        </section>

        <div className="flex flex-wrap items-center justify-end gap-3">
          {blocked ? (
            <div role="alert" className="mr-auto flex flex-wrap items-center gap-2">
              <span className="text-sm text-destructive">{failed ? "运行设置刷新失败" : "设置已变更，请重新载入"}</span>
              <Button type="button" size="compact" variant="outline" disabled={pending} onClick={refresh}>重新载入</Button>
            </div>
          ) : errors.root ? <p role="alert" className="mr-auto text-sm text-destructive">{errors.root.message}</p> : null}
          {isDirty && !blocked ? (
            <Button type="button" variant="outline" disabled={pending} onClick={() => form.reset(settingsValues(data))}>撤销更改</Button>
          ) : null}
          <Button type="submit" disabled={!available || blocked || pending || !isDirty}>保存运行设置</Button>
        </div>
      </form>
      {review && available && !blocked ? (
        <OperationsReviewDialog data={data} review={review} pending={pending} save={save} close={() => setReview(undefined)} />
      ) : null}
    </HighRiskGate>
  );
}
