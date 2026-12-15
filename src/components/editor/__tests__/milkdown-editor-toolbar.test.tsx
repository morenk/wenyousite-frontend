import { EDITOR_TOOLBAR_STORAGE_KEY, saveEditorToolbarPreference } from "@/lib/editor-toolbar-preference";
import { createRef } from "react";
import type { EditorSubmissionHandle } from "@/components/editor/use-editor-submission";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { toast } from "sonner";
import { afterAll, afterEach, describe, expect, test, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { MilkdownEditor } from "@/components/editor/milkdown-editor-core";
import { server } from "@/test/msw/server";

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: null }),
}));

vi.mock("@/api/hooks/use-save-draft", () => ({
  useSaveDraft: () => ({ mutateAsync: vi.fn() }),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

interface ClipboardGoldenCase {
  id: string;
  kind: string;
  plainText?: string;
  html?: string;
  expectedText?: string;
  expectedHref?: string;
  expectedLabel?: string;
}

const clipboardGoldenCases = (JSON.parse(
  readFileSync(
    resolve(process.cwd(), "contracts/editor-clipboard-v2-fixtures.json"),
    "utf8",
  ),
) as { goldenCases: ClipboardGoldenCase[] }).goldenCases;

function clipboardGoldenCase(id: string) {
  const fixture = clipboardGoldenCases.find((item) => item.id === id);
  if (!fixture) throw new Error(`缺少剪贴板黄金用例：${id}`);
  return fixture;
}

function renderEditor(defaultValue = "", ariaLabel?: string, onChange?: (value: string) => void) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MilkdownEditor
        defaultValue={defaultValue}
        onChange={onChange}
        onUploadImage={vi.fn()}
        ariaLabel={ariaLabel}
      />
    </QueryClientProvider>,
  );
}

function enableMarkdownV4() {
  server.use(http.get("*/api/v1/meta", () => HttpResponse.json({
    data: { markdownContractVersion: 4 },
  })));
}

function clipboardData(values: { text?: string; html?: string }) {
  return {
    getData: (type: string) => {
      if (type === "text/plain") return values.text ?? "";
      if (type === "text/html") return values.html ?? "";
      return "";
    },
  };
}

async function getEditor(container: HTMLElement) {
  return waitFor(() => {
    const element = container.querySelector<HTMLElement>(".ProseMirror");
    expect(element).toBeInTheDocument();
    return element!;
  });
}

async function makeToolbarCompact(toolbar: HTMLElement) {
  Object.defineProperty(toolbar, "clientWidth", { configurable: true, value: 320 });
  Object.defineProperty(toolbar, "scrollWidth", {
    configurable: true,
    get: () => toolbar.dataset.editorDensity === "expanded"
      ? 800
      : toolbar.dataset.editorDensity === "with-more"
        ? 380
        : toolbar.dataset.editorDensity === "without-draft"
          ? 340
          : 300,
  });
  fireEvent.resize(window);
  await waitFor(() => expect(toolbar).toHaveAttribute("data-editor-density", "compact"));
}

async function makeToolbarStandard(toolbar: HTMLElement) {
  Object.defineProperty(toolbar, "clientWidth", { configurable: true, value: 400 });
  Object.defineProperty(toolbar, "scrollWidth", {
    configurable: true,
    get: () => toolbar.dataset.editorDensity === "expanded" ? 800 : 380,
  });
  fireEvent.resize(window);
  await waitFor(() => expect(toolbar).toHaveAttribute("data-editor-density", "with-more"));
}

afterEach(() => {
  cleanup();
  localStorage.removeItem(EDITOR_TOOLBAR_STORAGE_KEY);
  vi.restoreAllMocks();
});

afterAll(async () => {
  // Milkdown 7 的 ctx Timer 在 resolve 后仍保留 3 秒原生 timeout；让它在
  // happy-dom 移除全局事件 API 前完成，避免第三方清理回调越过测试环境生命周期。
  await new Promise((resolve) => setTimeout(resolve, 3_100));
});

describe("MilkdownEditor 能力分层", () => {
  test("重开时逐个恢复连续空段，编辑后仍按相同数量序列化", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container } = renderEditor(
      "第一段\n\n<br />\n<br />\n<br />\n\n第二段",
      "楼层正文",
      onChange,
    );
    const editor = await getEditor(container);
    const paragraphs = editor.querySelectorAll(":scope > p");

    expect(paragraphs).toHaveLength(5);
    expect([...paragraphs].map((paragraph) => paragraph.textContent)).toEqual([
      "第一段",
      "",
      "",
      "",
      "第二段",
    ]);

    await user.click(paragraphs[4]!);
    await user.type(paragraphs[4]!, "补充");
    await waitFor(() => {
      const value = onChange.mock.calls.at(-1)?.[0] as string | undefined;
      expect(value?.match(/^<br \/>$/gmu)).toHaveLength(3);
      expect(value).toContain("第二段补充");
    });
  });

  test("重开历史正文时把原始多余空行恢复为可编辑空段", async () => {
    const { container } = renderEditor("第一段\n\n\n\n第二段", "历史楼层正文");
    const editor = await getEditor(container);
    const paragraphs = editor.querySelectorAll(":scope > p");

    expect(paragraphs).toHaveLength(4);
    expect([...paragraphs].map((paragraph) => paragraph.textContent)).toEqual([
      "第一段",
      "",
      "",
      "第二段",
    ]);
  });

  test("主动插入末尾分隔线后可直接输入，真实后续空段保存重开保留", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const first = renderEditor("分隔线前", undefined, onChange);
    const editor = await getEditor(first.container);
    editor.focus();
    const range = document.createRange();
    range.selectNodeContents(editor.querySelector("p")!);
    range.collapse(false);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
    await user.click(await screen.findByRole("button", { name: "分隔线" }));
    const following = await waitFor(() => {
      const paragraph = editor.querySelector<HTMLElement>("hr + p");
      expect(paragraph).toBeInTheDocument();
      return paragraph!;
    });
    await waitFor(() => expect(onChange.mock.calls.at(-1)?.[0]).toBe("分隔线前\n\n---"));
    await user.type(following, "分隔线后");
    const stored = "分隔线前\n\n---\n\n分隔线后";
    await waitFor(() => expect(onChange.mock.calls.at(-1)?.[0]).toBe(stored));
    first.unmount();
    const reopened = renderEditor(stored);
    expect((await getEditor(reopened.container)).querySelector("hr + p")).toHaveTextContent("分隔线后");
  });

  test("正文输入区提供可配置的可访问名称", async () => {
    const { container } = renderEditor("正文", "主帖正文");

    expect(await getEditor(container)).toHaveAttribute("aria-label", "主帖正文");
    expect(screen.queryByText("仅工具栏中的格式会作为正文结构")).toBeNull();
  });

  test("表情入口位于正文滚动区外的编辑器底栏", async () => {
    const { container } = renderEditor("正文");
    const editor = await getEditor(container);
    const stickerButton = await screen.findByRole("button", { name: "表情" });
    const editorHost = container.querySelector<HTMLElement>(".milkdown-editor");
    const footer = container.querySelector<HTMLElement>(
      '[data-slot="milkdown-editor-footer"]',
    );

    expect(footer).toContainElement(stickerButton);
    expect(editorHost).not.toContainElement(stickerButton);
    expect(editor).not.toContainElement(stickerButton);
  });

  test("宽栏直接展示全部常用能力，不显示多余的更多按钮", async () => {
    renderEditor("正文");
    const toolbar = await screen.findByRole("toolbar", { name: "正文格式工具栏" });

    await waitFor(() => {
      expect(toolbar).toHaveAttribute("data-editor-density", "expanded");
    });

    for (const label of [
      "切换正文样式",
      "粗体",
      "斜体",
      "删除线",
      "行内代码",
      "链接",
      "图片",
      "引用",
      "分隔线",
      "骰子",
    ]) {
      expect(within(toolbar).getByRole("button", { name: label })).toBeInTheDocument();
    }
    expect(within(toolbar).queryByRole("button", { name: "更多" })).toBeNull();
    for (const label of ["无序列表", "有序列表", "任务列表", "代码块", "表格"]) {
      expect(within(toolbar).queryByRole("button", { name: label })).toBeNull();
    }
    expect(
      within(toolbar).queryByRole("button", { name: "居中对齐" }),
    ).toBeNull();

  });

  test("服务端启用 v4 后对齐按钮可直接切换并反选且规范写出标记", async () => {
    enableMarkdownV4();
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container } = renderEditor("正文", "对齐正文", onChange);
    const editor = await getEditor(container);
    const button = await screen.findByRole("button", {
      name: "居中对齐",
    });

    await user.click(editor.querySelector("p")!);
    await user.click(button);
    await waitFor(() => {
      expect(editor.querySelector("p")).toHaveAttribute(
        "data-wenyou-align",
        "center",
      );
      expect(onChange).toHaveBeenLastCalledWith(
        "[wenyousite-align-v1-center]: #\n正文",
      );
      expect(button).toHaveAccessibleName("居中对齐");
    });

    await user.click(screen.getByRole("button", { name: "右对齐" }));
    await waitFor(() => {
      expect(editor.querySelector("p")).toHaveAttribute(
        "data-wenyou-align",
        "right",
      );
      expect(onChange).toHaveBeenLastCalledWith(
        "[wenyousite-align-v1-right]: #\n正文",
      );
    });

    await user.click(screen.getByRole("button", { name: "右对齐" }));
    await waitFor(() => {
      expect(editor.querySelector("p")).not.toHaveAttribute(
        "data-wenyou-align",
      );
      expect(onChange).toHaveBeenLastCalledWith("正文");
    });
  });

  test("空白段落不能创建对齐标记", async () => {
    enableMarkdownV4();
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container } = renderEditor("", undefined, onChange);
    const editor = await getEditor(container);
    const paragraph = editor.querySelector("p")!;
    const button = await screen.findByRole("button", {
      name: "居中对齐",
    });

    await user.click(paragraph);
    await user.type(paragraph, "   ");
    await user.click(button);

    await waitFor(() => {
      expect(editor.querySelector("p")).not.toHaveAttribute(
        "data-wenyou-align",
      );
      expect(onChange.mock.calls.flat()).not.toContainEqual(
        expect.stringContaining("wenyousite-align"),
      );
    });
  });

  test("对齐在标题转换中保留，进入列表时自动清除", async () => {
    enableMarkdownV4();
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container } = renderEditor("正文", undefined, onChange);
    const editor = await getEditor(container);
    await user.click(editor.querySelector("p")!);
    await user.click(await screen.findByRole("button", { name: "居中对齐" }));

    await user.click(screen.getByRole("button", { name: "切换正文样式" }));
    await user.click(await screen.findByRole("button", { name: "标题 2" }));
    const heading = await waitFor(() => {
      const node = editor.querySelector("h2");
      expect(node).toHaveAttribute("data-wenyou-align", "center");
      return node!;
    });
    await waitFor(() => expect(onChange.mock.calls.at(-1)?.[0]).toBe(
      "[wenyousite-align-v1-center]: #\n## 正文",
    ));

    await user.click(heading);
    await user.click(screen.getByRole("button", { name: "切换正文样式" }));
    await user.click(await screen.findByRole("button", { name: "正文" }));
    const paragraph = await waitFor(() => {
      const node = editor.querySelector("p");
      expect(node).toHaveAttribute("data-wenyou-align", "center");
      return node!;
    });

    await user.click(paragraph);
    fireEvent.keyDown(editor, { key: "8", code: "Digit8", ctrlKey: true, altKey: true });
    await waitFor(() => {
      expect(editor.querySelector("li p")).not.toHaveAttribute(
        "data-wenyou-align",
      );
      expect(onChange.mock.calls.at(-1)?.[0]).not.toContain("wenyousite-align");
    });
  });

  test("clipboard v2 恢复合法块对齐，v1 只恢复原有结构", async () => {
    const v2Change = vi.fn();
    const v2 = renderEditor("", undefined, v2Change);
    const v2Editor = await getEditor(v2.container);
    fireEvent.paste(v2Editor, {
      clipboardData: clipboardData({
        text: "居中",
        html: '<div data-wenyou-clipboard="2" data-wenyou-clipboard-source="reader"><p data-wenyou-align="center">居中</p></div>',
      }),
    });
    await waitFor(() => {
      expect(
        Array.from(v2Editor.querySelectorAll("p")).find(
          (paragraph) => paragraph.textContent === "居中",
        ),
      ).toHaveAttribute("data-wenyou-align", "center");
      expect(v2Change.mock.calls.at(-1)?.[0]).toContain(
        "[wenyousite-align-v1-center]: #\n居中",
      );
    });
    v2.unmount();

    const v1Change = vi.fn();
    const v1 = renderEditor("", undefined, v1Change);
    const v1Editor = await getEditor(v1.container);
    fireEvent.paste(v1Editor, {
      clipboardData: clipboardData({
        text: "旧片段",
        html: '<div data-wenyou-clipboard="1" data-wenyou-clipboard-source="reader"><p data-wenyou-align="right">旧片段</p></div>',
      }),
    });
    await waitFor(() => {
      expect(v1Editor.querySelector("p")).not.toHaveAttribute("data-wenyou-align");
      expect(v1Change.mock.calls.at(-1)?.[0]).not.toContain("wenyousite-align");
    });
  });

  test("窄栏把低频能力收入更多菜单", async () => {
    renderEditor("正文");
    const toolbar = await screen.findByRole("toolbar", { name: "正文格式工具栏" });
    await makeToolbarCompact(toolbar);

    for (const label of ["链接", "行内代码", "引用", "无序列表", "有序列表", "分隔线", "骰子"]) {
      expect(within(toolbar).queryByRole("button", { name: label })).toBeNull();
    }

    const more = within(toolbar).getByRole("button", { name: "更多" });
    fireEvent.pointerDown(more);
    const menu = await screen.findByRole("menu", { name: "更多正文格式" });
    for (const label of ["链接", "行内代码", "引用", "分隔线", "骰子"]) {
      expect(within(menu).getByRole("menuitem", { name: label })).toBeInTheDocument();
    }
    for (const label of ["无序列表", "有序列表", "任务列表", "代码块", "表格"]) {
      expect(within(menu).queryByRole("menuitem", { name: label })).toBeNull();
    }
    expect(more).toHaveAttribute("aria-expanded", "true");
  });

  test("v4 窄栏托盘用段落内双图标设置及取消对齐", async () => {
    enableMarkdownV4();
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container } = renderEditor("正文", "托盘对齐正文", onChange);
    const editor = await getEditor(container);
    const toolbar = await screen.findByRole("toolbar", { name: "正文格式工具栏" });
    await user.click(editor.querySelector("p")!);
    await makeToolbarCompact(toolbar);

    fireEvent.pointerDown(within(toolbar).getByRole("button", { name: "更多" }));
    let menu = await screen.findByRole("menu", { name: "更多正文格式" });
    const alignment = within(menu).getByRole("group", { name: "段落对齐" });
    expect(within(alignment).queryByRole("menuitemcheckbox", { name: "左对齐" })).toBeNull();
    for (const button of within(alignment).getAllByRole("menuitemcheckbox")) {
      expect(button).toHaveAttribute("aria-checked", "false");
    }
    expect(within(menu).queryByText(/对齐/u)).toBeNull();

    await user.click(within(alignment).getByRole("menuitemcheckbox", { name: "居中对齐" }));
    await waitFor(() => {
      expect(editor.querySelector("p")).toHaveAttribute("data-wenyou-align", "center");
      expect(onChange).toHaveBeenLastCalledWith(
        "[wenyousite-align-v1-center]: #\n正文",
      );
      expect(screen.queryByRole("menu", { name: "更多正文格式" })).toBeNull();
    });

    fireEvent.pointerDown(within(toolbar).getByRole("button", { name: "更多" }));
    menu = await screen.findByRole("menu", { name: "更多正文格式" });
    expect(
      within(menu).getByRole("menuitemcheckbox", { name: "居中对齐" }),
    ).toHaveAttribute("aria-checked", "true");
    await user.click(within(menu).getByRole("menuitemcheckbox", { name: "居中对齐" }));
    await waitFor(() => {
      expect(editor.querySelector("p")).not.toHaveAttribute("data-wenyou-align");
      expect(onChange).toHaveBeenLastCalledWith("正文");
    });
  });

  test("标准内容栏保留行内代码、引用、分隔线和骰子直达", async () => {
    renderEditor("正文");
    const toolbar = await screen.findByRole("toolbar", { name: "正文格式工具栏" });
    await makeToolbarStandard(toolbar);

    for (const label of ["行内代码", "引用", "分隔线", "骰子"]) {
      expect(within(toolbar).getByRole("button", { name: label })).toBeInTheDocument();
    }
    for (const label of ["链接", "无序列表", "有序列表"]) {
      expect(within(toolbar).queryByRole("button", { name: label })).toBeNull();
    }

    fireEvent.pointerDown(within(toolbar).getByRole("button", { name: "更多" }));
    const menu = await screen.findByRole("menu", { name: "更多正文格式" });
    for (const label of ["链接"]) {
      expect(within(menu).getByRole("menuitem", { name: label })).toBeInTheDocument();
    }
    for (const label of ["行内代码", "引用", "分隔线", "骰子", "无序列表", "有序列表"]) {
      expect(within(menu).queryByRole("menuitem", { name: label })).toBeNull();
    }
  });

  test("正文连续变化不重测工具栏宽度，窗口调整仍重新布局", async () => {
    const onChange = vi.fn();
    const { container } = renderEditor("正文", undefined, onChange);
    const editor = await getEditor(container);
    const toolbar = await screen.findByRole("toolbar", { name: "正文格式工具栏" });
    await makeToolbarCompact(toolbar);
    // 等待第三方工具栏初次挂载与密度调整完成。
    await new Promise((resolve) => setTimeout(resolve, 150));
    const widthRead = vi.fn(() => 300);
    Object.defineProperty(toolbar, "scrollWidth", { configurable: true, get: widthRead });
    fireEvent.paste(editor, { clipboardData: clipboardData({ text: "新增正文" }) });
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(widthRead).not.toHaveBeenCalled();
    fireEvent.resize(window);
    await waitFor(() => expect(widthRead).toHaveBeenCalled());
  });

  test("正文样式只开放正文、二级和三级标题", async () => {
    renderEditor("正文");
    const heading = await screen.findByRole("button", { name: "切换正文样式" });

    await userEvent.setup().click(heading);

    expect(screen.getByRole("button", { name: "正文" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "标题 2" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "标题 3" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "标题 1" })).toBeNull();
    expect(screen.queryByRole("button", { name: "标题 4" })).toBeNull();
  });

  test("空正文可先切换为引用且不会报告格式同步失败", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container } = renderEditor("", "回复正文", onChange);
    const editor = await getEditor(container);
    vi.mocked(toast.error).mockClear();

    fireEvent.pointerDown(await screen.findByRole("button", { name: "引用" }));

    await waitFor(() => expect(editor.querySelector("blockquote")).toBeInTheDocument());
    expect(toast.error).not.toHaveBeenCalled();
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(">\n\n<br />"));

    await user.type(editor.querySelector("blockquote p")!, "引用正文");
    await waitFor(() => {
      expect(onChange).toHaveBeenLastCalledWith("> 引用正文\n\n<br />");
    });
    expect(toast.error).not.toHaveBeenCalled();
  });

  test("空引用 Markdown 可重开为引用块", async () => {
    const { container } = renderEditor(">");
    const editor = await getEditor(container);

    expect(editor.querySelector("blockquote")).toBeInTheDocument();
  });

  test.each(["- ", "+ ", "* "])("Markdown 快捷输入 %s 保持字面文本", async (marker) => {
    const user = userEvent.setup();
    const { container } = renderEditor();
    const editor = await getEditor(container);

    await user.click(editor);
    await user.type(editor, marker);

    expect(editor).toHaveTextContent(marker.trim());
    expect(editor.querySelector("ul")).toBeNull();
  });

  test("无序列表键盘命令继续作为专家入口", async () => {
    const { container } = renderEditor("普通正文");
    const editor = await getEditor(container);

    fireEvent.keyDown(editor, {
      key: "8",
      code: "Digit8",
      ctrlKey: true,
      altKey: true,
    });

    expect(editor.querySelector("ul")).toBeInTheDocument();
  });

  test("粘贴外部 Markdown 无序列表时保持字面文本", async () => {
    const fixture = clipboardGoldenCase("external-markdown-is-literal");
    const { container } = renderEditor();
    const editor = await getEditor(container);

    fireEvent.paste(editor, {
      clipboardData: clipboardData({
        text: fixture.plainText,
        html: fixture.html,
      }),
    });

    await waitFor(() => {
      expect(editor).toHaveTextContent("## 标题");
      expect(editor).toHaveTextContent("- **项目**");
      expect(editor.querySelector("h2, ul, li, strong, table")).toBeNull();
    });
  });

  test("粘贴外部 HTML 无序列表时优先使用纯文本且不保留格式", async () => {
    const fixture = clipboardGoldenCase("external-html-prefers-visible-text");
    const { container } = renderEditor();
    const editor = await getEditor(container);

    fireEvent.paste(editor, {
      clipboardData: clipboardData({
        text: fixture.plainText,
        html: fixture.html,
      }),
    });

    await waitFor(() => {
      for (const line of fixture.expectedText!.split("\n")) {
        expect(editor).toHaveTextContent(line);
      }
      expect(editor.querySelector("h2, ul, li, strong")).toBeNull();
    });
  });

  test("外部 HTML 缺少纯文本时只提取可见内容", async () => {
    const { container } = renderEditor();
    const editor = await getEditor(container);
    fireEvent.paste(editor, {
      clipboardData: clipboardData({
        html: [
          "<style>.secret{display:none}</style>",
          "<script>window.hidden = true</script>",
          "<h2>可见标题</h2>",
        ].join(""),
      }),
    });

    await waitFor(() => expect(editor).toHaveTextContent("可见标题"));
    expect(editor).not.toHaveTextContent("display:none");
    expect(editor).not.toHaveTextContent("window.hidden");
    expect(editor.querySelector("h2")).toBeNull();
  });

  test("粘贴外部 Markdown 有序列表时保持字面文本", async () => {
    const { container } = renderEditor();
    const editor = await getEditor(container);
    fireEvent.paste(editor, { clipboardData: clipboardData({ text: "1. 第一项\n2. 第二项" }) });
    await waitFor(() => expect(editor).toHaveTextContent("1. 第一项"));
    expect(editor.querySelector("ol, li")).toBeNull();
  });

  test("粘贴本站 v1 片段时向后兼容恢复工具栏白名单结构", async () => {
    const onChange = vi.fn();
    const first = renderEditor("", undefined, onChange);
    const { container } = first;
    const editor = await getEditor(container);
    fireEvent.paste(editor, {
      clipboardData: clipboardData({
        text: "标题\n粗体\n第一项\n第二项",
        html: [
          '<div data-wenyou-clipboard="1" data-wenyou-clipboard-source="reader">',
          "<h2>标题</h2><p><strong>粗体</strong></p>",
          "<ul><li><p>第一项</p></li><li><p>第二项</p></li></ul>",
          "</div>",
        ].join(""),
      }),
    });

    await waitFor(() => {
      expect(editor.querySelector("h2")).toHaveTextContent("标题");
      expect(editor.querySelector("strong")).toHaveTextContent("粗体");
      expect(editor.querySelectorAll("li")).toHaveLength(2);
    });

    const saved = await waitFor(() => {
      const value = onChange.mock.calls.at(-1)?.[0] as string | undefined;
      expect(value).toContain("## 标题");
      expect(value).toContain("**粗体**");
      expect(value).toMatch(/^[*-] 第一项$/mu);
      return value!;
    });
    first.unmount();

    const reopened = renderEditor(saved);
    const reopenedEditor = await getEditor(reopened.container);
    expect(reopenedEditor.querySelector("h2")).toHaveTextContent("标题");
    expect(reopenedEditor.querySelector("strong")).toHaveTextContent("粗体");
    expect(reopenedEditor.querySelectorAll("li")).toHaveLength(2);
  });

  test("编辑器原生复制写出 v2 结构片段且纯文本不泄漏 Markdown 定界符", async () => {
    const { container } = renderEditor("**站内粗体**");
    const editor = await getEditor(container);
    fireEvent.keyDown(editor, { key: "a", code: "KeyA", ctrlKey: true });
    const written = new Map<string, string>();

    fireEvent.copy(editor, {
      clipboardData: {
        clearData: () => written.clear(),
        setData: (type: string, value: string) => written.set(type, value),
      },
    });

    expect(written.get("text/html")).toContain('data-wenyou-clipboard="2"');
    expect(written.get("text/html")).toContain('data-wenyou-clipboard-source="editor"');
    expect(written.get("text/html")).toContain("<strong>站内粗体</strong>");
    expect(written.get("text/plain")).toBe("站内粗体");
  });

  test("外部 Markdown 保存重开后仍是可见字面文本", async () => {
    const fixture = clipboardGoldenCase("external-markdown-is-literal");
    const onChange = vi.fn();
    const first = renderEditor("", undefined, onChange);
    const editor = await getEditor(first.container);

    fireEvent.paste(editor, {
      clipboardData: clipboardData({ text: fixture.plainText }),
    });
    const saved = await waitFor(() => {
      const value = onChange.mock.calls.at(-1)?.[0] as string | undefined;
      expect(value).toBeTruthy();
      return value!;
    });
    first.unmount();

    const reopened = renderEditor(saved);
    const reopenedEditor = await getEditor(reopened.container);
    expect(reopenedEditor).toHaveTextContent("## 标题");
    expect(reopenedEditor).toHaveTextContent("- **项目**");
    expect(reopenedEditor).toHaveTextContent("| A | B |");
    expect(reopenedEditor.querySelector("h2, ul, li, strong, table")).toBeNull();
  });

  test("未知本站 envelope 版本静默退回可见纯文本", async () => {
    const fixture = clipboardGoldenCase("invalid-envelope-falls-back-silently");
    const { container } = renderEditor();
    const editor = await getEditor(container);
    fireEvent.paste(editor, {
      clipboardData: clipboardData({
        text: fixture.plainText,
        html: fixture.html,
      }),
    });
    await waitFor(() => expect(editor).toHaveTextContent(fixture.expectedText!));
    expect(editor.querySelector("strong")).toBeNull();
  });

  test("共享黄金用例中的单一站内链接继续生成传送门", async () => {
    const fixture = clipboardGoldenCase("single-internal-url-keeps-portal-exception");
    const onChange = vi.fn();
    const { container } = renderEditor("", "正文编辑器", onChange);
    const editor = await getEditor(container);

    fireEvent.paste(editor, {
      clipboardData: clipboardData({ text: fixture.plainText }),
    });

    const portal = await waitFor(() => {
      const element = editor.querySelector<HTMLAnchorElement>('[data-slot="internal-reference-link"]');
      expect(element).toBeInTheDocument();
      return element!;
    });
    expect(portal).toHaveAttribute("href", fixture.expectedHref);
    expect(portal).toHaveTextContent(fixture.expectedLabel!);
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(
      `[${fixture.expectedLabel}](${fixture.expectedHref})`,
    ));
  });

  test("单独粘贴邀请链接时立即显示并序列化为传送门", async () => {
    const onChange = vi.fn();
    const { container } = renderEditor("", "正文编辑器", onChange);
    const editor = await getEditor(container);

    fireEvent.paste(editor, {
      clipboardData: clipboardData({
        text: "https://wenyou.site/join/AbCdEfGh_123-XYZ",
      }),
    });

    const portal = await waitFor(() => {
      const element = editor.querySelector<HTMLAnchorElement>('[data-slot="internal-reference-link"]');
      expect(element).toBeInTheDocument();
      return element!;
    });
    expect(portal).toHaveAttribute("href", "/join/AbCdEfGh_123-XYZ");
    expect(portal).toHaveTextContent("传送门");
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("[传送门](/join/AbCdEfGh_123-XYZ)"));
  });

  test("编辑器重开时命名邀请链接仍以传送门显示", async () => {
    const { container } = renderEditor("[私密入口](/join/AbCdEfGh_123-XYZ)");
    const editor = await getEditor(container);
    const portal = await waitFor(() => {
      const element = editor.querySelector<HTMLAnchorElement>('[data-slot="internal-reference-link"]');
      expect(element).toBeInTheDocument();
      return element!;
    });

    expect(portal).toHaveAttribute("href", "/join/AbCdEfGh_123-XYZ");
    expect(portal).toHaveTextContent("私密入口");
  });

  test.each([
    ["任务列表", "- [ ] 待办\n- [x] 完成"],
    ["代码块", "```js\nconst answer = 42\n```"],
    ["表格", "| 名称 | 数量 |\n| --- | ---: |\n| 骰子 | 2 |"],
    ["额外标题", "# 一级标题\n#### 四级标题"],
  ])("粘贴 Markdown %s 时只插入字面段落", async (_name, markdown) => {
    const { container } = renderEditor();
    const editor = await getEditor(container);
    fireEvent.paste(editor, { clipboardData: clipboardData({ text: markdown }) });
    await waitFor(() => expect(editor).toHaveTextContent(markdown.split("\n")[0]!));
    expect(editor.querySelector("table, pre, h1, h4, input[type='checkbox']")).toBeNull();
  });

  test("粘贴 HTML 表格优先使用 text/plain 并保持无提示字面文本", async () => {
    const { container } = renderEditor();
    const editor = await getEditor(container);
    fireEvent.paste(editor, {
      clipboardData: clipboardData({
        text: "名称\t数量\n骰子\t2",
        html: "<table><tr><th>名称</th><th>数量</th></tr><tr><td>骰子</td><td>2</td></tr></table>",
      }),
    });
    await waitFor(() => expect(editor).toHaveTextContent("名称 数量"));
    expect(editor.querySelector("table")).toBeNull();
  });

  test("外部拖放的 HTML 和站内 URL 都只按可见文字插入", async () => {
    const { container } = renderEditor();
    const editor = await getEditor(container);
    fireEvent.drop(editor, {
      clientX: 0,
      clientY: 0,
      dataTransfer: {
        files: [],
        getData: (type: string) => {
          if (type === "text/plain") {
            return "https://wenyou.site/threads/cmsewdo0h000x7qv6aa77ll1v";
          }
          if (type === "text/html") return "<strong>站内地址</strong>";
          return "";
        },
      },
    });

    await waitFor(() => {
      expect(editor).toHaveTextContent(
        "https://wenyou.site/threads/cmsewdo0h000x7qv6aa77ll1v",
      );
    });
    expect(editor.querySelector("strong, [data-slot='internal-reference-link']")).toBeNull();
  });

  test("本地文件拖放被消费且不会绕过图片工具栏", async () => {
    const { container } = renderEditor("原文");
    const editor = await getEditor(container);
    fireEvent.drop(editor, {
      dataTransfer: {
        files: [new File(["image"], "test.png", { type: "image/png" })],
        getData: () => "不应插入",
      },
    });

    await waitFor(() => expect(editor).toHaveTextContent("原文"));
    expect(editor).not.toHaveTextContent("不应插入");
    expect(editor.querySelector("img")).toBeNull();
  });

  test.each(["paste", "drop"] as const)(
    "仅含外部图片 HTML 的 %s 被消费且不会绕过图片工具栏",
    async (eventName) => {
      const { container } = renderEditor("原文");
      const editor = await getEditor(container);
      const transfer = {
        files: [],
        getData: (type: string) => type === "text/html"
          ? '<img src="https://external.example.com/image.png" alt="外部图片">'
          : "",
      };

      if (eventName === "paste") {
        fireEvent.paste(editor, { clipboardData: transfer });
      } else {
        fireEvent.drop(editor, { dataTransfer: transfer });
      }

      await waitFor(() => expect(editor).toHaveTextContent("原文"));
      expect(editor).not.toHaveTextContent("外部图片");
      expect(editor.querySelector("img")).toBeNull();
    },
  );

  test("带站内 URL 文本的文件粘贴仍被忽略", async () => {
    const { container } = renderEditor("原文");
    const editor = await getEditor(container);
    fireEvent.paste(editor, {
      clipboardData: {
        files: [new File(["image"], "test.png", { type: "image/png" })],
        getData: (type: string) => type === "text/plain"
          ? "https://wenyou.site/threads/cmsewdo0h000x7qv6aa77ll1v"
          : "",
      },
    });

    await waitFor(() => expect(editor).toHaveTextContent("原文"));
    expect(editor.querySelector("img, [data-slot='internal-reference-link']")).toBeNull();
  });

  test("手动输入所有 Markdown 定界符都不会自动创建结构", async () => {
    const user = userEvent.setup();
    const { container } = renderEditor();
    const editor = await getEditor(container);
    await user.click(editor);
    await user.type(editor, "## 二级标题{Enter}> 引用{Enter}**粗体** `代码` ~~删除~~ ");
    expect(editor).toHaveTextContent("## 二级标题");
    expect(editor).toHaveTextContent("> 引用");
    expect(editor).toHaveTextContent("**粗体** `代码` ~~删除~~");
    expect(editor.querySelector("h2, blockquote, strong, code, del")).toBeNull();
  });

  test("手动输入图片 Markdown 不会绕过工具栏上传", async () => {
    const user = userEvent.setup();
    const { container } = renderEditor();
    const editor = await getEditor(container);
    await user.click(editor);
    await user.keyboard("![[外部图片](https://cdn.example.com/not-allowed.png)");

    expect(editor).toHaveTextContent(
      "![外部图片](https://cdn.example.com/not-allowed.png)",
    );
    expect(editor.querySelector("img")).toBeNull();
  });

  test("标题快捷键只保留工具栏开放的 H2/H3", async () => {
    const { container } = renderEditor("普通正文");
    const editor = await getEditor(container);

    fireEvent.keyDown(editor, {
      key: "1",
      code: "Digit1",
      ctrlKey: true,
      altKey: true,
    });
    expect(editor.querySelector("h1")).toBeNull();

    fireEvent.keyDown(editor, {
      key: "2",
      code: "Digit2",
      ctrlKey: true,
      altKey: true,
    });
    expect(editor.querySelector("h2")).toHaveTextContent("普通正文");
  });

  test("宽栏不生成列表按钮或空列表分组，底层列表快捷键仍可用", async () => {
    const { container } = renderEditor("普通正文");
    const editor = await getEditor(container);
    const toolbar = await screen.findByRole("toolbar", { name: "正文格式工具栏" });
    await waitFor(() => expect(toolbar).toHaveAttribute("data-editor-density", "expanded"));
    expect(toolbar.querySelector('[data-editor-tool="bullet-list"]')).toBeNull();
    expect(toolbar.querySelector('[data-editor-tool="ordered-list"]')).toBeNull();
    await userEvent.setup().click(editor);
    fireEvent.keyDown(editor, { key: "8", code: "Digit8", ctrlKey: true, altKey: true });
    await waitFor(() => expect(editor.querySelector("ul")).toBeInTheDocument());
  });

  test("更多菜单可在空选区开启行内代码并继续输入", async () => {
    const user = userEvent.setup();
    const { container } = renderEditor();
    const editor = await getEditor(container);
    await user.click(editor);
    const toolbar = await screen.findByRole("toolbar", { name: "正文格式工具栏" });
    await makeToolbarCompact(toolbar);
    fireEvent.pointerDown(within(toolbar).getByRole("button", { name: "更多" }));
    await user.click(await screen.findByRole("menuitem", { name: "行内代码" }));
    await user.type(editor, "代码");

    expect(editor.querySelector("code")).toHaveTextContent("代码");
    expect(document.activeElement).toBe(editor);
  });

  test.each([
    { name: "无序", source: "- 历史第一项\n- 历史第二项", selector: "ul", marker: /[-*] 历史第一项/u },
    { name: "有序", source: "3. 历史第一项\n4. 历史第二项", selector: "ol", marker: /3\. 历史第一项/u },
  ])("历史$name列表仍可编辑、保存并重新打开", async ({ source, selector, marker }) => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const first = renderEditor(source, undefined, onChange);
    const editor = await getEditor(first.container);
    await waitFor(() => expect(editor.querySelectorAll(`${selector} li`)).toHaveLength(2));
    const firstItem = editor.querySelector("li p")!;
    await user.click(firstItem);
    await user.type(firstItem, "补充");
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const saved = onChange.mock.calls.at(-1)?.[0] as string;
    expect(saved).toMatch(marker);
    expect(saved).toContain("补充");
    first.unmount();
    const reopened = renderEditor(saved);
    const reopenedEditor = await getEditor(reopened.container);
    expect(reopenedEditor.querySelectorAll(`${selector} li`)).toHaveLength(2);
    expect(reopenedEditor).toHaveTextContent("补充");
    if (selector === "ol") expect(reopenedEditor.querySelector("ol")).toHaveAttribute("start", "3");
  });

});

