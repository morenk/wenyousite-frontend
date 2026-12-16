"use client";

import { WenyouIcon } from "@/components/ui/wenyou-icon";
import { useState } from "react";
import type {
  BookmarkFolder,
  BookmarkFolderKind,
} from "@/api/hooks/use-bookmark-folders";
import { BookmarkFolderForm } from "@/components/user/bookmark-folder-form";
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

export function CreateBookmarkFolderButton({
  onCreated,
  kind = "threads",
  inDirectory = false,
}: {
  onCreated?: (folder: BookmarkFolder) => void;
  kind?: BookmarkFolderKind;
  inDirectory?: boolean;
}) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const folderLabel = kind === "moments" ? "动态收藏夹" : "主题帖收藏夹";

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="compact"
        aria-label={`新建${folderLabel}`}
        className={inDirectory
          ? "min-h-10 w-full justify-start gap-1.5 px-1 text-muted-foreground hover:text-foreground @min-[8rem]:px-2"
          : "h-auto min-h-8 max-w-full whitespace-normal px-1.5 text-left"
        }
        onClick={() => setDialogOpen(true)}
      >
        <WenyouIcon id="action.add" className="size-4" />
        <span className="text-sm font-medium">新建{inDirectory ? <span className="hidden @min-[8rem]:inline">收藏夹</span> : null}</span>
      </Button>

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
        }}
      >
        <DialogPortal>
          <DialogBackdrop />
          <DialogViewport>
            <DialogPopup className="max-w-sm p-6">
              <div className="flex items-start justify-between gap-4">
                <DialogTitle>新建{folderLabel}</DialogTitle>
                <DialogCloseButton type="button" label={`关闭新建${folderLabel}`} />
              </div>

              {dialogOpen ? (
                <div className="mt-5">
                  <BookmarkFolderForm
                    key={kind}
                    autoFocus
                    kind={kind}
                    onCreated={(folder) => {
                      onCreated?.(folder);
                      setDialogOpen(false);
                    }}
                  />
                </div>
              ) : null}
            </DialogPopup>
          </DialogViewport>
        </DialogPortal>
      </Dialog>
    </>
  );
}
