import type { OperationalSettings } from "@/api/admin-types";
import { WenyouTime } from "@/components/shared/wenyou-time";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogBackdrop, DialogCloseButton, DialogFooter, DialogPopup, DialogPortal, DialogTitle, DialogViewport,
} from "@/components/ui/dialog";
import { noticeKeys, pauseFields, prepareSettings, type SettingsValues } from "@/lib/admin-operations";

export function MaintenanceSummary({ data }: { data: OperationalSettings }) {
  return (
    <div className="space-y-2 text-sm">
      <p className="break-words font-semibold">{data.maintenanceTitle}</p>
      {data.maintenanceTitle?.trim() !== data.maintenanceContent?.trim() ? <p className="whitespace-pre-wrap break-words leading-6">{data.maintenanceContent}</p> : null}
      <p className="flex flex-wrap gap-2 text-xs text-muted-foreground">
        {data.maintenanceStartsAt ? <WenyouTime mode="exact" value={data.maintenanceStartsAt} /> : null}
        {data.maintenanceEndsAt ? <WenyouTime mode="exact" value={data.maintenanceEndsAt} labelPrefix="至 " /> : null}
      </p>
    </div>
  );
}

export function OperationsReviewDialog({ data, review, pending, save, close }: {
  data: OperationalSettings;
  review: SettingsValues;
  pending: boolean;
  save: () => void;
  close: () => void;
}) {
  const { patch } = prepareSettings(review, data);
  const preview = { ...data, ...patch };
  const pause = pauseFields.some(({ key }) => patch[key]);
  return (
    <Dialog open onOpenChange={(next) => { if (!pending && !next) close(); }}>
      <DialogPortal><DialogBackdrop /><DialogViewport>
        <DialogPopup data-admin-action-dialog className="max-w-xl">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <DialogTitle>确认运行设置</DialogTitle>
            <DialogCloseButton label="关闭设置确认" disabled={pending} />
          </div>
          <div className="space-y-4 p-4 text-sm">
            {pauseFields.map(({ key, title }) => key in patch ? (
              <div key={key} className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{title}</span>
                {patch[key] ? <WenyouTime mode="exact" value={patch[key]} labelPrefix="暂停至 " /> : "恢复正常"}
              </div>
            ) : null)}
            {patch.contentWritesPausedUntil ? <p className="text-sm text-destructive">发帖、动态、私聊和上传将暂停。举报和申诉仍可用。</p> : null}
            {noticeKeys.some(key => key in patch) ? (
              preview.maintenanceTitle ? (
                <section className="rounded-[var(--radius-card)] border border-border p-3">
                  <h3 className="mb-2 text-xs text-muted-foreground">社区公告预览</h3>
                  <MaintenanceSummary data={preview} />
                </section>
              ) : <p>清空维护公告</p>
            ) : null}
          </div>
          <DialogFooter className="border-t border-border p-4">
            <Button type="button" variant="outline" disabled={pending} onClick={close}>返回修改</Button>
            <Button type="button" variant={pause ? "destructive" : "default"} pending={pending} onClick={save}>确认保存</Button>
          </DialogFooter>
        </DialogPopup>
      </DialogViewport></DialogPortal>
    </Dialog>
  );
}
