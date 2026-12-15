"use client";

import { Download } from "lucide-react";
import { useQueryStates } from "nuqs";
import {
  type AdminAuditFilters,
  type AdminAuditLog,
  useAdminAuditLogs,
} from "@/api/hooks/use-admin";
import { AdminListError, AdminFilterBar, AdminFilterField, AdminPagination } from "./admin-list-controls";
import {
  AdminTable,
  AdminTableBody,
  AdminTableCell,
  AdminTableEmpty,
  AdminTableHead,
  AdminTableHeader,
  AdminTableRow,
} from "./admin-table";
import { useCursorPagination } from "@/hooks/use-cursor-pagination";
import { Badge } from "@/components/ui/badge";
import { adminBeijingDate, dateRangeIssue } from "@/lib/admin-time";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { WenyouTime } from "@/components/shared/wenyou-time";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { adminAuditFilterParsers, adminAuditUrlKeys } from "@/lib/admin-url-state";

export const actionLabels = {
  THREAD_TAXONOMY_UPDATED: "整理分类与标签",
  SUPER_ADMIN_BOOTSTRAPPED: "初始化超级管理员",
  ADMIN_ROLE_GRANTED: "授予站务角色",
  ADMIN_ROLE_REVOKED: "撤销站务角色",
  USER_SUSPENDED: "暂停账号",
  USER_BANNED: "封禁账号",
  USER_SANCTION_REVOKED: "解除处罚",
  CONTENT_HIDDEN: "隐藏内容",
  CONTENT_RESTORED: "恢复内容",
  REPORT_RESOLVED: "举报处置",
  REPORT_DISMISSED: "举报驳回",
  SYSTEM_NOTIFICATION_SENT: "发送系统通知",
  THREAD_CATEGORY_CREATED: "新增主题分类",
  THREAD_CATEGORY_UPDATED: "更新主题分类",
  TAG_CREATED: "新增平台标签",
  TAG_UPDATED: "更新平台标签",
  ADMIN_INVITED: "邀请站务",
  ADMIN_INVITE_ACCEPTED: "接受站务邀请",
  ADMIN_INVITE_CANCELED: "取消站务邀请",
  SUPER_ADMIN_TRANSFERRED: "移交超级管理员",
  ADMIN_SESSION_REVOKED: "注销站务会话",
  CASE_RESOLVED: "案件处置",
  CASE_DISMISSED: "案件驳回",
  APPEAL_SUBMITTED: "用户申诉",
  APPEAL_UPHELD: "维持决定",
  APPEAL_OVERTURNED: "推翻决定",
  USER_SESSIONS_REVOKED: "注销用户会话",
  PASSWORD_RESET_REQUESTED_BY_ADMIN: "管理员发起重置密码",
  NOTIFICATION_CAMPAIGN_SCHEDULED: "创建通知计划",
  NOTIFICATION_CAMPAIGN_CANCELED: "取消通知计划",
  THREAD_CATEGORY_MERGED: "合并主题分类",
  TAG_MERGED: "合并平台标签",
  SITE_SETTINGS_UPDATED: "更新运行设置",
  MOBILE_RELEASE_UPDATED: "更新移动版本说明",
  TEXT_FONT_DRAFT_UPDATED: "更新字体配置",
  TEXT_FONT_SOURCE_UPLOADED: "上传字体源文件",
  TEXT_FONT_PROCESS_REQUESTED: "处理字体",
  TEXT_FONT_VERSION_READY: "字体处理完成",
  TEXT_FONT_PUBLISHED: "发布字体版本",
  TEXT_FONT_ENABLED_UPDATED: "启停字体",
  TEXT_FONT_WITHDRAWN: "撤回字体版本",
  TEXT_FONT_IMPORTED: "导入历史字体",
} satisfies Record<NonNullable<AdminAuditFilters["action"]>, string>;

