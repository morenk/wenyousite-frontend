"use client";


import { isFutureLocalMinute } from "@/lib/admin-time";
import { useConfirm } from "@/components/ui/confirm-provider";
import { useSubmissionLock } from "@/hooks/use-submission-lock";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  type ColumnDef,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { Scale, ShieldAlert } from "lucide-react";
import { useQueryStates } from "nuqs";
import { useCallback, useMemo } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import type {
  CaseStatus,
  CaseSummary,
  DecisionAction,
  ReasonCode,
  TargetType,
} from "@/api/admin-types";
import { getApiErrorMessage } from "@/api/errors";
import { useAdminCase, useAdminCases, useResolveAdminCase } from "@/api/hooks/use-admin";
import {
  AdminFilterBar,
  AdminListError,
  AdminFilterField,
  AdminPagination,
} from "@/components/admin/admin-list-controls";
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
} from "@/components/admin/admin-table";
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
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/ui/form-field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { WenyouTime } from "@/components/shared/wenyou-time";
import { adminCaseFilterParsers, adminCaseUrlKeys } from "@/lib/admin-url-state";
import { cn } from "@/lib/utils";

const targetLabels: Record<TargetType, string> = {
  USER: "用户",
  THREAD: "主题帖",
  POST: "帖子",
  MOMENT: "动态",
  MOMENT_COMMENT: "动态评论",
  DIRECT_MESSAGE: "私聊消息",
};

const reasonLabels: Record<ReasonCode, string> = {
  SPAM: "垃圾信息",
  HARASSMENT: "骚扰攻击",
  HATE_OR_THREATS: "仇恨或威胁",
  SEXUAL_CONTENT: "色情内容",
  VIOLENT_CONTENT: "暴力内容",
  PERSONAL_INFORMATION: "泄露个人信息",
  IMPERSONATION_OR_FRAUD: "冒充或欺诈",
  INTELLECTUAL_PROPERTY: "知识产权",
  ILLEGAL_CONTENT: "违法内容",
  OTHER: "其他",
};

const actionOptions: Array<{ value: DecisionAction; label: string }> = [
  { value: "HIDE_CONTENT", label: "隐藏内容" },
  { value: "SUSPEND_USER", label: "暂停账号" },
  { value: "BAN_USER", label: "永久封禁" },
];

const reasonOptions = Object.entries(reasonLabels).map(([value, label]) => ({
  value: value as ReasonCode,
  label,
}));

const targetOptions = Object.entries(targetLabels).map(([value, label]) => ({
  value: value as TargetType,
  label,
}));
const emptyCases: CaseSummary[] = [];

export const resolutionSchema = z
  .object({
    outcome: z.enum(["RESOLVED", "DISMISSED"]),
    action: z.enum(["HIDE_CONTENT", "SUSPEND_USER", "BAN_USER"]).optional(),
    policyCode: z.enum([
      "SPAM",
      "HARASSMENT",
      "HATE_OR_THREATS",
      "SEXUAL_CONTENT",
      "VIOLENT_CONTENT",
      "PERSONAL_INFORMATION",
      "IMPERSONATION_OR_FRAUD",
      "INTELLECTUAL_PROPERTY",
      "ILLEGAL_CONTENT",
      "OTHER",
    ]),
    publicExplanation: z.string().trim().min(1, "请填写公开说明").refine((value) => Array.from(value).length <= 500, "最多 500 个字符"),
    internalNote: z.string().trim().refine((value) => Array.from(value).length <= 1000, "最多 1000 个字符").optional(),
    suspendUntil: z.string().optional(),
  })
  .superRefine((value, context) => {
    if (value.outcome === "RESOLVED" && !value.action) {
      context.addIssue({ code: "custom", path: ["action"], message: "确认违规时请选择处置动作" });
    }
    if (value.outcome === "DISMISSED" && value.action) {
      context.addIssue({ code: "custom", path: ["action"], message: "驳回案件不能执行处置" });
    }
    if (value.action === "SUSPEND_USER" && !value.suspendUntil) {
      context.addIssue({ code: "custom", path: ["suspendUntil"], message: "请选择暂停结束时间" });
    } else if (value.action === "SUSPEND_USER" && value.suspendUntil && !isFutureLocalMinute(value.suspendUntil)) {
      context.addIssue({ code: "custom", path: ["suspendUntil"], message: "暂停结束时间必须晚于现在" });
    }
  });

type ResolutionValues = z.infer<typeof resolutionSchema>;

function statusTone(status: CaseStatus) {
  if (status === "OPEN") return "warning" as const;
  if (status === "RESOLVED") return "success" as const;
  return "neutral" as const;
}

