"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { useSubmissionLock } from "@/hooks/use-submission-lock";
import { FormField } from "@/components/ui/form-field";
import { useConfirm } from "@/components/ui/confirm-provider";
import { Gavel } from "lucide-react";
import { useQueryStates } from "nuqs";
import { useState } from "react";
import { toast } from "sonner";
import type { DecisionAction, TargetType } from "@/api/admin-types";
import { getApiErrorMessage } from "@/api/errors";
import { useAdminAppeals, useResolveAdminAppeal } from "@/api/hooks/use-admin";
import { AdminListError, AdminFilterBar, AdminFilterField, AdminPagination } from "./admin-list-controls";
import {
  AdminTable,
  AdminTableActionCell,
  AdminTableActionHeader,
  AdminTableBody,
  AdminTableCell,
  AdminTableEmpty,
  AdminTableHead,
  AdminTableHeader,
  AdminTableRow,
} from "./admin-table";
import { useCursorPagination } from "@/hooks/use-cursor-pagination";
import { Badge } from "@/components/ui/badge";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { WenyouTime } from "@/components/shared/wenyou-time";
import { adminAppealFilterParsers, adminAppealUrlKeys } from "@/lib/admin-url-state";
import { HighRiskGate } from "./high-risk-gate";

const reviewSchema = z.object({
  note: z.string().trim().min(1, "请填写复核意见").refine((value) => Array.from(value).length <= 1000, "最多 1000 个字符"),
});

type AppealStatus = "PENDING" | "UPHELD" | "OVERTURNED";

const statusLabels: Record<AppealStatus, string> = {
  PENDING: "待复核",
  UPHELD: "已维持",
  OVERTURNED: "已推翻",
};

const targetLabels: Record<TargetType, string> = {
  USER: "用户",
  THREAD: "主题帖",
  POST: "帖子",
  MOMENT: "动态",
  MOMENT_COMMENT: "动态评论",
  DIRECT_MESSAGE: "私聊消息",
};

const actionLabels: Record<DecisionAction, string> = {
  HIDE_CONTENT: "隐藏内容",
  SUSPEND_USER: "暂停账号",
  BAN_USER: "永久封禁",
};

function statusTone(status: AppealStatus) {
  if (status === "PENDING") return "warning" as const;
  if (status === "OVERTURNED") return "info" as const;
  return "success" as const;
}

