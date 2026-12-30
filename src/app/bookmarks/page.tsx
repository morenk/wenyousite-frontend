"use client";

import { createRef, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { lazyWithRetry } from "@/components/shared/lazy-with-retry";
import { parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { useBookmarkFolders, type BookmarkFolderKind } from "@/api/hooks/use-bookmark-folders";
import { useMomentBookmarks } from "@/api/hooks/use-moments";
import { PageHeader } from "@/components/layout/page-header";
import { PageShell } from "@/components/layout/page-shell";
import { LoadError } from "@/components/shared/load-error";
import { WenyouCount } from "@/components/shared/wenyou-count";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BookmarkFolderBar } from "@/components/user/bookmark-folder-bar";
import { BookmarkFolderManagement } from "@/components/user/bookmark-folder-management";
import { BookmarkList } from "@/components/user/bookmark-list";
import { PostBookmarkList } from "@/components/user/post-bookmark-list";
import { useReadingViewer } from "@/components/layout/reading-viewer";
import { useAuth } from "@/lib/auth";

// 默认主题帖页不加载动态瀑布流。切换时数据请求与组件加载同时开始。
const BookmarkMomentList = lazyWithRetry(
  () => import("@/components/user/bookmark-moment-list"),
  (_, action) => (
    <div role="alert" className="flex flex-col items-center gap-3 py-12 text-center text-sm">
      动态收藏加载失败
      {action}
    </div>
  ),
);

export default function BookmarksPage() {
  const { user } = useAuth();
  const [directoryRevision, setDirectoryRevision] = useState(0);
  const viewer = useReadingViewer();
  const [{ type: tab, folder }, setLocation] = useQueryStates({
    type: parseAsStringLiteral(["threads", "moments", "posts"]).withDefault("threads"),
    folder: parseAsString,
  }, { history: "push", scroll: false });
  const showPosts = !!viewer && viewer === user?.id && tab === "posts";
  const type: BookmarkFolderKind = tab === "moments" ? "moments" : "threads";
  // 使用地址中的原始目录。删除成功时目录缓存会先更新，但仍是同一次访问。
  const view = useMemo(() => ({
    type, folder, viewer: user?.id, headingRef: createRef<HTMLHeadingElement>(),
  }), [type, folder, user?.id]);
  const { headingRef } = view;
  const [deleting, setDeleting] = useState<typeof view>();
  const focusAfterDelete = useRef<Pick<typeof view, "type" | "folder" | "viewer"> | null>(null);
  const remembered = useRef<Partial<Record<BookmarkFolderKind, string | null>>>({});
  const foldersQuery = useBookmarkFolders(type, !showPosts);
  const folders = foldersQuery.data;
  const names = useMemo(() => new Map(folders?.map((item) => [item.id, item.name])), [folders]);
  const selected = folders?.find((item) => item.id === folder);
  const invalidFolder = folder !== null && !!folders && !foldersQuery.isError && !selected;
  const folderId = invalidFolder || !folder ? undefined : folder;
  const itemCount = selected?.itemCount ?? folders?.reduce((sum, item) => sum + item.itemCount, 0);

  useEffect(() => {
    if (invalidFolder && deleting !== view) void setLocation({ folder: null }, { history: "replace" });
  }, [deleting, invalidFolder, setLocation, view]);

  useEffect(() => {
    const target = focusAfterDelete.current;
    focusAfterDelete.current = null;
    if (!target || target.type !== view.type || target.folder !== view.folder || target.viewer !== view.viewer) return;
    const frame = requestAnimationFrame(() => view.headingRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [view]);

  function selectType(next: BookmarkFolderKind | "posts") {
    if (tab === next) return;
    if (!showPosts) remembered.current[type] = folderId ?? null;
    void setLocation({ type: next, folder: next === "posts" ? null : remembered.current[next] ?? null }, { scroll: true });
  }

  function selectFolder(id?: string) {
    // 新分类已显示时，上一笔浅路由仍可能在提交。将分类和目录作为一次选择写入。
    if (headingRef.current && id !== folderId) void setLocation({ type, folder: id ?? null }, { scroll: true });
  }

  return (
    <PageShell width="workspace">
      <PageHeader
        purpose="functional"
        title="我的收藏"
        className="mb-4"
        actions={
          <Tabs value={showPosts ? "posts" : type} onValueChange={(value) => selectType(value as typeof tab)} className="gap-0 text-sm">
            <TabsList variant="line" aria-label="收藏分类" className="p-0">
              <TabsTrigger value="threads" className="px-3"><span className="font-semibold">主题帖</span></TabsTrigger>
              <TabsTrigger value="moments" className="px-3"><span className="font-semibold">动态</span></TabsTrigger>
              {viewer && viewer === user?.id && (
                <TabsTrigger value="posts" className="px-3"><span className="font-semibold">楼层与回复</span></TabsTrigger>
              )}
            </TabsList>
          </Tabs>
        }
      />

      {showPosts ? <PostBookmarkList key={viewer} viewer={viewer} /> : (
      <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-[clamp(5rem,24%,11rem)_minmax(0,1fr)]">
        <aside
          aria-label="收藏目录"
          className="flex max-h-56 min-h-0 min-w-0 flex-col text-sm md:sticky md:top-5 md:max-h-[calc(100dvh-7rem)]"
        >
          {foldersQuery.isLoading ? (
            <div role="status" aria-label="正在加载收藏夹" className="space-y-2">
              {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10 rounded-[var(--radius-control)]" />)}
            </div>
          ) : foldersQuery.isError ? (
            <LoadError title="收藏夹加载失败" onRetry={() => void foldersQuery.refetch()} className="px-0 py-6" />
          ) : (
            <BookmarkFolderBar
              key={`${user?.id}:${type}:${directoryRevision}`}
              folders={folders ?? []}
              selectedFolderId={folderId}
              onSelect={selectFolder}
              kind={type}
            />
          )}
        </aside>

        <section className="min-w-0" aria-label="收藏内容">
          <div className="mb-2 flex min-h-10 items-center gap-2 px-1">
            <h2 ref={headingRef} tabIndex={-1} className="min-w-0 text-base font-semibold [overflow-wrap:anywhere]">
              {selected?.name ?? (folderId ? "当前收藏夹" : "全部收藏")}
            </h2>
            {itemCount !== undefined && !foldersQuery.isError ? (
              <span className="shrink-0 text-sm text-muted-foreground">
                <WenyouCount value={itemCount} label="收藏数量" /> 条
              </span>
            ) : null}
            {selected && !selected.isDefault && !foldersQuery.isError ? (
              <BookmarkFolderManagement
                key={`${type}-${selected.id}`}
                folder={selected}
                kind={type}
                viewerScope={user?.id ?? "anonymous"}
                headingRef={headingRef}
                onRenamed={() => setDirectoryRevision((value) => value + 1)}
                onDeletePendingChange={(pending) => {
                  if (pending) setDeleting(view);
                  else setDeleting((current) => current === view ? undefined : current);
                }}
                onDeleted={(destinationFolderId) => {
                  if (!headingRef.current) return;
                  remembered.current[type] = destinationFolderId;
                  setDirectoryRevision((value) => value + 1);
                  focusAfterDelete.current = { viewer: user?.id, type, folder: destinationFolderId };
                  void setLocation({ type, folder: destinationFolderId }, { history: "replace" });
                }}
              />
            ) : null}
          </div>
          {type === "threads" ? (
            <BookmarkList folderId={folderId} folderNames={folderId ? undefined : names} />
          ) : (
            <MomentBookmarks folderId={folderId} folderNames={folderId ? undefined : names} />
          )}
        </section>
      </div>
      )}
    </PageShell>
  );
}

function MomentBookmarks({ folderId, folderNames }: {
  folderId?: string;
  folderNames?: ReadonlyMap<string, string>;
}) {
  const { user } = useAuth();
  const query = useMomentBookmarks(user?.id, folderId);
  return (
    <Suspense fallback={<Skeleton role="status" aria-label="正在加载动态收藏" className="h-36 rounded-[var(--radius-card)]" />}>
      <BookmarkMomentList query={query} folderId={folderId} folderNames={folderNames} />
    </Suspense>
  );
}
