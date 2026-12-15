import { closeHistory } from "@milkdown/kit/prose/history";
import type { Mark, Node } from "@milkdown/kit/prose/model";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { getMentionUserId } from "@/lib/mention";
import { INTERNAL_REFERENCE_DEFAULT_LABEL, type InternalReference, parseInternalReference } from "@/lib/internal-reference";

/** 只有所选文字全部位于同一个链接内，才能把原地址带给替换文字。 */
export function crossesEditorLinks(doc: Node, from: number, to: number) {
  if (from >= to) return false;
  const start = doc.resolve(from);
  const first = start.nodeAfter?.marks.find(mark => mark.type.name === "link");
  if (!first) return false;
  // 真实提及只能整体替换，不能让新文字沿用其用户或角色地址。
  if (!first.attrs.sourceUserLink && getMentionUserId(first.attrs.href, start.nodeAfter?.text)) return true;
  const end = doc.resolve(to);
  if (!start.sameParent(end)) return false;
  const last = end.nodeBefore?.marks.find(mark => mark.type.name === "link");
  if (!last || !first.eq(last)) return true;
  if (start.index() === end.index()) return false;

  // 同址但中间隔着正文的链接不一定有单独的边界标记。
  let interrupted = false;
  start.parent.nodesBetween(start.parentOffset, end.parentOffset, node => {
    if (!first.isInSet(node.marks)) interrupted = true;
    return false;
  });
  return interrupted;
}

type EditorLinkInput =
  | { error: string; url?: never; extracted?: never; reference?: never }
  | { url: string; extracted: boolean; reference: InternalReference | null; error?: never };

export function resolveEditorLinkInput(input: string): EditorLinkInput {
  const value = input.trim();
  let url = value;
  const extracted = /\s/u.test(value);
  if (extracted) {
    const matches = [...value.matchAll(/(?:^|\s)((?:https?:\/\/|mailto:)[^\s]+)/giu)];
    const candidate = matches[0]?.[1];
    if (matches.length !== 1 || !candidate || !/^https?:/iu.test(candidate)) {
      return { error: "请只填写一个完整的链接地址" } as const;
    }
    url = candidate;
  }
  if (!/^(?:https?:|mailto:)/iu.test(url)) {
    return { error: "仅支持 HTTP(S) 或 mailto 链接" } as const;
  }
  const invalid = { error: "链接地址有误，请检查后重试" } as const;
  if (/[\s()<>\\\p{Cc}]/u.test(url)) return invalid;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "mailto:" ? !parsed.pathname : !/^https?:\/\/[^/]/iu.test(url) || !parsed.host) {
      return invalid;
    }
  } catch {
    return invalid;
  }
  const reference = parseInternalReference(url);
  return { url, extracted, reference } as const;
}

export interface EditorLinkTarget {
  view: EditorView;
  doc: Node;
  selection: TextSelection;
  from: number;
  to: number;
  label: string;
  link?: Mark;
}

