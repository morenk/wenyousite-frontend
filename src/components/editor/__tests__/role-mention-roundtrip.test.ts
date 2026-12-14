import { CrepeBuilder } from "@milkdown/crepe/builder";
import { editorViewCtx, editorViewOptionsCtx, parserCtx } from "@milkdown/core";
import type { Ctx } from "@milkdown/kit/ctx";
import { TextSelection } from "@milkdown/kit/prose/state";
import { afterAll, expect, test } from "vitest";
import { createEditorLinkMarkView } from "@/components/shared/internal-reference-editor-dom";
import { markEditorMentionAnchors, parseInlineMentionNodes } from "@/lib/mention";
import { createReaderClipboardPayload } from "@/lib/site-clipboard";
import { editorMentionCaretPlugin } from "../editor-mention-caret";
import { activeMentionQuery, userMentionTransaction } from "../editor-mention-transactions";
import { editorMarkdownPastePlugin } from "../markdown-literal-paste";
import { configureEditorMarkdownSerializer, prepareEditorMarkdown, serializeEditorMarkdown } from "../milkdown-markdown-codec";

afterAll(async () => { await new Promise((resolve) => setTimeout(resolve, 3100)); });
test("实际Milkdown同名角色在粗斜体引用、复制、纯文本投影和站内HTML粘贴中保源", async () => {
  const a = "/users/u1?rpIdentityId=c00000000000000000000000a";
  const b = "/users/u1?rpIdentityId=c00000000000000000000000b";
  const source = "> ***[@同名](" + a + ")*** [@同名](" + b + ") [@账号](/users/u1?identityMode=ACCOUNT)";
  const root = document.createElement("div"); document.body.append(root);
  const crepe = new CrepeBuilder({ root, defaultValue: prepareEditorMarkdown(source) });
  crepe.editor.config(configureEditorMarkdownSerializer).config((ctx) => ctx.update(editorViewOptionsCtx, (options) => ({
    ...options, markViews: { ...options.markViews, link: (mark) => createEditorLinkMarkView(mark) },
  }))).use(editorMarkdownPastePlugin);
  try {
    await crepe.create();
    crepe.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const initial = serializeEditorMarkdown(ctx, view.state.doc, { markdownContractVersion: 6 });
      expect(initial).toContain("***[@同名](" + a + ")***"); expect(initial).toContain(b); expect(initial).toContain("ACCOUNT");
      expect(view.state.doc.firstChild?.type.name).toBe("blockquote");
      const before = view.state.doc.toJSON();
      markEditorMentionAnchors(view.dom, [a, b].map((sourceHref) => ({
        userId: "u1", label: "同名", sourceHref, displayName: "账号", identityId: null,
      })));
      expect(view.state.doc.toJSON()).toEqual(before);
      const slice = view.state.doc.slice(0, view.state.doc.content.size);
      const plain = view.someProp("clipboardTextSerializer")!(slice, view);
      expect(plain).not.toContain("同名"); expect(plain).toContain("@账号");
      const html = view.someProp("clipboardSerializer")!.serializeFragment(slice.content);
      expect(html.querySelector('a[href="' + a + '"]')?.textContent).toBe("@同名");
      expect(html.querySelector('a[href="' + b + '"]')?.textContent).toBe("@同名");

      const reader = document.createElement("div");
      reader.innerHTML = '<p><a href="/users/u1" data-wenyou-mention-source-href="' + b + '" data-wenyou-mention-source-label="@同名"><strong><em>@账号</em></strong></a></p>';
      const copied = createReaderClipboardPayload(reader);
      expect(copied.text).toBe("@账号"); expect(copied.html).toContain("<strong><em>@同名</em></strong>");
      view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
      const event = new Event("paste", { cancelable: true }) as ClipboardEvent;
      Object.defineProperty(event, "clipboardData", { value: { files: [], types: ["text/html", "text/plain"],
        getData: (type: string) => type === "text/html" ? copied.html : type === "text/plain" ? copied.text : "" } });
      expect(view.someProp("handleDOMEvents", (events) => events.paste?.(view, event))).toBe(true);
      const saved = serializeEditorMarkdown(ctx, view.state.doc, { markdownContractVersion: 6 });
      expect(saved.split(b)).toHaveLength(3);
      expect(saved).toContain(a);
      expect(saved).not.toContain("[@账号](" + b);
    });
  } finally { await crepe.destroy(); root.remove(); }
});

