import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  onStable: undefined as (() => void) | undefined,
  dispose: vi.fn(),
  startReveal: vi.fn(),
}));

vi.mock("@/lib/discussion-target-reveal", () => ({
  getDiscussionReadingTop: () => 24,
  startDiscussionTargetReveal: (
    targetId: string,
    options: { onStable?: () => void; holdUntilStable?: boolean },
  ) => {
    mocks.onStable = options.onStable;
    mocks.startReveal(targetId, options);
    return { schedule: vi.fn(), dispose: mocks.dispose };
  },
}));

import { DiscussionTargetMask } from "@/components/thread/discussion-target-mask";

function renderMask(overrides: Partial<React.ComponentProps<typeof DiscussionTargetMask>> = {}) {
  const props: React.ComponentProps<typeof DiscussionTargetMask> = {
    targetId: "target-2",
    subject: "楼层",
    loadedIds: ["floor-1"],
    hasNextPage: true,
    isLoading: false,
    isFetchingNextPage: false,
    error: null,
    onLoadMore: vi.fn(),
    onRetry: vi.fn(),
    onBack: vi.fn(),
    children: <div>真实完整列表</div>,
    ...overrides,
  };
  return { ...render(<DiscussionTargetMask {...props} />), props };
}

beforeEach(() => {
  vi.useFakeTimers();
  mocks.onStable = undefined;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("DiscussionTargetMask", () => {
  test("遮罩后逐页查找真实目标，稳定回调前不揭开列表", async () => {
    const view = renderMask();

    expect(screen.getByRole("status", { name: "正在定位目标楼层" })).toBeInTheDocument();
    expect(screen.getByText("真实完整列表").parentElement).toHaveClass("invisible");
    expect(screen.getByText("真实完整列表").parentElement).toHaveAttribute("inert");
    expect(view.props.onLoadMore).toHaveBeenCalledOnce();

    view.rerender(
      <DiscussionTargetMask
        {...view.props}
        loadedIds={["floor-1", "target-2"]}
        hasNextPage={false}
      />,
    );

    expect(mocks.startReveal).toHaveBeenCalledWith(
      "post-target-2",
      expect.objectContaining({ holdUntilStable: true }),
    );
    expect(screen.getByText("真实完整列表").parentElement).toHaveClass("invisible");

    act(() => mocks.onStable?.());
    expect(screen.queryByTestId("discussion-target-mask")).toBeNull();
    expect(screen.getByText("真实完整列表").parentElement).not.toHaveClass("invisible");
  });

  test("揭开后播报定位完成，并在不二次滚动的前提下聚焦真实卡片开头", () => {
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    renderMask({
      loadedIds: ["target-2"],
      hasNextPage: false,
      children: <div id="post-target-2" tabIndex={-1}>真实目标卡片</div>,
    });

    act(() => mocks.onStable?.());
    act(() => vi.advanceTimersByTime(20));

    expect(screen.getByRole("status")).toHaveTextContent("目标楼层已定位");
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(screen.getByText("真实目标卡片"));
  });

  test("减少动态效果下若首帧仍隐藏，待可见再聚焦且只聚焦一次", () => {
    renderMask({
      loadedIds: ["target-2"],
      hasNextPage: false,
      children: <div id="post-target-2" tabIndex={-1} style={{ visibility: "hidden" }}>定位行</div>,
    });
    const target = screen.getByText("定位行");
    const focus = vi.spyOn(target, "focus");
    act(() => mocks.onStable?.());
    act(() => vi.advanceTimersByTime(20));
    expect(focus).not.toHaveBeenCalled();
    target.style.removeProperty("visibility");

    act(() => vi.advanceTimersByTime(100));
    expect(focus).toHaveBeenCalledOnce();
    expect(target).toHaveFocus();
  });

  test.each(["wheel", "pointerdown", "touchstart", "keydown", "focusin"])("揭开后 %s 接管时不抢焦", (event) => {
    renderMask({
      loadedIds: ["target-2"],
      hasNextPage: false,
      children: <div id="post-target-2" tabIndex={-1}>定位行</div>,
    });
    const focus = vi.spyOn(screen.getByText("定位行"), "focus");
    act(() => mocks.onStable?.());
    window.dispatchEvent(new Event(event));
    act(() => vi.advanceTimersByTime(100));
    expect(focus).not.toHaveBeenCalled();
  });

  test("定位中只有背景锁定，输入框、对话框、菜单和组合输入仍能操作", () => {
    renderMask({ isLoading: true });
    render(<>
      <input aria-label="搜索词" />
      <div role="dialog"><button>跳转</button></div>
      <div role="listbox"><div role="option" aria-selected="false">发言者</div></div>
      <div contentEditable suppressContentEditableWarning><span>编辑文本</span></div>
    </>);
    for (const node of [screen.getByRole("textbox"), screen.getByRole("button", { name: "跳转" }),
      screen.getByRole("option"), screen.getByText("编辑文本")]) {
      for (const key of [" ", "ArrowDown", "Home", "End"]) {
        expect(fireEvent.keyDown(node, { key })).toBe(true);
      }
      expect(fireEvent.wheel(node, { deltaY: 120 })).toBe(true);
      expect(fireEvent.touchMove(node)).toBe(true);
    }
    expect(fireEvent.keyDown(document.body, { key: " ", isComposing: true })).toBe(true);
    expect(fireEvent.keyDown(document.body, { key: "Home", ctrlKey: true })).toBe(true);
    const zoom = new WheelEvent("wheel", { bubbles: true, cancelable: true, ctrlKey: true });
    Object.defineProperty(zoom, "ctrlKey", { value: true });
    expect(document.body.dispatchEvent(zoom)).toBe(true);
    expect(fireEvent.keyDown(document.body, { key: "PageDown" })).toBe(false);
    expect(fireEvent.wheel(document.body, { deltaY: 100 })).toBe(false);
    expect(fireEvent.touchMove(document.body)).toBe(false);
  });

  test("定位完成时不能把搜索对话框内的按钮焦点抢走", () => {
    render(<div role="dialog"><button>关闭搜索</button></div>);
    renderMask({
      loadedIds: ["target-2"], hasNextPage: false,
      children: <div id="post-target-2" tabIndex={-1}>定位行</div>,
    });
    const close = screen.getByRole("button", { name: "关闭搜索" });
    close.focus();
    act(() => mocks.onStable?.());
    act(() => vi.advanceTimersByTime(100));
    expect(close).toHaveFocus();
  });

  test("遮罩期间已聚焦外部输入框，揭开后保留输入位置", () => {
    render(<input aria-label="正在输入" />);
    renderMask({
      loadedIds: ["target-2"],
      hasNextPage: false,
      children: <div id="post-target-2" tabIndex={-1}>定位行</div>,
    });
    const input = screen.getByRole("textbox");
    input.focus();
    act(() => mocks.onStable?.());
    act(() => vi.advanceTimersByTime(100));
    expect(input).toHaveFocus();
  });

  test("分页回调变化或重复渲染时同一页只有一个在途请求", async () => {
    let resolvePage: (() => void) | undefined;
    const firstLoad = vi.fn(() => new Promise<void>((resolve) => {
      resolvePage = resolve;
    }));
    const secondLoad = vi.fn(() => new Promise<void>(() => {}));
    const view = renderMask({ onLoadMore: firstLoad });
    expect(firstLoad).toHaveBeenCalledOnce();

    view.rerender(
      <DiscussionTargetMask {...view.props} onLoadMore={secondLoad} />,
    );
    expect(firstLoad).toHaveBeenCalledOnce();
    expect(secondLoad).not.toHaveBeenCalled();

    await act(async () => resolvePage?.());
    expect(firstLoad).toHaveBeenCalledOnce();
    expect(secondLoad).toHaveBeenCalledOnce();
  });

  test("缓存已含目标时仍等待重新校验和错误恢复，不提前稳定揭开", () => {
    const view = renderMask({
      loadedIds: ["target-2"],
      hasNextPage: false,
      validationPending: true,
    });
    expect(mocks.startReveal).not.toHaveBeenCalled();

    view.rerender(
      <DiscussionTargetMask
        {...view.props}
        loadedIds={["target-2"]}
        hasNextPage={false}
        validationPending={false}
        error={new Error("重新校验失败")}
      />,
    );
    expect(mocks.startReveal).not.toHaveBeenCalled();
    expect(screen.getByText("未能定位目标楼层")).toBeInTheDocument();

    view.rerender(
      <DiscussionTargetMask
        {...view.props}
        loadedIds={["target-2"]}
        hasNextPage={false}
        validationPending={false}
        error={null}
      />,
    );
    expect(mocks.startReveal).toHaveBeenCalledOnce();
  });

  test("遮罩期间阻止滚动，五秒后只补充返回入口而不显示加载解释", () => {
    const view = renderMask();
    act(() => vi.advanceTimersByTime(4_900));

    view.rerender(
      <DiscussionTargetMask
        {...view.props}
        loadedIds={["floor-1", "target-2"]}
        hasNextPage={false}
      />,
    );
    const wheel = new WheelEvent("wheel", { cancelable: true });
    window.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(true);

    act(() => vi.advanceTimersByTime(100));
    expect(screen.getByText("正在定位目标楼层…")).toBeInTheDocument();
    expect(screen.queryByText("仍在读取目标附近的讨论，请稍候。")).toBeNull();
    expect(screen.queryByText("正在读取目标附近的讨论。")).toBeNull();
    const backButton = screen.getByRole("button", { name: "返回上一页" });
    const firstSkeleton = view.container.querySelector('[data-slot="skeleton"]');
    expect(backButton).toBeInTheDocument();
    expect(
      backButton.compareDocumentPosition(firstSkeleton!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  test.each(["失败", "慢速"])("%s 时离屏恢复入口只滚入一次，可上翻并保留遮罩", (state) => {
    const slow = state === "慢速";
    const panel = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, window.innerHeight + 650, 200, 40),
    );
    const scroll = vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
    try {
      const view = renderMask({ hasNextPage: false, isLoading: slow });
      if (slow) act(() => vi.advanceTimersByTime(5_000));
      const action = screen.getByRole("button", { name: slow ? "返回上一页" : "重试" });
      expect(action).toHaveFocus();
      expect(scroll).toHaveBeenCalledExactlyOnceWith({ behavior: "instant", block: "center" });
      expect(screen.getByText("真实完整列表").parentElement).toHaveAttribute("inert");
      expect(screen.getByText("真实完整列表").parentElement).toHaveClass("invisible");
      for (const event of [
        new WheelEvent("wheel", { cancelable: true, deltaY: -200 }),
        new Event("touchmove", { cancelable: true }),
        new KeyboardEvent("keydown", { cancelable: true, key: "PageUp" }),
      ]) {
        window.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
      }
      view.rerender(<DiscussionTargetMask {...view.props} isLoading={false} error={new Error("过期")} />);
      act(() => vi.advanceTimersByTime(6_000));
      expect(scroll).toHaveBeenCalledOnce();
      expect(screen.getByRole("button", { name: "返回上一页" })).toBeVisible();
    } finally {
      panel.mockRestore();
      scroll.mockRestore();
    }
  });

  test("超时后重试尚未完成仍能返回，不重复发送请求", async () => {
    let finish!: () => void;
    const onRetry = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    const view = renderMask({ hasNextPage: false, onRetry });
    act(() => vi.advanceTimersByTime(6_000));
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    const back = screen.getByRole("button", { name: "返回上一页" });
    expect(screen.getByRole("button", { name: "重试中…" })).toBeDisabled();
    fireEvent.click(back);
    expect(view.props.onBack).toHaveBeenCalledOnce();
    expect(onRetry).toHaveBeenCalledOnce();
    await act(async () => finish());
    expect(screen.getByRole("button", { name: "重试" })).toBeEnabled();
  });

  test("慢态不抢占正在使用的输入框", () => {
    render(<input aria-label="外部搜索" />);
    const input = screen.getByRole("textbox");
    input.focus();
    renderMask({ isLoading: true });
    act(() => vi.advanceTimersByTime(5_000));
    expect(input).toHaveFocus();
  });

  test("遍历结束仍未找到目标时保留不透明失败态并可重试或返回", async () => {
    const view = renderMask({ hasNextPage: false });

    expect(screen.getByText("未能定位目标楼层")).toBeInTheDocument();
    expect(screen.getByText("真实完整列表").parentElement).toHaveClass("invisible");

    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    await act(async () => Promise.resolve());
    expect(view.props.onRetry).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "返回上一页" }));
    expect(view.props.onBack).toHaveBeenCalledOnce();
  });

  test("没有精确目标时直接呈现普通列表且不启动定位", () => {
    renderMask({ targetId: undefined });

    expect(screen.queryByTestId("discussion-target-mask")).toBeNull();
    expect(screen.getByText("真实完整列表")).toBeVisible();
    expect(mocks.startReveal).not.toHaveBeenCalled();
  });
  test("用户已开始阅读后分页完成不会重新吸附起始目标", () => {
    const view = renderMask({ loadedIds: ["target-2"], hasNextPage: false });
    expect(mocks.startReveal).toHaveBeenCalledOnce();
    act(() => mocks.onStable?.());
    view.rerender(<DiscussionTargetMask {...view.props} isFetchingNextPage />);
    view.rerender(<DiscussionTargetMask {...view.props} loadedIds={["target-2", "next"]} isFetchingNextPage={false} />);
    expect(mocks.startReveal).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("discussion-target-mask")).toBeNull();
  });

});