test("编辑器展示完整WebP，映射更新不改模型和保存引用", async () => {
  enableMarkdownV4();
  const sourceUrl = "https://cdn.example.com/media/editor.gif";
  const display = { url: "https://cdn.example.com/media/editor-full.webp", contentType: "image/webp" as const, width: 1200, height: 900, bytes: 5000, animated: true, frameCount: 3, durationMs: 4500, loopCount: 2 };
  const editorRef = createRef<EditorSubmissionHandle>();
  const queryClient = new QueryClient();
  const renderContent = (url: string) => <QueryClientProvider client={queryClient}><MilkdownEditor defaultValue={`![动画](${sourceUrl})`} mediaDisplays={[{ sourceUrl, display: { ...display, url } }]} onUploadImage={vi.fn()} editorRef={editorRef} /></QueryClientProvider>;
  const view = render(renderContent(display.url));
  await waitFor(() => expect(view.container.querySelector(".ProseMirror img")).toHaveAttribute("src", display.url));
  expect(editorRef.current?.flush()).toContain(sourceUrl);
  expect(editorRef.current?.flush()).not.toContain(display.url);
  view.rerender(renderContent(display.url + "?version=2"));
  await waitFor(() => expect(view.container.querySelector(".ProseMirror img")).toHaveAttribute("src", display.url + "?version=2"));
  expect(editorRef.current?.flush()).toContain(sourceUrl);
});

