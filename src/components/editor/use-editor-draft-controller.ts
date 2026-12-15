"use client";

import type { MarkdownMediaAudio } from "@/lib/markdown-audio";
import type { MarkdownMediaDisplay } from "@/lib/media-display";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { getApiErrorMessage } from "@/api/errors";
import { useSaveDraft, type CreateDraftArgs } from "@/api/hooks/use-save-draft";
import { nextDraftCreation } from "./draft-creation";
import type { DraftItem, DraftState } from "@/api/hooks/use-content-drafts";
import { queryKeys } from "@/api/query-keys";
import { useAuth } from "@/lib/auth";
import {
  sanitizeMilkdownMarkdown,
} from "@/lib/markdown";
import { assessEditorInput } from "@/lib/editor-content-compatibility";
import { useApiMeta } from "@/api/hooks/use-api-meta";
import type { EditorDraftSnapshot } from "@/components/editor/content-drafts-panel";

export type EditorAutoSaveStatus = "idle" | "saving" | "saved" | "error";

/** 编辑器正文草稿、恢复和自动保存状态机。 */
export function useEditorDraftController({
  defaultValue,
  editorKey,
  onChange,
  flush,
  hasEditor,
  onSyncErrorChange,
  isComposing,
  onDocumentChange,
}: {
  defaultValue: string;
  editorKey?: string;
  onChange?: (value: string) => void;
  flush?: () => string | null;
  hasEditor?: () => boolean;
  onSyncErrorChange?: (hasError: boolean) => void;
  isComposing?: () => boolean;
  onDocumentChange?: () => void;
}) {
  const { user } = useAuth();
  const { data: apiMeta, isError: apiMetaError } = useApiMeta();
  const capabilityReady = apiMeta !== undefined || apiMetaError;
  const advertisedVersion = apiMeta?.markdownContractVersion ?? 0;
  // v6是独立能力，不以全局版本号推断角色协议支持。
  const markdownContractVersion = apiMeta?.capabilities?.roleMentionsV6Supported ? 6 : advertisedVersion === 6 ? 0 : advertisedVersion;
  const textFontSupported = apiMeta?.capabilities?.textFontV2Supported ? 2 as const : apiMeta?.capabilities?.textFontV1Supported === true;
  const textColorSupported = apiMeta?.capabilities?.textColorV1Supported === true;
  const capabilityKey = String(markdownContractVersion) + ":" + String(textColorSupported) + ":" + String(textFontSupported);
  const queryClient = useQueryClient();
  const { mutateAsync: saveDraftAutomatically } = useSaveDraft();
  const initialValue = defaultValue;
  const [restoredMediaAudios, setRestoredMediaAudios] = useState<readonly MarkdownMediaAudio[] | undefined>();
  const [restoredMediaDisplays, setRestoredMediaDisplays] = useState<readonly MarkdownMediaDisplay[] | undefined>();
  const [restoredValue, setRestoredValue] = useState(initialValue);
  const [version, setVersion] = useState(0);
  const [currentContent, setCurrentContent] = useState(initialValue);
  const [activeTextFontSupported, setActiveTextFontSupported] = useState<boolean | 2>(false);
  const [activeTextColorSupported, setActiveTextColorSupported] = useState(false);
  const [activeMarkdownContractVersion, setActiveMarkdownContractVersion] = useState(0);
  const [contractVersionReady, setContractVersionReady] = useState(false);
  const [draftOpen, setDraftOpen] = useState(false);
  const [autoSaveEnabled, setAutoSaveEnabled] = useState(false);
  const [autoSaveStatus, setAutoSaveStatus] = useState<EditorAutoSaveStatus>("idle");
  const scope = JSON.stringify([user?.id, editorKey]);
  const [autoSaveScope, setAutoSaveScope] = useState(scope);
  // 账号或编辑目标变化时，先收起旧托盘，再同步取消原队列。
  if (autoSaveScope !== scope) {
    setAutoSaveScope(scope);
    setDraftOpen(false);
    setAutoSaveEnabled(false);
    setAutoSaveStatus("idle");
  }
  const externalOnChangeRef = useRef(onChange);
  const externalSyncErrorRef = useRef(onSyncErrorChange);
  useEffect(() => { externalSyncErrorRef.current = onSyncErrorChange; }, [onSyncErrorChange]);
  const latestContentRef = useRef(initialValue);
  const validRef = useRef(true);
  const [valid, setValid] = useState(true);
  const flushRef = useRef(flush);
  const hasEditorRef = useRef(hasEditor);
  useEffect(() => { hasEditorRef.current = hasEditor; }, [hasEditor]);
  useEffect(() => { flushRef.current = flush; }, [flush]);
  const autoSaveQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const autoSaveSequenceRef = useRef(0);
  const autoSaveSessionRef = useRef(0);
  const autoSaveDraftRef = useRef<Pick<DraftItem, "id" | "version"> | undefined>(
    undefined,
  );
  const autoSaveEnabledRef = useRef(false);
  const baselineRef = useRef<string | null>(null);
  const autoCreationRef = useRef<CreateDraftArgs | null>(null);
  const retryAutoSaveRef = useRef(false);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastEditRef = useRef(0);
  const awaitingSnapshotRef = useRef(false);
  const composingRef = useRef(false);
  const scheduleAutoSaveRef = useRef<(() => void) | null>(null);
  const callbacksRef = useRef({ isComposing, onDocumentChange });
  useEffect(() => { callbacksRef.current = { isComposing, onDocumentChange }; }, [isComposing, onDocumentChange]);
  const handleDocumentChange = useCallback(() => {
    clearTimeout(autoSaveTimerRef.current);
    autoSaveSequenceRef.current++;
    lastEditRef.current = Date.now();
    awaitingSnapshotRef.current = true;
    callbacksRef.current.onDocumentChange?.();
    scheduleAutoSaveRef.current?.();
  }, []);
  const handleCompositionChange = useCallback((composing: boolean) => {
    composingRef.current = composing;
    clearTimeout(autoSaveTimerRef.current);
    autoSaveSequenceRef.current++;
    if (!composing) scheduleAutoSaveRef.current?.();
  }, []);
  const appliedContractVersionRef = useRef<string | null>(null);

  const cancelAutoSaveSession = useCallback(() => {
    autoSaveEnabledRef.current = false;
    autoSaveSessionRef.current++;
    autoSaveSequenceRef.current++;
    clearTimeout(autoSaveTimerRef.current);
  }, []);
  useLayoutEffect(() => {
    autoSaveDraftRef.current = undefined;
    baselineRef.current = null;
    autoCreationRef.current = null;
    retryAutoSaveRef.current = false;
    autoSaveQueueRef.current = Promise.resolve();
    composingRef.current = false;
    awaitingSnapshotRef.current = false;
    lastEditRef.current = Date.now();
    return cancelAutoSaveSession;
  }, [scope, cancelAutoSaveSession]);

  useEffect(() => {
    externalOnChangeRef.current = onChange;
  }, [onChange]);


  useEffect(() => {
    if (!capabilityReady || appliedContractVersionRef.current === capabilityKey) {
      return;
    }
    let source = latestContentRef.current;
    if (appliedContractVersionRef.current !== null && hasEditorRef.current?.()) {
      const current = flushRef.current?.();
      if (current === null || current === undefined) return;
      source = current;
    }
    const safeContent = assessEditorInput(source, markdownContractVersion, textColorSupported, textFontSupported).edit
      ? sanitizeMilkdownMarkdown(source, { markdownContractVersion }) : source;
    clearTimeout(autoSaveTimerRef.current);
    autoSaveSequenceRef.current++;
    appliedContractVersionRef.current = capabilityKey;
    latestContentRef.current = safeContent;
    setRestoredValue(safeContent);
    setCurrentContent(safeContent);
    setVersion((current) => current + 1);
    setActiveMarkdownContractVersion(markdownContractVersion);
    setActiveTextColorSupported(textColorSupported);
    setActiveTextFontSupported(textFontSupported);
    setContractVersionReady(true);
    if (safeContent !== initialValue) externalOnChangeRef.current?.(safeContent);
  }, [capabilityReady, defaultValue, initialValue, markdownContractVersion, textColorSupported, textFontSupported, capabilityKey, valid]);

  const handleValidityChange = useCallback((nextValid: boolean) => {
    externalSyncErrorRef.current?.(!nextValid);
    validRef.current = nextValid;
    setValid(nextValid);
    if (!nextValid) {
      autoSaveSequenceRef.current++;
      if (autoSaveEnabledRef.current) setAutoSaveStatus("error");
    }
  }, []);
  const handleSyncError = useCallback((hasError: boolean) => handleValidityChange(!hasError), [handleValidityChange]);

  const handleChange = useCallback(
    (value: string) => {
      // 旧调用方可只通知快照；真实宿主的计时由即时文档通知维护。
      const changed = latestContentRef.current !== value;
      if (changed && !awaitingSnapshotRef.current) {
        autoSaveSequenceRef.current++;
        lastEditRef.current = Date.now();
      }
      awaitingSnapshotRef.current = false;
      latestContentRef.current = value;
      setCurrentContent(value);
      if (changed && autoSaveEnabledRef.current) setAutoSaveStatus("idle");
      externalOnChangeRef.current?.(value);
    },
    [],
  );

  // 恢复及重新开启都已重读远端，只接续同一账号、同一草稿的有效版本。
  const matchingAutoSaveDraft = useCallback((content: string) => {
    const target = autoSaveDraftRef.current;
    if (!target) return;
    const state = queryClient.getQueryState<DraftState>(queryKeys.draftState);
    if (state?.status !== "success" || state.fetchStatus !== "idle") return;
    return state.data?.drafts.find(item => item.slot === 1 && item.userId === user?.id
      && item.id === target.id && item.version >= target.version && item.content === content);
  }, [queryClient, user?.id]);

  const handleRestore = useCallback((snapshot: EditorDraftSnapshot) => {
    if (composingRef.current || callbacksRef.current.isComposing?.()) {
      toast.error("请先完成输入法选词，再恢复草稿");
      return false;
    }
    if (hasEditorRef.current?.() && flushRef.current?.() === null) return false;
    if (!assessEditorInput(snapshot.content, markdownContractVersion, textColorSupported, textFontSupported).edit) {
      toast.error("此草稿包含当前版本无法安全编辑的内容，原草稿和当前输入已保留");
      return false;
    }
    clearTimeout(autoSaveTimerRef.current);
    autoSaveSequenceRef.current++;
    lastEditRef.current = Date.now();
    awaitingSnapshotRef.current = false;
    const safeContent = sanitizeMilkdownMarkdown(snapshot.content, { markdownContractVersion });
    latestContentRef.current = safeContent;
    setRestoredMediaDisplays(snapshot.mediaDisplays ?? []);
    setRestoredMediaAudios(snapshot.mediaAudios ?? []);
    setRestoredValue(safeContent);
    setCurrentContent(safeContent);
    setVersion((current) => current + 1);
    externalOnChangeRef.current?.(safeContent);
    if (autoSaveEnabledRef.current) {
      const saved = baselineRef.current !== null && matchingAutoSaveDraft(safeContent);
      if (saved) {
        baselineRef.current = safeContent;
        autoSaveDraftRef.current = { id: saved.id, version: saved.version };
      }
      setAutoSaveStatus(saved ? "saved" : "idle");
      scheduleAutoSaveRef.current?.();
    }
    toast.success("已恢复正文草稿");
    return true;
  }, [markdownContractVersion, textColorSupported, textFontSupported, matchingAutoSaveDraft]);

  const handleOpenDrafts = useCallback(() => {
    setDraftOpen(true);
  }, []);

  useEffect(() => {
    if (!user) return;
    const refreshDrafts = () => {
      void queryClient.refetchQueries({ queryKey: queryKeys.draftState }, { cancelRefetch: false });
    };
    window.addEventListener("focus", refreshDrafts);
    return () => window.removeEventListener("focus", refreshDrafts);
  }, [queryClient, user]);

  useEffect(() => {
    const schedule = () => {
      clearTimeout(autoSaveTimerRef.current);
      if (!autoSaveEnabledRef.current || !validRef.current || composingRef.current) return;
      if (!awaitingSnapshotRef.current && latestContentRef.current === baselineRef.current) return;
      const sequence = autoSaveSequenceRef.current;
      const session = autoSaveSessionRef.current;
      autoSaveTimerRef.current = setTimeout(() => {
        autoSaveQueueRef.current = autoSaveQueueRef.current
          .catch(() => undefined)
          .then(() => {
            if (!autoSaveEnabledRef.current || !validRef.current || autoSaveSequenceRef.current !== sequence
              || composingRef.current || callbacksRef.current.isComposing?.()) return null;
            const content = flushRef.current ? flushRef.current() : latestContentRef.current;
            if (content === null || !content.trim() || content === baselineRef.current || !validRef.current
              || autoSaveSequenceRef.current !== sequence
              || !assessEditorInput(content, markdownContractVersion, textColorSupported, textFontSupported).edit) return null;
            setAutoSaveStatus("saving");
            const currentDraft = autoSaveDraftRef.current;
            // 请求已发，撤销回原基线也必须排队，等前一次成功后按新版本继续。
            baselineRef.current = null;
            if (currentDraft) {
              return saveDraftAutomatically({ draftId: currentDraft.id, content, version: currentDraft.version })
                .then(draft => ({ draft, content }));
            }
            autoCreationRef.current = nextDraftCreation(autoCreationRef.current, content, 1);
            return saveDraftAutomatically(autoCreationRef.current).then(draft => ({ draft, content }));
          })
          .then((saved) => {
            if (!saved || !autoSaveEnabledRef.current || autoSaveSessionRef.current !== session) return;
            // 已发请求即使晚于新输入，也必须推进同一草稿版本；不得覆盖输入状态。
            const { draft, content } = saved;
            autoCreationRef.current = null;
            baselineRef.current = content;
            autoSaveDraftRef.current = { id: draft.id, version: draft.version };
            if (autoSaveSequenceRef.current === sequence) setAutoSaveStatus("saved");
          })
          .catch((error) => {
            if (autoSaveSequenceRef.current !== sequence || autoSaveSessionRef.current !== session) return;
            setAutoSaveStatus("error");
            retryAutoSaveRef.current = true;
            autoSaveEnabledRef.current = false;
            setAutoSaveEnabled(false);
            toast.error(getApiErrorMessage(error, "正文草稿自动保存失败"));
          });
      }, Math.max(0, 800 - (Date.now() - lastEditRef.current)));
    };
    scheduleAutoSaveRef.current = schedule;
    schedule();
    return () => {
      clearTimeout(autoSaveTimerRef.current);
      scheduleAutoSaveRef.current = null;
    };
  }, [autoSaveEnabled, currentContent, markdownContractVersion, textColorSupported, textFontSupported, saveDraftAutomatically, valid]);

  const handleAutoSaveChange = useCallback(
    (enabled: boolean, draft?: Pick<DraftItem, "id" | "version">, baseline?: string) => {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveSequenceRef.current++;
      lastEditRef.current = Date.now();
      autoSaveSessionRef.current++;
      autoSaveEnabledRef.current = enabled;
      autoSaveDraftRef.current = enabled ? draft : undefined;
      // 正常开启只记录当前正文。失败后明确重新开启才重试，手动写入沿用实际发送的正文。
      const source = baseline ?? latestContentRef.current;
      const retry = retryAutoSaveRef.current && source.trim() && !matchingAutoSaveDraft(source);
      baselineRef.current = enabled && !retry ? source : null;
      if (!enabled || draft) autoCreationRef.current = null;
      retryAutoSaveRef.current = false;
      setAutoSaveEnabled(enabled);
      setAutoSaveStatus("idle");
      scheduleAutoSaveRef.current?.();
    },
    [matchingAutoSaveDraft],
  );

  return {
    syncError: !valid,
    handleSyncError,
    user,
    markdownContractVersion: activeMarkdownContractVersion,
    advertisedMarkdownContractVersion: markdownContractVersion,
    textFontSupported: activeTextFontSupported,
    textFontWriteEnabled: Boolean(textFontSupported && (textFontSupported === 2 ? apiMeta?.capabilities?.textFontV2WriteEnabled : apiMeta?.capabilities?.textFontV1WriteEnabled) === true),
    advertisedTextFontSupported: textFontSupported,
    textColorSupported: activeTextColorSupported,
    textColorWriteEnabled: textColorSupported && apiMeta?.capabilities?.textColorV1WriteEnabled === true,
    advertisedTextColorSupported: textColorSupported,
    restoredValue,
    restoredMediaDisplays,
    restoredMediaAudios,
    version,
    contractVersionReady,
    currentContent,
    draftOpen,
    setDraftOpen,
    autoSaveEnabled,
    autoSaveStatus,
    handleChange,
    handleDocumentChange,
    handleCompositionChange,
    handleValidityChange,
    handleRestore,
    handleOpenDrafts,
    handleAutoSaveChange,
  };
}
