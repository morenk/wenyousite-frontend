import { history, redo, undo } from "@milkdown/kit/prose/history";
import { Schema, type Node } from "@milkdown/kit/prose/model";
import { AllSelection, EditorState, TextSelection } from "@milkdown/kit/prose/state";
import { EditorView } from "@milkdown/kit/prose/view";
import { afterEach, expect, test } from "vitest";
import { MAX_DICE_ROLLS_PER_POST } from "@/lib/dice";
import { captureDiceTarget, insertEditorDice, unlockDiceTarget } from "../editor-dice-command";

const schema = new Schema({
  nodes: {
    doc: { content: "paragraph+" },
    paragraph: { content: "inline*", toDOM: () => ["p", 0] },
    text: { group: "inline" },
    dice_inline: {
      group: "inline", inline: true, atom: true, toDOM: () => ["span"],
      attrs: { nodeId: {}, notation: {} },
    },
  },
  marks: { strong: { toDOM: () => ["strong", 0] } },
});

let view: EditorView;
function setup(content: Node[], start: number, end = start) {
  const doc = schema.node("doc", null, content);
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, start, end), plugins: [history()] });
  view = new EditorView(null, { state });
}
const paragraph = (content: Node[]) => schema.node("paragraph", null, content);
const plain = () => view.state.doc.textBetween(0, view.state.doc.content.size, "|", "骰");
afterEach(() => view.destroy());

test("紧邻前后输入也只撤销一次插入，重做保留节点身份", () => {
  setup([paragraph([schema.text("前后")])], 2);
  view.dispatch(view.state.tr.insertText("刚"));
  const target = captureDiceTarget(view)!;
  expect(insertEditorDice(target, "02d006-07")).toEqual({ quantity: "2", sides: "6", modifier: "-7" });
  const id = view.state.selection.$from.nodeBefore!.attrs.nodeId;
  expect(id).toMatch(/^[\da-f-]{36}$/u);
  expect(view.state.selection.$from.nodeBefore!.attrs.notation).toBe("2d6-7");
  expect(insertEditorDice(target, "1d20")).toBeNull();
  view.dispatch(view.state.tr.insertText("续"));
  expect(plain()).toBe("前刚骰续后");
  expect(undo(view.state, view.dispatch)).toBe(true);
  expect(plain()).toBe("前刚骰后");
  expect(undo(view.state, view.dispatch)).toBe(true);
  expect(plain()).toBe("前刚后");
  expect(redo(view.state, view.dispatch)).toBe(true);
  expect(view.state.selection.$from.nodeBefore!.attrs.nodeId).toBe(id);
  expect(plain()).toBe("前刚骰后");
});

test("反向跨段选区保留两侧文字，骰子不继承粗体，撤销恢复选区", () => {
  const bold = [schema.mark("strong")];
  setup([paragraph([schema.text("前甲", bold)]), paragraph([schema.text("乙后", bold)])], 6, 2);
  const before = view.state.selection;
  expect(insertEditorDice(captureDiceTarget(view)!, "1d20")).toBeTruthy();
  expect(plain()).toBe("前骰后");
  expect(view.state.selection.$from.nodeBefore!.marks).toHaveLength(0);
  expect(view.state.selection.$from.nodeAfter!.marks).toEqual(bold);
  expect(undo(view.state, view.dispatch)).toBe(true);
  expect(view.state.selection.eq(before)).toBe(true);
  expect(plain()).toBe("前甲|乙后");
});

test("整篇选择后用真实插入位置恢复光标", () => {
  setup([paragraph([schema.text("甲乙")]), paragraph([schema.text("丙丁")])], 1);
  view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)));
  expect(insertEditorDice(captureDiceTarget(view)!, "1d20")).toBeTruthy();
  view.dispatch(view.state.tr.insertText("续"));
  expect(plain()).toBe("骰续");
});

test("文档在同一光标下被修改，不能以旧表单替换新正文", () => {
  setup([paragraph([schema.text("甲乙")])], 1);
  const target = captureDiceTarget(view)!;
  view.dispatch(view.state.tr.insertText("外", 3));
  expect(view.state.selection.eq(target.selection)).toBe(true);
  expect(unlockDiceTarget(target)).toBeNull();
  expect(insertEditorDice(target, "1d20")).toBeNull();
  expect(plain()).toBe("甲乙外");
});

test("失去编辑权限、输入法组合中和已销毁的编辑器都拒绝插入", () => {
  setup([paragraph([schema.text("安全")])], 1);
  const target = captureDiceTarget(view)!;
  expect(insertEditorDice(target, "101d20")).toBeNull();
  view.setProps({ editable: () => false });
  expect(captureDiceTarget(view)).toBeNull();
  expect(insertEditorDice(target, "1d20")).toBeNull();
  view.setProps({ editable: () => true });
  view.dom.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
  expect(view.composing).toBe(true);
  expect(captureDiceTarget(view)).toBeNull();
  expect(insertEditorDice(target, "1d20")).toBeNull();
  expect(plain()).toBe("安全");
  view.destroy();
  expect(insertEditorDice(target, "1d20")).toBeNull();
});

function setupAtLimit() {
  const dice = Array.from({ length: MAX_DICE_ROLLS_PER_POST }, () =>
    schema.node("dice_inline", { notation: "1d20", nodeId: crypto.randomUUID() }));
  setup([paragraph(dice)], 1);
  return captureDiceTarget(view)!;
}

test("达到 20 个上限不插入，原光标未移动且减至 19 后才可解锁", () => {
  const original = setupAtLimit();
  expect(original.count).toBe(20);
  expect(insertEditorDice(original, "1d20")).toBeNull();
  expect(unlockDiceTarget(original)).toBeNull();
  view.dispatch(view.state.tr.delete(20, 21));
  const target = unlockDiceTarget(original)!;
  expect(target.count).toBe(19);
  expect(insertEditorDice(target, "1d20")).toBeTruthy();
  expect(captureDiceTarget(view)!.count).toBe(20);
});

test("达到数量上限后删除时光标已移动，不自动沿用原位置", () => {
  const original = setupAtLimit();
  const tr = view.state.tr.delete(20, 21);
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, 2)));
  expect(unlockDiceTarget(original)).toBeNull();
  expect(insertEditorDice(original, "1d20")).toBeNull();
});