test("行内表情只改变NodeView展示，复制模型与刷新仍保留资产来源", async () => {
  enableMarkdownV4();
  const sourceUrl = "https://cdn.example.com/sticker/source.webp";
  const display = { url: "https://cdn.example.com/sticker/display.webp", contentType: "image/webp" as const, width: 24, height: 16, bytes: 316, animated: true, frameCount: 3, durationMs: 1500, loopCount: 2 };
  const editorRef = createRef<EditorSubmissionHandle>();
  const queryClient = new QueryClient();
  const view = render(<QueryClientProvider client={queryClient}><MilkdownEditor defaultValue={`![表情](${sourceUrl} "wenyousite-sticker:v1:asset1")`} mediaDisplays={[{ sourceUrl, display }]} editorRef={editorRef} /></QueryClientProvider>);
  await waitFor(() => expect(view.container.querySelector(".ProseMirror img.sticker-inline")).toHaveAttribute("src", display.url));
  expect(editorRef.current?.flush()).toContain(sourceUrl);
  expect(editorRef.current?.flush()).not.toContain(display.url);
});

test("自定义工具排序与移动生效，表情只出现一次且恢复默认回到底部", async () => {
  localStorage.setItem(EDITOR_TOOLBAR_STORAGE_KEY, JSON.stringify({ version: 1, primary: ["dice", "sticker", "bold"], more: [] }));
  const { container } = renderEditor("正文");
  const editor = await getEditor(container);
  const toolbar = await screen.findByRole("toolbar", { name: "正文格式工具栏" });
  await waitFor(() => expect(toolbar).toHaveAttribute("data-editor-density", "custom"));
  expect((toolbar.querySelector('[data-editor-tool="dice"]') as HTMLElement).style.order).toBe("0");
  expect((toolbar.querySelector('[data-editor-tool="sticker"]') as HTMLElement).style.order).toBe("2");
  expect(container.querySelector('[data-slot="milkdown-editor-context-actions"] button')).toBeNull();
  fireEvent.pointerDown(within(toolbar).getByRole("button", { name: "表情包" }));
  expect(await screen.findByRole("dialog", { name: "表情收藏" })).toBeInTheDocument();
  fireEvent.keyDown(document, { key: "Escape" });
  fireEvent.pointerDown(within(toolbar).getByRole("button", { name: "更多" }));
  const menu = await screen.findByRole("dialog", { name: "更多正文格式" });
  expect(within(menu).getByRole("button", { name: "图片" })).toBeInTheDocument();
  expect(within(menu).getByRole("button", { name: "正文样式" })).toBeInTheDocument();
  expect(within(menu).queryByRole("button", { name: "无序列表" })).toBeNull();
  fireEvent.keyDown(document, { key: "Escape" });
  saveEditorToolbarPreference(null);
  await waitFor(() => expect(toolbar).toHaveAttribute("data-editor-density", "expanded"));
  expect(container.querySelector('[data-slot="milkdown-editor-context-actions"] button')).toHaveTextContent("表情");
  expect(within(toolbar).queryByRole("button", { name: "表情包" })).toBeNull();
  expect(await getEditor(container)).toBe(editor);
});

