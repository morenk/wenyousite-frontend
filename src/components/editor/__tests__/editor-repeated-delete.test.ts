import { CrepeBuilder } from "@milkdown/crepe/builder";
import { editorViewCtx, parserCtx, serializerCtx } from "@milkdown/core";
import { redo, undo } from "@milkdown/kit/prose/history";
import { TextSelection } from "@milkdown/kit/prose/state";
import { afterAll, afterEach, expect, test, vi } from "vitest";
import { configureEditorMarkdownSerializer, createEditorMarkdownBridge } from "../milkdown-markdown-codec";

async function createEditor() {
  const root = document.createElement("div");
  document.body.append(root);
  const onChange = vi.fn();
  const onError = vi.fn();
  const onSyncErrorChange = vi.fn();
  const onReady = vi.fn();
  const onDocumentChange = vi.fn();
  const onCompositionChange = vi.fn();
  const crepe = new CrepeBuilder({ root, defaultValue: "**正文**".repeat(100) });
  crepe.editor.config(configureEditorMarkdownSerializer).use(createEditorMarkdownBridge({
    onChange, onError, onSyncErrorChange, onReady, onDocumentChange, onCompositionChange,
  }));
  await crepe.create();
  const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
  const serializer = vi.fn(crepe.editor.action((ctx) => ctx.get(serializerCtx)));
  crepe.editor.action((ctx) => ctx.set(serializerCtx, serializer));
  const flush = onReady.mock.calls.at(-1)![0] as () => string | null;
  const keydown = (key: string, repeat = true) => {
    view.dom.dispatchEvent(new KeyboardEvent("keydown", { key, repeat, bubbles: true }));
  };
  const removeLast = () => {
    const end = view.state.doc.content.size - 1;
    view.dispatch(view.state.tr.delete(end - 1, end));
  };
  return {
    crepe, view, onChange, onError, onSyncErrorChange, onReady, onDocumentChange, onCompositionChange, serializer, flush, keydown, removeLast,
    destroy: async () => { await crepe.destroy(); root.remove(); },
  };
}

afterEach(() => vi.useRealTimers());
afterAll(async () => { await new Promise((resolve) => setTimeout(resolve, 3_100)); });

