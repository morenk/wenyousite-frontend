import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { useDirectNotificationHistory, type DirectNotification } from "@/api/hooks/use-admin";
import { WenyouTime } from "@/components/shared/wenyou-time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useCursorPagination } from "@/hooks/use-cursor-pagination";
import { AdminListError, AdminPagination } from "./admin-list-controls";
import {
  AdminTable, AdminTableActionCell, AdminTableActionHeader, AdminTableBody, AdminTableCell, AdminTableEmpty,
  AdminTableHead, AdminTableHeader, AdminTableRow,
} from "./admin-table";
import { AnnouncementDetail, AnnouncementSummary } from "./announcement-content";

function messageOf(record: DirectNotification) {
  const title = record.payload?.title;
  return { title: typeof title === "string" ? title : null, content: record.content };
}

function recipient(record: DirectNotification) {
  return record.user?.deletedAt ? "已注销用户" : record.user?.username || "—";
}

export function AnnouncementHistory() {
  const pagination = useCursorPagination("direct");
  const history = useDirectNotificationHistory(pagination.cursor);
  const [detailId, setDetailId] = useState<string>();
  const records = history.isError ? undefined : history.data;
  const detail = records?.items.find(record => record.id === detailId);
  return (
    <>
      <AdminTable aria-label="即时发送记录" className="min-w-[46rem]">
        <AdminTableHead>
          <tr>
            <AdminTableHeader>收件人</AdminTableHeader>
            <AdminTableHeader>通知内容</AdminTableHeader>
            <AdminTableHeader>发送时间</AdminTableHeader>
            <AdminTableHeader>阅读状态</AdminTableHeader>
            <AdminTableActionHeader>
              <Button type="button" variant="ghost" size="icon-compact" disabled={history.isFetching}
                aria-label="刷新记录" title="刷新记录" onClick={() => void history.refetch()}><RefreshCw /></Button>
              操作
            </AdminTableActionHeader>
          </tr>
        </AdminTableHead>
        <AdminTableBody>
          {history.isLoading ? <AdminTableEmpty colSpan={5}>正在读取记录…</AdminTableEmpty> :
            history.isError ? <AdminTableEmpty colSpan={5}>
              <AdminListError message="即时记录加载失败" retry={history.refetch} busy={history.isFetching} />
            </AdminTableEmpty> :
            !records?.items.length ? <AdminTableEmpty colSpan={5}>暂无即时发送记录</AdminTableEmpty> :
            records.items.map(record => (
              <AdminTableRow key={record.id}>
                <AdminTableCell className="max-w-36 [overflow-wrap:anywhere]">{recipient(record)}</AdminTableCell>
                <AdminTableCell className="max-w-72"><AnnouncementSummary {...messageOf(record)} /></AdminTableCell>
                <AdminTableCell><WenyouTime mode="exact" value={record.createdAt} /></AdminTableCell>
                <AdminTableCell><Badge tone={record.isRead ? "neutral" : "info"}>{record.isRead ? "已读" : "未读"}</Badge></AdminTableCell>
                <AdminTableActionCell>
                  <Button type="button" size="compact" variant="ghost" className="text-brand-strong" onClick={() => setDetailId(record.id)}>详情</Button>
                </AdminTableActionCell>
              </AdminTableRow>
            ))}
        </AdminTableBody>
      </AdminTable>
      <AdminPagination
        page={pagination.page} pageSize={20} visibleCount={records?.items.length ?? 0}
        hasPrevious={pagination.hasPrevious} hasNext={Boolean(records?.meta.hasMore && records.meta.cursor)}
        onPrevious={pagination.previous}
        onNext={() => { if (records?.meta.cursor) pagination.next(records.meta.cursor); }}
        busy={history.isFetching}
      />
      {detail && (
        <AnnouncementDetail message={messageOf(detail)} threadId={detail.threadId} onClose={() => setDetailId(undefined)}>
          <dt>收件人</dt><dd>{recipient(detail)}</dd>
          <dt>阅读状态</dt><dd>{detail.isRead ? "已读" : "未读"}</dd>
          <dt>发送时间</dt><dd><WenyouTime mode="exact" value={detail.createdAt} /></dd>
        </AnnouncementDetail>
      )}
    </>
  );
}
