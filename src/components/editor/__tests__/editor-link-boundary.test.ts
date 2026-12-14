import { CrepeBuilder } from "@milkdown/crepe/builder";
import { editorViewCtx } from "@milkdown/core";
import { redo, undo } from "@milkdown/kit/prose/history";
import { TextSelection } from "@milkdown/kit/prose/state";
import { expect, test } from "vitest";
import { editorMentionCaretPlugin } from "../editor-mention-caret";
import { insertLiteralClipboardText } from "../markdown-literal-paste";
import { configureEditorMarkdownSerializer, prepareEditorMarkdown, serializeEditorMarkdown } from "../milkdown-markdown-codec";

const url = "https://example.com/a";
const link = (label: string, href = url) => `[${label}](${href})`;
const left = link("甲乙");
const other = "https://example.com/b";

const mention = link("@同名", "/users/u1");

test.each([
  ["整个提及", 2, 5, 2, "前新后"],
  ["正文和提及", 1, 5, 2, "新后"],
  ["提及和正文", 2, 6, 2, "前新"],
  ["原生已替换", 2, 5, 5, "前新后"],
  ["光标在提及前", 2, 2, 2, "前新" + mention + "后"],
  ["只选中相邻正文", 1, 2, 2, "新" + mention + "后"],
] as const)("组合输入只替换原选区，撤销恢复身份 %s", async (_, from, to, nativeEnd, expected) => {
  const root = document.createElement("div");
  document.body.append(root);
  const crepe = new CrepeBuilder({ root, defaultValue: prepareEditorMarkdown("前" + mention + "后") });
  crepe.editor.config(configureEditorMarkdownSerializer).use(editorMentionCaretPlugin);
  try {
    await crepe.create();
    crepe.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const initial = view.state.doc;
      const read = () => serializeEditorMarkdown(ctx, view.state.doc);
      view.dispatch(view.state.tr.setSelection(TextSelection.create(initial, to, from)));
      // Chromium 可能只替换提及前的可编辑文字，把选中的提及和后续文字原样留在右侧。
      const marks = from === 2 && to >= 5 && nativeEnd === from ? initial.resolve(from).nodeAfter?.marks : [];
      const tr = view.state.tr.replaceWith(from, nativeEnd, view.state.schema.text("新", marks));
      view.dispatch(tr.setSelection(TextSelection.create(tr.doc, from + 1)).setMeta("composition", 1));
      expect(read()).toBe(expected);
      expect(view.state.selection.from).toBe(from + 1);
      expect(undo(view.state, view.dispatch)).toBe(true);
      expect(view.state.doc.eq(initial)).toBe(true);
      expect(redo(view.state, view.dispatch)).toBe(true);
      expect(read()).toBe(expected);
    });
  } finally {
    await crepe.destroy();
    root.remove();
  }
});

test.each([
  [mention, "加"], [mention, ""], [mention, "加加"], ["甲乙丙", "加"], ["甲乙丙", ""],
] as const)("提及后选中 %s 连续组词，处理首字母残留与取消 %s", async (target, data) => {
  const root = document.createElement("div");
  document.body.append(root);
  const prior = link("@前", "/users/u2");
  const source = prior + target + "后";
  const crepe = new CrepeBuilder({ root, defaultValue: prepareEditorMarkdown(source) });
  crepe.editor.config(configureEditorMarkdownSerializer).use(editorMentionCaretPlugin);
  try {
    await crepe.create();
    const view = crepe.editor.action(ctx => ctx.get(editorViewCtx));
    const initial = view.state.doc;
    const from = 3;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(initial, from + 3, from)));
    const range = document.createRange();
    if (target === mention) {
      range.selectNode(view.dom.querySelectorAll("a")[1]!);
    } else {
      // 提及和正文之间可能有光标占位，按实际选区映射到文字。
      const start = view.domAtPos(view.state.selection.from, 1);
      const end = view.domAtPos(view.state.selection.to, -1);
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset);
      expect(range.toString()).toBe(target);
    }
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    view.dom.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    const tr = view.state.tr.replaceWith(from, target === mention ? from : from + 3, view.state.schema.text("j"));
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, from + 1)).setMeta("composition", 1));
    selection.collapse(view.dom.querySelector("p")!, 1);
    view.dom.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    if (data) view.dispatch(view.state.tr.insertText(data, from + 1).setMeta("composition", 1));
    const committed = new CompositionEvent("compositionend", { data, bubbles: true });
    // happy-dom 未将初始化字典里的 data 暴露给监听器。
    if (committed.data !== data) Object.defineProperty(committed, "data", { value: data });
    view.dom.dispatchEvent(committed);
    await Promise.resolve();
    const read = () => crepe.editor.action(ctx => serializeEditorMarkdown(ctx, view.state.doc));
    const expected = data ? prior + data + "后" : source;
    expect(read()).toBe(expected);
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(view.state.doc.eq(initial)).toBe(true);
    expect(redo(view.state, view.dispatch)).toBe(true);
    expect(read()).toBe(expected);
  } finally {
    await crepe.destroy();
    root.remove();
  }
});