test.each(["主栏", "快捷键", "更多"])("%s 在反复切换时只给普通文字和外链排版", async entry => {
  enableMarkdownV4();
  const user = userEvent.setup();
  const { container } = renderEditor("甲[外链](https://example.com/x)[@同名](/users/peer)[路标](/threads/cmsewdo0h000x7qv6aa77ll1v)乙");
  const editor = await getEditor(container);
  const toolbar = await screen.findByRole("toolbar", { name: "正文格式工具栏" });
  if (entry === "更多") await makeToolbarCompact(toolbar);
  editor.focus();
  const selector = entry === "更多" ? "code" : "strong";
  const invoke = async () => {
    fireEvent.keyDown(editor, { key: "a", code: "KeyA", ctrlKey: true });
    if (entry === "快捷键") fireEvent.keyDown(editor, { key: "b", code: "KeyB", ctrlKey: true });
    else if (entry === "主栏") await user.click(within(toolbar).getByRole("button", { name: "粗体" }));
    else {
      await user.click(within(toolbar).getByRole("button", { name: "更多" }));
      await user.click(await screen.findByRole("menuitem", { name: "行内代码" }));
    }
  };
  await invoke();
  const formatted = () => Array.from(editor.querySelectorAll(selector), node => node.textContent).join("");
  await waitFor(() => expect(formatted()).toBe("甲外链乙"));
  expect(editor.querySelectorAll("a")).toHaveLength(3);
  await invoke();
  await waitFor(() => expect(formatted()).toBe(""));
  expect(editor.querySelectorAll("a")).toHaveLength(3);
});

