"use client";

import { writingLength } from "@/lib/writing-length";
import { useMarkdownWriteCapability } from "@/api/hooks/use-markdown-write-capability";
import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import { useQueryStates } from "nuqs";
import { toast } from "sonner";
import { copyPlainText } from "@/lib/plain-text-clipboard";
import { useEditorSubmission, EDITOR_SYNC_ERROR } from "@/components/editor/use-editor-submission";
import { useManagementNavigationGuard } from "@/components/thread/use-management-navigation-guard";
import { useAuth } from "@/lib/auth";
import { useCreateSubthread } from "@/api/hooks/use-create-subthread";
import { useUpdateSubthread } from "@/api/hooks/use-update-subthread";
import { useDeleteSubthread } from "@/api/hooks/use-delete-subthread";
import { useReorderSubthreads } from "@/api/hooks/use-reorder-subthreads";
import { useUpsertBody } from "@/api/hooks/use-upsert-body";
import { useUploadImage } from "@/api/hooks/use-upload-image";
import type { UploadImageOptions } from "@/lib/upload-image";
import { hasVisibleMarkdownContent } from "@/lib/markdown";
import {
  API_ERROR_CODE,
  getApiError,
  getApiErrorMessage,
} from "@/api/errors";
import type { ThreadDetail, SubthreadDetail } from "@/api/hooks/use-thread-detail";
import type { SubthreadFormData } from "@/components/forms/subthread-form";
import { useThreadPermissions } from "@/components/thread/thread-permissions-context";
import { useInitialBodyWrite } from "@/components/thread/use-initial-body-write";
import { useThreadIdentitySubmission } from "@/components/thread/use-thread-identity-submission";
import { useConfirm } from "@/components/ui/confirm-provider";
import { usePublicInviteConfirmation } from "@/components/shared/use-public-invite-confirmation";
import {
  SAVED_MANAGEMENT_STATUS,
  type ManagementEditorStatus,
} from "@/components/thread/management-types";
import {
  managementUrlParsers,
  type ManagementView,
} from "@/lib/management-url-state";
import {
  getInitialSubthread,
  getSubthreadStatus,
  managementReducer,
  type PostingPolicy,
  type SubFormMode,
} from "@/components/thread/management-panel-state";

export type { ManagementView } from "@/lib/management-url-state";
export type { SubFormMode } from "@/components/thread/management-panel-state";

interface ControllerOptions {
  thread: ThreadDetail;
  onExit: () => void;
  onRefetch: () => Promise<ThreadDetail | undefined>;
}

