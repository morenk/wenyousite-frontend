import { Schema } from "@milkdown/kit/prose/model";
import { EditorState, TextSelection } from "@milkdown/kit/prose/state";
import { expect, test } from "vitest";
import { activeMentionQuery, userMentionTransaction } from "../editor-mention-transactions";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "inline*" },
    codeBlock: { group: "block", content: "text*", code: true, marks: "" },
    atom: { group: "inline", inline: true, atom: true },
    text: { group: "inline" },
  },
  marks: {
    link: { attrs: { href: {}, title: { default: null } } },
    inlineCode: { code: true },
    strong: {},
  },
});

function stateFor(text: string, cursor = text.length, end = cursor, block = "paragraph") {
  const doc = schema.node("doc", null, [schema.node(block, null, schema.text(text))]);
  return EditorState.create({ doc, selection: TextSelection.create(doc, cursor + 1, end + 1) });
}

test.each(["", "开头，", "【", "（", "「", "。", "！", "🎲", "!", "（角色）", " ", "😀".repeat(130)])(
  "可在段首、空格及标点后提及，光标以 UTF-16 记录 %#", (prefix) => {
    const query = "中文 😀" + "🍵".repeat(20);
    const text = prefix + "@" + query;
    expect(activeMentionQuery(stateFor(text + "后文", text.length))).toEqual({
      from: prefix.length + 1, to: text.length + 1, query,
    });
  },
);

test.each(["mail@abc", "前@人", "é@昵称", "𠀀@名", "ᄀ@名", "＠@@后", "_@名", "e\u0301@名",
  "\\@转义", "@a[", "@a]", "@a<", "@a>", "@a\\", "@a\t", "@a\u007f", "@a\n",
  "@a\u2028", "@a\uFFFC", "@名字@另", "@全体玩家 ", "@全体玩家 继续", "@" + "🦊".repeat(25)])(
  "不把词内、转义、非法或已完成的提及继续查找 %#", (text) => {
    expect(activeMentionQuery(stateFor(text))).toBeNull();
  },
);

test("选择范围、代码、链接、提及和跨原子内容不能改写为候选", () => {
  expect(activeMentionQuery(stateFor("前 @张三", 3, 4))).toBeNull();
  expect(activeMentionQuery(stateFor("@张三", 3, 3, "codeBlock"))).toBeNull();
  for (const mark of [schema.mark("inlineCode"), schema.mark("link", { href: "https://example.com" }),
    schema.mark("link", { href: "/users/u1?identityMode=ACCOUNT" })]) {
    const doc = schema.node("doc", null, schema.node("paragraph", null, [
      schema.text("@", [mark]), schema.text("张三"),
    ]));
    expect(activeMentionQuery(EditorState.create({ doc, selection: TextSelection.atEnd(doc) }))).toBeNull();
  }
  const doc = schema.node("doc", null, schema.node("paragraph", null, [
    schema.text("@a"), schema.node("atom"), schema.text("张三"),
  ]));
  expect(activeMentionQuery(EditorState.create({ doc, selection: TextSelection.atEnd(doc) }))).toBeNull();
});

test("已有空格只复用一个，不删作者额外空格，后续输入和 @ 都保持独立", () => {
  const state = stateFor("前 @名  后", 4);
  const range = activeMentionQuery(state)!;
  const tr = userMentionTransaction(state, range, "同名", "/users/u1?identityMode=ACCOUNT")!;
  expect(tr.doc.textContent).toBe("前 @同名  后");
  expect(tr.selection.from).toBe("前 @同名 ".length + 1);
  expect(tr.storedMarks).toEqual([]);
  const next = state.apply(tr);
  expect(activeMentionQuery(next)).toBeNull();
  expect(activeMentionQuery(next.apply(next.tr.insertText("@")))).toMatchObject({ query: "" });
});
