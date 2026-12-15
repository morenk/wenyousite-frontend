import { Plugin, PluginKey, TextSelection, type EditorState } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import type { Node } from "@milkdown/kit/prose/model";
import { $prose } from "@milkdown/kit/utils";
import { getMentionUserId } from "@/lib/mention";
import { crossesEditorLinks } from "./editor-link-command";

function isMention(node: Node | null) {
  return node?.isText && node.marks.some(mark =>
    mark.type.name === "link" && !mark.attrs.sourceUserLink && getMentionUserId(mark.attrs.href, node.text),
  );
}

// 移动光标时只查选区两端，避免重复遍历长文。
const terminalCarets = new WeakMap<Node, DecorationSet>();

function visibleCarets(state: EditorState) {
  let terminal = terminalCarets.get(state.doc);
  if (!terminal) {
    terminal = mentionCaretDecorations(state.doc);
    terminalCarets.set(state.doc, terminal);
  }
  const { $from, $to, empty } = state.selection;
  const extra: Decoration[] = [];
  for (const pos of empty ? [$from] : [$from, $to]) {
    if (!pos.textOffset && (!pos.parentOffset || pos.nodeBefore?.type.name === "hardbreak") && isMention(pos.nodeAfter)) {
      extra.push(caretAt(pos.pos, 1));
    } else if (!pos.textOffset && pos.nodeAfter && isMention(pos.nodeBefore)) extra.push(caretAt(pos.pos));
  }
  return extra.length ? terminal.add(state.doc, extra) : terminal;
}

// 段首向右找落点，其他位置向左找。让光标始终落在不可编辑的提及外。
function caretAt(position: number, side: 1 | -1 = -1) {
  return Decoration.widget(position, () => {
    const element = document.createElement("span");
    element.dataset.editorMentionCaret = "true";
    element.setAttribute("aria-hidden", "true");
    return element;
  }, { side, marks: [], key: "mention-caret:" + position + ":" + side });
}

/** 只缓存段尾。正文输入后立即撤下光标旁的占位，避免打断输入法组词。 */
export function mentionCaretDecorations(doc: Node) {
  const decorations: Decoration[] = [];
  doc.descendants((node, position) => {
    if (!node.isTextblock) return true;
    if (isMention(node.lastChild)) decorations.push(caretAt(position + node.nodeSize - 1));
    return false;
  });
  return DecorationSet.create(doc, decorations);
}

/** 仅当左右两边是同一条链接时，普通输入才延续该链接。 */
function isLinkBoundary(state: EditorState, from: number, to: number) {
  if (from !== to) return false;
  const position = state.doc.resolve(from);
  const before = position.nodeBefore, after = position.nodeAfter;
  const beforeLink = before?.marks.find((mark) => mark.type.name === "link");
  const afterLink = after?.marks.find((mark) => mark.type.name === "link");
  return beforeLink ? !afterLink?.eq(beforeLink) : Boolean(afterLink);
}

export function mentionBoundaryTextTransaction(state: EditorState, from: number, to: number, text: string) {
  if (!isLinkBoundary(state, from, to)) return null;
  const marks = (state.storedMarks ?? state.doc.resolve(from).marks()).filter(mark => mark.type.name !== "link");
  const transaction = state.tr.replaceWith(from, to, state.schema.text(text, marks));
  return transaction.setSelection(TextSelection.create(transaction.doc, from + text.length)).setStoredMarks(marks);
}

function isProtectedMention(node: Node | null) {
  return node?.isText && node.marks.some(mark =>
    mark.type.name === "link" && !mark.attrs.sourceUserLink && getMentionUserId(mark.attrs.href, node.text),
  );
}

// 组词开始时 ProseMirror 会重建选区。用原文档和范围关联这轮输入。
type MentionInput = { from: number; to: number; first: string; composition: number };
const replacements = new WeakMap<Node, MentionInput>();
const precedingBreak = new WeakMap<TextSelection, Node>();

