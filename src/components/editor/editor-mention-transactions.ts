import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { TextSelection, type EditorState } from "@milkdown/kit/prose/state";

type MentionRange = { from: number; to: number };

// 查询按 Unicode 码点计数，ProseMirror 坐标则使用 UTF-16 单元。
const mentionSuffix = /@([^[\]\\<>@\p{Cc}\u2028\u2029\uFFFC]{0,24})$/u;
const wordOrEscape = /[\p{L}\p{M}\p{N}_\\@]$/u;

export function activeMentionQuery(state: EditorState) {
  const { $from, from, empty } = state.selection;
  if (!empty || !$from.parent.inlineContent || $from.parent.type.spec.code) return null;
  // 最多 24 个双单元字符、触发符以及前一个完整码点。避免每次键入扫描整篇长段落。
  const start = Math.max(0, $from.parentOffset - 51);
  const before = $from.parent.textBetween(start, $from.parentOffset, "", "\uFFFC");
  const match = mentionSuffix.exec(before);
  if (!match || wordOrEscape.test(before.slice(0, match.index))) return null;
  const query = match[1]!;
  // 群体保留为纯文本；确认后已有分隔空格，继续输入时不重开已完成的候选。
  if (query.startsWith("全体玩家 ")) return null;
  const range = { from: from - match[0].length, to: from, query };
  let blocked = false;
  state.doc.nodesBetween(range.from, range.to, (node) => {
    if (node.isInline && (!node.isText || node.marks.some((mark) =>
      mark.type.name === "link" || mark.type.name === "inlineCode" || mark.type.spec.code))) blocked = true;
  });
  return blocked ? null : range;
}

function replaceMention(state: EditorState, range: MentionRange, mention: ProseNode) {
  const next = state.doc.resolve(range.to).nodeAfter;
  const transaction = state.tr.replaceWith(range.from, range.to, mention);
  const afterMention = range.from + mention.nodeSize;
  // 分隔空格在提及外；复用已有空格，不删除任何额外正文。
  if (!next?.text?.startsWith(" ")) transaction.insert(afterMention, state.schema.text(" "));
  transaction.setSelection(TextSelection.create(transaction.doc, afterMention + 1));
  return transaction.setStoredMarks([]);
}

export function userMentionTransaction(state: EditorState, range: MentionRange, username: string, href: string) {
  const link = state.schema.marks.link;
  if (!link) return null;
  return replaceMention(state, range, state.schema.text("@" + username, [link.create({ href, title: null })]));
}

export function groupMentionTransaction(state: EditorState, range: MentionRange) {
  const marks = state.selection.$from.marks().filter((mark) => mark.type.name !== "wenyouTextColor");
  return replaceMention(state, range, state.schema.text("@全体玩家", marks));
}
