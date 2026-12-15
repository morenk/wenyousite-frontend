"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type Dispatch,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
  type SetStateAction,
} from "react";
import { CrepeBuilder } from "@milkdown/crepe/builder";
import { editorViewCtx } from "@milkdown/core";
import { closeHistory } from "@milkdown/kit/prose/history";
import type { EditorState } from "@milkdown/kit/prose/state";
import type { MentionIdentity } from "@/lib/thread-identity";
import { getMentionUserId, markEditorMentionAnchors } from "@/lib/mention";
import type { MentionMenuItem } from "@/components/editor/mention-candidate-menu";
import { activeMentionQuery, groupMentionTransaction, userMentionTransaction } from "./editor-mention-transactions";

type MentionQuery = NonNullable<ReturnType<typeof activeMentionQuery>>;

function sameQuery(previous: MentionQuery | null, next: MentionQuery) {
  return previous?.from === next.from && previous.to === next.to && previous.query === next.query;
}

export interface EditorMentionMenu {
  from: number;
  to: number;
  query: string;
  top: number;
  bottom: number;
  left: number;
}

interface UseEditorMentionControllerOptions {
  hostRef: RefObject<HTMLDivElement | null>;
  crepeRef: RefObject<CrepeBuilder | null>;
  disabled?: boolean;
  loading: boolean;
  mentionIdentities?: readonly MentionIdentity[];
  threadId?: string;
  items: MentionMenuItem[];
  activeIndex: number;
  setMenu: Dispatch<SetStateAction<EditorMentionMenu | null>>;
  setSelectedIndex: Dispatch<SetStateAction<number>>;
}