// Chromium 可能只改写选区前部，把不可编辑的提及及其右侧选中文字留在组词之后。
// 只处理与原选区尾部逐节点相同、从完整提及开始的残留片段。
function replaceRetainedMention(previous: EditorState, state: EditorState, end: number, composition: number) {
  const { selection } = previous;
  const { from, to, $from, $to } = selection;
  const cursor = state.selection.from;
  const start = to - (end - cursor);
  if (!(selection instanceof TextSelection) || selection.empty || !$from.sameParent($to) ||
      !state.selection.empty || cursor <= from || start < from || start > to) return null;
  if (start === to) {
    // 选区已被原生输入完整替换。紧接提及时仍需跟踪浏览器是否重开组词。
    if ($from.textOffset || !isProtectedMention($from.nodeBefore)) return null;
  } else {
    const pos = previous.doc.resolve(start);
    const node = pos.nodeAfter;
    if (pos.textOffset || !node || start + node.nodeSize > to || !isProtectedMention(node) ||
        !previous.doc.slice(start, to).eq(state.doc.slice(cursor, end))) return null;
  }
  replacements.set(previous.doc, { from, to, first: state.doc.textBetween(from, cursor), composition });
  if (start === to) return null;
  return state.tr.removeMark(from, cursor, state.schema.marks.link).delete(cursor, end);
}

// 选区紧接提及时，浏览器偶尔会把第一个拼音字符留在候选词前面。
// 等选词结束再处理，逐节点确认原选区外没有改动，和组词共用一次撤销。
function finishMentionInput(state: EditorState, before: TextSelection, data: string, entry?: MentionInput) {
  const { from, to, $from, anchor, head } = before;
  const { doc, selection } = state;
  const end = to + doc.content.size - $from.doc.content.size;
  if (!selection.empty || end < from || end !== selection.from) return null;
  if (entry && (entry.from !== from || entry.to !== to)) return null;
  const first = entry?.first;
  const repeated = first && end === from + first.length + data.length && doc.textBetween(from, end) === first + data;
  if (!repeated && (data || end !== from)) return null;
  const original = state.tr.replace(from, end, $from.doc.slice(from, to));
  if (!original.doc.eq($from.doc)) return null;
  const tr = data
    ? state.tr.delete(from, end - data.length)
    : original.setSelection(TextSelection.create(original.doc, anchor, head));
  return entry ? tr.setMeta("composition", entry.composition) : tr;
}

