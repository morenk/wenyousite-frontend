import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { EDITOR_TOOLBAR_STORAGE_KEY } from "@/lib/editor-toolbar-preference";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, describe, expect, test, vi } from "vitest";
import { MilkdownEditor } from "@/components/editor/milkdown-editor-core";

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: null }),
}));

vi.mock("@/api/hooks/use-save-draft", () => ({
  useSaveDraft: () => ({ mutateAsync: vi.fn() }),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

describe("MilkdownEditor 内联骰子", () => {
  afterAll(async () => {
    // Milkdown 7 初始化完成后仍有 3 秒计时器，等清理回调执行完再销毁 DOM。
    await new Promise((resolve) => setTimeout(resolve, 3_100));
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    localStorage.removeItem(EDITOR_TOOLBAR_STORAGE_KEY);
  });

  test("正文滚动区使用浏览器原生光标，避免虚拟光标重复计算滚动偏移", async () => {
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <MilkdownEditor defaultValue={"第一行\n\n第二行"} />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(container.querySelector(".ProseMirror")).toBeInTheDocument();
    });
    const editor = container.querySelector(".ProseMirror");
    expect(editor).not.toHaveClass("virtual-cursor-enabled");
    expect(editor?.querySelector(".prosemirror-virtual-cursor")).toBeNull();
  });

  test("宽栏骰子按钮直接打开插入弹窗", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1280 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MilkdownEditor defaultValue="测试正文" />
      </QueryClientProvider>,
    );

    const diceButton = await screen.findByRole("button", { name: "骰子" });
    vi.spyOn(diceButton, "getBoundingClientRect").mockReturnValue({
      x: 320,
      y: 20,
      top: 20,
      right: 352,
      bottom: 52,
      left: 320,
      width: 32,
      height: 32,
      toJSON: () => ({}),
    });
    fireEvent.pointerDown(diceButton);

    await waitFor(() => {
      const dialog = screen.getByRole("dialog", { name: "插入骰子" });
      expect(dialog).toBeInTheDocument();
      expect(dialog.parentElement).toBe(document.body);
      expect(dialog).toHaveClass("fixed", "z-[var(--layer-nested-popup)]");
      expect(dialog).toHaveStyle({ top: "58px", left: "32px" });
    });
  });

  test("结构化输入数量、d100 与正修正后输出规范骰子节点", async () => {
    const onChange = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MilkdownEditor defaultValue="玛利亚发财的概率：" onChange={onChange} />
      </QueryClientProvider>,
    );

    fireEvent.pointerDown(await screen.findByRole("button", { name: "骰子" }));
    fireEvent.change(await screen.findByLabelText("骰子数"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("修正"), { target: { value: "3" } });
    fireEvent.click(await screen.findByRole("button", { name: "d100" }));
    expect(screen.getByText("2d100+3 = ?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "插入" }));

    await waitFor(() => {
      expect(screen.getByRole("note", { name: "骰子 2d100+3，待掷" })).toHaveTextContent(
        "2d100+3 = ?",
      );
      expect(onChange).toHaveBeenCalled();
    });

    const markdown = onChange.mock.calls.at(-1)?.[0] as string;
    expect(markdown).toContain("玛利亚发财的概率：");
    expect(markdown).toMatch(/\[\[dice:v1:[0-9a-f-]{36}:2d100\+3\]\]/u);
    expect(markdown).not.toMatch(/\n$/u);
    expect(markdown).not.toContain("\\[\\[dice:v1:");
  });

  test("父表单重渲染后仍把骰子内容交给最新 onChange", async () => {
    const client = new QueryClient();
    const firstOnChange = vi.fn();
    const latestOnChange = vi.fn();
    const view = render(
      <QueryClientProvider client={client}>
        <MilkdownEditor defaultValue="正文" onChange={firstOnChange} />
      </QueryClientProvider>,
    );
    await screen.findByRole("button", { name: "骰子" });

    view.rerender(
      <QueryClientProvider client={client}>
        <MilkdownEditor defaultValue="正文" onChange={latestOnChange} />
      </QueryClientProvider>,
    );
    fireEvent.pointerDown(screen.getByRole("button", { name: "骰子" }));
    fireEvent.click(await screen.findByRole("button", { name: "d20" }));
    fireEvent.click(screen.getByRole("button", { name: "插入" }));

    await waitFor(() => expect(latestOnChange).toHaveBeenCalled());
  });

  test("编辑已发布正文时显示紧凑总计且仍保持选择型原子语义", async () => {
    const nodeId = "550e8400-e29b-41d4-a716-446655440000";
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MilkdownEditor
          defaultValue={`结果 [[dice:v1:${nodeId}:2d50]]`}
          diceRolls={[{
            nodeId,
            notation: "2d50",
            results: [33, 48],
            modifier: 0,
            total: 81,
          }]}
        />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole("note", {
      name: "骰子 2d50，总计 81",
    })).toHaveTextContent("2d50 = 81");
  });

  async function setup(initialValue = "前旧名后") {
    const client = new QueryClient();
    const onChange = vi.fn();
    const parentSubmit = vi.fn();
    const renderEditor = (value: string, disabled = false) => (
      <QueryClientProvider client={client}>
        <form onSubmit={event => { event.preventDefault(); parentSubmit(); }}>
          <MilkdownEditor key={value} defaultValue={value} onChange={onChange} disabled={disabled} />
          <input aria-label="其他输入" />
        </form>
      </QueryClientProvider>
    );
    const rendered = render(renderEditor(initialValue));
    const user = userEvent.setup();
    const diceButton = await screen.findByRole("button", { name: "骰子" });
    const editor = rendered.container.querySelector<HTMLElement>(".ProseMirror")!;
    const open = async () => {
      await user.click(diceButton);
      return screen.findByRole("dialog", { name: "插入骰子" });
    };
    return {
      user, onChange, parentSubmit, open, editor, diceButton,
      rerender: (value: string, disabled = false) => rendered.rerender(renderEditor(value, disabled)),
    };
  }

  function fill(label: string, value: string) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }

  function selected() {
    const input = document.activeElement as HTMLInputElement;
    return input.value.substring(input.selectionStart!, input.selectionEnd!);
  }

  async function select(editor: HTMLElement, start: number, end = start) {
    editor.focus();
    const text = editor.querySelector("p")!.firstChild!;
    const range = document.createRange();
    range.setStart(text, start);
    range.setEnd(text, end);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
    await new Promise(resolve => setTimeout(resolve, 30));
  }

  test("从数量全选开始，回车逐项前进，空修正按零且不提交父表单", async () => {
    const { user, open, parentSubmit, editor, onChange } = await setup();
    await select(editor, 1, 3);
    await open();
    const quantity = screen.getByLabelText("骰子数");
    expect(quantity).toHaveFocus();
    expect(selected()).toBe("1");
    await user.keyboard("2{Enter}");
    expect(screen.getByLabelText("面数")).toHaveFocus();
    expect(selected()).toBe("20");
    await user.keyboard("6{Enter}");
    expect(screen.getByLabelText("修正")).toHaveFocus();
    expect(selected()).toBe("0");
    await user.keyboard("{Backspace}");
    expect(screen.getByText("2d6 = ?")).toBeVisible();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByLabelText("修正")).not.toBeInTheDocument());
    expect(parentSubmit).not.toHaveBeenCalled();
    expect(editor).toHaveFocus();
    expect(editor).toHaveTextContent("前2d6 = ?后");
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(
      expect.stringMatching(/^前\[\[dice:v1:[0-9a-f-]{36}:2d6\]\]后$/u),
    ));
    const saved = onChange.mock.calls.at(-1)![0] as string;
    await user.keyboard("{Control>}z{/Control}");
    await waitFor(() => expect(editor).toHaveTextContent("前旧名后"));
    expect(document.getSelection()!.toString()).toBe("旧名");
    await user.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(saved));
    expect(editor).toHaveTextContent("前2d6 = ?后");
  });

  test.each(["Escape", "取消", "外部"])("%s 取消只丢弃临时值，重开恢复上次成功的规范值", async how => {
    const { user, open, editor, onChange } = await setup();
    await open();
    fill("骰子数", "02");
    fill("面数", "8");
    fill("修正", "+003");
    await user.click(screen.getByRole("button", { name: "d100" }));
    expect(screen.getByText("2d100+3 = ?")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "插入" }));
    await waitFor(() => expect(editor).toHaveFocus());
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    onChange.mockClear();
    await open();
    fill("骰子数", "4");
    fill("修正", "-7");
    await user.click(screen.getByRole("button", { name: "d6" }));
    if (how === "Escape") await user.keyboard("{Escape}");
    else if (how === "取消") await user.click(screen.getByRole("button", { name: "取消" }));
    else await user.click(screen.getByLabelText("其他输入"));
    expect(screen.queryByLabelText("修正")).toBeNull();
    expect(how === "外部" ? screen.getByLabelText("其他输入") : editor).toHaveFocus();
    expect(onChange).not.toHaveBeenCalled();
    await open();
    expect(screen.getByLabelText("骰子数")).toHaveValue("2");
    expect(screen.getByLabelText("面数")).toHaveValue("100");
    expect(screen.getByLabelText("修正")).toHaveValue("3");
  });

  test("错误保留原始输入，聚焦首错，修正后清除错误", async () => {
    const { user, open, parentSubmit, onChange } = await setup();
    await open();
    fill("骰子数", "2.5");
    fill("面数", "1e2");
    fill("修正", "10001");
    await user.click(screen.getByRole("button", { name: "插入" }));
    const quantity = screen.getByLabelText("骰子数");
    await waitFor(() => expect(quantity).toHaveFocus());
    expect(quantity).toHaveValue("2.5");
    expect(screen.getByText("需为 1～100")).toBeVisible();
    expect(quantity).toHaveAccessibleDescription(/骰子数\s*需为 1～100/u);
    expect(screen.getByLabelText("面数")).toHaveAccessibleDescription(/面数\s*需为 2～1000/u);
    expect(screen.getByLabelText("修正")).toHaveAccessibleDescription(/修正\s*需为 -10000～10000/u);
    expect(parentSubmit).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    fill("骰子数", "3");
    fill("修正", "-5");
    await user.click(screen.getByRole("button", { name: "d8" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(screen.getByText("3d8-5 = ?")).toBeVisible();
  });

  test("保存后重新打开同一节点，保留其标识和前后文字，新会话从默认参数开始", async () => {
    const { open, user, editor, onChange, rerender } = await setup();
    await select(editor, 1, 3);
    await open();
    fill("骰子数", "02");
    fill("面数", "006");
    fill("修正", "-07");
    await user.click(screen.getByRole("button", { name: "插入" }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const saved = onChange.mock.calls.at(-1)![0] as string;
    const nodeId = editor.querySelector('[data-type="dice_inline"]')?.getAttribute("data-node-id");
    expect(saved).toBe(`前[[dice:v1:${nodeId}:2d6-7]]后`);
    rerender(saved);
    const note = await screen.findByRole("note", { name: "骰子 2d6-7，待掷" });
    expect(note).toHaveAttribute("data-node-id", nodeId);
    expect(note.closest(".ProseMirror")).toHaveTextContent("前2d6-7 = ?后");
    await user.click(await screen.findByRole("button", { name: "骰子" }));
    expect(await screen.findByLabelText("骰子数")).toHaveValue("1");
    expect(screen.getByLabelText("面数")).toHaveValue("20");
    expect(screen.getByLabelText("修正")).toHaveValue("0");
  });

  test("已有 20 个节点时提示上限且不能再插入", async () => {
    const content = Array.from({ length: 20 }, () => `[[dice:v1:${crypto.randomUUID()}:1d20]]`).join(" ");
    const { open, user, onChange, editor } = await setup(content);
    await open();
    expect(screen.getByText("20/20")).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent("已达到每帖 20 个骰子上限");
    expect(screen.getByRole("button", { name: "插入" })).toBeDisabled();
    await user.keyboard("{Enter}{Enter}{Enter}");
    expect(screen.getByRole("dialog", { name: "插入骰子" })).toBeVisible();
    expect(editor.querySelectorAll('[data-type="dice_inline"]')).toHaveLength(20);
    expect(onChange).not.toHaveBeenCalled();
  });

  test("上限期间原光标未移动，撤销一颗骰子后面板恢复可插入", async () => {
    const content = "前后" + Array.from({ length: 19 }, () => `[[dice:v1:${crypto.randomUUID()}:1d20]]`).join(" ");
    const { open, user, editor } = await setup(content);
    await select(editor, 1);
    await open();
    await user.click(screen.getByRole("button", { name: "插入" }));
    await waitFor(() => expect(editor.querySelectorAll('[data-type="dice_inline"]')).toHaveLength(20));
    await select(editor, 1);
    await open();
    const insert = screen.getByRole("button", { name: "插入" });
    expect(insert).toBeDisabled();
    editor.focus();
    fireEvent.keyDown(editor, { key: "z", code: "KeyZ", ctrlKey: true });
    await waitFor(() => expect(editor.querySelectorAll('[data-type="dice_inline"]')).toHaveLength(19));
    expect(screen.getByText("19/20")).toBeVisible();
    expect(insert).toBeEnabled();
    fill("骰子数", "3");
    await user.click(insert);
    await waitFor(() => expect(editor).toHaveTextContent(/^前3d20 = \?后/u));
    expect(editor.querySelectorAll('[data-type="dice_inline"]')).toHaveLength(20);
  });

  test("正文重新开始输入法组合时丢弃面板，不沿用组合前的选区", async () => {
    const { open, editor, onChange } = await setup();
    await open();
    fill("修正", "9");
    editor.focus();
    fireEvent.compositionStart(editor);
    expect(screen.queryByLabelText("修正")).toBeNull();
    fireEvent.compositionEnd(editor);
    expect(onChange).not.toHaveBeenCalled();
  });

  test("输入法组合回车不会误插入，正文转只读后不能提交旧表单", async () => {
    const { open, editor, parentSubmit, onChange, rerender } = await setup();
    await open();
    expect(fireEvent.keyDown(screen.getByLabelText("修正"), {
      key: "Enter", isComposing: true, keyCode: 229,
    })).toBe(false);
    rerender("前旧名后", true);
    await waitFor(() => expect(screen.queryByLabelText("修正")).toBeNull());
    expect(editor).toHaveTextContent("前旧名后");
    expect(onChange).not.toHaveBeenCalled();
    expect(parentSubmit).not.toHaveBeenCalled();
  });

  test("面板打开后选区移动，不使用陈旧范围插入", async () => {
    const { user, open, editor, onChange } = await setup();
    await select(editor, 1, 3);
    await open();
    editor.focus();
    fireEvent.keyDown(editor, { key: "a", code: "KeyA", ctrlKey: true });
    await user.click(screen.getByRole("button", { name: "插入" }));
    await waitFor(() => expect(screen.queryByLabelText("修正")).toBeNull());
    expect(editor).toHaveTextContent("前旧名后");
    expect(toast.error).toHaveBeenCalledWith("正文已发生变化，请重新选择文字");
    expect(onChange).not.toHaveBeenCalled();
  });

  test("默认主栏通过方向键到达骰子，空格打开，Tab 不穿过整排按钮", async () => {
    const { user, diceButton, editor, onChange } = await setup();
    await select(editor, 1, 3);
    const heading = screen.getByRole("button", { name: "切换正文样式" });
    expect(diceButton).toHaveAttribute("tabindex", "-1");
    heading.focus();
    await user.keyboard("{ArrowRight}");
    expect(heading).not.toHaveFocus();
    await user.keyboard("{Home}");
    expect(heading).toHaveFocus();
    const tools = document.querySelectorAll(".milkdown-top-bar [data-editor-tool]");
    for (let i = 0; i < tools.length && document.activeElement !== diceButton; i++) {
      await user.keyboard("{ArrowRight}");
    }
    expect(diceButton).toHaveFocus();
    await user.keyboard(" ");
    expect(await screen.findByLabelText("骰子数")).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(editor).toHaveFocus();
    expect(document.getSelection()!.toString()).toBe("旧名");
    expect(onChange).not.toHaveBeenCalled();
    heading.focus();
    await user.tab();
    expect(document.activeElement?.closest(".milkdown-top-bar")).toBeNull();
  });

  test("自定义主栏键盘打开，取消恢复选区且不改变正文", async () => {
    localStorage.setItem(EDITOR_TOOLBAR_STORAGE_KEY, JSON.stringify({
      version: 1, primary: ["dice", "bold"], more: [],
    }));
    const { user, diceButton, editor, onChange } = await setup();
    await waitFor(() => expect(diceButton).toHaveAttribute("tabindex", "0"));
    await select(editor, 1, 3);
    diceButton.focus();
    await user.keyboard("{Enter}");
    await screen.findByLabelText("修正");
    await user.keyboard("{Escape}");
    expect(editor).toHaveFocus();
    expect(document.getSelection()!.toString()).toBe("旧名");
    expect(onChange).not.toHaveBeenCalled();
  });

  test("窄栏更多与直达操作一致，切换正文重置上次插入值", async () => {
    const { user, rerender, editor } = await setup();
    const toolbar = document.querySelector<HTMLElement>(".milkdown-top-bar")!;
    Object.defineProperty(toolbar, "clientWidth", { configurable: true, value: 320 });
    Object.defineProperty(toolbar, "scrollWidth", {
      configurable: true, get: () => toolbar.dataset.editorDensity === "compact" ? 300 : 760,
    });
    fireEvent.resize(window);
    await waitFor(() => expect(toolbar).toHaveAttribute("data-editor-density", "compact"));
    await select(editor, 1, 3);
    screen.getByRole("button", { name: "切换正文样式" }).focus();
    await user.keyboard("{End}");
    expect(screen.getByRole("button", { name: "更多" })).toHaveFocus();
    await user.keyboard("{Enter}");
    const menu = await screen.findByRole("menu", { name: "更多正文格式" });
    await waitFor(() => expect(menu).toHaveFocus());
    const dice = screen.getByRole("menuitem", { name: "骰子" });
    const buttons = menu.querySelectorAll("button");
    for (let i = 0; i < buttons.length && document.activeElement !== dice; i++) {
      await user.keyboard("{ArrowRight}");
    }
    expect(dice).toHaveFocus();
    await user.keyboard("{Enter}");
    await screen.findByLabelText("骰子数");
    fill("骰子数", "3");
    await user.click(screen.getByRole("button", { name: "d6" }));
    await user.click(screen.getByRole("button", { name: "插入" }));
    await waitFor(() => expect(editor).toHaveTextContent("前3d6 = ?后"));
    rerender("切换正文");
    await screen.findByText("切换正文");
    await user.click(await screen.findByRole("button", { name: "骰子" }));
    expect(await screen.findByText("1d20 = ?")).toBeVisible();
  });

  test("视口缩窄、软键盘收起可用高度时，面板保持可操作且不丢输入", async () => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const resize = (w: number, h: number) => {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: w });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: h });
      fireEvent.resize(window);
    };
    try {
      resize(1280, 800);
      const { open, diceButton } = await setup();
      vi.spyOn(diceButton, "getBoundingClientRect").mockReturnValue(
        new DOMRect(850, 300, 32, 32),
      );
      const dialog = await open();
      fill("修正", "32");
      resize(320, 260);
      await waitFor(() => expect(dialog).toHaveStyle({
        top: "8px", left: "8px", maxWidth: "304px", maxHeight: "244px",
      }));
      expect(screen.getByLabelText("修正")).toHaveValue("32");
    } finally {
      resize(width, height);
    }
  });

  test("两个编辑器之间切换骰子入口，不保留别处的面板或临时参数", async () => {
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MilkdownEditor defaultValue="甲" />
        <MilkdownEditor defaultValue="乙" />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getAllByRole("button", { name: "骰子" })).toHaveLength(2));
    const [first, second] = screen.getAllByRole("button", { name: "骰子" });
    await user.click(first!);
    fill("修正", "-12");
    await user.click(second!);
    expect(screen.getAllByRole("dialog", { name: "插入骰子" })).toHaveLength(1);
    expect(screen.getByLabelText("修正")).toHaveValue("0");
    await user.click(second!);
    expect(screen.queryByLabelText("修正")).toBeNull();
  });
});