for (const key of ["Backspace", "Delete"]) {
  test(`${key} 撤销后立即扩选，使用浏览器的新范围`, async () => {
    const editor = await createEditor();
    const selection = document.getSelection()!;
    try {
      const { view } = editor;
      const initial = view.state.doc;
      const end = initial.content.size - 1;
      view.dispatch(view.state.tr.setSelection(TextSelection.create(initial, end, end - 1)));
      view.dispatch(view.state.tr.deleteSelection());
      expect(undo(view.state, view.dispatch)).toBe(true);
      expect(view.state.doc.eq(initial)).toBe(true);
      const range = document.createRange();
      range.selectNodeContents(view.dom);
      selection.removeAllRanges();
      selection.addRange(range);
      expect(view.state.selection.from).toBe(end - 1);
      const event = new KeyboardEvent("keydown", { key });
      view.someProp("handleDOMEvents", handlers => handlers.keydown?.(view, event));
      expect(view.state.selection.from).toBe(1);
      expect(view.state.selection.to).toBe(end);
      expect(event.defaultPrevented).toBe(false);
    } finally {
      selection.removeAllRanges();
      await editor.destroy();
    }
  });

  test(`${key} 紧跟浏览器选区变化时按新范围删除`, async () => {
    const editor = await createEditor();
    const selection = document.getSelection()!;
    try {
      const { view } = editor;
      const end = view.state.doc.content.size - 1;
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
      const { node, offset } = view.domAtPos(end, -1);
      const range = document.createRange();
      range.setStart(node, offset - 1);
      range.setEnd(node, offset);
      selection.removeAllRanges();
      selection.addRange(range);
      expect(selection.toString()).toBe("文");
      expect(view.state.selection.empty).toBe(true);
      // 同一帧内还没收到 selectionchange，先调用编辑器的按键前置处理。
      const event = new KeyboardEvent("keydown", { key });
      view.someProp("handleDOMEvents", handlers => handlers.keydown?.(view, event));
      expect(view.state.selection.from).toBe(end - 1);
      expect(view.state.selection.to).toBe(end);
      expect(event.defaultPrevented).toBe(false);
    } finally {
      selection.removeAllRanges();
      await editor.destroy();
    }
  });

  test(`${key} 删除刚选中的新文字时，撤销只恢复选区，重做不改其余正文`, async () => {
    const editor = await createEditor();
    try {
      const { view } = editor;
      const before = view.state.doc;
      const end = before.content.size - 1;
      view.dispatch(view.state.tr.insertText("续", end));
      const typed = view.state.doc;
      view.dispatch(view.state.tr.setSelection(TextSelection.create(typed, end + 1, end)));
      editor.keydown(key, false);
      if (!view.state.selection.empty) view.dispatch(view.state.tr.deleteSelection());
      expect(view.state.doc.eq(before)).toBe(true);
      expect(undo(view.state, view.dispatch)).toBe(true);
      expect(view.state.doc.eq(typed)).toBe(true);
      expect(redo(view.state, view.dispatch)).toBe(true);
      expect(view.state.doc.eq(before)).toBe(true);
    } finally { await editor.destroy(); }
  });

  test(`${key} 长按时立即删除文字，松键只编码最后状态一次`, async () => {
    const editor = await createEditor();
    try {
      vi.useFakeTimers();
      const original = editor.view.state.doc.textContent;
      editor.keydown(key, false);
      editor.removeLast();
      expect(editor.onChange).not.toHaveBeenCalled();
      editor.flush();
      editor.serializer.mockClear();
      editor.onChange.mockClear();
      for (let i = 0; i < 20; i++) {
        editor.keydown(key);
        editor.removeLast();
        await vi.advanceTimersByTimeAsync(30);
      }
      expect(editor.view.state.doc.textContent).toBe(original.slice(0, -21));
      expect(editor.serializer).not.toHaveBeenCalled();
      expect(editor.onChange).not.toHaveBeenCalled();
      editor.view.dom.dispatchEvent(new KeyboardEvent("keyup", { key, bubbles: true }));
      expect(editor.serializer).toHaveBeenCalledTimes(1);
      expect(editor.onChange).toHaveBeenCalledTimes(1);
      expect(editor.flush()).toBe(editor.onChange.mock.calls[0]![0]);
      const count = editor.serializer.mock.calls.length;
      await vi.advanceTimersByTimeAsync(150);
      expect(editor.serializer).toHaveBeenCalledTimes(count);
      expect(undo(editor.view.state, editor.view.dispatch)).toBe(true);
      expect(editor.view.state.doc.textContent).toBe(original);
    } finally { await editor.destroy(); }
  });
}

test.each(["timeout", "blur", "other-key", "save"])(
  "重复删除后 %s 同步最新正文，不遗留旧定时器",
  async (trigger) => {
    const editor = await createEditor();
    try {
      vi.useFakeTimers();
      editor.keydown("Backspace");
      editor.removeLast();
      expect(editor.onChange).not.toHaveBeenCalled();
      if (trigger === "timeout") await vi.advanceTimersByTimeAsync(120);
      if (trigger === "blur") editor.view.dom.dispatchEvent(new FocusEvent("blur"));
      if (trigger === "other-key") editor.keydown("ArrowLeft", false);
      if (trigger === "save") expect(editor.flush()).toBeTruthy();
      expect(editor.serializer).toHaveBeenCalledTimes(1);
      expect(editor.onChange).toHaveBeenCalledTimes(1);
      const markdown = editor.onChange.mock.calls[0]![0] as string;
      const reopened = editor.crepe.editor.action((ctx) => ctx.get(parserCtx)(markdown));
      expect(reopened.textContent).toBe(editor.view.state.doc.textContent);
      await vi.advanceTimersByTimeAsync(150);
      expect(editor.serializer).toHaveBeenCalledTimes(1);
    } finally { await editor.destroy(); }
  },
);