function caseColumns(onSelect: (id: string) => void): ColumnDef<CaseSummary>[] {
  return [
    {
      id: "status",
      header: "状态",
      cell: ({ row }) => <Badge tone={statusTone(row.original.status)}>{row.original.status === "OPEN" ? "待处理" : row.original.status === "RESOLVED" ? "已处置" : "已驳回"}</Badge>,
    },
    {
      id: "case",
      header: "案件摘要",
      cell: ({ row }) => {
        const item = row.original;
        const latest = item.reports[0];
        return (
          <div className="max-w-56">
            <div className="flex items-center gap-2">
              <p className="line-clamp-1 font-bold">{latest ? reasonLabels[latest.reasonCode] : "未分类举报"}</p>
              <span className="shrink-0 text-xs text-muted-foreground">{targetLabels[item.targetType]}</span>
            </div>
            <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-muted-foreground">{latest?.details || `目标 ${item.targetId}`}</p>
          </div>
        );
      },
    },
    { id: "reports", header: "举报", cell: ({ row }) => <span className="font-utility text-xs whitespace-nowrap">{row.original._count.reports} 份</span> },
    { id: "createdAt", header: "建案", cell: ({ row }) => <WenyouTime mode="exact" value={row.original.createdAt} className="text-xs whitespace-nowrap text-muted-foreground" /> },
    { id: "actions", header: "操作", cell: ({ row }) => <Button type="button" size="compact" variant="ghost" onClick={() => onSelect(row.original.id)}>{row.original.status === "OPEN" ? "处理" : "查看"}</Button> },
  ];
}