test.each(["星*号", "*白鸦*", "反`号`", "&amp;"])("实际插入昵称%s的canonical源不转义目标标签", async (nickname) => {
  const href = "/users/u1?rpIdentityId=c00000000000000000000000a";
  const root = document.createElement("div"); document.body.append(root);
  const canonical = "[@"+ nickname + "](" + href + ")";
  const crepe = new CrepeBuilder({ root, defaultValue: canonical });
  crepe.editor.config(configureEditorMarkdownSerializer);
  try {
    await crepe.create();
    crepe.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      expect(view.state.doc.textContent).toBe("@" + nickname);
      expect(serializeEditorMarkdown(ctx, view.state.doc, { markdownContractVersion: 6 })).toBe(canonical);
      const text = view.state.schema.text("@" + nickname, [view.state.schema.marks.link!.create({ href, title: null })]);
      view.dispatch(view.state.tr.replaceWith(1, view.state.doc.firstChild!.nodeSize - 1, text));
      const saved = serializeEditorMarkdown(ctx, view.state.doc, { markdownContractVersion: 6 });
      expect(saved).toBe("[@" + nickname + "](" + href + ")");
      const before = view.state.doc.toJSON();
      expect(() => serializeEditorMarkdown(ctx, view.state.doc, { markdownContractVersion: 5 })).toThrow("正文已保留");
      expect(view.state.doc.toJSON()).toEqual(before);
    });
  } finally { await crepe.destroy(); root.remove(); }
});


test("实际连续选择A/B/ACCOUNT不重开旧查询或覆盖前一目标", async () => {
  const root = document.createElement("div"); document.body.append(root);
  const crepe = new CrepeBuilder({ root, defaultValue: "" });
  crepe.editor.config(configureEditorMarkdownSerializer);
  const targets = [
    { name: "同名", href: "/users/u1?rpIdentityId=c00000000000000000000000a" },
    { name: "同名", href: "/users/u1?rpIdentityId=c00000000000000000000000b" },
    { name: "账号", href: "/users/u1?identityMode=ACCOUNT" },
  ];
  try {
    await crepe.create();
    crepe.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      for (const target of targets) {
        view.dispatch(view.state.tr.insertText("@"));
        const range = activeMentionQuery(view.state);
        expect(range?.query).toBe("");
        view.dispatch(userMentionTransaction(view.state, range!, target.name, target.href)!);
        expect(activeMentionQuery(view.state)).toBeNull();
        expect(view.state.storedMarks).toEqual([]);
        expect(view.state.selection.$from.nodeBefore?.marks).toEqual([]);
      }
      expect(view.state.doc.textContent).toBe("@同名 @同名 @账号 ");
      const result = serializeEditorMarkdown(ctx, view.state.doc, { markdownContractVersion: 6 });
      for (const target of targets) expect(result).toContain("[@" + target.name + "](" + target.href + ")");
      expect(view.dom.querySelectorAll("a")).toHaveLength(3);
    });
  } finally { await crepe.destroy(); root.remove(); }
});