test("延后编码失败时保存返回 null，撤销恢复后清除错误", async () => {
  const editor = await createEditor();
  try {
    vi.useFakeTimers();
    editor.keydown("Backspace");
    const invalid = editor.crepe.editor.action((ctx) => ctx.get(parserCtx)("# 协议外标题"));
    editor.view.dispatch(editor.view.state.tr.replaceWith(0, editor.view.state.doc.content.size, invalid.content));
    expect(editor.onError).not.toHaveBeenCalled();
    expect(editor.flush()).toBeNull();
    expect(editor.onSyncErrorChange).toHaveBeenLastCalledWith(true);
    expect(editor.onChange).not.toHaveBeenCalled();
    editor.keydown("z", false);
    expect(undo(editor.view.state, editor.view.dispatch)).toBe(true);
    expect(editor.flush()).not.toBeNull();
    expect(editor.onSyncErrorChange).toHaveBeenLastCalledWith(false);
  } finally { await editor.destroy(); }
});

test("卸载取消重复删除的待同步任务，不通知旧表单", async () => {
  const editor = await createEditor();
  vi.useFakeTimers();
  editor.keydown("Backspace");
  editor.removeLast();
  await editor.destroy();
  await vi.advanceTimersByTimeAsync(150);
  expect(editor.serializer).not.toHaveBeenCalled();
  expect(editor.onChange).not.toHaveBeenCalled();
  expect(editor.onReady).toHaveBeenLastCalledWith(null);
});


test("真实普通按键合并到120ms静默，持续输入每500ms至多编码一次", async () => {
  const editor = await createEditor();
  try {
    vi.useFakeTimers();
    for (let index = 0; index < 10; index++) {
      editor.keydown("a", false);
      editor.view.dispatch(editor.view.state.tr.insertText("a", 1));
      await vi.advanceTimersByTimeAsync(40);
    }
    expect(editor.serializer).not.toHaveBeenCalled();
    expect(editor.onDocumentChange).toHaveBeenCalledTimes(10);
    for (let index = 0; index < 3; index++) {
      editor.keydown("a", false);
      editor.view.dispatch(editor.view.state.tr.insertText("a", 1));
      await vi.advanceTimersByTimeAsync(40);
    }
    expect(editor.serializer).toHaveBeenCalledTimes(1);
    editor.keydown("b", false);
    editor.view.dispatch(editor.view.state.tr.insertText("b", 1));
    await vi.advanceTimersByTimeAsync(119);
    expect(editor.serializer).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(editor.serializer).toHaveBeenCalledTimes(2);
    editor.flush(); editor.flush();
    expect(editor.serializer).toHaveBeenCalledTimes(2);
  } finally { await editor.destroy(); }
});

test("中文组词暂停编码，结束后同步最终文字且组合不是编码错误", async () => {
  const editor = await createEditor();
  try {
    vi.useFakeTimers();
    editor.view.dom.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    editor.view.dispatch(editor.view.state.tr.insertText("拼", 1));
    await vi.advanceTimersByTimeAsync(1000);
    expect(editor.flush()).toBeNull();
    expect(editor.onError).not.toHaveBeenCalled();
    expect(editor.serializer).not.toHaveBeenCalled();
    editor.view.dom.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    editor.view.dispatch(editor.view.state.tr.insertText("音", 2));
    await vi.advanceTimersByTimeAsync(120);
    expect(editor.flush()).toContain("拼音");
    expect(editor.onCompositionChange.mock.calls.map(([value]) => value)).toEqual([true, false]);
    expect(editor.onChange).toHaveBeenCalledTimes(1);
  } finally { await editor.destroy(); }
});

test("120ms内撤销回原文也确认新文档已同步，重复flush不重复通知", async () => {
  const editor = await createEditor();
  try {
    vi.useFakeTimers();
    editor.view.dispatch(editor.view.state.tr.insertText("续", 1));
    expect(undo(editor.view.state, editor.view.dispatch)).toBe(true);
    await vi.advanceTimersByTimeAsync(120);
    expect(editor.onChange).toHaveBeenCalledTimes(1);
    editor.flush();
    expect(editor.onChange).toHaveBeenCalledTimes(1);
  } finally { await editor.destroy(); }
});