for (const entry of ["main", "more", "shortcut"] as const) {
  test(`引用 ${entry} 入口保留选区并只切换中间逻辑行`, async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container } = renderEditor("首行\n中间文字\n末行", undefined, onChange);
    const editor = await getEditor(container);
    const toolbar = container.querySelector<HTMLElement>(".milkdown-top-bar")!;
    if (entry === "more") await makeToolbarCompact(toolbar);
    editor.focus();
    const text = [...editor.querySelector("p")!.childNodes].find(node => node.textContent === "中间文字")!;
    const range = document.createRange(); range.setStart(text, 1); range.setEnd(text, 3);
    window.getSelection()!.removeAllRanges(); window.getSelection()!.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
    await new Promise(resolve => setTimeout(resolve, 30));
    const invoke = async () => {
      if (entry === "shortcut") fireEvent.keyDown(editor, { key: "B", code: "KeyB", keyCode: 66, ctrlKey: true, shiftKey: true });
      else {
        if (entry === "more") await user.click(within(toolbar).getByRole("button", { name: "更多" }));
        await user.click(await screen.findByRole(entry === "more" ? "menuitem" : "button", { name: "引用" }));
      }
    };
    await invoke();
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith("首行\n\n> 中间文字\n\n末行"));
    expect(window.getSelection()!.toString()).toBe("间文");
    expect(editor.querySelector("blockquote")!.textContent).toBe("中间文字");
    await invoke();
    await waitFor(() => expect(editor.querySelector("blockquote")).toBeNull());
    expect(window.getSelection()!.toString()).toBe("间文");
  });
}

