"use client";

import { getAuthSessionSignal, isAuthSessionCurrent } from "@/lib/auth-session-signal";
import { useState } from "react";
import { Menu } from "@/components/ui/menu";
import { toast } from "sonner";
import type { BookmarkFolderKind } from "@/api/hooks/use-bookmark-folders";
import { getApiErrorMessage } from "@/api/errors";
import { BookmarkFolderPickerDialog } from "@/components/user/bookmark-folder-picker-dialog";
import { Button } from "@/components/ui/button";
import { WenyouIcon } from "@/components/ui/wenyou-icon";

export function BookmarkActionsMenu({ title, folderId, kind = "threads", pending, canMove = true, onMove, onRemove, onRestore }: {
  title: string;
  folderId?: string;
  kind?: BookmarkFolderKind;
  pending: boolean;
  canMove?: boolean;
  onMove: (folderId: string) => Promise<unknown>;
  onRemove: () => Promise<unknown>;
  onRestore: () => Promise<unknown>;
}) {
  const [moving, setMoving] = useState(false);
  const [error, setError] = useState<string>();

  async function remove() {
    const session = getAuthSessionSignal();
    if (!isAuthSessionCurrent(session)) return;
    setError(undefined);
    try {
      await onRemove();
      if (!isAuthSessionCurrent(session)) return;
      // 条目移除后仍可撤销。提示关闭或换号时，连同可能残留的点击回调一起失效。
      let active = true;
      let restoring = false;
      function release() {
        active = false;
        session.removeEventListener("abort", dismiss);
      }
      function dismiss() {
        if (!active) return;
        release();
        toast.dismiss(notification);
      }
      const notification = toast(`已取消收藏“${title}”`, {
        duration: 10000,
        onDismiss: release,
        onAutoClose: release,
        action: {
          label: "撤销",
          onClick: async (event) => {
            event.preventDefault();
            if (!active || restoring) return;
            if (!isAuthSessionCurrent(session)) {
              dismiss();
              return;
            }
            restoring = true;
            try {
              await onRestore();
              dismiss();
            } catch (error) {
              if (isAuthSessionCurrent(session)) toast.error(getApiErrorMessage(error, "恢复收藏失败，请重试"));
            } finally {
              restoring = false;
            }
          },
        },
      });
      session.addEventListener("abort", dismiss, { once: true });
    } catch (error) {
      if (!isAuthSessionCurrent(session)) return;
      const message = getApiErrorMessage(error, "取消收藏失败，请重试");
      setError(message);
      toast.error(message);
    }
  }

  return (
    <div className="shrink-0">
      <Menu.Root>

          <Menu.Trigger tooltip="更多收藏操作" render={<Button type="button" variant="ghost" size="icon-compact" className="text-muted-foreground hover:text-foreground" aria-label={`更多收藏操作：${title}`} disabled={pending} />}>
            <WenyouIcon id={pending ? "status.loading" : "action.more"} className={pending ? "animate-spin" : undefined} />
          </Menu.Trigger>

        <Menu.Content align="end" sideOffset={4} className="w-48">
              <Menu.Item disabled={!canMove || !folderId || pending} onClick={() => setMoving(true)}>移动到收藏夹</Menu.Item>
              <Menu.Item disabled={pending} onClick={() => void remove()}>取消收藏</Menu.Item>
            </Menu.Content>
      </Menu.Root>
      {error ? <p role="alert" className="max-w-48 text-sm text-destructive">{error}</p> : null}
      {moving ? <BookmarkFolderPickerDialog open onOpenChange={setMoving} contentLabel={title} kind={kind} intent="move" initialFolderId={folderId} isPending={pending} onConfirm={async (id) => { await onMove(id); }} /> : null}
    </div>
  );
}