const key = new PluginKey<DecorationSet>("wenyou-mention-caret");
export const editorMentionCaretPlugin = $prose(() => new Plugin<DecorationSet>({
  key,
  state: {
    init: (_, state) => visibleCarets(state),
    apply: (tr, previous, _old, state) => tr.docChanged || tr.selectionSet ? visibleCarets(state) : previous,
  },
  appendTransaction: (transactions, previous, state) => {
    const composition = transactions.find(tr => tr.getMeta("composition") != null)?.getMeta("composition");
    if (composition != null) {
      // Chromium 重读同地址链接时可能连同未选中的两端一起替换，
      // 让光标落到右侧链接末尾。只校正越界的光标，保留浏览器的组词状态。
      const { from, to } = previous.selection;
      const end = to + state.doc.content.size - previous.doc.content.size;
      const retained = replaceRetainedMention(previous, state, end, composition);
      if (retained) return retained;
      if (!state.selection.empty || end <= from || end >= state.selection.from ||
        !crossesEditorLinks(previous.doc, from, to) || !state.doc.resolve(end).parent.inlineContent) return null;
      return state.tr.setSelection(TextSelection.create(state.doc, end));
    }
    const { from, to } = state.selection;
    if (!isLinkBoundary(state, from, to)) return null;
    const marks = state.storedMarks ?? state.selection.$from.marks();
    if (!marks.some((mark) => mark.type.name === "link")) return null;
    // IME 走浏览器原生组合输入，也必须从实体外侧的 marks 开始。
    return state.tr.setStoredMarks(marks.filter((mark) => mark.type.name !== "link")).setMeta("addToHistory", false);
  },
  // Chromium 在链接末尾连续组词时会把第二个字母移出 <a>，
  // 导致首字母残留。组合期间只暂停选中节点的导航，文档始终保留原 mark。
  view(view) {
    const { dom } = view;
    let selected: TextSelection | undefined;
    let restore: (() => void) | undefined;
    const finish = (event?: Event) => {
      restore?.();
      restore = undefined;
      const before = selected;
      selected = undefined;
      if (!before) return;
      const entry = replacements.get(before.$from.doc);
      replacements.delete(before.$from.doc);
      if (event?.type !== "compositionend") return;
      const { data } = event as CompositionEvent;
      if (typeof data !== "string") return;
      queueMicrotask(() => {
        if (view.isDestroyed) return;
        const tr = finishMentionInput(view.state, before, data, entry);
        if (tr) view.dispatch(tr);
      });
    };
    // 同一段选区可以落在链接内、父节点的偏移或相邻文字的首尾。
    // 向选区内取实际选中的两端，跨链接时不改任何节点。
    function selectedAnchor(container: globalThis.Node, offset: number, start: boolean) {
      if (!dom.contains(container)) return null;
      const step = start ? "nextSibling" : "previousSibling";
      const edge = start ? "firstChild" : "lastChild";
      let node: globalThis.Node | null = container;
      if (container.nodeType !== 3 || offset === (start ? container.textContent?.length : 0)) {
        const child = container.childNodes[start ? offset : offset - 1];
        if (child) node = child;
        else {
          while (node && node !== dom && !node[step]) node = node.parentNode;
          if (!node || node === dom) return null;
          node = node[step];
        }
        while (node?.[edge]) node = node[edge];
      }
      return node?.parentElement?.closest("a[href]");
    }
    const start = () => {
      const selection = dom.ownerDocument.getSelection();
      // Chromium 可能再次发出 compositionstart，并将光标收拢到首字母后。
      if (selected && selection?.isCollapsed && replacements.has(selected.$from.doc)) return;
      finish();
      if (!selection?.rangeCount || selection.isCollapsed) return;
      const range = selection.getRangeAt(0);
      const original = view.state.selection;
      if (original instanceof TextSelection && !original.empty && original.$from.sameParent(original.$to)) {
        if (!original.$from.textOffset && isProtectedMention(original.$from.nodeBefore)) selected = original;
        else original.$from.doc.nodesBetween(original.from, original.to, (node, pos) => {
          if (pos >= original.from && pos + node.nodeSize <= original.to && isProtectedMention(node)) selected = original;
        });
      }
      const lineBreak = selected?.$from.nodeBefore;
      if (selected && lineBreak?.type.name === "hardbreak" && isProtectedMention(selected.$from.nodeAfter)) {
        // 组词前确认手动换行没有被选中，防止编辑器的旧选区覆盖浏览器的实际范围。
        precedingBreak.delete(selected);
        if (dom.contains(range.startContainer) && dom.contains(range.endContainer) &&
            view.posAtDOM(range.startContainer, range.startOffset) === selected.from &&
            view.posAtDOM(range.endContainer, range.endOffset) === selected.to) precedingBreak.set(selected, lineBreak);
      }
      const anchor = selectedAnchor(range.startContainer, range.startOffset, true);
      if (!anchor || anchor.getAttribute("contenteditable") === "false" ||
        anchor !== selectedAnchor(range.endContainer, range.endOffset, false)) return;
      const href = anchor.getAttribute("href");
      if (!href) return;
      anchor.removeAttribute("href");
      restore = () => {
        if (dom.contains(anchor) && !anchor.hasAttribute("href")) anchor.setAttribute("href", href);
      };
    };
    dom.addEventListener("compositionstart", start, true);
    dom.addEventListener("compositionend", finish, true);
    dom.addEventListener("blur", finish, true);
    return {
      destroy() {
        finish();
        dom.removeEventListener("compositionstart", start, true);
        dom.removeEventListener("compositionend", finish, true);
        dom.removeEventListener("blur", finish, true);
      },
    };
  },
  props: {
    decorations: (state) => key.getState(state),
    handleTextInput: (view, from, to, text, insert) => {
      // Firefox 组词替换行首提及时，原生范围可能向左多吞一个硬换行。
      const { selection } = view.state;
      const lineBreak = selection instanceof TextSelection && precedingBreak.get(selection);
      if (lineBreak && selection.from === from + 1 && selection.to === to) {
        const tr = insert();
        if (tr.getMeta("composition") != null) {
          tr.removeMark(from, from + text.length, view.state.schema.marks.link);
          view.dispatch(tr.insert(from, lineBreak));
          return true;
        }
      }
      if (crossesEditorLinks(view.state.doc, from, to)) {
        // 使用原生事务保留选词轮次和撤销边界，只去掉替换文字误继承的链接。
        const tr = insert();
        view.dispatch(tr.removeMark(from, from + text.length, view.state.schema.marks.link));
        return true;
      }
      if (view.composing) return false;
      const transaction = mentionBoundaryTextTransaction(view.state, from, to, text);
      if (!transaction) return false;
      view.dispatch(transaction);
      return true;
    },
    handleKeyDown: (view, event) => {
      if (!view.editable || event.defaultPrevented || view.composing || event.isComposing || event.keyCode === 229 ||
          event.metaKey || event.altKey) return false;
      const { doc, selection } = view.state;
      // 目标紧邻不可编辑的提及时，文首/文末跳转与下一次输入之间可能没有 selectionchange。
      if (event.ctrlKey && (event.key === "Home" || event.key === "End")) {
        const end = event.key === "End";
        const edge = end ? TextSelection.atEnd(doc) : TextSelection.atStart(doc);
        if (!(edge instanceof TextSelection) || !isMention(end ? edge.$head.nodeBefore : edge.$head.nodeAfter)) return false;
        // 连按跳转时，原生光标可能已移到普通文字中，selectionchange 还没到达。
        const live = view.hasFocus() && view.dom.ownerDocument.getSelection();
        const position = event.shiftKey && live && live.anchorNode && view.dom.contains(live.anchorNode)
          ? view.posAtDOM(live.anchorNode, live.anchorOffset) : -1;
        const anchor = position >= 0 && doc.resolve(position).parent.inlineContent ? position : selection.anchor;
        const next = event.shiftKey && selection instanceof TextSelection
          ? TextSelection.create(doc, anchor, edge.head) : edge;
        view.dispatch(view.state.tr.setSelection(next).scrollIntoView());
        // 目标与旧选区相同时，ProseMirror 默认不重绘已经移开的原生光标。
        if (live && next.eq(selection)) view.focus();
        return true;
      }
      // Firefox 在不可编辑提及前有时会停住。只处理紧邻实体的单步移动。
      if (event.ctrlKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight") ||
          !(selection instanceof TextSelection) || (!selection.empty && !event.shiftKey)) return false;
      const right = event.key === "ArrowRight";
      const node = right ? selection.$head.nodeAfter : selection.$head.nodeBefore;
      if (!node || !isMention(node)) return false;
      const head = selection.head + (right ? node.nodeSize : -node.nodeSize);
      const next = TextSelection.create(view.state.doc, event.shiftKey ? selection.anchor : head, head);
      view.dispatch(view.state.tr.setSelection(next).scrollIntoView());
      return true;
    },
    handleDOMEvents: {
      beforeinput: (view, event) => {
        // 原生替换行首提及时，WebKit 可能在段尾补换行，浏览器也可能多删前一个换行。
        const { data } = event;
        if (event.defaultPrevented || !event.cancelable || event.inputType !== "insertText" ||
            !data || /[\r\n]/u.test(data) || event.isComposing || view.composing || !view.editable || !view.hasFocus()) return false;
        const { selection, schema } = view.state;
        if (!(selection instanceof TextSelection) || selection.empty || !selection.$from.sameParent(selection.$to) ||
            (selection.$from.parentOffset !== 0 && selection.$from.nodeBefore?.type.name !== "hardbreak")) return false;
        const { from, to, $from } = selection;
        const first = $from.nodeAfter;
        if (!first || !isMention(first) || from + first.nodeSize > to) return false;
        // 只在浏览器选区与编辑器一致时处理，保留选区外的内容、格式和换行。
        const live = view.dom.ownerDocument.getSelection();
        if (!live?.rangeCount || live.isCollapsed) return false;
        const range = live.getRangeAt(0);
        if (!view.dom.contains(range.startContainer) || !view.dom.contains(range.endContainer) ||
            view.posAtDOM(range.startContainer, range.startOffset) !== from ||
            view.posAtDOM(range.endContainer, range.endOffset) !== to) return false;
        event.preventDefault();
        view.dispatch(view.state.tr.insertText(data, from, to).removeMark(from, from + data.length, schema.marks.link).scrollIntoView());
        return true;
      },
    },
  },
}));