async function selectEditorText(editor: HTMLElement, text: Node, start: number, end = start) {
  editor.focus();
  const range = document.createRange();
  range.setStart(text, start);
  range.setEnd(text, end);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
  document.dispatchEvent(new Event("selectionchange"));
  await new Promise(resolve => setTimeout(resolve, 30));
}

function openLinkShortcut(editor: HTMLElement) {
  fireEvent.keyDown(editor, { key: "k", code: "KeyK", ctrlKey: true });
}

describe("超链接", () => {
  test.each(["expanded", "custom"])("%s 的链接按钮支持键盘激活并连续取消，忽略候选字和长按", async density => {
    if (density === "custom") {
      localStorage.setItem(EDITOR_TOOLBAR_STORAGE_KEY, JSON.stringify({ version: 1, primary: ["link", "bold"], more: [] }));
    }
    const user = userEvent.setup();
    const { container } = renderEditor("前旧名后");
    const editor = await getEditor(container);
    const toolbar = await screen.findByRole("toolbar", { name: "正文格式工具栏" });
    await waitFor(() => expect(toolbar).toHaveAttribute("data-editor-density", density));
    const button = within(toolbar).getByRole("button", { name: "链接" });
    await selectEditorText(editor, editor.querySelector("p")!.firstChild!, 1, 3);
    for (const blocked of [{ isComposing: true }, { keyCode: 229 }, { repeat: true }]) {
      fireEvent.keyDown(editor, { key: "k", ctrlKey: true, ...blocked });
      fireEvent.keyDown(button, { key: "Enter", ...blocked });
      fireEvent.keyDown(button, { key: " ", ...blocked });
      expect(screen.queryByRole("dialog", { name: "插入链接" })).toBeNull();
    }
    button.setAttribute("disabled", "");
    fireEvent.keyDown(button, { key: "Enter" });
    expect(screen.queryByRole("dialog", { name: "插入链接" })).toBeNull();
    button.removeAttribute("disabled");
    for (const key of ["{Enter}", " "]) {
      button.focus();
      await user.keyboard(key);
      const dialog = within(await screen.findByRole("dialog", { name: "插入链接" }));
      await waitFor(() => expect(dialog.getByLabelText("链接地址")).toHaveFocus());
      expect(dialog.getByLabelText("显示文字")).toHaveValue("旧名");
      await user.keyboard("{Escape}");
      await waitFor(() => expect(editor).toHaveFocus());
      expect(window.getSelection()!.toString()).toBe("旧名");
    }
    if (density === "custom") {
      button.focus();
      await user.keyboard("{ArrowDown}");
      expect(within(toolbar).getByRole("button", { name: "粗体" })).toHaveFocus();
    }
    expect(editor).toHaveTextContent("前旧名后");
  });

  test.each(["main", "more", "shortcut"])("%s 入口预填选区，仅替换自定义显示文字，保存后可重开", async entry => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container, unmount } = renderEditor("前旧名后", undefined, onChange);
    const editor = await getEditor(container);
    const toolbar = container.querySelector<HTMLElement>(".milkdown-top-bar")!;
    if (entry === "more") await makeToolbarCompact(toolbar);
    await selectEditorText(editor, editor.querySelector("p")!.firstChild!, 1, 3);
    if (entry === "shortcut") openLinkShortcut(editor);
    else if (entry === "main") await user.click(within(toolbar).getByRole("button", { name: "链接" }));
    else {
      await user.click(within(toolbar).getByRole("button", { name: "更多" }));
      await user.click(await screen.findByRole("menuitem", { name: "链接" }));
    }
    const dialog = within(await screen.findByRole("dialog", { name: "插入链接" }));
    const address = dialog.getByLabelText("链接地址");
    await waitFor(() => expect(address).toHaveFocus());
    const label = dialog.getByLabelText("显示文字");
    expect(label).toHaveValue("旧名");
    fireEvent.change(address, { target: { value: " https://example.com/a " } });
    fireEvent.change(label, { target: { value: " 新名字 " } });
    await user.click(dialog.getByRole("button", { name: "插入" }));
    const markdown = "前[新名字](https://example.com/a)后";
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(markdown));
    expect(editor).toHaveTextContent("前新名字后");
    expect(editor).toHaveFocus();
    unmount();
    const reopened = await getEditor(renderEditor(markdown).container);
    expect(reopened.querySelector("a")).toHaveTextContent("新名字");
    expect(reopened.querySelector("a")).toHaveAttribute("href", "https://example.com/a");
  });

  test("分享文本提取、错误恢复、光标插入中文和表情、编辑与移除", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const editor = await getEditor(renderEditor("前后", undefined, onChange).container);
    await selectEditorText(editor, editor.querySelector("p")!.firstChild!, 1);
    openLinkShortcut(editor);
    const address = await screen.findByLabelText("链接地址");
    const label = screen.getByLabelText("显示文字");
    expect(label).toHaveAttribute("placeholder", "留空使用链接地址");
    fireEvent.change(address, { target: { value: "https://a.com https://b.com" } });
    await user.click(screen.getByRole("button", { name: "插入" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("请只填写一个完整的链接地址");
    expect(editor.querySelector("a")).toBeNull();
    (address as HTMLInputElement).select();
    fireEvent.paste(address, { clipboardData: clipboardData({ text: "分享\nhttps://example.com/a\n点击查看" }) });
    expect(await screen.findByRole("status")).toHaveTextContent("将使用链接：https://example.com/a");
    fireEvent.change(label, { target: { value: " 小岛 🧭 " } });
    await user.click(screen.getByRole("button", { name: "插入" }));
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith("前[小岛 🧭](https://example.com/a)后"));
    await selectEditorText(editor, editor.querySelector("a")!.firstChild!, 1);
    openLinkShortcut(editor);
    const edit = within(await screen.findByRole("dialog", { name: "编辑链接" }));
    expect(edit.getByLabelText("链接地址")).toHaveValue("https://example.com/a");
    expect(edit.getByLabelText("显示文字")).toHaveValue("小岛 🧭");
    fireEvent.change(edit.getByLabelText("链接地址"), { target: { value: "mailto:a@example.com" } });
    await user.click(edit.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith("前[小岛 🧭](mailto:a@example.com)后"));
    await selectEditorText(editor, editor.querySelector("a")!.firstChild!, 0, "小岛 🧭".length);
    openLinkShortcut(editor);
    await user.click(await screen.findByRole("button", { name: "移除链接" }));
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith("前小岛 🧭后"));
    expect(editor.querySelector("a")).toBeNull();
  });
});