test.each([
  ["正选", 4, 3, true, "前面\n加"],
  ["反选", 4, 3, false, "前面\n加"],
  ["换行也在选区内", 3, 3, false, "前面加"],
  ["原生范围正确", 4, 4, true, "前面\n加"],
] as const)("提及前的硬换行按实际组词选区处理 %s", async (_, from, nativeFrom, forward, expected) => {
  const root = document.createElement("div");
  document.body.append(root);
  const source = "前面\n" + mention + "后半段";
  const crepe = new CrepeBuilder({ root, defaultValue: prepareEditorMarkdown(source) });
  crepe.editor.config(configureEditorMarkdownSerializer).use(editorMentionCaretPlugin);
  try {
    await crepe.create();
    const view = crepe.editor.action(ctx => ctx.get(editorViewCtx));
    const initial = view.state.doc;
    const to = initial.content.size - 1;
    expect(initial.resolve(4).nodeBefore?.type.name).toBe("hardbreak");
    view.dom.tabIndex = 0;
    view.focus();
    view.dispatch(view.state.tr.setSelection(TextSelection.create(initial, forward ? from : to, forward ? to : from)));
    const range = document.getSelection()!.getRangeAt(0);
    expect(view.posAtDOM(range.startContainer, range.startOffset)).toBe(from);
    view.dom.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    // Firefox 可能把选区外的前一个换行也算入实际替换范围。
    const input = () => view.state.tr.insertText("加", nativeFrom, to).setMeta("composition", 1);
    if (!view.someProp("handleTextInput", handler => handler(view, nativeFrom, to, "加", input))) view.dispatch(input());
    const committed = new CompositionEvent("compositionend", { data: "加", bubbles: true });
    if (committed.data !== "加") Object.defineProperty(committed, "data", { value: "加" });
    view.dom.dispatchEvent(committed);
    await Promise.resolve();
    const read = () => crepe.editor.action(ctx => serializeEditorMarkdown(ctx, view.state.doc));
    expect(read()).toBe(expected);
    expect(view.state.selection.from).toBe(from + 1);
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(view.state.doc.eq(initial)).toBe(true);
    expect(redo(view.state, view.dispatch)).toBe(true);
    expect(read()).toBe(expected);
  } finally {
    await crepe.destroy();
    root.remove();
  }
});

for (const mode of ["输入", "粘贴"]) {
  test.each([
    ["独立链接开头", left, 1, 1, "新" + left],
    ["独立链接结尾", left, 3, 3, left + "新"],
    ["后接正文", "前" + left + "后", 4, 4, "前" + left + "新后"],
    ["链接内续写", left, 2, 2, link("甲新乙")],
    ["同一链接内替换", link("甲乙丙丁"), 2, 4, link("甲新丁")],
    ["替换整条链接文字", left, 1, 3, link("新")],
    ["替换真实提及", "前" + link("@同名", "/users/u1") + "后", 2, 5, "前新后"],
    ["替换普通用户链接", link("资料", "/users/u1"), 1, 3, link("新", "/users/u1")],
    ["替换链接后半段", left, 2, 3, link("甲新")],
    ["链接到正文", left + "丙丁", 2, 4, link("甲") + "新丁"],
    ["同址链接隔着正文", left + "中" + link("丙丁"), 2, 5, link("甲") + "新" + link("丁")],
    ...[url, other].flatMap((href) => {
      const right = link("丙丁", href);
      return [
        [`相邻链接之间 ${href}`, left + right, 3, 3, left + "新" + right],
        [`跨两条链接 ${href}`, left + right, 2, 4, link("甲") + "新" + link("丁", href)],
      ] as const;
    }),
  ] as const)(mode + "时按选区保留链接范围，支持撤销和重做 %s", async (_, source, from, to, expected) => {
    const root = document.createElement("div");
    document.body.append(root);
    const crepe = new CrepeBuilder({ root, defaultValue: prepareEditorMarkdown(source) });
    crepe.editor.config(configureEditorMarkdownSerializer).use(editorMentionCaretPlugin);
    try {
      await crepe.create();
      crepe.editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const initial = view.state.doc;
        const read = () => serializeEditorMarkdown(ctx, view.state.doc);
        expect(read()).toBe(source);
        view.dispatch(view.state.tr.setSelection(TextSelection.create(initial, to, from)));
        if (mode === "粘贴") {
          expect(insertLiteralClipboardText(view, "新")).toBe(true);
        } else {
          const input = () => view.state.tr.insertText("新");
          if (!view.someProp("handleTextInput", handler => handler(view, from, to, "新", input))) view.dispatch(input());
        }
        expect(read()).toBe(expected);
        expect(view.state.selection.from).toBe(from + 1);
        expect(undo(view.state, view.dispatch)).toBe(true);
        expect(view.state.doc.eq(initial)).toBe(true);
        expect(redo(view.state, view.dispatch)).toBe(true);
        expect(read()).toBe(expected);
      });
    } finally {
      await crepe.destroy();
      root.remove();
    }
  });
}