const targetLabels = {
  USER: "用户",
  THREAD: "主题帖",
  POST: "帖子",
  MOMENT: "动态",
  MOMENT_COMMENT: "动态评论",
  REPORT: "举报",
  SYSTEM_NOTIFICATION: "系统通知",
  THREAD_CATEGORY: "主题分类",
  TAG: "平台标签",
  MODERATION_CASE: "治理案件",
  MODERATION_DECISION: "治理决定",
  MODERATION_APPEAL: "申诉",
  ADMIN_INVITE: "站务邀请",
  ADMIN_SESSION: "站务会话",
  NOTIFICATION_CAMPAIGN: "通知计划",
  SITE_SETTINGS: "运行设置",
  MOBILE_RELEASE: "移动版本说明",
  TEXT_FONT: "正文字体",
} satisfies Record<NonNullable<AdminAuditFilters["targetType"]>, string>;

function auditDetail(log: AdminAuditLog) {
  if (log.reason?.trim()) return log.reason;
  if (log.action !== "SYSTEM_NOTIFICATION_SENT" || log.targetType !== "SYSTEM_NOTIFICATION") return null;
  const sent = log.metadata?.recipientCount;
  const estimated = log.metadata?.estimatedCount;
  if (typeof sent !== "number" || !Number.isSafeInteger(sent) || sent < 0) return null;
  return typeof estimated === "number" && Number.isSafeInteger(estimated) && estimated >= 0 && estimated !== sent
    ? `已发给 ${sent} 人，预计 ${estimated} 人`
    : `已发给 ${sent} 人`;
}

