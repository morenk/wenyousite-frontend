/** 帖子卡片低频操作菜单：复制、编辑、删除与站务处理。 */

"use client";

import { useReadingViewer } from "@/components/layout/reading-viewer";
import { PostBookmarkItem } from "@/components/user/post-bookmark-item";
import { Menu } from "@/components/ui/menu";
import type { AuthorShortcut } from "./author-shortcut";
import { ListFilter, Copy, Ellipsis, Link2, Pencil, ShieldAlert, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { copyPlainText } from "@/lib/plain-text-clipboard";
import {
  AdminContentModerationDialog,
  type AdminModerationTarget,
} from "@/components/admin/admin-content-moderation-dialog";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import {
  createReaderClipboardPayload,
  writeSiteClipboardPayload,
} from "@/lib/site-clipboard";
import { WenyouIcon } from "@/components/ui/wenyou-icon";

interface PostActionsMenuProps {
  postId?: string;
  triggerLabel: string;
  menuLabel: string;
  copyText: () => string;
  copyContentId?: string;
  copyHref: string;
  shortcut?: AuthorShortcut;
  onEdit?: () => void;
  onDelete?: () => void;
  onPin?: () => void;
  pinned?: boolean;
  pinPending?: boolean;
  deletePending?: boolean;
  moderationTarget?: AdminModerationTarget;
  onModerated?: () => void;
}


async function copyToClipboard(value: string, successMessage: string) {
  try {
    if (!await copyPlainText(value)) throw new Error("copy failed");
    toast.success(successMessage);
  } catch {
    toast.error("复制失败，请稍后重试");
  }
}

async function copyContentToClipboard(elementId: string | undefined, fallback: string) {
  const container = elementId ? document.getElementById(elementId) : null;
  const content = container?.matches('[data-slot="markdown-content"]')
    ? container
    : container?.querySelector<HTMLElement>('[data-slot="markdown-content"]');
  try {
    if (content) {
      await writeSiteClipboardPayload(createReaderClipboardPayload(content));
    } else {
      if (!await copyPlainText(fallback)) throw new Error("copy failed");
    }
    toast.success("内容已复制");
  } catch {
    toast.error("复制失败，请稍后重试");
  }
}

export function getVisibleContentText(elementId: string, fallback: string) {
  const contentElement = document.getElementById(elementId);
  return (contentElement?.innerText ?? "").trim()
    || contentElement?.textContent?.trim()
    || fallback;
}

export function PostActionsMenu({
  postId,
  triggerLabel,
  menuLabel,
  copyText,
  copyContentId,
  copyHref,
  shortcut,
  onEdit,
  onDelete,
  onPin,
  pinned = false,
  pinPending = false,
  deletePending = false,
  moderationTarget,
  onModerated,
}: PostActionsMenuProps) {
  const { user } = useAuth();
  const viewer = useReadingViewer();
  const [menuOpen, setMenuOpen] = useState(false);
  const [moderationOpen, setModerationOpen] = useState(false);
  const canModerate = Boolean(
    moderationTarget && (user?.role === "ADMIN" || user?.role === "SUPER_ADMIN"),
  );

  return (
    <>
      <Menu.Root onOpenChange={setMenuOpen}>
        <Menu.Trigger tooltip={triggerLabel}
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={triggerLabel}

            />
          }
        >
          <Ellipsis className="size-4" aria-hidden="true" />
        </Menu.Trigger>
        <Menu.Content side="bottom" align="end" sideOffset={4}
              aria-label={menuLabel}
              className="w-52"
            >
            {menuOpen && postId && viewer && viewer === user?.id && (
              <PostBookmarkItem key={viewer + ":" + postId} postId={postId} viewer={viewer} />
            )}
            <Menu.Item
              onClick={() => void copyContentToClipboard(copyContentId, copyText())}
            >
              <Copy className="size-4" aria-hidden="true" />
              复制内容
            </Menu.Item>
            <Menu.Item
              onClick={() => void copyToClipboard(
                `${window.location.origin}${copyHref}`,
                "链接已复制",
              )}
            >
              <Link2 className="size-4" aria-hidden="true" />
              复制链接
            </Menu.Item>
            {shortcut ? (
              <Menu.Item onClick={shortcut.select}>
                <ListFilter className="size-4" aria-hidden="true" />
                {shortcut.label}
              </Menu.Item>
            ) : null}
            {onEdit ? (
              <Menu.Item onClick={onEdit}>
                <Pencil className="size-4" aria-hidden="true" />
                编辑
              </Menu.Item>
            ) : null}
            {onPin ? (
              <Menu.Item
                disabled={pinPending}
                onClick={onPin}
              >
                <WenyouIcon id="action.pin" className="size-4" />
                {pinned ? "取消置顶" : "置顶到当前子贴"}
              </Menu.Item>
            ) : null}
            {canModerate ? (
              <>
                <Menu.Separator />
                <Menu.Item
                  destructive
                  onClick={() => setModerationOpen(true)}
                >
                  <ShieldAlert className="size-4" aria-hidden="true" />
                  站务隐藏
                </Menu.Item>
              </>
            ) : null}
            {onDelete ? (
              <>
                {!canModerate ? <Menu.Separator /> : null}
                <Menu.Item
                  destructive
                  disabled={deletePending}
                  onClick={onDelete}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                  删除
                </Menu.Item>
              </>
            ) : null}
            </Menu.Content>
      </Menu.Root>
      {canModerate && moderationTarget ? (
        <AdminContentModerationDialog
          target={moderationTarget}
          open={moderationOpen}
          onOpenChange={setModerationOpen}
          onHidden={onModerated}
        />
      ) : null}
    </>
  );
}
