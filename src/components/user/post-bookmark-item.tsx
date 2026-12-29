"use client";

import { Bookmark, BookmarkCheck } from "lucide-react";
import { toast } from "sonner";
import { usePostBookmarkAction, usePostBookmarkStatus } from "@/api/hooks/use-post-bookmarks";
import { getApiErrorMessage } from "@/api/errors";
import { isListAccessError } from "@/lib/list-query-state";
import { Menu } from "@/components/ui/menu";

/** 随更多菜单挂载，避免为列表每条楼层预取私有状态。 */
export function PostBookmarkItem({ viewer, postId }: { viewer: string; postId: string }) {
  const status = usePostBookmarkStatus(viewer, postId);
  const action = usePostBookmarkAction(viewer);
  if (isListAccessError(status.error)) return null;
  if (status.isError) {
    return <Menu.Item closeOnClick={false} disabled={status.isFetching} onClick={() => void status.refetch()}>
      重试查询收藏
    </Menu.Item>;
  }
  const saved = status.data?.isBookmarked;
  const busy = action.isPending || status.isFetching || saved === undefined;
  const Icon = saved ? BookmarkCheck : Bookmark;
  return <Menu.Item disabled={busy} closeOnClick={false} onClick={() => {
    if (busy) return;
    action.mutate({ postId, action: saved ? "remove" : "save" }, {
      onError: error => toast.error(getApiErrorMessage(error, "收藏操作失败")),
    });
  }}>
    <Icon aria-hidden className="size-4" />
    {busy ? "处理中…" : saved ? "取消收藏" : "收藏此条"}
  </Menu.Item>;
}