test.each([false, true])("链接地址回车后可直接改写预填的显示文字，编辑旧链接=%s", async editing => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  const editor = await getEditor(renderEditor(editing ? "前[旧名](https://example.com/a)后" : "前旧名后", undefined, onChange).container);
  const start = editing ? 0 : 1;
  await selectEditorText(editor, editor.querySelector(editing ? "a" : "p")!.firstChild!, start, start + 2);
  openLinkShortcut(editor);
  const address = await screen.findByLabelText("链接地址");
  const label = screen.getByLabelText<HTMLInputElement>("显示文字");
  await waitFor(() => expect(address).toHaveFocus());
  fireEvent.change(address, { target: { value: "https://example.com/b" } });
  expect(fireEvent.keyDown(address, { key: "Enter", keyCode: 229, isComposing: true })).toBe(false);
  expect(address).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(label).toHaveFocus();
  expect(label.value.slice(label.selectionStart!, label.selectionEnd!)).toBe("旧名");
  expect(editor).toHaveTextContent("前旧名后");
  expect(fireEvent.keyDown(label, { key: "Enter", repeat: true })).toBe(false);
  await user.keyboard("新名");
  expect(label).toHaveValue("新名");
  await user.keyboard("{Enter}");
  await waitFor(() => expect(onChange).toHaveBeenLastCalledWith("前[新名](https://example.com/b)后"));
});

test("改过显示文字再回到地址，下一项不重新选中已写好的名称", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  const editor = await getEditor(renderEditor("前旧名后", undefined, onChange).container);
  await selectEditorText(editor, editor.querySelector("p")!.firstChild!, 1, 3);
  openLinkShortcut(editor);
  const address = await screen.findByLabelText("链接地址");
  const label = screen.getByLabelText<HTMLInputElement>("显示文字");
  await user.clear(label);
  await user.keyboard("新名");
  await user.click(address);
  await user.paste("https://example.com/b");
  await user.keyboard("{Enter}");
  expect(label).toHaveFocus();
  expect(label.selectionStart).toBe(label.selectionEnd);
  expect(label).toHaveValue("新名");
  await user.keyboard("{Enter}");
  await waitFor(() => expect(onChange).toHaveBeenLastCalledWith("前[新名](https://example.com/b)后"));
});

test.each(["链接地址", "显示文字"])("%s组词时点插入或提交表单都不能写入拼音", async field => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  const editor = await getEditor(renderEditor("前旧名后", undefined, onChange).container);
  await selectEditorText(editor, editor.querySelector("p")!.firstChild!, 1, 3);
  openLinkShortcut(editor);
  const address = await screen.findByLabelText("链接地址");
  const label = screen.getByLabelText("显示文字");
  const input = field === "链接地址" ? address : label;
  fireEvent.change(address, { target: { value: "https://example.com/a" } });
  await user.click(input);
  fireEvent.compositionStart(input);
  fireEvent.change(input, { target: { value: field === "链接地址" ? "https://example.com/xin" : "xinm" } });
  const apply = screen.getByRole("button", { name: "插入" });
  await act(async () => {
    fireEvent.click(apply);
    fireEvent.submit(input.closest("form")!);
  });
  expect(editor).toHaveTextContent("前旧名后");
  expect(apply).toBeVisible();
  expect(apply).toBeDisabled();
  fireEvent.compositionEnd(input);
  fireEvent.change(address, { target: { value: "https://example.com/a" } });
  fireEvent.change(label, { target: { value: "新名" } });
  expect(apply).toBeEnabled();
  await user.click(apply);
  await waitFor(() => expect(onChange).toHaveBeenLastCalledWith("前[新名](https://example.com/a)后"));
});

test("编辑现有链接时组词不触发移除，取消仍然可用", async () => {
  const user = userEvent.setup();
  const editor = await getEditor(renderEditor("前[旧名](https://example.com/a)后").container);
  const link = editor.querySelector("a")!;
  await selectEditorText(editor, link.firstChild!, 0, 2);
  openLinkShortcut(editor);
  const label = await screen.findByLabelText("显示文字");
  await user.click(label);
  fireEvent.compositionStart(label);
  expect(screen.getByRole("button", { name: "移除链接" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "保存" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "取消" }));
  await waitFor(() => expect(screen.queryByLabelText("显示文字")).toBeNull());
  expect(editor.querySelector("a")).toHaveTextContent("旧名");
  expect(editor.querySelector("a")).toHaveAttribute("href", "https://example.com/a");
});

test("粘贴多行显示文字只替换选中部分，不把换行两侧的字拼在一起", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  const editor = await getEditor(renderEditor("前旧名后", undefined, onChange).container);
  await selectEditorText(editor, editor.querySelector("p")!.firstChild!, 1, 3);
  openLinkShortcut(editor);
  fireEvent.change(await screen.findByLabelText("链接地址"), { target: { value: "https://example.com/a" } });
  const label = screen.getByLabelText<HTMLInputElement>("显示文字");
  await user.click(label);
  label.setSelectionRange(1, 2);
  await user.paste("一\r\n二\n三");
  expect(label).toHaveValue("旧一 二 三");
  await user.keyboard("{Enter}");
  await waitFor(() => expect(onChange).toHaveBeenLastCalledWith("前[旧一 二 三](https://example.com/a)后"));
});