export function CaseWorkbench() {
  const submission = useSubmissionLock();
  const [{ status, targetType, reasonCode, selectedCaseId }, setFilters] = useQueryStates(adminCaseFilterParsers, {
    shallow: true,
    urlKeys: adminCaseUrlKeys,
  });
  const selectedId = selectedCaseId ?? undefined;
  const pagination = useCursorPagination(`${status}:${targetType ?? "ALL"}:${reasonCode ?? "ALL"}`);
  const cases = useAdminCases({
    status,
    targetType: targetType ?? undefined,
    reasonCode: reasonCode ?? undefined,
    cursor: pagination.cursor,
    limit: 20,
  });
  const detail = useAdminCase(selectedId);
  const selectCase = useCallback((id: string) => {
    void setFilters({ selectedCaseId: id });
  }, [setFilters]);
  const columns = useMemo(() => caseColumns(selectCase), [selectCase]);
  // TanStack Table intentionally exposes mutable table methods; React Compiler skips this component.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: cases.isError ? emptyCases : cases.data?.items ?? emptyCases,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  const setStatus = (nextStatus: CaseStatus) => {
    void setFilters({ status: nextStatus, selectedCaseId: null }, { history: "push" });
  };

  return (
    <div data-slot="admin-cases-workspace" data-layout="full-table" className="h-full w-full overflow-hidden bg-card">
      <section className="flex h-full min-h-0 min-w-0 flex-col">
        <div className="border-b border-border p-4">
          <div className="grid grid-cols-3 rounded-[var(--radius-control)] bg-muted p-1 text-xs font-bold">
            {(["OPEN", "RESOLVED", "DISMISSED"] as CaseStatus[]).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setStatus(value)}
                className={cn(
                  "rounded-[var(--radius-control)] px-2 py-2 transition-colors",
                  status === value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground",
                )}
              >
                {value === "OPEN" ? "待处理" : value === "RESOLVED" ? "已处置" : "已驳回"}
              </button>
            ))}
          </div>
        </div>
        <AdminFilterBar
          activeCount={(status === "OPEN" ? 0 : 1) + (targetType ? 1 : 0) + (reasonCode ? 1 : 0)}
          onReset={() => void setFilters(null, { history: "push" })}
          className="px-3"
        >
          <AdminFilterField label="目标类型" className="w-32">
            <Select value={targetType ?? "ALL"} onValueChange={(value) => void setFilters({ targetType: value === "ALL" ? null : value as TargetType, selectedCaseId: null }, { history: "push" })}>
              <SelectTrigger className="w-full"><SelectValue>{!targetType ? "全部目标" : targetLabels[targetType]}</SelectValue></SelectTrigger>
              <SelectContent align="start">
                <SelectItem value="ALL">全部目标</SelectItem>
                {targetOptions.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </AdminFilterField>
          <AdminFilterField label="举报原因" className="w-32">
            <Select value={reasonCode ?? "ALL"} onValueChange={(value) => void setFilters({ reasonCode: value === "ALL" ? null : value as ReasonCode, selectedCaseId: null }, { history: "push" })}>
              <SelectTrigger className="w-full"><SelectValue>{!reasonCode ? "全部原因" : reasonLabels[reasonCode]}</SelectValue></SelectTrigger>
              <SelectContent align="start">
                <SelectItem value="ALL">全部原因</SelectItem>
                {reasonOptions.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </AdminFilterField>
        </AdminFilterBar>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <AdminTable aria-label="治理案件队列" className="min-w-[56rem]">
            <AdminTableHead className="sticky top-0 z-10">
              {table.getHeaderGroups().map((group) => (
                <tr key={group.id}>
                  {group.headers.map((header) => header.column.id === "actions" ? (
                    <AdminTableActionHeader key={header.id}>
                      {flexRender(header.column.columnDef.header, header.getContext())}
                    </AdminTableActionHeader>
                  ) : (
                    <AdminTableHeader key={header.id}>
                      {flexRender(header.column.columnDef.header, header.getContext())}
                    </AdminTableHeader>
                  ))}
                </tr>
              ))}
            </AdminTableHead>
            <AdminTableBody>
              {cases.isLoading ? <AdminTableEmpty colSpan={5}>正在读取案件…</AdminTableEmpty> : null}
              {cases.isError ? <AdminTableEmpty colSpan={5}><AdminListError message="案件队列加载失败" busy={cases.isFetching} retry={cases.refetch} /></AdminTableEmpty> : null}
              {table.getRowModel().rows.map((row) => (
                <AdminTableRow key={row.id} data-selected={selectedId === row.original.id}>
                  {row.getVisibleCells().map((cell) => cell.column.id === "actions" ? (
                    <AdminTableActionCell key={cell.id}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </AdminTableActionCell>
                  ) : (
                    <AdminTableCell key={cell.id}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </AdminTableCell>
                  ))}
                </AdminTableRow>
              ))}
              {!cases.isLoading && !cases.isError && table.getRowModel().rows.length === 0 ? <AdminTableEmpty colSpan={5}>当前筛选下没有案件</AdminTableEmpty> : null}
            </AdminTableBody>
          </AdminTable>
        </div>
        <AdminPagination
          page={pagination.page}
          pageSize={20}
          visibleCount={cases.isError ? 0 : cases.data?.items.length ?? 0}
          hasPrevious={pagination.hasPrevious}
          hasNext={!cases.isError && Boolean(cases.data?.meta?.hasMore && cases.data.meta.cursor)}
          onPrevious={pagination.previous}
          onNext={() => {
            if (cases.data?.meta?.cursor) pagination.next(cases.data.meta.cursor);
          }}
          busy={cases.isFetching}
          className="px-3"
        />
      </section>

      {selectedId ? (
        <Dialog open onOpenChange={(open) => {
          if (!open && !submission.pending) void setFilters({ selectedCaseId: null });
        }}>
          <DialogPortal>
            <DialogBackdrop />
            <DialogViewport>
              <DialogPopup data-admin-action-dialog className="max-w-6xl">
                {detail.isLoading ? (
                  <>
                    <div className="flex items-start justify-between gap-5 border-b border-border px-4 py-3">
                      <div>
                        <DialogTitle>案件操作</DialogTitle>
                      </div>
                      <DialogCloseButton type="button" label="关闭案件操作" />
                    </div>
                    <p className="px-7 py-10 text-sm text-muted-foreground">正在读取案件详情…</p>
                  </>
                ) : detail.isError || !detail.data ? (
                  <>
                    <div className="flex items-start justify-between gap-5 border-b border-border px-4 py-3">
                      <div>
                        <DialogTitle>案件操作</DialogTitle>
                      </div>
                      <DialogCloseButton type="button" label="关闭案件操作" />
                    </div>
                    <div className="px-7 py-10"><AdminListError message="案件详情加载失败" retry={detail.refetch} busy={detail.isFetching} /></div>
                  </>
                ) : (
                  <CaseDetail key={detail.data.id} detail={detail.data} submission={submission} />
                )}
              </DialogPopup>
            </DialogViewport>
          </DialogPortal>
        </Dialog>
      ) : null}
    </div>
  );
}