/** 管理编辑器内 @提及的 DOM 监听、原子删除、键盘导航与插入事务。 */
export function useEditorMentionController({
  hostRef,
  crepeRef,
  disabled,
  loading,
  mentionIdentities,
  threadId,
  items,
  activeIndex,
  setMenu,
  setSelectedIndex,
}: UseEditorMentionControllerOptions) {
  const editorDomRef = useRef<HTMLElement | null>(null);
  const editorCleanupRef = useRef<(() => void) | null>(null);
  const menuRef = useRef<(MentionQuery & { doc: EditorState["doc"] }) | null>(null);
  const itemsRef = useRef<MentionMenuItem[]>([]);
  const selectedIndexRef = useRef(0);
  const isComposingRef = useRef(false);

  useLayoutEffect(() => {
    itemsRef.current = items;
    selectedIndexRef.current = activeIndex;
  }, [activeIndex, items]);

  const closeMenu = useCallback(() => {
    if (!menuRef.current) return;
    menuRef.current = null;
    setMenu(null);
  }, [setMenu]);

  const insertMention = useCallback((item: MentionMenuItem) => {
    const view = crepeRef.current?.editor.action((ctx) => ctx.get(editorViewCtx));
    const range = menuRef.current;
    if (!view || !range || disabled || !view.editable || view.isDestroyed || !view.hasFocus() ||
        view.composing || isComposingRef.current || !itemsRef.current.includes(item)) return;
    // 在下一帧重算菜单前，用户可能已移动光标、改写正文或切换输入法。
    const selection = view.dom.ownerDocument.getSelection();
    if (view.state.doc !== range.doc || !sameQuery(activeMentionQuery(view.state), range) ||
        !selection?.isCollapsed || !selection.anchorNode || !view.dom.contains(selection.anchorNode) ||
        view.posAtDOM(selection.anchorNode, selection.anchorOffset) !== range.to) {
      closeMenu();
      return;
    }
    const transaction = item.isGroup
      ? groupMentionTransaction(view.state, range)
      : item.username && userMentionTransaction(view.state, range, item.username, item.mentionHref ?? "/users/" + item.id);
    if (!transaction) return;
    closeMenu();
    view.dispatch(closeHistory(transaction).scrollIntoView());
    view.dispatch(closeHistory(view.state.tr));
    view.focus();
  }, [closeMenu, crepeRef, disabled]);

  const handleMentionSelect = useCallback((event: ReactMouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    if (event.button !== 0) return;
    const itemId = event.currentTarget.dataset.mentionId;
    const item = itemsRef.current.find((candidate) => candidate.id === itemId);
    if (item) insertMention(item);
  }, [insertMention]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !threadId || disabled) return;
    let dismissed: MentionQuery | null = null;

    const viewForInsert = () =>
      crepeRef.current?.editor.action((ctx) => ctx.get(editorViewCtx)) ?? null;

    const isMentionNode = (node: unknown): node is {
      isText: boolean;
      nodeSize: number;
      text: string;
      marks: Array<{ type: { name: string }; attrs: { href?: string; sourceUserLink?: boolean } }>;
    } => {
      if (!node || typeof node !== "object") return false;
      const candidate = node as {
        isText?: boolean;
        nodeSize?: number;
        text?: string;
        marks?: Array<{ type: { name: string }; attrs: { href?: string; sourceUserLink?: boolean } }>;
      };
      return Boolean(
        candidate.isText &&
          candidate.nodeSize &&
          candidate.text &&
          candidate.marks?.some(
            (mark) =>
              mark.type.name === "link" &&
              !mark.attrs.sourceUserLink && getMentionUserId(mark.attrs.href, candidate.text),
          ),
      );
    };

    const findMentionRangeAt = (
      view: ReturnType<typeof viewForInsert>,
      position: number,
      direction: "back" | "delete",
    ): { from: number; to: number } | null => {
      if (!view) return null;
      const resolved = view.state.doc.resolve(position);
      const parentStart = resolved.start();
      let result: { from: number; to: number } | null = null;
      resolved.parent.forEach((node, offset) => {
        if (!isMentionNode(node)) return;
        const from = parentStart + offset;
        const to = from + node.nodeSize;
        const matches = direction === "back"
          ? position > from && position <= to
          : position >= from && position < to;
        if (matches) result = { from, to };
      });
      return result;
    };

    const updateMentionMenu = () => {
      const view = crepeRef.current?.editor.action((ctx) => ctx.get(editorViewCtx));
      const editor = editorDomRef.current;
      if (!view || !editor || !view.hasFocus() || !view.editable || view.composing || isComposingRef.current) {
        closeMenu();
        return;
      }
      const range = activeMentionQuery(view.state);
      if (!range) {
        dismissed = null;
        closeMenu();
        return;
      }
      // Escape 后的 keyup、滚动、重绘只可更新位置，不得重新打开同一查询。
      if (sameQuery(dismissed, range)) return;
      dismissed = null;
      if (!sameQuery(menuRef.current, range)) {
        selectedIndexRef.current = 0;
        setSelectedIndex(0);
      }
      const { top, bottom, left } = view.coordsAtPos(range.to);
      const viewport = window.visualViewport;
      const visibleTop = viewport?.offsetTop ?? 0;
      const visibleBottom = visibleTop + (viewport?.height ?? window.innerHeight);
      const bounds = editor.getBoundingClientRect();
      // 正文或页面滚离光标时，同时撤下候选和键盘确认入口。
      if (bottom < visibleTop || top > visibleBottom ||
          (bounds.height > 0 && (bottom < bounds.top || top > bounds.bottom))) {
        closeMenu();
        return;
      }
      menuRef.current = { ...range, doc: view.state.doc };
      setMenu({ ...range, top, bottom, left });
    };

    let menuFrame: number | null = null;
    const scheduleMenu = () => {
      if (menuFrame !== null) return;
      menuFrame = window.requestAnimationFrame(() => { menuFrame = null; updateMentionMenu(); });
    };
    const markChangedNode = (node: Node) => {
      const element = node instanceof Element ? node : node.parentElement;
      if (!element || !editorDomRef.current?.contains(element)) return;
      const anchor = element.closest("a[href]");
      if (anchor) markEditorMentionAnchors(anchor, mentionIdentities);
      else if (node instanceof Element) markEditorMentionAnchors(node, mentionIdentities);
    };
    const attach = () => {
      const editor = host.querySelector<HTMLElement>(".ProseMirror");
      if (!editor) return;
      if (editorDomRef.current === editor) return;
      editorCleanupRef.current?.();
      markEditorMentionAnchors(editor, mentionIdentities);
      editorDomRef.current = editor;
      const handleCompositionStart = () => {
        isComposingRef.current = true;
        closeMenu();
      };
      const handleCompositionEnd = () => {
        isComposingRef.current = false;
        scheduleMenu();
      };
      const handleInput = () => {
        // 删掉 @ 再立即输入 @ 可发生在一帧内，按最终坐标无法识别这次新输入。
        dismissed = null;
        scheduleMenu();
      };
      const handleKeyDown = (event: KeyboardEvent) => {
        if (isComposingRef.current || event.isComposing || event.keyCode === 229 ||
            event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        const view = viewForInsert();
        if (!view || !view.editable || view.composing || !view.hasFocus()) return;

        if (view.state.selection.empty && (event.key === "Backspace" || event.key === "Delete")) {
          const direction: "back" | "delete" = event.key === "Backspace" ? "back" : "delete";
          // ProseMirror 可能刚删完选区，也可能还在同步浏览器的选区。
          // 只有未消费的单点删除才可再匹配相邻提及。
          if (event.defaultPrevented || !view.state.selection.empty ||
              view.dom.ownerDocument.getSelection()?.isCollapsed === false) return;
          let range = findMentionRangeAt(view, view.state.selection.from, direction);
          if (
            event.key === "Backspace" &&
            !range &&
            view.state.selection.empty &&
            view.state.selection.from > 0 &&
            view.state.doc.resolve(view.state.selection.from).nodeBefore?.text?.endsWith(" ")
          ) {
            range = findMentionRangeAt(view, view.state.selection.from - 1, "back");
            if (range) range.to = view.state.selection.from;
          }
          if (range) {
            event.preventDefault();
            view.dispatch(view.state.tr.delete(range.from, range.to).scrollIntoView());
            scheduleMenu();
            return;
          }
        }

        const menu = menuRef.current;
        if (!menu) return;
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          dismissed = { from: menu.from, to: menu.to, query: menu.query };
          closeMenu();
          return;
        }
        const candidates = itemsRef.current;
        if (!candidates.length) {
          // 候选尚未就绪时，Tab 只移动焦点，不执行底层缩进或确认隐藏项。
          if (event.key === "Tab") event.stopImmediatePropagation();
          return;
        }
        if (event.key === "ArrowDown") {
          event.preventDefault();
          const next = (selectedIndexRef.current + 1) % candidates.length;
          selectedIndexRef.current = next;
          setSelectedIndex(next);
        } else if (event.key === "ArrowUp") {
          event.preventDefault();
          const next = (selectedIndexRef.current - 1 + candidates.length) % candidates.length;
          selectedIndexRef.current = next;
          setSelectedIndex(next);
        } else if (event.key === "Enter" || event.key === "Tab") {
          event.preventDefault();
          const item = candidates[selectedIndexRef.current] ?? candidates[0];
          insertMention(item);
        }
      };
      editor.addEventListener("compositionstart", handleCompositionStart);
      editor.addEventListener("compositionend", handleCompositionEnd);
      editor.addEventListener("input", handleInput);
      editor.addEventListener("keyup", scheduleMenu);
      // 先于 ProseMirror 的换行和 Tab 缩进命令认领候选按键。
      editor.addEventListener("keydown", handleKeyDown, true);
      editor.addEventListener("blur", closeMenu);
      editor.addEventListener("focus", scheduleMenu);
      const onSelectionChange = () => { if (editor === document.activeElement) scheduleMenu(); };
      document.addEventListener("selectionchange", onSelectionChange);
      editorCleanupRef.current = () => {
        editor.removeEventListener("compositionstart", handleCompositionStart);
        editor.removeEventListener("compositionend", handleCompositionEnd);
        editor.removeEventListener("input", handleInput);
        editor.removeEventListener("keyup", scheduleMenu);
        editor.removeEventListener("keydown", handleKeyDown, true);
        editor.removeEventListener("blur", closeMenu);
        editor.removeEventListener("focus", scheduleMenu);
        document.removeEventListener("selectionchange", onSelectionChange);
        isComposingRef.current = false;
        editorDomRef.current = null;
      };
      updateMentionMenu();
    };

    const observer = new MutationObserver((records) => {
      attach();
      for (const record of records) {
        // 普通文字输入只检查其所属链接；新增子树只扫描自身。
        if (record.type === "childList") {
          const anchor = (record.target instanceof Element ? record.target : record.target.parentElement)?.closest("a[href]");
          if (anchor) markChangedNode(anchor);
          record.addedNodes.forEach(markChangedNode);
        } else markChangedNode(record.target);
      }
      scheduleMenu();
    });
    observer.observe(host, { childList: true, characterData: true, attributes: true, attributeFilter: ["href"], subtree: true });
    const viewport = window.visualViewport;
    viewport?.addEventListener("resize", scheduleMenu);
    viewport?.addEventListener("scroll", scheduleMenu);
    window.addEventListener("resize", scheduleMenu);
    window.addEventListener("scroll", scheduleMenu, true);
    attach();
    return () => {
      observer.disconnect();
      if (menuFrame !== null) window.cancelAnimationFrame(menuFrame);
      viewport?.removeEventListener("resize", scheduleMenu);
      viewport?.removeEventListener("scroll", scheduleMenu);
      window.removeEventListener("resize", scheduleMenu);
      window.removeEventListener("scroll", scheduleMenu, true);
      editorCleanupRef.current?.();
      editorCleanupRef.current = null;
      menuRef.current = null;
      setMenu(null);
    };
  }, [closeMenu, crepeRef, disabled, hostRef, insertMention, loading, mentionIdentities, setMenu, setSelectedIndex, threadId]);

  return { handleMentionSelect };
}