test("段尾原子提及的光标装饰不进入正文，输入与组合输入不继承角色链接", async () => {
  const href = "/users/u1?rpIdentityId=c00000000000000000000000a";
  const canonical = "[@同名](" + href + ")";
  const root = document.createElement("div"); document.body.append(root);
  const crepe = new CrepeBuilder({ root, defaultValue: canonical });
  crepe.editor.config(configureEditorMarkdownSerializer).use(editorMentionCaretPlugin);
  try {
    await crepe.create();
    crepe.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const before = view.state.doc.toJSON();
      expect(view.dom.querySelector("[data-editor-mention-caret]")).toBeInTheDocument();
      expect(serializeEditorMarkdown(ctx, view.state.doc, { markdownContractVersion: 6 })).toBe(canonical);
      view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
      expect(view.state.doc.toJSON()).toEqual(before);
      expect(view.state.storedMarks).toEqual([]);
      const end = view.state.selection.from;
      // 键盘或点击移到段尾时，ProseMirror 以负方向解析原生光标。
      const point = view.domAtPos(end, -1);
      expect(view.dom.querySelector("a")!.contains(point.node)).toBe(false);
      expect(view.someProp("handleTextInput", (handler) => handler(view, end, end, " 后续", () => view.state.tr))).toBe(true);
      expect(serializeEditorMarkdown(ctx, view.state.doc, { markdownContractVersion: 6 })).toBe(canonical + " 后续");
      expect(view.state.doc.firstChild?.lastChild?.marks).toEqual([]);
      expect(view.dom.querySelector("[data-editor-mention-caret]")).not.toBeInTheDocument();
      // 原生组合输入使用上述预先清理的storedMarks，不改写已有源标签。
      view.dispatch(view.state.tr.insertText("中文"));
      expect(serializeEditorMarkdown(ctx, view.state.doc, { markdownContractVersion: 6 })).toBe(canonical + " 后续中文");
    });
  } finally { await crepe.destroy(); root.remove(); }
});

const account = "/users/u1?identityMode=ACCOUNT";
const role = "/users/u1?rpIdentityId=c00000000000000000000000a";
const legacy = "/users/u1";
const v6 = { markdownContractVersion: 6 };

async function withLinkEditor(source: string, exercise: (ctx: Ctx) => void) {
  const root = document.createElement("div");
  document.body.append(root);
  const crepe = new CrepeBuilder({ root, defaultValue: prepareEditorMarkdown(source, v6) });
  crepe.editor.config(configureEditorMarkdownSerializer).config((ctx) => ctx.update(editorViewOptionsCtx, (options) => ({
    ...options, markViews: { ...options.markViews, link: (mark) => createEditorLinkMarkView(mark) },
  }))).use(editorMarkdownPastePlugin).use(editorMentionCaretPlugin);
  try {
    await crepe.create();
    crepe.editor.action(exercise);
  } finally {
    await crepe.destroy();
    root.remove();
  }
}

for (const href of [role, account, legacy]) {
  test.each(["**", "*", "~~", "`"])("链接 " + href + " 内 %s 包裹的显示文字保存重开时不产生提及", async (marker) => {
    const source = "甲[" + marker + "@同名" + marker + "](" + href + ")乙";
    await withLinkEditor(source, (ctx) => {
      const view = ctx.get(editorViewCtx);
      const check = () => {
        const saved = serializeEditorMarkdown(ctx, view.state.doc, v6);
        expect(parseInlineMentionNodes(saved), saved).toEqual([]);
        expect(saved).toContain(source);
        const reopened = ctx.get(parserCtx)(prepareEditorMarkdown(saved, v6));
        expect(reopened.eq(view.state.doc), saved).toBe(true);
      };
      check();
      view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)).insertText("续"));
      check();
    });
  });

  test.each(["**", "*", "~~"])("源提及 " + href + " 外层 %s 与标签内格式不能互换", async (marker) => {
    const mention = "[@同名](" + href + ")";
    const styled = marker + mention + marker;
    const source = "&#x7532;" + styled + "&#x4E59;";
    await withLinkEditor(source, (ctx) => {
      const doc = ctx.get(editorViewCtx).state.doc;
      const saved = serializeEditorMarkdown(ctx, doc, v6);
      expect(parseInlineMentionNodes(saved)).toEqual(parseInlineMentionNodes(source));
      expect(ctx.get(parserCtx)(prepareEditorMarkdown(saved, v6)).eq(doc), saved).toBe(true);
    });
  });
}