export function AppealsPanel() {
  const [{ status, targetType, action }, setFilters] = useQueryStates(adminAppealFilterParsers, {
    shallow: true,
    urlKeys: adminAppealUrlKeys,
  });
  const pagination = useCursorPagination(`${status}:${targetType ?? "ALL"}:${action ?? "ALL"}`);
  const appeals = useAdminAppeals({
    status: status === "ALL" ? undefined : status,
    targetType: targetType ?? undefined,
    action: action ?? undefined,
    cursor: pagination.cursor,
    limit: 20,
  });
  const resolve = useResolveAdminAppeal();
  const [selectedId, setSelectedId] = useState<string>();
  const form = useForm<z.infer<typeof reviewSchema>>({ resolver: zodResolver(reviewSchema), defaultValues: { note: "" } });
  const submission = useSubmissionLock();
  const confirm = useConfirm();
  const pending = submission.pending || form.formState.isSubmitting || resolve.isPending;

  const records = appeals.isError ? undefined : appeals.data;
  const selected = records?.items.find((appeal) => appeal.id === selectedId);
  const review = (outcome: "UPHELD" | "OVERTURNED") => form.handleSubmit(submission.guard(async ({ note }) => {
    if (!selected || selected.status !== "PENDING") return;
    const overturn = outcome === "OVERTURNED";
    if (overturn && !await confirm({
      title: "推翻治理决定？",
      description: `将撤销对「${selected.appellant.username}」的“${actionLabels[selected.decision.action]}”处置。`,
      confirmLabel: "确认撤销",
      destructive: true,
    })) return;
    try {
      await resolve.mutateAsync({ id: selected.id, outcome, note });
      toast.success(overturn ? "治理决定已推翻并撤销原处置" : "原治理决定已维持");
      setSelectedId(undefined);
      form.reset();
    } catch (error) {
      form.setError("root", { message: getApiErrorMessage(error, "申诉处理失败") });
    }
  }));
  const activeCount = (status === "PENDING" ? 0 : 1) + (targetType ? 1 : 0) + (action ? 1 : 0);

  return (
    <div data-slot="admin-appeals-workspace" data-layout="full-table" className="w-full">
      <section className="flex min-h-[42rem] min-w-0 flex-col overflow-hidden rounded-[var(--radius-card)] border border-border bg-card">
        <AdminFilterBar
          activeCount={activeCount}
          onReset={() => void setFilters(null, { history: "push" })}
          className="px-4"
        >
          <AdminFilterField label="状态" className="w-32">
            <Select value={status} onValueChange={(value) => void setFilters({ status: value as AppealStatus | "ALL" }, { history: "push" })}>
              <SelectTrigger className="w-full"><SelectValue>{status === "ALL" ? "全部状态" : statusLabels[status]}</SelectValue></SelectTrigger>
              <SelectContent align="start">
                <SelectItem value="ALL">全部状态</SelectItem>
                {Object.entries(statusLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
              </SelectContent>
            </Select>
          </AdminFilterField>
          <AdminFilterField label="目标" className="w-32">
            <Select value={targetType ?? "ALL"} onValueChange={(value) => void setFilters({ targetType: value === "ALL" ? null : value as TargetType }, { history: "push" })}>
              <SelectTrigger className="w-full"><SelectValue>{!targetType ? "全部目标" : targetLabels[targetType]}</SelectValue></SelectTrigger>
              <SelectContent align="start">
                <SelectItem value="ALL">全部目标</SelectItem>
                {Object.entries(targetLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
              </SelectContent>
            </Select>
          </AdminFilterField>
          <AdminFilterField label="原处置" className="w-32">
            <Select value={action ?? "ALL"} onValueChange={(value) => void setFilters({ action: value === "ALL" ? null : value as DecisionAction }, { history: "push" })}>
              <SelectTrigger className="w-full"><SelectValue>{!action ? "全部处置" : actionLabels[action]}</SelectValue></SelectTrigger>
              <SelectContent align="start">
                <SelectItem value="ALL">全部处置</SelectItem>
                {Object.entries(actionLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
              </SelectContent>
            </Select>
          </AdminFilterField>
        </AdminFilterBar>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <AdminTable aria-label="申诉台账" className="min-w-[56rem]">
            <AdminTableHead className="sticky top-0 z-10">
              <tr>
                <AdminTableHeader>状态</AdminTableHeader>
                <AdminTableHeader>申诉用户与陈述</AdminTableHeader>
                <AdminTableHeader>原处置</AdminTableHeader>
                <AdminTableHeader>提交时间</AdminTableHeader>
                <AdminTableActionHeader>操作</AdminTableActionHeader>
              </tr>
            </AdminTableHead>
            <AdminTableBody>
          {appeals.isLoading ? <AdminTableEmpty colSpan={5}>正在读取申诉…</AdminTableEmpty> : null}
          {appeals.isError ? <AdminTableEmpty colSpan={5}><AdminListError message="申诉列表加载失败" busy={appeals.isFetching} retry={appeals.refetch} /></AdminTableEmpty> : null}
          {records?.items.map((appeal) => (
            <AdminTableRow key={appeal.id} data-selected={selectedId === appeal.id}>
              <AdminTableCell><Badge tone={statusTone(appeal.status)}>{statusLabels[appeal.status]}</Badge></AdminTableCell>
              <AdminTableCell className="max-w-56">
                <p className="font-bold">{appeal.appellant.username}</p>
                <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-muted-foreground">{appeal.statement}</p>
              </AdminTableCell>
              <AdminTableCell className="whitespace-nowrap">
                <p className="font-semibold">{actionLabels[appeal.decision.action]}</p>
                <p className="text-xs text-muted-foreground">{targetLabels[appeal.decision.targetType]}</p>
              </AdminTableCell>
              <AdminTableCell className="text-xs whitespace-nowrap text-muted-foreground"><WenyouTime mode="exact" value={appeal.createdAt} /></AdminTableCell>
              <AdminTableActionCell>
                <Button type="button" size="compact" variant="ghost" onClick={() => { setSelectedId(appeal.id); form.reset(); }}>
                  {appeal.status === "PENDING" ? "复核" : "查看"}
                </Button>
              </AdminTableActionCell>
            </AdminTableRow>
          ))}
          {!appeals.isLoading && records?.items.length === 0 ? (
            <AdminTableEmpty colSpan={5}>当前筛选下没有申诉</AdminTableEmpty>
          ) : null}
            </AdminTableBody>
          </AdminTable>
        </div>
        <AdminPagination
          page={pagination.page}
          pageSize={20}
          visibleCount={records?.items.length ?? 0}
          hasPrevious={pagination.hasPrevious}
          hasNext={Boolean(records?.meta?.hasMore && records.meta.cursor)}
          onPrevious={pagination.previous}
          onNext={() => {
            if (records?.meta?.cursor) pagination.next(records.meta.cursor);
          }}
          busy={appeals.isFetching}
          className="px-4"
        />
      </section>

      {selected ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !pending) {
              setSelectedId(undefined);
              form.reset();
            }
          }}
        >
          <DialogPortal>
            <DialogBackdrop />
            <DialogViewport>
              <DialogPopup data-admin-action-dialog className="max-w-4xl">
                <div className="flex items-start justify-between gap-5 border-b border-border px-4 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-warning-soft text-warning"><Gavel className="size-5" /></span>
                    <div className="min-w-0">
                      <p className="font-utility text-xs text-muted-foreground">申诉编号 {selected.id.slice(-8).toUpperCase()}</p>
                      <DialogTitle className="text-2xl">复核 {selected.appellant.username} 的申诉</DialogTitle>
                    </div>
                  </div>
                  <DialogCloseButton type="button" label="关闭申诉复核" disabled={pending} />
                </div>

                <div className="px-4 py-4">
            <div className="grid grid-cols-2 gap-4">
              <article className="rounded-[var(--radius-card)] border border-border p-5">
                <p className="text-xs font-bold text-muted-foreground">原治理决定</p>
                <p className="mt-3 text-sm font-bold">{actionLabels[selected.decision.action]}</p>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6">{selected.decision.publicExplanation}</p>
                <p className="mt-3 font-utility text-xs text-muted-foreground">目标 {targetLabels[selected.decision.targetType]} · {selected.decision.targetId}</p>
              </article>
              <article className="rounded-[var(--radius-card)] border border-border bg-muted/60 p-5">
                <p className="text-xs font-bold text-muted-foreground">用户申诉陈述</p>
                <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-7">{selected.statement}</p>
              </article>
            </div>

            {selected.status === "PENDING" ? (
              <HighRiskGate>
                <form className="mt-5 space-y-3" onSubmit={(event) => event.preventDefault()}>
                  <FormField id="appeal-note" label="复核意见" error={form.formState.errors.note?.message}>
                    {(props) => <Textarea {...props} rows={4} readOnly={pending} {...form.register("note")} />}
                  </FormField>
                  {form.formState.errors.root ? <p role="alert" className="text-sm text-destructive">{form.formState.errors.root.message}</p> : null}
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button type="button" variant="outline" disabled={pending} onClick={review("UPHELD")}>维持决定</Button>
                    <Button type="button" variant="destructive" disabled={pending} onClick={review("OVERTURNED")}>推翻并撤销处置</Button>
                  </div>
                </form>
              </HighRiskGate>
            ) : (
              <div className="mt-6 rounded-[var(--radius-card)] border border-border bg-muted/60 p-5">
                <div className="flex items-center gap-2">
                  <Badge tone={statusTone(selected.status)}>{statusLabels[selected.status]}</Badge>
                  {selected.handledAt ? <WenyouTime mode="exact" value={selected.handledAt} className="text-xs text-muted-foreground" /> : null}
                </div>
                <p className="mt-3 text-sm leading-6">{selected.handledNote || "未记录复核说明"}</p>
              </div>
            )}
                </div>
              </DialogPopup>
            </DialogViewport>
          </DialogPortal>
        </Dialog>
      ) : null}
    </div>
  );
}