function CaseDetail({ detail, submission }: { detail: NonNullable<ReturnType<typeof useAdminCase>["data"]>; submission: ReturnType<typeof useSubmissionLock> }) {
  const resolve = useResolveAdminCase();
  const confirm = useConfirm();
  const form = useForm<ResolutionValues>({
    resolver: zodResolver(resolutionSchema),
    defaultValues: {
      outcome: "RESOLVED",
      policyCode: detail.reports[0]?.reasonCode ?? "OTHER",
      publicExplanation: "",
      internalNote: "",
      suspendUntil: "",
    },
  });
  const pending = submission.pending || form.formState.isSubmitting || resolve.isPending;
  const outcome = useWatch({ control: form.control, name: "outcome" });
  const action = useWatch({ control: form.control, name: "action" });
  const policyCode = useWatch({ control: form.control, name: "policyCode" });
  const allowedActions = detail.targetType === "USER" || detail.targetType === "DIRECT_MESSAGE"
    ? actionOptions.filter((item) => item.value !== "HIDE_CONTENT")
    : actionOptions;

  return (
    <div className="w-full px-4 py-4">
      <div className="flex items-start justify-between gap-4 border-b border-border pb-6">
        <div>
          <div className="flex items-center gap-2">
            <Badge tone={statusTone(detail.status)}>{detail.status === "OPEN" ? "待处理" : detail.status === "RESOLVED" ? "已处置" : "已驳回"}</Badge>
            <span className="font-utility text-xs text-muted-foreground">案件编号 {detail.id.slice(-8).toUpperCase()}</span>
          </div>
          <DialogTitle className="mt-3 text-2xl">{targetLabels[detail.targetType]}治理案件</DialogTitle>
          <p className="mt-2 font-utility text-xs text-muted-foreground">目标编号 · {detail.targetId}</p>
        </div>
        <div className="flex items-start gap-4">
          <div className="text-right text-xs text-muted-foreground">
            <p>建案 <WenyouTime mode="exact" value={detail.createdAt} /></p>
            <p className="mt-1">累计 {detail.reports.length} 份举报</p>
          </div>
          <DialogCloseButton type="button" label="关闭案件操作" disabled={pending} />
        </div>
      </div>

      <div className="space-y-7 py-7">
          <section>
            <div className="mb-3 flex items-center gap-2">
              <ShieldAlert className="size-4 text-brand-strong" />
              <h3 className="font-sans text-lg font-semibold">举报与留存证据</h3>
            </div>
            <div className="space-y-3">
              {detail.reports.map((report) => (
                <article key={report.id} className="rounded-[var(--radius-card)] border border-border bg-card p-5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Badge tone="danger">{reasonLabels[report.reasonCode]}</Badge>
                      <span className="text-xs text-muted-foreground">举报人 {report.reporter?.username ?? "账号已注销"}</span>
                    </div>
                    <WenyouTime mode="exact" value={report.createdAt} className="text-xs text-muted-foreground" />
                  </div>
                  {report.details ? <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-6">{report.details}</p> : null}
                  <details className="mt-4 rounded-[var(--radius-control)] bg-muted px-4 py-3">
                    <summary className="cursor-pointer text-xs font-bold text-muted-foreground">查看举报时快照</summary>
                    <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap font-mono text-xs leading-5 text-foreground">
                      {JSON.stringify(report.targetSnapshot, null, 2)}
                    </pre>
                  </details>
                </article>
              ))}
            </div>
          </section>

          <section>
            <div className="mb-3 flex items-center gap-2">
              <Scale className="size-4 text-brand-strong" />
              <h3 className="font-sans text-lg font-semibold">决定轨迹</h3>
            </div>
            {detail.decisions.length === 0 ? (
              <div className="rounded-[var(--radius-card)] border border-dashed border-border p-5 text-sm text-muted-foreground">尚未作出治理决定。</div>
            ) : (
              <ol className="space-y-3">
                {detail.decisions.map((decision) => (
                  <li key={decision.id} className="rounded-[var(--radius-card)] border border-border bg-card p-5">
                    <div className="flex items-center gap-2">
                      <Badge tone={decision.active ? "success" : "neutral"}>{decision.active ? "生效中" : "已撤销"}</Badge>
                      <span className="text-sm font-bold">{actionOptions.find((item) => item.value === decision.action)?.label}</span>
                    </div>
                    <p className="mt-3 text-sm leading-6">{decision.publicExplanation}</p>
                    <p className="mt-3 text-xs text-muted-foreground">由 {decision.actor.username} 于 <WenyouTime mode="exact" value={decision.createdAt} /> 作出</p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        {detail.status === "OPEN" ? (
          <section data-slot="admin-popup-operation" className="rounded-[var(--radius-card)] border border-border bg-muted/35 p-4">
            <h3 className="font-sans text-xl font-semibold">形成治理决定</h3>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">公开说明会提供给被处置用户，并成为申诉依据。</p>
            <form
              className="mt-6 space-y-5"
              onSubmit={form.handleSubmit(submission.guard(async (values) => {
                if (values.action === "BAN_USER" && !await confirm({
                  title: "永久封禁并结案？",
                  description: `案件 ${detail.id.slice(-8).toUpperCase()} 的被举报账号将无法继续使用。`,
                  confirmLabel: "确认封禁", destructive: true,
                })) return;
                try {
                  await resolve.mutateAsync({
                    id: detail.id,
                    outcome: values.outcome,
                    policyCode: values.policyCode,
                    publicExplanation: values.publicExplanation,
                    ...(values.action ? { action: values.action } : {}),
                    ...(values.internalNote ? { internalNote: values.internalNote } : {}),
                    ...(values.action === "SUSPEND_USER" && values.suspendUntil
                      ? { suspendUntil: new Date(values.suspendUntil).toISOString() } : {}),
                  });
                  toast.success(values.outcome === "RESOLVED" ? "案件已处置" : "案件已驳回");
                } catch (error) {
                  form.setError("root", { message: getApiErrorMessage(error, "结案失败，请刷新后重试") });
                }
              }))}
            >
              <div className="grid grid-cols-3 gap-4">
              <FormField id="case-outcome" label="案件结论" error={form.formState.errors.outcome?.message}>{(controlProps) => <Select
                  items={[{ value: "RESOLVED", label: "确认违规" }, { value: "DISMISSED", label: "驳回举报" }]}
                  value={outcome} disabled={pending}
                  onValueChange={(value) => {
                    form.setValue("outcome", value as ResolutionValues["outcome"], { shouldValidate: true });
                    if (value === "DISMISSED") {
                      form.resetField("suspendUntil");
                      form.setValue("action", undefined, { shouldValidate: true });
                    }
                  }}
                >
                  <SelectTrigger {...controlProps} className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent layer="nested" align="start">
                    <SelectItem value="RESOLVED">确认违规</SelectItem>
                    <SelectItem value="DISMISSED">驳回举报</SelectItem>
                  </SelectContent>
                </Select>}</FormField>
              {outcome === "RESOLVED" ? (
                <FormField id="case-action" label="处置动作" error={form.formState.errors.action?.message}>{(controlProps) => <Select
                    items={allowedActions} disabled={pending}
                    value={action ?? null}
                    onValueChange={(value) => {
                      if (value !== "SUSPEND_USER") form.resetField("suspendUntil");
                      form.setValue("action", value as DecisionAction, { shouldValidate: true });
                    }}
                  >
                    <SelectTrigger {...controlProps} className="w-full"><SelectValue placeholder="选择处置" /></SelectTrigger>
                    <SelectContent layer="nested" align="start">
                      {allowedActions.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
                    </SelectContent>
                  </Select>}</FormField>
              ) : null}
              <FormField id="case-policy" label="规则分类" error={form.formState.errors.policyCode?.message}>{(controlProps) => <Select
                  items={reasonOptions} disabled={pending}
                  value={policyCode}
                  onValueChange={(value) => form.setValue("policyCode", value as ReasonCode)}
                >
                  <SelectTrigger {...controlProps} className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent layer="nested" align="start">
                    {reasonOptions.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
                  </SelectContent>
                </Select>}</FormField>
              {action === "SUSPEND_USER" && outcome === "RESOLVED" ? (
                <FormField id="suspend-until" label="暂停至" error={form.formState.errors.suspendUntil?.message}>
                  {(controlProps) => <Input {...controlProps} type="datetime-local" readOnly={pending} {...form.register("suspendUntil")} />}
                </FormField>
              ) : null}
              </div>
              <div className="grid grid-cols-2 gap-4">
              <FormField id="public-explanation" label="公开说明" error={form.formState.errors.publicExplanation?.message}>
                {(controlProps) => <Textarea {...controlProps} readOnly={pending} rows={4} {...form.register("publicExplanation")} />}
              </FormField>
              <FormField id="internal-note" label="内部备注（可选）" error={form.formState.errors.internalNote?.message}>
                {(controlProps) => <Textarea {...controlProps} readOnly={pending} rows={3} {...form.register("internalNote")} />}
              </FormField>
              </div>
              {form.formState.errors.root ? <p role="alert" className="text-sm text-destructive">{form.formState.errors.root.message}</p> : null}
              <div className="flex items-center justify-end gap-5 border-t border-border pt-5">
                <Button type="submit" pending={pending} pendingLabel="正在写入决定…">
                  {outcome === "RESOLVED" ? "确认并结案" : "驳回并结案"}
                </Button>
              </div>
            </form>
          </section>
        ) : null}
      </div>
    </div>
  );
}