test("标签内格式取消后普通链接仍按字面 @ 保存，重做不变成提及", async () => {
  const link = "[**@同名**](" + role + ")";
  await withLinkEditor(link, (ctx) => {
    const view = ctx.get(editorViewCtx);
    const strong = view.state.schema.marks.strong!;
    const end = view.state.doc.firstChild!.nodeSize - 1;
    view.dispatch(view.state.tr.removeMark(1, end, strong));
    const plain = serializeEditorMarkdown(ctx, view.state.doc, v6);
    expect(plain).toBe("[\\@同名](" + role + ")");
    expect(ctx.get(parserCtx)(prepareEditorMarkdown(plain, v6)).eq(view.state.doc)).toBe(true);
    view.dispatch(view.state.tr.addMark(1, end, strong.create()));
    expect(serializeEditorMarkdown(ctx, view.state.doc, v6)).toBe(link);
  });
});

test.each([role, account, legacy])("首字符是提及时，段首落点在链接外并保留原身份 %s", async (href) => {
  const source = "[@同名](" + href + ")";
  await withLinkEditor(source, (ctx) => {
    const view = ctx.get(editorViewCtx);
    view.dispatch(view.state.tr.setSelection(TextSelection.atStart(view.state.doc)));
    const start = view.state.selection.from;
    expect(view.dom.querySelector("a")!.contains(view.domAtPos(start, 1).node)).toBe(false);
    expect(view.someProp("handleTextInput", handler => handler(view, start, start, "前", () => view.state.tr))).toBe(true);
    expect(serializeEditorMarkdown(ctx, view.state.doc, v6)).toBe("前" + source);
  });
});

test.each([role, account, legacy])("左右方向键按整体移动或选中提及，普通同名链接可逐字编辑 %s", async (href) => {
  await withLinkEditor("前[@同名](" + href + ")[**@同名**](" + href + ")后", (ctx) => {
    const view = ctx.get(editorViewCtx);
    const original = view.state.doc;
    const move = (key: string, init: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent("keydown", { key, ...init });
      view.someProp("handleKeyDown", handler => handler(view, event));
      const { anchor, head } = view.state.selection;
      return [anchor, head];
    };
    view.dispatch(view.state.tr.setSelection(TextSelection.create(original, 2)));
    expect(move("ArrowRight", { isComposing: true })).toEqual([2, 2]);
    expect(move("ArrowRight", { ctrlKey: true })).toEqual([2, 2]);
    expect(move("ArrowRight")).toEqual([5, 5]);
    expect(view.dom.querySelector("a")!.contains(view.domAtPos(5, -1).node)).toBe(false);
    expect(move("ArrowRight")).toEqual([5, 5]);
    expect(move("ArrowLeft", { shiftKey: true })).toEqual([5, 2]);
    expect(move("ArrowRight", { shiftKey: true })).toEqual([5, 5]);
    expect(move("ArrowLeft")).toEqual([2, 2]);
    expect(move("ArrowRight", { shiftKey: true })).toEqual([2, 5]);
    expect(view.state.doc.eq(original)).toBe(true);
  });
});

function typing(data: string, init: InputEventInit = {}) {
  return new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "insertText", data, ...init });
}

test.each([role, account, legacy])("选中段首提及直接输入，后文和原有换行保持不变 %s", async (href) => {
  const tag = "[@同名](" + href + ")";
  await withLinkEditor(tag + tag + "正文\n后文", (ctx) => {
    const view = ctx.get(editorViewCtx);
    view.dom.tabIndex = 0;
    view.focus();
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 8, 1)));
    const event = typing("替换🌙");
    view.dom.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(serializeEditorMarkdown(ctx, view.state.doc, v6)).toBe("替换🌙文\n后文");
    expect(view.state.selection.from).toBe(1 + "替换🌙".length);
    expect(view.state.selection.empty).toBe(true);
  });
});

