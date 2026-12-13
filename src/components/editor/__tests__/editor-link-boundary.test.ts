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
