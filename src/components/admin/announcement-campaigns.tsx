import { RefreshCw, Search } from "lucide-react";
import { useQueryStates } from "nuqs";
import { useState } from "react";
import { toast } from "sonner";
import { useDebounce } from "use-debounce";
import type { NotificationCampaign } from "@/api/admin-types";
import { useNotificationCampaignActions, useNotificationCampaigns } from "@/api/hooks/use-admin";
import { WenyouTime } from "@/components/shared/wenyou-time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-provider";
import { Input } from "@/components/ui/input";
import { useCursorPagination } from "@/hooks/use-cursor-pagination";
import { useSubmissionLock } from "@/hooks/use-submission-lock";
import { adminAnnouncementFilterParsers, adminAnnouncementUrlKeys } from "@/lib/admin-url-state";
import { AdminFilterBar, AdminFilterField, AdminFilterSelect, AdminListError, AdminPagination } from "./admin-list-controls";
import {
  AdminTable, AdminTableActionCell, AdminTableActionHeader, AdminTableBody, AdminTableCell, AdminTableEmpty,
  AdminTableHead, AdminTableHeader, AdminTableRow,
} from "./admin-table";
import { AnnouncementDetail, AnnouncementSummary } from "./announcement-content";

const campaignStatusLabels = {
  SCHEDULED: "待发送", SENDING: "发送中", SENT: "已发送", CANCELED: "已取消", FAILED: "发送失败",
} satisfies Record<NotificationCampaign["status"], string>;

function creator(campaign: NotificationCampaign) {
  const value = campaign.createdBy?.username;
  return typeof value === "string" && value.trim() ? value : "—";
}

function audience(campaign: NotificationCampaign) {
  const roles = campaign.audience?.roles ?? (campaign.audienceRole ? [campaign.audienceRole] : undefined);
  if (!roles) return campaign.audience && !Object.keys(campaign.audience).length ? "全站所有账号" : "—";
  if (roles.length === 2 && roles.includes("ADMIN") && roles.includes("SUPER_ADMIN")) return "管理组";
  const labels = { USER: "普通用户", ADMIN: "管理员", SUPER_ADMIN: "超级管理员" };
  return roles.map(role => labels[role]).filter(Boolean).join("、") || "—";
}

/** 兼容旧后端可能留下的内部异常，不把任意服务端文本展示给管理员。 */
function failure(campaign: NotificationCampaign) {
  const message = campaign.failureMessage;
  if (!message) return null;
  return ["目标主题帖不可用", "接收范围无效", "投递失败，稍后自动重试", "投递失败，请核对发送记录"].includes(message)
    ? message : "请核对发送记录";
}

function Status({ status }: { status: NotificationCampaign["status"] }) {
  const tone = status === "SENT" ? "success" : status === "FAILED" ? "danger" : status === "CANCELED" ? "neutral" : status === "SCHEDULED" ? "warning" : "info";
  return <Badge tone={tone}>{campaignStatusLabels[status]}</Badge>;
}