test("段首提及仅接管可取消的普通字符替换，不接管组合、粘贴或空选区", async () => {
  await withLinkEditor("[@同名](" + role + ")", (ctx) => {
    const view = ctx.get(editorViewCtx);
    view.dom.tabIndex = 0;
    view.focus();
    const doc = view.state.doc;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, 1, 4)));
    for (const event of [
      typing("拼", { isComposing: true }), typing("换行\n"), typing(""), typing("贴", { inputType: "insertFromPaste" }),
      typing("拼", { inputType: "insertCompositionText" }), typing("不能拦截", { cancelable: false }),
    ]) {
      view.dom.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
      expect(view.state.doc.eq(doc)).toBe(true);
    }
    view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, 1)));
    const caret = typing("段首");
    view.dom.dispatchEvent(caret);
    expect(caret.defaultPrevented).toBe(false);
    expect(view.state.doc.eq(doc)).toBe(true);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, 1, 4)));
    const change = typing("甲");
    view.dom.dispatchEvent(change);
    expect(serializeEditorMarkdown(ctx, view.state.doc, v6)).toBe("甲");
  });
});

test("段首普通用户链接仍按可编辑文字处理", async () => {
  await withLinkEditor("[**@同名**](" + role + ")后", (ctx) => {
    const view = ctx.get(editorViewCtx);
    view.dom.tabIndex = 0;
    view.focus();
    const doc = view.state.doc;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, 1, 4)));
    const event = typing("用户");
    view.dom.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(view.state.doc.eq(doc)).toBe(true);
  });
});

test.each([false, true])("替换紧接硬换行的提及要保留选区外的换行，反选 %s", async (reverse) => {
  const tag = "[@同名](" + account + ")";
  await withLinkEditor("前面\n" + tag + "后半段", (ctx) => {
    const view = ctx.get(editorViewCtx);
    view.dom.tabIndex = 0;
    view.focus();
    const doc = view.state.doc;
    expect(doc.resolve(4).nodeBefore?.type.name).toBe("hardbreak");
    const selected = TextSelection.create(doc, reverse ? 7 : 4, reverse ? 4 : 7);
    view.dispatch(view.state.tr.setSelection(selected));
    const event = typing("新");
    view.dom.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(serializeEditorMarkdown(ctx, view.state.doc, v6)).toBe("前面\n新后半段");
  });
});

test.each([
  ["End", false], ["End", true], ["Home", false], ["Home", true],
] as const)("选区事件尚未到达时按 Ctrl+%s，跟随当前光标并处理 Shift=%s", async (key, shiftKey) => {
  const mention = "[@同名](" + role + ")";
  const end = key === "End";
  await withLinkEditor(end ? "前段文字" + mention : mention + "后段文字", (ctx) => {
    const view = ctx.get(editorViewCtx);
    const doc = view.state.doc;
    const edge = end ? doc.content.size - 1 : 1;
    const opposite = end ? 1 : doc.content.size - 1;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, edge)));
    view.dom.tabIndex = 0;
    view.focus();
    expect(view.hasFocus()).toBe(true);
    // 浏览器已跳到有普通文字的另一端，此时编辑器仍保留第一次跳转的落点。
    const dom = view.dom.ownerDocument.getSelection()!;
    const point = view.domAtPos(opposite);
    // 让测试环境也按浏览器下一帧才送达 selectionchange 的顺序执行。
    const hold = (event: Event) => event.stopImmediatePropagation();
    document.addEventListener("selectionchange", hold, true);
    try {
      dom.collapse(point.node, point.offset);
    } finally {
      document.removeEventListener("selectionchange", hold, true);
    }
    expect(view.posAtDOM(dom.anchorNode!, dom.anchorOffset)).toBe(opposite);
    expect(view.state.selection.head).toBe(edge);
    const event = new KeyboardEvent("keydown", { key, ctrlKey: true, shiftKey });
    view.someProp("handleKeyDown", handler => handler(view, event));
    expect(view.state.selection.anchor).toBe(shiftKey ? opposite : edge);
    expect(view.state.selection.head).toBe(edge);
    expect(view.posAtDOM(dom.anchorNode!, dom.anchorOffset)).toBe(shiftKey ? opposite : edge);
    expect(view.posAtDOM(dom.focusNode!, dom.focusOffset)).toBe(edge);
    expect(view.state.doc.eq(doc)).toBe(true);
  });
});

