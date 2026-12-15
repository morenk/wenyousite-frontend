import { Plugin, PluginKey, TextSelection, type EditorState } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import type { Node } from "@milkdown/kit/prose/model";
import { $prose } from "@milkdown/kit/utils";
import { getMentionUserId } from "@/lib/mention";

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

/** 不可编辑提及外侧的输入不能继承 link mark，否则首字又把光标锁回实体。 */
function isMentionBoundary(state: EditorState, from: number, to: number) {
  if (from !== to) return false;
  const position = state.doc.resolve(from);
  const before = position.nodeBefore, after = position.nodeAfter;
  const beforeLink = before?.marks.find((mark) => mark.type.name === "link");
  const afterLink = after?.marks.find((mark) => mark.type.name === "link");
  const end = before?.isText && beforeLink && getMentionUserId(beforeLink.attrs.href, before.text)
    && !afterLink?.eq(beforeLink);
  const start = after?.isText && afterLink && getMentionUserId(afterLink.attrs.href, after.text)
    && !beforeLink?.eq(afterLink);
  return Boolean(end || start);
}

export function mentionBoundaryTextTransaction(state: EditorState, from: number, to: number, text: string) {
  if (!isMentionBoundary(state, from, to)) return null;
  const marks = (state.storedMarks ?? state.doc.resolve(from).marks()).filter((mark) => mark.type.name !== "link");
  const transaction = state.tr.replaceWith(from, to, state.schema.text(text, marks));
  return transaction.setSelection(TextSelection.create(transaction.doc, from + text.length)).setStoredMarks(marks);
}

const key = new PluginKey<DecorationSet>("wenyou-mention-caret");
export const editorMentionCaretPlugin = $prose(() => new Plugin<DecorationSet>({
  key,
  state: {
    init: (_, state) => visibleCarets(state),
    apply: (tr, previous, _old, state) => tr.docChanged || tr.selectionSet ? visibleCarets(state) : previous,
  },
  appendTransaction: (_transactions, _previous, state) => {
    const { from, to } = state.selection;
    if (!isMentionBoundary(state, from, to)) return null;
    const marks = state.storedMarks ?? state.selection.$from.marks();
    if (!marks.some((mark) => mark.type.name === "link")) return null;
    // IME 走浏览器原生组合输入，也必须从实体外侧的 marks 开始。
    return state.tr.setStoredMarks(marks.filter((mark) => mark.type.name !== "link")).setMeta("addToHistory", false);
  },
  props: {
    decorations: (state) => key.getState(state),
    handleTextInput: (view, from, to, text) => {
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
