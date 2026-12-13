import { history, redo, undo } from "@milkdown/kit/prose/history";
import { Schema, type Node } from "@milkdown/kit/prose/model";
import { EditorState, TextSelection } from "@milkdown/kit/prose/state";
import { EditorView } from "@milkdown/kit/prose/view";
import { afterEach, expect, test } from "vitest";
import { applyEditorLink, captureEditorLink, resolveEditorLinkInput } from "../editor-link-command";

const schema = new Schema({
  nodes: {
    doc: { content: "paragraph+" },
    paragraph: { content: "inline*", toDOM: () => ["p", 0] },
    text: { group: "inline" },
    atom: { group: "inline", inline: true, atom: true, toDOM: () => ["img"] },
  },
  marks: {
    strong: { toDOM: () => ["strong", 0] },
    inlineCode: { toDOM: () => ["code", 0] },
    link: { attrs: { href: {} }, toDOM: mark => ["a", { href: mark.attrs.href }, 0] },
  },
});
const a = "https://example.com/a";
const b = "https://example.com/b";
const link = (href: string) => schema.mark("link", { href });
const strong = schema.mark("strong");
let view: EditorView;
function setup(content: Node[], from: number, to = from) {
  const doc = schema.node("doc", null, [schema.node("paragraph", null, content), schema.node("paragraph")]);
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, from, to), plugins: [history()] });
  view = new EditorView(null, { state });
}
afterEach(() => view?.destroy());

test.each(["javascript:alert", "ftp://example.com", "//example.com", "/users/id", "https:/a",
  "https://", "mailto:", "https://x/(a)", "https://x/<a>", "https://x/\\a", "https://a https://b",
  "甲 https://a mailto:b", "甲 mailto:a@example.com"])("拒绝不安全或不明确的地址 %s", raw => {
  expect(resolveEditorLinkInput(raw).error).toBeTruthy();
});

test("两条相邻链接之间的光标插入新链接，内部光标和精确选区只编辑一条", () => {
  setup([schema.text("甲乙", [link(a)]), schema.text("丙丁", [link(b)])], 3);
  expect(captureEditorLink(view)).toMatchObject({ from: 3, to: 3, label: "" });
  const select = (from: number, to = from) => {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
    return captureEditorLink(view);
  };
  expect(select(2)).toMatchObject({ from: 1, to: 3, label: "甲乙" });
  expect(select(3, 5)).toMatchObject({ from: 3, to: 5, label: "丙丁" });
  expect(select(2, 3)).toBeNull();
  expect(select(1, 5)).toBeNull();
});

test("跨段、代码、提及、传送门及原子混合选区不能替换", () => {
  setup([schema.text("甲乙", [schema.mark("inlineCode")]), schema.text("@用户", [link("/users/u")]),
    schema.text("传送门", [link("/join/AbCdEfGh_123-XYZ")]), schema.text("末尾"), schema.node("atom")], 2);
  expect(captureEditorLink(view)).toBeNull();
  for (const [from, to] of [[1, 3], [4, 4], [7, 7], [9, 12], [9, 14]]) {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
    expect(captureEditorLink(view)).toBeNull();
  }
});

test.each(["", "甲乙"])("不改名或清空显示文字时保留格式，移除只清除链接 %s", label => {
  setup([schema.text("甲", [strong]), schema.text("乙")], 1, 3);
  const original = view.state.doc;
  expect(applyEditorLink(captureEditorLink(view)!, { address: a, label })).toBe(true);
  expect(view.state.doc.rangeHasMark(1, 2, strong)).toBe(true);
  expect(view.state.doc.rangeHasMark(2, 3, strong)).toBe(false);
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
  const edit = captureEditorLink(view)!;
  expect(edit.label).toBe("甲乙");
  expect(applyEditorLink(edit, null)).toBe(true);
  expect(view.state.doc.eq(original)).toBe(true);
});

test("插入后回到链接末尾，后续输入不带链接且可独立撤销重做", () => {
  setup([schema.text("前旧名后")], 2, 4);
  const original = view.state.doc;
  expect(applyEditorLink(captureEditorLink(view)!, { address: a, label: "新名字" })).toBe(true);
  const linked = view.state.doc;
  expect(view.state.selection.from).toBe(5);
  view.dispatch(view.state.tr.insertText("。"));
  expect(view.state.doc.textContent).toBe("前新名字。后");
  expect(view.state.doc.rangeHasMark(5, 6, link(a))).toBe(false);
  undo(view.state, view.dispatch);
  expect(view.state.doc.eq(linked)).toBe(true);
  undo(view.state, view.dispatch);
  expect(view.state.doc.eq(original)).toBe(true);
  redo(view.state, view.dispatch);
  expect(view.state.doc.eq(linked)).toBe(true);
});

test("弹层打开后若正文或选区变化则拒绝事务", () => {
  setup([schema.text("前旧名后")], 2, 4);
  const original = captureEditorLink(view)!;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
  expect(applyEditorLink(original, { address: a, label: "" })).toBe(false);
  const second = captureEditorLink(view)!;
  view.dispatch(view.state.tr.insertText("新", 3));
  expect(applyEditorLink(second, { address: b, label: "" })).toBe(false);
  expect(view.state.doc.textContent).toBe("前旧新名后");
});

test("站内链接名称等于规范化坐标时用传送门，富文本只生成一个节点", () => {
  const href = "/join/AbCdEfGh_123-XYZ";
  const address = "https://www.wenyou.site" + href;
  const label = "https://wenyou.site" + href;
  setup([schema.text(label.slice(0, 5), [strong]), schema.text(label.slice(5))], 1, 1 + label.length);
  expect(applyEditorLink(captureEditorLink(view)!, { address, label })).toBe(true);
  expect(view.state.doc.firstChild!.childCount).toBe(1);
  expect(view.state.doc.firstChild!.firstChild!.eq(schema.text("传送门", [link(href)]))).toBe(true);
});