/** 桌面管理工作台的 URL 状态、编辑基线与写操作编排。 */
export function useManagementPanelController({
  thread,
  onExit,
  onRefetch,
}: ControllerOptions) {
  const editor = useEditorSubmission();
  const { user } = useAuth();
  const permissions = useThreadPermissions();
  const confirmAction = useConfirm();
  const { confirmPublicInvite, resetPublicInviteConfirmation } = usePublicInviteConfirmation();
  const [{ view, subthread: requestedSubthreadId }, setUrlState] = useQueryStates(
    managementUrlParsers,
    { history: "replace", shallow: true, clearOnDefault: true },
  );
  const sourceSubthreads = useMemo(
    () => thread.subthreads.filter((item) => item.id !== thread.defaultSubthreadId),
    [thread.defaultSubthreadId, thread.subthreads],
  );
  const initialSubthread = getInitialSubthread(sourceSubthreads, requestedSubthreadId);
  const [state, dispatch] = useReducer(managementReducer, {
    selectedId: initialSubthread?.id ?? "",
    title: initialSubthread?.title ?? "",
    savedTitle: initialSubthread?.title ?? "",
    postingPolicy: initialSubthread?.postingPolicy ?? "PARTICIPANTS",
    savedPostingPolicy: initialSubthread?.postingPolicy ?? "PARTICIPANTS",
    content: initialSubthread?.bodyPost?.content ?? "",
    savedContent: initialSubthread?.bodyPost?.content ?? "",
    metaVersion: initialSubthread?.version,
    bodyVersion: initialSubthread?.bodyPost?.version,
    resetKey: 0,
    focusRequestKey: 0,
    subFormMode: null,
    subthreadStatus: SAVED_MANAGEMENT_STATUS,
    threadStatus: SAVED_MANAGEMENT_STATUS,
    orderedIds: sourceSubthreads.map((item) => item.id),
    transientSubthreads: [],
    isReordering: false,
  });

  const createSubthread = useCreateSubthread();
  const createSubthreadRequestRef = useRef<{ fingerprint: string; id: string } | null>(null);
  const updateSubthread = useUpdateSubthread();
  const deleteSubthread = useDeleteSubthread();
  const reorderSubthreads = useReorderSubthreads();
  const upsertBody = useUpsertBody();
  const snapshotMarkdownCapability = useMarkdownWriteCapability();
  const initialBody = useInitialBodyWrite<Parameters<typeof upsertBody.mutateAsync>[0]>();
  const { canClose: canCloseInitialBody } = initialBody;
  const uploadImage = useUploadImage();

  const isOwner = permissions.isOwner || user?.id === thread.ownerId;
  const availableSubthreads = useMemo(() => {
    const sourceIds = new Set(sourceSubthreads.map((item) => item.id));
    return [
      ...sourceSubthreads,
      ...state.transientSubthreads.filter((item) => !sourceIds.has(item.id)),
    ];
  }, [sourceSubthreads, state.transientSubthreads]);
  const subthreadMap = useMemo(
    () => new Map(availableSubthreads.map((item) => [item.id, item])),
    [availableSubthreads],
  );
  const subthreads = useMemo(() => {
    const ordered = state.orderedIds
      .map((id) => subthreadMap.get(id))
      .filter((item): item is SubthreadDetail => Boolean(item));
    const known = new Set(ordered.map((item) => item.id));
    return [...ordered, ...availableSubthreads.filter((item) => !known.has(item.id))];
  }, [availableSubthreads, state.orderedIds, subthreadMap]);
  const selectedSub = subthreadMap.get(state.selectedId);
  const bodyIdentity = useThreadIdentitySubmission(thread.id, thread.rpIdentityEnabled !== undefined, view === "subthreads" && state.bodyVersion === undefined, state.selectedId);
  const effectiveSubthreadStatus: ManagementEditorStatus = editor.invalid
    ? { state: "error", dirty: true, busy: false, message: EDITOR_SYNC_ERROR }
    : editor.hasPendingChanges ? { state: "dirty", dirty: true, busy: false } : getSubthreadStatus(state);
  const currentStatus = view === "settings"
    ? state.threadStatus
    : view === "subthreads"
      ? effectiveSubthreadStatus
      : SAVED_MANAGEMENT_STATUS;
  const hasUnsavedChanges = currentStatus.dirty;
  const isNavigationLocked =
    currentStatus.busy ||
    state.isReordering ||
    uploadImage.isPending ||
    createSubthread.isPending ||
    deleteSubthread.isPending;

  useEffect(() => {
    if (state.isReordering) return;
    dispatch({ type: "sync-order", ids: sourceSubthreads.map((item) => item.id) });
  }, [sourceSubthreads, state.isReordering]);

  useEffect(() => {
    if (view !== "subthreads") {
      if (requestedSubthreadId) void setUrlState({ subthread: null });
      return;
    }
    const requested = getInitialSubthread(availableSubthreads, requestedSubthreadId);
    if (!requested) {
      if (requestedSubthreadId) void setUrlState({ subthread: null });
      if (state.selectedId) dispatch({ type: "hydrate" });
      return;
    }
    if (requested.id !== requestedSubthreadId) {
      void setUrlState({ subthread: requested.id });
    }
    if (requested.id !== state.selectedId && !effectiveSubthreadStatus.dirty) {
      dispatch({ type: "hydrate", subthread: requested });
    }
  }, [
    effectiveSubthreadStatus.dirty,
    requestedSubthreadId,
    setUrlState,
    availableSubthreads,
    state.selectedId,
    view,
  ]);

  const setThreadStatus = useCallback((status: ManagementEditorStatus) => {
    dispatch({ type: "thread-status", status });
  }, []);

  const confirmDiscardChanges = useCallback(async () => {
    if (!canCloseInitialBody()) return false;
    if (view === "subthreads" && selectedSub && !editor.canClose()) return false;
    if (view === "settings" && state.threadStatus.canClose?.() === false) return false;
    const dirtyNow = view === "settings"
      ? state.threadStatus.hasChanges?.() ?? hasUnsavedChanges
      : view === "subthreads" && selectedSub
        ? state.title !== state.savedTitle || state.postingPolicy !== state.savedPostingPolicy || editor.editorRef.current?.flush() !== state.savedContent
        : false;
    const getVersion = view === "settings" ? state.threadStatus.getDocumentVersion : editor.getDocumentVersion;
    const revision = getVersion?.();
    if (!dirtyNow) return true;
    const confirmed = await confirmAction({
      title: "放弃未保存修改",
      description: "当前修改尚未保存，确定要放弃吗？",
      confirmLabel: "放弃修改",
      destructive: true,
    });
    if (!confirmed) return false;
    if (view === "subthreads" && selectedSub && !editor.canClose()) return false;
    if (view === "settings" && state.threadStatus.canClose?.() === false) return false;
    if (getVersion?.() !== revision) { toast.error("正文已变化，请再次确认"); return false; }
    return true;
  }, [canCloseInitialBody, confirmAction, editor, hasUnsavedChanges, selectedSub, state.threadStatus, state.savedContent, state.title, state.savedTitle, state.postingPolicy, state.savedPostingPolicy, view]);

  useManagementNavigationGuard({ hasUnsavedChanges, isNavigationLocked, confirmDiscardChanges });

  const handleViewChange = async (nextView: ManagementView) => {
    if (nextView === view || isNavigationLocked) return;
    if (!(await confirmDiscardChanges())) return;
    if (view === "subthreads") dispatch({ type: "reset-subthread" });
    await setUrlState({
      view: nextView,
      subthread: nextView === "subthreads" ? state.selectedId || null : null,
    });
  };

  const handleExit = async () => {
    if (isNavigationLocked || !(await confirmDiscardChanges())) return;
    onExit();
  };

  const handleSelect = async (id: string) => {
    if (id === state.selectedId || isNavigationLocked) return;
    if (!(await confirmDiscardChanges())) return;
    const next = subthreadMap.get(id);
    editor.onSynchronized();
    dispatch({ type: "hydrate", subthread: next });
    await setUrlState({ view: "subthreads", subthread: id });
  };

  const handleSaveSubthread = async () => {
    if (!selectedSub || isNavigationLocked) return;
    const content = initialBody.pendingRequest?.content ?? editor.flush();
    if (content === null) return;
    const title = state.title.trim();
    const metaDirty =
      title !== state.savedTitle || state.postingPolicy !== state.savedPostingPolicy;
    const contentDirty = content !== state.savedContent;
    if (!title) {
      dispatch({
        type: "subthread-status",
        status: { state: "error", dirty: true, busy: false, message: "请输入子贴标题" },
      });
      return;
    }
    if (writingLength(title) > 100) {
      dispatch({
        type: "subthread-status",
        status: { state: "error", dirty: true, busy: false, message: "子贴标题最多 100 个字符" },
      });
      return;
    }
    if (contentDirty && !hasVisibleMarkdownContent(content)) {
      dispatch({
        type: "subthread-status",
        status: { state: "error", dirty: true, busy: false, message: "正文不能为空" },
      });
      return;
    }
    if (
      contentDirty && !initialBody.pendingRequest
      && !(await confirmPublicInvite(content, thread.visibility === "PUBLIC"))
    ) return;

    if (!initialBody.pendingRequest && !editor.isCurrent(content)) return;
    dispatch({
      type: "subthread-status",
      status: { state: "saving", dirty: true, busy: true },
    });
    let savedPart = false;
    try {
      const publicationIdentity = !initialBody.pendingRequest && contentDirty && state.bodyVersion === undefined ? await bodyIdentity.prepare() : undefined;
      if (publicationIdentity === null || (!initialBody.pendingRequest && !editor.isCurrent(content))) {
        dispatch({ type: "subthread-status", status: { state: "dirty", dirty: true, busy: false } }); return;
      }
      if (metaDirty) {
        const updated = await updateSubthread.mutateAsync({
          subthreadId: selectedSub.id,
          body: {
            title,
            postingPolicy: state.postingPolicy,
            version: state.metaVersion ?? selectedSub.version,
          },
        });
        dispatch({
          type: "commit-meta",
          title,
          postingPolicy: state.postingPolicy,
          version: updated.version,
        });
        savedPart = true;
      }
      if (contentDirty) {
        const request = initialBody.pendingRequest ?? {
          subthreadId: selectedSub.id,
          threadId: thread.id,
          content,
          version: state.bodyVersion,
          ...publicationIdentity,
          ...snapshotMarkdownCapability(),
        };
        if (state.bodyVersion === undefined) initialBody.freeze(request);
        const updatedBody = await upsertBody.mutateAsync(request);
        initialBody.finish();
        dispatch({
          type: "commit-content",
          content: updatedBody.content,
          version: updatedBody.version,
        });
        savedPart = true;
      }
      if (contentDirty) resetPublicInviteConfirmation();
      dispatch({ type: "subthread-status", status: SAVED_MANAGEMENT_STATUS });
      toast.success("子贴修改已保存");
      void onRefetch().catch(() => undefined);
    } catch (error) {
      initialBody.fail(error);
      const apiError = getApiError(error);
      if (apiError.code === API_ERROR_CODE.RP_IDENTITY_CHANGED) bodyIdentity.requireConfirmation();
      const conflict = apiError.code === API_ERROR_CODE.OPTIMISTIC_LOCK_CONFLICT;
      dispatch({
        type: "subthread-status",
        status: {
          state: conflict ? "conflict" : "error",
          dirty: true,
          busy: false,
          message: conflict
            ? "内容已被其他管理者修改，请保留本地正文后载入最新版本。"
            : savedPart
              ? "部分修改已保存，其余内容保存失败，请重试。"
              : getApiErrorMessage(error, "保存失败，请稍后重试"),
        },
      });
      toast.error(
        conflict
          ? "内容版本冲突，本地修改仍保留"
          : savedPart
            ? "部分修改已保存"
            : getApiErrorMessage(error, "保存失败，请稍后重试"),
      );
    }
  };

  const handleCreateSubthread = async (data: SubthreadFormData) => {
    const fingerprint = JSON.stringify({
      threadId: thread.id,
      title: data.title,
      postingPolicy: data.postingPolicy,
    });
    if (createSubthreadRequestRef.current?.fingerprint !== fingerprint) {
      createSubthreadRequestRef.current = { fingerprint, id: crypto.randomUUID() };
    }
    try {
      const created = await createSubthread.mutateAsync({
        threadId: thread.id,
        body: {
          title: data.title,
          postingPolicy: data.postingPolicy,
          clientRequestId: createSubthreadRequestRef.current.id,
        },
      });
      createSubthreadRequestRef.current = null;
      const refreshed = await onRefetch();
      const next = refreshed?.subthreads.find((item) => item.id === created.id) ?? {
        ...created,
        bodyPost: null,
      } as SubthreadDetail;
      dispatch({ type: "form", mode: null });
      dispatch({ type: "hydrate", subthread: next, focus: true, remember: true });
      await setUrlState({ view: "subthreads", subthread: created.id });
      toast.success("子贴已创建，可以开始填写正文");
    } catch (error) {
      toast.error(getApiErrorMessage(error, "创建子贴失败"));
    }
  };

  const handleDeleteSubthread = async (subthread: SubthreadDetail) => {
    const deletingCurrentDirty =
      subthread.id === state.selectedId && effectiveSubthreadStatus.dirty;
    const floorText = `${subthread._count.posts} 个楼层`;
    if (!(await confirmAction({
      title: `删除「${subthread.title}」`,
      description: `该子贴及其中 ${floorText} 将被删除，无法恢复。${deletingCurrentDirty ? "当前未保存修改也会丢失。" : ""}`,
      confirmLabel: "删除子贴",
      destructive: true,
    }))) return;
    try {
      await deleteSubthread.mutateAsync(subthread.id);
      const index = subthreads.findIndex((item) => item.id === subthread.id);
      const next = subthreads[index + 1] ?? subthreads[index - 1];
      const refreshed = await onRefetch();
      const refreshedNext = refreshed?.subthreads.find((item) => item.id === next?.id);
      if (subthread.id === state.selectedId) {
        dispatch({ type: "hydrate", subthread: refreshedNext ?? next });
        await setUrlState({
          view: "subthreads",
          subthread: (refreshedNext ?? next)?.id ?? null,
        });
      }
      toast.success("子贴已删除");
    } catch (error) {
      toast.error(getApiErrorMessage(error, "删除子贴失败"));
    }
  };

  const handleReorder = async (ids: string[]) => {
    if (state.isReordering || ids.join() === state.orderedIds.join()) return;
    const previous = state.orderedIds;
    dispatch({ type: "order", ids, saving: true });
    try {
      await reorderSubthreads.mutateAsync({
        threadId: thread.id,
        ids: [thread.defaultSubthreadId, ...ids],
      });
      dispatch({
        type: "finish-order",
        ids,
        status: { state: "saved", dirty: false, busy: false, message: "排序已保存" },
      });
      await onRefetch();
    } catch (error) {
      const apiError = getApiError(error);
      dispatch({
        type: "finish-order",
        ids: previous,
        status: { state: "error", dirty: false, busy: false, message: "排序保存失败，已恢复原顺序" },
      });
      toast.error(
        apiError.message?.includes("默认子贴") || apiError.message?.includes("第一位")
          ? "主帖必须保持在第一位，不能与其他子帖交换顺序"
          : "排序保存失败，已恢复原顺序",
      );
    }
  };

  const handleCopyLocalContent = async () => {
    try {
      const content = editor.flush();
      if (content === null) return;
      if (!await copyPlainText(content)) throw new Error("copy failed");
      toast.success("本地正文已复制");
    } catch {
      toast.error("复制失败，请手动全选正文保存");
    }
  };

  const handleReloadSubthread = async () => {
    if (!canCloseInitialBody() || !editor.canClose()) return;
    const revision = editor.getDocumentVersion();
    if (!(await confirmAction({
      title: "载入最新版本",
      description: "载入后会放弃当前子贴的本地修改。建议先复制本地正文。",
      confirmLabel: "载入最新版本",
      destructive: true,
    }))) return;
    const refreshed = await onRefetch();
    const next = refreshed?.subthreads.find((item) => item.id === state.selectedId);
    if (!editor.canClose() || editor.getDocumentVersion() !== revision) { toast.error("正文已变化，请再次确认载入"); return; }
    editor.onSynchronized();
    dispatch({ type: "hydrate", subthread: next });
    toast.success("已载入最新版本");
  };

  return {
    editor,
    bodyWriteLocked: Boolean(initialBody.pendingRequest),
    bodyWriteUncertain: initialBody.uncertain,
    bodyIdentity,
    isCreatingBody: state.bodyVersion === undefined,
    view,
    subthreads,
    selectedSub,
    selectedId: state.selectedId,
    title: state.title,
    postingPolicy: state.postingPolicy,
    content: state.content,
    resetKey: state.resetKey,
    focusRequestKey: state.focusRequestKey,
    subFormMode: state.subFormMode,
    currentStatus,
    threadStatus: state.threadStatus,
    subthreadStatus: effectiveSubthreadStatus,
    isOwner,
    isCollaborator: permissions.isCollaborator,
    isNavigationLocked,
    createPending: createSubthread.isPending,
    deletePending: deleteSubthread.isPending,
    isReordering: state.isReordering,
    setTitle: (title: string) => dispatch({ type: "title", title }),
    setPostingPolicy: (postingPolicy: PostingPolicy) =>
      dispatch({ type: "posting-policy", postingPolicy }),
    setContent: (content: string) => { editor.onSynchronized(); dispatch({ type: "content", content }); },
    setSubFormMode: (mode: SubFormMode) => dispatch({ type: "form", mode }),
    setThreadStatus,
    resetSubthreadEditor: () => { if (canCloseInitialBody() && editor.canClose()) { editor.onSynchronized(); dispatch({ type: "reset-subthread" }); } },
    uploadImage: (file: File, options?: UploadImageOptions) =>
      uploadImage.mutateAsync(file, options),
    handleViewChange,
    handleExit,
    handleSelect,
    handleSaveSubthread,
    handleCreateSubthread,
    handleDeleteSubthread,
    handleReorder,
    handleCopyLocalContent,
    handleReloadSubthread,
  };
}