export function AnnouncementCampaigns() {
  const [{ query, status, destination }, setFilters] = useQueryStates(adminAnnouncementFilterParsers, {
    shallow: true, urlKeys: adminAnnouncementUrlKeys,
  });
  const [debounced] = useDebounce(query.trim(), 250);
  const pagination = useCursorPagination(JSON.stringify([debounced, status, destination]));
  const campaigns = useNotificationCampaigns({
    q: debounced || undefined,
    status: status ?? undefined,
    destination: destination ?? undefined,
    cursor: pagination.cursor,
    limit: 20,
  });
  const [detailId, setDetailId] = useState<string>();
  const confirm = useConfirm();
  const actions = useNotificationCampaignActions();
  const submission = useSubmissionLock();
  const busy = submission.pending || actions.cancel.isPending;
  const loading = campaigns.isLoading || campaigns.isPlaceholderData || debounced !== query.trim();
  const records = loading || campaigns.isError ? undefined : campaigns.data;
  const detail = records?.items.find(record => record.id === detailId);
  const activeCount = Number(Boolean(query.trim())) + Number(Boolean(status)) + Number(Boolean(destination));

  const cancel = submission.guard(async (campaign: NotificationCampaign) => {
    if (!await confirm({
      title: "取消发送计划？",
      description: `「${campaign.title}」取消后将不再发送。`,
      destructive: true,
      confirmLabel: "确认取消",
      cancelLabel: "保留计划",
    })) return;
    try {
      await actions.cancel.mutateAsync(campaign.id);
      toast.success("通知计划已取消");
    } catch {
      toast.error("取消失败，请核对最新状态");
      void campaigns.refetch();
    }
  });

  return (
    <>
      <AdminFilterBar inline activeCount={activeCount} onReset={() => void setFilters(null, { history: "push" })}>
        <AdminFilterField label="关键词" className="w-52">
          <span className="relative block">
            <Search className="pointer-events-none absolute top-2 left-3 size-4 text-muted-foreground" aria-hidden />
            <Input type="search" aria-label="关键词" value={query} onChange={event => void setFilters({ query: event.target.value })}
              className="pl-9" placeholder="标题或正文" />
          </span>
        </AdminFilterField>
        <AdminFilterSelect label="发送状态" value={status ?? "ALL"} options={{ ALL: "全部状态", ...campaignStatusLabels }}
          onChange={value => void setFilters({ status: value === "ALL" ? null : value }, { history: "push" })} />
        <AdminFilterSelect label="跳转目标" value={destination ?? "ALL"}
          options={{ ALL: "全部计划", THREAD: "主题帖", NONE: "无跳转" }}
          onChange={value => void setFilters({ destination: value === "ALL" ? null : value }, { history: "push" })} />
        <Button type="button" variant="ghost" size="icon-compact" disabled={busy || campaigns.isFetching || loading}
          onClick={() => void campaigns.refetch()} aria-label="刷新记录" title="刷新记录"><RefreshCw /></Button>
      </AdminFilterBar>
      <AdminTable aria-label="通知发送计划" className="min-w-[64rem] table-fixed">
        <AdminTableHead>
          <tr>
            <AdminTableHeader className="w-24">状态</AdminTableHeader>
            <AdminTableHeader>通知内容</AdminTableHeader>
            <AdminTableHeader className="w-28">接收范围</AdminTableHeader>
            <AdminTableHeader className="w-40">计划时间</AdminTableHeader>
            <AdminTableHeader className="w-32 text-right">已发 / 预计</AdminTableHeader>
            <AdminTableHeader className="w-32">创建人</AdminTableHeader>
            <AdminTableActionHeader className="w-36">操作</AdminTableActionHeader>
          </tr>
        </AdminTableHead>
        <AdminTableBody>
          {loading ? <AdminTableEmpty colSpan={7}>正在读取通知计划…</AdminTableEmpty> :
            campaigns.isError ? <AdminTableEmpty colSpan={7}>
              <AdminListError message="通知计划加载失败" busy={campaigns.isFetching} retry={campaigns.refetch} />
            </AdminTableEmpty> :
            !records?.items.length ? <AdminTableEmpty colSpan={7}>{activeCount ? "当前筛选下没有通知计划" : "暂无通知计划"}</AdminTableEmpty> :
            records.items.map(campaign => (
              <AdminTableRow key={campaign.id}>
                <AdminTableCell className="whitespace-nowrap"><Status status={campaign.status} /></AdminTableCell>
                <AdminTableCell className="min-w-0"><AnnouncementSummary title={campaign.title} content={campaign.content} /></AdminTableCell>
                <AdminTableCell>{audience(campaign)}</AdminTableCell>
                <AdminTableCell className="text-xs whitespace-nowrap text-muted-foreground"><WenyouTime mode="exact" value={campaign.scheduledAt} /></AdminTableCell>
                <AdminTableCell className="text-right text-sm whitespace-nowrap tabular-nums">
                  {campaign.recipientCount} <span className="text-muted-foreground">/ {campaign.estimatedCount}</span>
                </AdminTableCell>
                <AdminTableCell className="max-w-36 [overflow-wrap:anywhere]">{creator(campaign)}</AdminTableCell>
                <AdminTableActionCell>
                  <div className="flex justify-end gap-1">
                    <Button type="button" size="compact" variant="ghost" className="px-2 text-brand-strong" onClick={() => setDetailId(campaign.id)}>详情</Button>
                    {campaign.status === "SCHEDULED" && (
                      <Button type="button" size="compact" variant="ghost" className="px-2 text-destructive" disabled={busy || campaigns.isFetching}
                        onClick={() => void cancel(campaign)}>取消</Button>
                    )}
                  </div>
                </AdminTableActionCell>
              </AdminTableRow>
            ))}
        </AdminTableBody>
      </AdminTable>
      <AdminPagination
        page={pagination.page} pageSize={20} visibleCount={records?.items.length ?? 0}
        hasPrevious={pagination.hasPrevious}
        hasNext={Boolean(records?.meta?.hasMore && records.meta.cursor)}
        onPrevious={pagination.previous}
        onNext={() => { if (records?.meta?.cursor) pagination.next(records.meta.cursor); }}
        busy={busy || loading || campaigns.isFetching}
      />
      {detail && (
        <AnnouncementDetail message={detail} threadId={detail.destinationType === "THREAD" ? detail.destinationId : undefined} onClose={() => setDetailId(undefined)}>
          <dt>状态</dt><dd><Status status={detail.status} /></dd>
          {failure(detail) && <><dt>投递提示</dt><dd className="text-destructive">{failure(detail)}</dd></>}
          <dt>接收范围</dt><dd>{audience(detail)}</dd>
          <dt>计划时间</dt><dd><WenyouTime mode="exact" value={detail.scheduledAt} /></dd>
          {detail.startedAt && <><dt>开始发送</dt><dd><WenyouTime mode="exact" value={detail.startedAt} /></dd></>}
          {detail.sentAt && <><dt>完成发送</dt><dd><WenyouTime mode="exact" value={detail.sentAt} /></dd></>}
          {detail.canceledAt && <><dt>取消时间</dt><dd><WenyouTime mode="exact" value={detail.canceledAt} /></dd></>}
          <dt>已发 / 预计</dt><dd>{detail.recipientCount} / {detail.estimatedCount}</dd>
          <dt>创建人</dt><dd>{creator(detail)}</dd>
          {detail.createdAt && <><dt>创建时间</dt><dd><WenyouTime mode="exact" value={detail.createdAt} /></dd></>}
        </AnnouncementDetail>
      )}
    </>
  );
}