test.each([role, account, legacy])("文首或文末是提及时，Ctrl+Home / End 同步更新光标 %s", async (href) => {
  await withLinkEditor("[@同名](" + href + ")正文[@同名](" + href + ")", (ctx) => {
    const view = ctx.get(editorViewCtx);
    const original = view.state.doc;
    const end = original.content.size - 1;
    const move = (key: string, init: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent("keydown", { key, ctrlKey: true, ...init });
      view.someProp("handleKeyDown", handler => handler(view, event));
      const { anchor, head } = view.state.selection;
      return [anchor, head];
    };
    view.dispatch(view.state.tr.setSelection(TextSelection.create(original, 5)));
    expect(move("End", { isComposing: true })).toEqual([5, 5]);
    expect(move("Home", { altKey: true })).toEqual([5, 5]);
    expect(move("End")).toEqual([end, end]);
    expect(move("Home", { shiftKey: true })).toEqual([end, 1]);
    expect(move("Home")).toEqual([1, 1]);
    expect(move("End", { shiftKey: true })).toEqual([1, end]);
    expect(view.state.doc.eq(original)).toBe(true);
  });
});

test("普通用户链接在段尾仍可编辑，只标记同名同址的真正提及", async () => {
  const canonical = "[@同名](" + role + ")";
  const ordinary = "[**@同名**](" + role + ")";
  await withLinkEditor(canonical + ordinary, (ctx) => {
    const view = ctx.get(editorViewCtx);
    expect(markEditorMentionAnchors(view.dom)).toBe(1);
    const anchors = view.dom.querySelectorAll("a");
    expect(anchors[0]).toHaveAttribute("contenteditable", "false");
    expect(anchors[1]).not.toHaveAttribute("contenteditable");
    expect(view.dom.querySelector("[data-editor-mention-caret]")?.nextSibling).toBe(anchors[0]);
    const saved = serializeEditorMarkdown(ctx, view.state.doc, v6);
    expect(parseInlineMentionNodes(saved)).toEqual(parseInlineMentionNodes(canonical));
    expect(saved).toContain(ordinary);
    view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
    expect(view.dom.querySelector("[data-editor-mention-caret]")).toBeNull();
    view.dispatch(view.state.tr.insertText("续"));
    expect(view.dom.querySelectorAll("a")[1]).toHaveTextContent(/^@同名$/u);
    expect(view.state.doc.textContent.endsWith("同名续")).toBe(true);
  });
});

test.each([role, account])("实际站内剪贴板中同址同名链接 %s 只有真正的提及携带成对源标记", async (href) => {
  const canonical = "[@同名](" + href + ")";
  const ordinary = "[**@同名**](" + href + ")";
  const source = "甲" + ordinary + "与" + canonical + "乙";
  await withLinkEditor(source, (ctx) => {
    const view = ctx.get(editorViewCtx);
    markEditorMentionAnchors(view.dom, [{ userId: "u1", label: "同名", sourceHref: href, displayName: "当前名", identityId: null }]);
    const slice = view.state.doc.slice(0, view.state.doc.content.size);
    const html = view.someProp("clipboardSerializer")!.serializeFragment(slice.content);
    const anchors = html.querySelectorAll("a");
    expect(anchors[0]).not.toHaveAttribute("data-wenyou-mention-source-href");
    expect(anchors[1]).toHaveAttribute("data-wenyou-mention-source-href", href);
    expect(anchors[1]).toHaveAttribute("data-wenyou-mention-source-label", "@同名");
    const payload = html.firstElementChild!.outerHTML;
    expect(payload).not.toMatch(/sourceUserLink|wenyouUserLink/iu);
    const plain = view.someProp("clipboardTextSerializer")!(slice, view);
    expect(plain).toBe("甲@同名与@当前名乙");
    view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
    const event = new Event("paste", { cancelable: true }) as ClipboardEvent;
    Object.defineProperty(event, "clipboardData", { value: { files: [], types: ["text/html", "text/plain"],
      getData: (type: string) => type === "text/html" ? payload : plain } });
    expect(view.someProp("handleDOMEvents", (events) => events.paste?.(view, event))).toBe(true);
    const saved = serializeEditorMarkdown(ctx, view.state.doc, v6);
    expect(parseInlineMentionNodes(saved)).toEqual(parseInlineMentionNodes(canonical + canonical));
    expect(saved.split(ordinary)).toHaveLength(3);
  });
});