/** 光标仅在同一链接内部时扩展。左右边界留给插入，不能吞掉相邻链接。 */
export function captureEditorLink(view: EditorView): EditorLinkTarget | null {
  // 连续 Shift+方向键、鼠标落点后紧接快捷键时，原生 selectionchange 可能尚未送达。
  const dom = view.dom.ownerDocument.getSelection();
  if (view.hasFocus() && view.state.selection instanceof TextSelection && dom?.anchorNode && dom.focusNode &&
    view.dom.contains(dom.anchorNode) && view.dom.contains(dom.focusNode)) {
    const anchor = view.posAtDOM(dom.anchorNode, dom.anchorOffset);
    const head = view.posAtDOM(dom.focusNode, dom.focusOffset);
    const { doc, selection } = view.state;
    if (anchor !== selection.anchor || head !== selection.head) {
      if (!doc.resolve(anchor).parent.inlineContent || !doc.resolve(head).parent.inlineContent) return null;
      view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, anchor, head)));
    }
  }
  const { doc, selection, schema } = view.state;
  const type = schema.marks.link;
  const { $from, $to, empty } = selection;
  if (!(selection instanceof TextSelection) || !$from.sameParent($to) ||
    !type || !$from.parent.type.allowsMarkType(type) || $from.parent.type.spec.code) return null;
  const block = $from.parent;
  const before = block.childBefore($from.parentOffset);
  const after = block.childAfter($from.parentOffset);
  const mark = after.node && type.isInSet(after.node.marks);
  const inside = before.node && mark && mark.isInSet(before.node.marks);
  let { from, to } = selection;
  let link: Mark | undefined;
  if (mark && (!empty || inside)) {
    const href = String(mark.attrs.href ?? "");
    if (!/^(?:https?:\/\/|mailto:)/iu.test(href) || parseInternalReference(href)) return null;
    let start = after.offset;
    let end = start + block.child(after.index).nodeSize;
    for (let i = after.index - 1; i >= 0 && mark.isInSet(block.child(i).marks); i--) {
      start -= block.child(i).nodeSize;
    }
    for (let i = after.index + 1; i < block.childCount && mark.isInSet(block.child(i).marks); i++) {
      end += block.child(i).nodeSize;
    }
    if (!empty && (start !== $from.parentOffset || end !== $to.parentOffset)) return null;
    from = $from.start() + start;
    to = $from.start() + end;
    link = mark;
  }
  const code = schema.marks.inlineCode;
  if (empty && code && before.node && after.node &&
      code.isInSet(before.node.marks) && code.isInSet(after.node.marks)) return null;
  let unsupported = false;
  doc.nodesBetween(from, to, node => {
    if (node.isInline && (!node.isText || code?.isInSet(node.marks) ||
      (!link && type.isInSet(node.marks)))) unsupported = true;
  });
  if (unsupported) return null;
  return { view, doc, selection, from, to, link, label: doc.textBetween(from, to) };
}

type LinkValue = { address: string; label: string };

/** 一次提交写入完整链接，前后的键入分别入栈。null 只移除链接，保留正文。 */
export function applyEditorLink(target: EditorLinkTarget, value: LinkValue | null): boolean {
  const { view, doc, selection, link, label } = target;
  let { from, to } = target;
  if (view.isDestroyed || !view.editable || view.composing || view.state.doc !== doc ||
    !view.state.selection.eq(selection)) return false;
  const { schema, tr } = view.state;
  const type = schema.marks.link;
  if (!type) return false;
  let end = to;
  if (value) {
    const result = resolveEditorLinkInput(value.address);
    if (!result.url) return false;
    const { reference, url } = result;
    const text = value.label.trim();
    const keepText = from !== to && (!text || text === label.trim());
    // 未改名时，原选区两侧的间隔留在链接外，与 Markdown 重开后的范围一致。
    if (keepText) {
      if (!label.trim()) return false;
      from += label.length - label.trimStart().length;
      to -= label.length - label.trimEnd().length;
      end = to;
    }
    let next = type.create({ ...link?.attrs, href: reference?.href ?? url });
    // 复用序列化器的来源边界，防止相邻同址链接合并。该标记不写入 Markdown。
    const neighbors = [doc.resolve(from).nodeBefore, doc.resolve(to).nodeAfter];
    const adjacent = neighbors.flatMap(node => node?.marks.filter(mark => mark.type === type) ?? []);
    if (next.isInSet(adjacent)) {
      const boundary = Math.min(0, ...adjacent.map(mark => mark.attrs.sourceLinkBoundary ?? 0)) - 1;
      next = type.create({ ...next.attrs, sourceLinkBoundary: boundary });
    }
    if (!reference && keepText) {
      tr.addMark(from, to, next);
    } else {
      // 传送门作为一个整体保存；不能由原选区的粗体、颜色等分割为多个坐标。
      const name = keepText ? label.trim() : text;
      const display = reference && (!name.trim() || parseInternalReference(name)?.href === reference.href)
        ? INTERNAL_REFERENCE_DEFAULT_LABEL : name || url;
      tr.replaceWith(from, to, schema.text(display, [next]));
      end = from + display.length;
    }
  } else {
    if (!link) return false;
    tr.removeMark(from, to, link);
  }
  tr.setSelection(TextSelection.create(tr.doc, end)).removeStoredMark(type);
  view.dispatch(closeHistory(tr).scrollIntoView());
  view.dispatch(closeHistory(view.state.tr));
  return true;
}
