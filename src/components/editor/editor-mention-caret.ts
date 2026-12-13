import { Plugin, PluginKey, TextSelection, type EditorState } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import type { Node } from "@milkdown/kit/prose/model";
import { $prose } from "@milkdown/kit/utils";
import { getMentionUserId } from "@/lib/mention";
import { crossesEditorLinks } from "./editor-link-command";

/** 段尾提及为不可编辑的 link mark，提供链接外光标位置；不向文档增加字符。 */
export function mentionCaretDecorations(doc: Node) {
  const decorations: Decoration[] = [];
  doc.descendants((node, position) => {
    if (!node.isTextblock) return true;
    const last = node.lastChild;
    const link = last?.marks.find((mark) => mark.type.name === "link");
    if (last?.isText && link && getMentionUserId(link.attrs.href, last.text)) {
      const end = position + node.nodeSize - 1;
      decorations.push(Decoration.widget(end, () => {
        const element = document.createElement("span");
        element.dataset.editorMentionCaret = "true";
        element.setAttribute("aria-hidden", "true");
        return element;
      }, { side: 1, marks: [], key: "mention-caret:" + end }));
    }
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

const key = new PluginKey<DecorationSet>("wenyou-mention-caret");
export const editorMentionCaretPlugin = $prose(() => new Plugin<DecorationSet>({
  key,
  state: {
    init: (_, state) => mentionCaretDecorations(state.doc),
    apply: (transaction, decorations) => transaction.docChanged ? mentionCaretDecorations(transaction.doc) : decorations,
  },
  appendTransaction: (transactions, previous, state) => {
    if (transactions.some(tr => tr.getMeta("composition") != null)) {
      // Chromium 重读同地址链接时可能连同未选中的两端一起替换，
      // 让光标落到右侧链接末尾。只校正越界的光标，保留浏览器的组词状态。
      const { from, to } = previous.selection;
      const end = to + state.doc.content.size - previous.doc.content.size;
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
  view({ dom }) {
    let restore: (() => void) | undefined;
    const finish = () => {
      restore?.();
      restore = undefined;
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
      finish();
      const selection = dom.ownerDocument.getSelection();
      if (!selection?.rangeCount || selection.isCollapsed) return;
      const range = selection.getRangeAt(0);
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
  },
}));
