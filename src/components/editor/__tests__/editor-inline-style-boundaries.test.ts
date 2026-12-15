import { Schema } from "@milkdown/kit/prose/model";
import { AllSelection, EditorState, NodeSelection, TextSelection, type Transaction } from "@milkdown/kit/prose/state";
import { expect, test } from "vitest";
import { isInlineStyleActive, toggleInlineStyle } from "../editor-inline-code";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" }, paragraph: { content: "inline*", group: "block" },
    text: { group: "inline" }, hardbreak: { inline: true, group: "inline" },
    dice_inline: { inline: true, group: "inline", atom: true }, image: { inline: true, group: "inline", atom: true },
    audio: { group: "block", atom: true },
    code_block: { content: "text*", group: "block", marks: "" },
  },
  marks: { strong: {}, emphasis: {}, strike_through: {}, inlineCode: {}, link: { attrs: { href: {}, sourceUserLink: { default: false } } } },
});

for (const name of ["strong", "emphasis", "strike_through", "inlineCode"]) {
  test(`${name} 跨文字、空白、换行、链接和原子节点只修改允许的文字`, () => {
    const other = schema.marks[name === "strong" ? "emphasis" : "strong"]!.create();
    const link = schema.marks.link!.create({ href: "https://example.com" });
    const doc = schema.node("doc", null, [
      schema.node("paragraph", null, [schema.text(" 甲", [schema.marks[name]!.create(), other]), schema.node("dice_inline"),
        schema.node("hardbreak"), schema.text("乙 ", [link, other]), schema.node("image")]),
      schema.node("audio"), schema.node("code_block", null, schema.text("不可格式化")),
    ]);
    let state = EditorState.create({ doc, selection: new AllSelection(doc) });
    const dispatch = (tr: Transaction) => { state = state.apply(tr); };
    expect(isInlineStyleActive(state, name)).toBe(false);
    expect(toggleInlineStyle(name)(state, dispatch)).toBe(true);
    expect(isInlineStyleActive(state, name)).toBe(true);
    state.doc.descendants((node, _pos, parent) => {
      if (node.isText && parent?.type.name === "paragraph") {
        expect(node.marks).toContainEqual(schema.marks[name]!.create());
        expect(node.marks).toContainEqual(other);
        if (node.text === "乙 ") expect(node.marks).toContainEqual(link);
      } else expect(node.marks).toEqual([]);
    });
    expect(toggleInlineStyle(name)(state, dispatch)).toBe(true);
    expect(isInlineStyleActive(state, name)).toBe(false);
    expect(state.doc.textContent).toBe(" 甲乙 不可格式化");
  });
  test(`${name} 仅原子节点或不可格式化文字不产生事务`, () => {
    const doc = schema.node("doc", null, [schema.node("paragraph", null, schema.node("image")), schema.node("audio"), schema.node("code_block", null, schema.text("代码"))]);
    for (const selection of [NodeSelection.create(doc, 1), NodeSelection.create(doc, 3), TextSelection.create(doc, 5, 7)]) {
      const state = EditorState.create({ doc, selection });
      expect(toggleInlineStyle(name)(state, () => { throw new Error("不应修改非文字节点"); })).toBe(false);
    }
  });
}

for (const name of ["strong", "emphasis", "strike_through", "inlineCode"]) {
  const format = schema.marks[name]!.create();
  const link = (href: string) => schema.mark("link", { href });
  const role = link("/users/u?rpIdentityId=c00000000000000000000000b");
  const portal = link("/threads/cmsewdo0h000x7qv6aa77ll1v");
  const external = link("https://example.com");

  test(`${name} 同址同名时只排版原文中的普通链接`, () => {
    const label = "@同名";
    const plain = schema.mark("link", { href: role.attrs.href, sourceUserLink: true });
    const mention = schema.text(label, [role]);
    const invalid = schema.text(label, [schema.mark("link", { href: role.attrs.href, sourceUserLink: "true" })]);
    const doc = schema.node("doc", null, schema.node("paragraph", null, [
      mention, schema.text(label, [plain]), invalid,
    ]));
    let state = EditorState.create({ doc, selection: new AllSelection(doc) });
    const dispatch = (tr: Transaction) => { state = state.apply(tr); };
    expect(toggleInlineStyle(name)(state, dispatch)).toBe(true);
    expect(state.doc.firstChild!.firstChild!.eq(mention)).toBe(true);
    expect(state.doc.firstChild!.child(1).eq(schema.text(label, [plain, format]))).toBe(true);
    expect(state.doc.firstChild!.lastChild!.eq(invalid)).toBe(true);
    expect(isInlineStyleActive(state, name)).toBe(true);
    expect(toggleInlineStyle(name)(state, dispatch)).toBe(true);
    expect(state.doc.eq(doc)).toBe(true);
  });

  test(`${name} 反选首尾的部分提及和传送门不被拆开，外链即使以 @ 开头也可排版`, () => {
    const mention = schema.text("@同名", [role, format]);
    const reference = schema.text("坐标", [portal]);
    const doc = schema.node("doc", null, schema.node("paragraph", null, [
      mention, schema.text("@外链", [external]), reference,
    ]));
    let state = EditorState.create({ doc, selection: TextSelection.create(doc, 8, 2) });
    const dispatch = (tr: Transaction) => { state = state.apply(tr); };
    expect(isInlineStyleActive(state, name)).toBe(false);
    expect(toggleInlineStyle(name)(state, dispatch)).toBe(true);
    expect(state.doc.firstChild!.firstChild!.eq(mention)).toBe(true);
    expect(state.doc.firstChild!.lastChild!.eq(reference)).toBe(true);
    expect(state.doc.firstChild!.child(1).eq(schema.text("@外链", [external, format]))).toBe(true);
    expect(isInlineStyleActive(state, name)).toBe(true);
    expect(toggleInlineStyle(name)(state, dispatch)).toBe(true);
    expect(state.doc.eq(doc)).toBe(true);
  });

  test(`${name} 仅部分提及、原有样式的提及或传送门时不高亮、不写正文`, () => {
    for (const target of [role, link("/users/u"), link("/users/u?identityMode=ACCOUNT"),
      portal, link("https://wenyou.site/join/AbCdEfGh_123-XYZ")]) {
      const text = target.attrs.href.startsWith("/users") ? "@同名" : "传送门";
      const doc = schema.node("doc", null, schema.node("paragraph", null, schema.text(text, [target, format])));
      for (const selection of [new AllSelection(doc), TextSelection.create(doc, 3, 2)]) {
        const state = EditorState.create({ doc, selection });
        expect(isInlineStyleActive(state, name)).toBe(false);
        expect(toggleInlineStyle(name)(state, () => { throw new Error("不应修改提及或传送门"); })).toBe(false);
      }
    }
  });
}