export function AuditPanel() {
  const [{ action, targetType, targetId, dateFrom, dateTo }, setFilters] = useQueryStates(adminAuditFilterParsers, {
    shallow: true,
    urlKeys: adminAuditUrlKeys,
  });
  const issue = dateRangeIssue(dateFrom, dateTo);
  const scope = `${action ?? "ALL"}:${targetType ?? "ALL"}:${targetId.trim()}:${dateFrom}:${dateTo}`;
  const pagination = useCursorPagination(scope);
  const requestFilters: AdminAuditFilters = {
    action: action ?? undefined,
    targetType: targetType ?? undefined,
    targetId: targetId.trim() || undefined,
    createdAfter: adminBeijingDate(dateFrom),
    createdBefore: adminBeijingDate(dateTo, true),
  };
  const logs = useAdminAuditLogs({ ...requestFilters, cursor: pagination.cursor, limit: 20 }, !issue);
  const records = logs.isError || issue ? undefined : logs.data;
  const exportParams = new URLSearchParams();
  for (const [key, value] of Object.entries(requestFilters)) {
    if (value) exportParams.set(key, String(value));
  }
  const exportQuery = exportParams.toString();
  const exportHref = `/api/v1/admin/audit-logs/export${exportQuery ? `?${exportQuery}` : ""}`;
  const activeCount = (action ? 1 : 0)
    + (targetType ? 1 : 0)
    + (targetId.trim() ? 1 : 0)
    + (dateFrom ? 1 : 0)
    + (dateTo ? 1 : 0);

  return (
    <section className="overflow-hidden rounded-[var(--radius-card)] border border-border bg-card">
      <div className="flex items-center justify-end gap-4 border-b border-border px-4 py-2">
        {issue || logs.isError || logs.isLoading ? (
          <Button type="button" variant="outline" size="compact" disabled><Download />导出当前结果</Button>
        ) : (
          <a className={buttonVariants({ variant: "outline", size: "compact" })} href={exportHref}><Download />导出当前结果</a>
        )}
      </div>
      <AdminFilterBar
        activeCount={activeCount}
        onReset={() => void setFilters(null, { history: "push" })}
      >
        <AdminFilterField label="动作" className="w-48">
          <Select value={action ?? "ALL"} onValueChange={(value) => void setFilters({ action: value === "ALL" ? null : value as NonNullable<AdminAuditFilters["action"]> }, { history: "push" })}>
            <SelectTrigger className="w-full"><SelectValue>{!action ? "全部动作" : actionLabels[action]}</SelectValue></SelectTrigger>
            <SelectContent align="start">
              <SelectItem value="ALL">全部动作</SelectItem>
              {Object.entries(actionLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </AdminFilterField>
        <AdminFilterField label="目标类型" className="w-40">
          <Select value={targetType ?? "ALL"} onValueChange={(value) => void setFilters({ targetType: value === "ALL" ? null : value as NonNullable<AdminAuditFilters["targetType"]> }, { history: "push" })}>
            <SelectTrigger className="w-full"><SelectValue>{!targetType ? "全部目标" : targetLabels[targetType]}</SelectValue></SelectTrigger>
            <SelectContent align="start">
              <SelectItem value="ALL">全部目标</SelectItem>
              {Object.entries(targetLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </AdminFilterField>
        <AdminFilterField label="目标编号" className="w-44">
          <Input aria-label="目标编号" value={targetId} onChange={(event) => void setFilters({ targetId: event.target.value })} placeholder="精确匹配" />
        </AdminFilterField>
        <AdminFilterField label="起始日期（北京时间）" className="w-40">
          <Input type="date" aria-label="起始日期（北京时间）" aria-invalid={Boolean(issue)} value={dateFrom} onChange={(event) => void setFilters({ dateFrom: event.target.value }, { history: "push" })} />
        </AdminFilterField>
        <AdminFilterField label="截止日期（北京时间）" className="w-40">
          <Input type="date" aria-label="截止日期（北京时间）" aria-invalid={Boolean(issue)} value={dateTo} onChange={(event) => void setFilters({ dateTo: event.target.value }, { history: "push" })} />
        </AdminFilterField>
      </AdminFilterBar>
      <AdminTable aria-label="操作日志" className="min-w-[56rem]">
        <AdminTableHead>
          <tr>
            <AdminTableHeader>发生时间</AdminTableHeader>
            <AdminTableHeader>动作</AdminTableHeader>
            <AdminTableHeader>业务目标</AdminTableHeader>
            <AdminTableHeader>操作详情</AdminTableHeader>
            <AdminTableHeader className="text-right">操作人</AdminTableHeader>
          </tr>
        </AdminTableHead>
        <AdminTableBody>
        {issue ? <AdminTableEmpty colSpan={5}><span role="alert" className="text-destructive">{issue}</span></AdminTableEmpty> : null}
        {!issue && logs.isLoading ? <AdminTableEmpty colSpan={5}>正在读取操作日志…</AdminTableEmpty> : null}
        {!issue && logs.isError ? <AdminTableEmpty colSpan={5}><AdminListError message="操作日志加载失败" busy={logs.isFetching} retry={logs.refetch} /></AdminTableEmpty> : null}
        {records?.items.map((log) => (
          <AdminTableRow key={log.id}>
            <AdminTableCell className="text-xs whitespace-nowrap text-muted-foreground"><WenyouTime mode="exact" value={log.createdAt} /></AdminTableCell>
            <AdminTableCell><Badge tone="neutral">{actionLabels[log.action]}</Badge></AdminTableCell>
            <AdminTableCell>
              <p className="font-semibold">{targetLabels[log.targetType]}</p>
              {log.targetId && <p className="mt-0.5 max-w-64 truncate font-mono text-[0.6875rem] text-muted-foreground" title={log.targetId}>{log.targetId}</p>}
            </AdminTableCell>
            <AdminTableCell className="max-w-md text-sm leading-6">{auditDetail(log) ?? <span className="text-muted-foreground">—</span>}</AdminTableCell>
            <AdminTableCell className="text-right font-bold whitespace-nowrap">{log.actor?.username ?? "系统"}</AdminTableCell>
          </AdminTableRow>
        ))}
        {!logs.isLoading && !logs.isError && records?.items.length === 0 ? <AdminTableEmpty colSpan={5}>当前筛选下没有审计记录</AdminTableEmpty> : null}
        </AdminTableBody>
      </AdminTable>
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
        busy={Boolean(issue) || logs.isFetching}
      />
    </section>
  );
}
