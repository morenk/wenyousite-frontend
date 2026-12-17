"use client";

import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import type { BookmarkFolder, BookmarkFolderKind } from "@/api/hooks/use-bookmark-folders";
import { CreateBookmarkFolderButton } from "@/components/user/create-bookmark-folder-button";
import { Input } from "@/components/ui/input";
import { WenyouIcon } from "@/components/ui/wenyou-icon";
import { WenyouCount } from "@/components/shared/wenyou-count";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export function BookmarkFolderBar({ folders, selectedFolderId, onSelect, kind = "threads" }: {
  folders: BookmarkFolder[];
  selectedFolderId?: string;
  onSelect: (folderId?: string) => void;
  kind?: BookmarkFolderKind;
}) {
  const [search, setSearch] = useState("");
  const directory = useRef<HTMLDivElement>(null);
  const query = search.trim().toLocaleLowerCase();
  const matches = query ? folders.filter((folder) => folder.name.toLocaleLowerCase().includes(query)) : folders;
  const options = [
    { id: undefined, name: "全部收藏", itemCount: folders.reduce((sum, folder) => sum + folder.itemCount, 0) },
    ...matches,
  ];

  useLayoutEffect(() => {
    // 只在目录内部定位。返回长列表、切换分类时不改变正文区域的滚动位置。
    const list = directory.current;
    if (!list) return;
    if (query) {
      list.scrollTop = 0;
      return;
    }
    const active = list.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
    if (!active) return;
    const top = active.offsetTop;
    const bottom = top + active.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }, [selectedFolderId, query]);

  function handleSearchKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && search) {
      event.preventDefault();
      setSearch("");
    } else if (event.key === "Enter" && query && matches.length === 1) {
      event.preventDefault();
      onSelect(matches[0].id);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      const items = directory.current?.querySelectorAll<HTMLButtonElement>("button[aria-pressed]");
      items?.[query ? 1 : 0]?.focus();
    }
  }

  function handleDirectoryKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button[aria-pressed]"));
    const index = items.findIndex((item) => item === event.target);
    if (index < 0) return;
    event.preventDefault();
    items[index + (event.key === "ArrowDown" ? 1 : -1)]?.focus();
  }

  return (
    <div className="@container flex min-h-0 flex-col gap-2 text-sm">
      <div className="relative shrink-0">
        <WenyouIcon id="action.search" className="pointer-events-none absolute top-3 left-2.5 hidden size-4 text-muted-foreground @min-[8rem]:block" />
        <Input
          type="search"
          aria-label="搜索收藏夹"
          placeholder="搜索收藏夹"
          value={search}
          className="h-10 border-transparent bg-card px-2 @min-[8rem]:pl-8"
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={handleSearchKey}
        />
      </div>
      <div
        ref={directory}
        role="group"
        aria-label={kind === "moments" ? "动态收藏夹" : "主题帖收藏夹"}
        className="relative min-h-0 overflow-y-auto overscroll-contain"
        onKeyDown={handleDirectoryKey}
      >
        {options.map((folder) => {
          const active = selectedFolderId === folder.id;
          return (
            <Tooltip key={folder.id ?? "all"} content={folder.name} side="right">
              <button
                type="button"
                aria-pressed={active}
                onClick={() => onSelect(folder.id)}
                className={cn(
                  "flex min-h-10 w-full items-center gap-1.5 rounded-[var(--radius-control)] px-1 py-2 text-left text-muted-foreground outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring @min-[8rem]:px-2",
                  active && "bg-accent/45 text-foreground",
                )}
              >
                <WenyouIcon
                  id={folder.id === undefined ? "action.bookmark" : active ? "content.folder-open" : "content.folder"}
                  className={cn("hidden size-4 shrink-0 @min-[8rem]:block", active && "text-brand-strong")}
                />
                <span className={cn("line-clamp-2 min-w-0 flex-1 [overflow-wrap:anywhere]", active && "font-semibold")}>{folder.name}</span>
                <WenyouCount value={folder.itemCount} label="收藏数量" className="shrink-0 text-xs text-muted-foreground" />
              </button>
            </Tooltip>
          );
        })}
        {!matches.length && query ? (
          <p role="status" className="px-2 py-4 text-sm text-muted-foreground">没有匹配的收藏夹</p>
        ) : null}
      </div>
      <div className="shrink-0 border-t border-border/60 pt-2">
        <CreateBookmarkFolderButton
          kind={kind}
          inDirectory
          onCreated={(folder) => {
            setSearch("");
            onSelect(folder.id);
          }}
        />
      </div>
    </div>
  );
}