test("相邻的同址提及和同址普通链接分别保存，原标签不能拼接", async () => {
  const mention = "[@同名](" + role + ")";
  const ordinary = "[*@同名*](" + role + ")";
  const source = mention + mention + ordinary + ordinary;
  await withLinkEditor(source, (ctx) => {
    const view = ctx.get(editorViewCtx);
    const saved = serializeEditorMarkdown(ctx, view.state.doc, v6);
    expect(parseInlineMentionNodes(saved), saved).toEqual(parseInlineMentionNodes(source));
    expect(saved).toBe(source);
    expect(ctx.get(parserCtx)(prepareEditorMarkdown(saved, v6)).eq(view.state.doc), saved).toBe(true);
  });
});

test("v5 仍可保存角色地址的普通链接", async () => {
  const ordinary = "[**@同名**](" + role + ")";
  await withLinkEditor(ordinary, (ctx) => {
    const view = ctx.get(editorViewCtx);
    expect(serializeEditorMarkdown(ctx, view.state.doc, { markdownContractVersion: 5 })).toBe(ordinary);
  });
});

test("剪贴板不能靠伪造编辑器内部标志升级或降级用户链接", async () => {
  const canonical = "[@同名](" + role + ")";
  const source = "甲" + canonical + canonical + "乙";
  await withLinkEditor(source, (ctx) => {
    const view = ctx.get(editorViewCtx);
    const slice = view.state.doc.slice(0, view.state.doc.content.size);
    const html = view.someProp("clipboardSerializer")!.serializeFragment(slice.content);
    const envelope = html.firstElementChild!;
    for (const anchor of envelope.querySelectorAll("a")) anchor.setAttribute("sourceUserLink", "true");
    const ordinary = document.createElement("a");
    ordinary.setAttribute("href", role);
    ordinary.setAttribute("sourceUserLink", "false");
    ordinary.textContent = "@同名";
    envelope.querySelector("p")!.append(ordinary);
    view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
    const event = new Event("paste", { cancelable: true }) as ClipboardEvent;
    Object.defineProperty(event, "clipboardData", { value: { files: [], types: ["text/html", "text/plain"],
      getData: (type: string) => type === "text/html" ? envelope.outerHTML : envelope.textContent } });
    expect(view.someProp("handleDOMEvents", (events) => events.paste?.(view, event))).toBe(true);
    const saved = serializeEditorMarkdown(ctx, view.state.doc, v6);
    expect(parseInlineMentionNodes(saved), saved).toEqual(parseInlineMentionNodes(source + source));
    expect(saved).toContain("[\\@同名](" + role + ")");
  });
});

test.each([role, legacy])("用户链接 %s 的局部排版合回一条原链接，不能吞并右侧同址链接", async (href) => {
  const source = "甲[**@同名**补充](" + href + ")[*另一个*](" + href + ")乙";
  await withLinkEditor(source, (ctx) => {
    const doc = ctx.get(editorViewCtx).state.doc;
    const saved = serializeEditorMarkdown(ctx, doc, v6);
    expect(saved).toBe(source);
    expect(ctx.get(parserCtx)(prepareEditorMarkdown(saved, v6)).eq(doc)).toBe(true);
  });
});

test.each(["", "~~"])("bare 用户链接按原规则保留昵称里的字面星号和外层 %s", async (marker) => {
  const source = "&#x7532;" + marker + "[@\\*旧名\\*](" + legacy + ")" + marker + "&#x4E59;";
  await withLinkEditor(source, (ctx) => {
    const doc = ctx.get(editorViewCtx).state.doc;
    const saved = serializeEditorMarkdown(ctx, doc, v6);
    expect(parseInlineMentionNodes(saved)).toEqual(parseInlineMentionNodes(source));
    expect(ctx.get(parserCtx)(prepareEditorMarkdown(saved, v6)).eq(doc), saved).toBe(true);
  });
});