test.each(["Escape", "取消"])("超链接 %s 恢复原选区，不写入或误提交中文候选", async cancel => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  const editor = await getEditor(renderEditor("前旧名后", undefined, onChange).container);
  await selectEditorText(editor, editor.querySelector("p")!.firstChild!, 1, 3);
  openLinkShortcut(editor);
  const address = await screen.findByLabelText("链接地址");
  fireEvent.change(address, { target: { value: "https://example.com/a" } });
  const label = screen.getByLabelText("显示文字");
  expect(fireEvent.keyDown(label, { key: "Enter", keyCode: 229, isComposing: true })).toBe(false);
  if (cancel === "取消") await user.click(screen.getByRole("button", { name: "取消" }));
  else await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByLabelText("链接地址")).toBeNull());
  expect(editor).toHaveFocus();
  expect(editor).toHaveTextContent("前旧名后");
  expect(editor.querySelector("a")).toBeNull();
  openLinkShortcut(editor);
  expect(await screen.findByLabelText("显示文字")).toHaveValue("旧名");
});

test.each([
  ["https://example.com/a", "", "https://example.com/a", "https://example.com/a"],
  ["https://wenyou.site/join/AbCdEfGh_123-XYZ", "", "/join/AbCdEfGh_123-XYZ", "传送门"],
  ["https://wenyou.site/join/AbCdEfGh_123-XYZ", "小岛", "/join/AbCdEfGh_123-XYZ", "小岛"],
])("超链接地址 %s 文字「%s」确认后重开", async (url, text, href, display) => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  const { container, unmount } = renderEditor("前后", undefined, onChange);
  const editor = await getEditor(container);
  await selectEditorText(editor, editor.querySelector("p")!.firstChild!, 1);
  fireEvent.keyDown(editor, { key: "k", code: "KeyK", metaKey: true });
  const address = await screen.findByLabelText("链接地址");
  await waitFor(() => expect(address).toHaveFocus());
  fireEvent.change(address, { target: { value: url } });
  const label = screen.getByLabelText("显示文字");
  await user.keyboard("{Enter}");
  expect(label).toHaveFocus();
  if (text) fireEvent.change(label, { target: { value: text } });
  await user.keyboard("{Enter}");
  await waitFor(() => expect(editor.querySelector("a")).toHaveAttribute("href", href));
  await waitFor(() => expect(onChange).toHaveBeenCalled());
  const saved = onChange.mock.calls.at(-1)![0];
  if (href.startsWith("/")) expect(saved).toBe("前[" + display + "](" + href + ")后");
  unmount();
  const reopened = await getEditor(renderEditor(saved).container);
  const anchor = reopened.querySelector("a");
  expect(anchor).toHaveAttribute("href", href);
  expect(anchor).toHaveTextContent(display);
  if (href.startsWith("/")) expect(anchor).toHaveAttribute("data-slot", "internal-reference-link");
});

describe("链接边界", () => {
  const portal = "https://wenyou.site/join/AbCdEfGh_123-XYZ";
  const address = "https://example.com/a";

  test.each([
    [address, address, false],
    [address, address, true],
    [portal, "/join/AbCdEfGh_123-XYZ", false],
    [portal, "/join/AbCdEfGh_123-XYZ", true],
  ] as const)("选区两侧空格保存重开后仍在链接外 %s → %s 清空=%s", async (url, href, clear) => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container, unmount } = renderEditor("前 旧名 后", undefined, onChange);
    const editor = await getEditor(container);
    await selectEditorText(editor, editor.querySelector("p")!.firstChild!, 1, 5);
    openLinkShortcut(editor);
    fireEvent.change(await screen.findByLabelText("链接地址"), { target: { value: url } });
    expect(screen.getByLabelText("显示文字")).toHaveValue(" 旧名 ");
    if (clear) await user.clear(screen.getByLabelText("显示文字"));
    await user.click(screen.getByRole("button", { name: "插入" }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const saved = onChange.mock.calls.at(-1)![0];
    expect(saved).toBe("前 [旧名](" + href + ") 后");
    expect(editor.querySelector("p")!.firstChild?.textContent).toBe("前 ");
    expect(editor.querySelector("p")!.lastChild?.textContent).toBe(" 后");
    unmount();
    const reopened = await getEditor(renderEditor(saved).container);
    expect(reopened.querySelector("a")).toHaveAttribute("href", href);
    expect(reopened.querySelector("p")!.firstChild?.textContent).toBe("前 ");
    expect(reopened.querySelector("p")!.lastChild?.textContent).toBe(" 后");
  });

  test.each(["/users/user-peer", "/users/user-peer?identityMode=ACCOUNT", "/users/user-peer?rpIdentityId=c00000000000000000000000b"])(
    "选中站内用户链接时提示只可编辑外链，不展示内部地址 %s",
    async (href) => {
      const editor = await getEditor(renderEditor("前[同名](" + href + ")后").container);
      const link = editor.querySelector("a")!;
      const label = document.createTreeWalker(link, NodeFilter.SHOW_TEXT).nextNode()!;
      await selectEditorText(editor, label, 0, 2);
      openLinkShortcut(editor);
      expect(screen.queryByLabelText("链接地址")).toBeNull();
      expect(link).toHaveAttribute("href", href);
      expect(link).toHaveTextContent("同名");
      expect(toast.error).toHaveBeenLastCalledWith("请选择普通文字或整条外链");
    },
  );

  test("纯空白选区不打开表单", async () => {
    const editor = await getEditor(renderEditor("前 后").container);
    await selectEditorText(editor, editor.querySelector("p")!.firstChild!, 1, 2);
    openLinkShortcut(editor);
    expect(toast.error).toHaveBeenLastCalledWith("请选择普通文字或整条外链");
    expect(screen.queryByLabelText("链接地址")).toBeNull();
  });

  test("传送门显示名含右方括号时保持弹层并允许修正", async () => {
    const user = userEvent.setup();
    const editor = await getEditor(renderEditor("前后").container);
    await selectEditorText(editor, editor.querySelector("p")!.firstChild!, 1);
    openLinkShortcut(editor);
    fireEvent.change(await screen.findByLabelText("链接地址"), { target: { value: portal } });
    const label = screen.getByLabelText("显示文字");
    fireEvent.change(label, { target: { value: "岛]屿" } });
    await user.click(screen.getByRole("button", { name: "插入" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("传送门名称不能包含 ]");
    expect(editor.querySelector("a")).toBeNull();
    fireEvent.change(label, { target: { value: "岛屿" } });
    await user.click(screen.getByRole("button", { name: "插入" }));
    await waitFor(() => expect(editor.querySelector("a")).toHaveTextContent("岛屿"));
  });

  test("相邻同址链接插入和重开后均可独立编辑", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container, unmount } = renderEditor("[甲乙](https://example.com/a)丙丁", undefined, onChange);
    const editor = await getEditor(container);
    await selectEditorText(editor, editor.querySelector("p")!.lastChild!, 0, 2);
    openLinkShortcut(editor);
    fireEvent.change(await screen.findByLabelText("链接地址"), { target: { value: address } });
    await user.click(screen.getByRole("button", { name: "插入" }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const saved = onChange.mock.calls.at(-1)![0];
    expect(saved).toBe("[甲乙](https://example.com/a)[丙丁](https://example.com/a)");
    expect(editor.querySelectorAll("a")).toHaveLength(2);
    unmount();
    const reopened = await getEditor(renderEditor(saved).container);
    await selectEditorText(reopened, reopened.querySelectorAll("a")[1]!.firstChild!, 1);
    openLinkShortcut(reopened);
    expect(await screen.findByLabelText("显示文字")).toHaveValue("丙丁");
  });
});
