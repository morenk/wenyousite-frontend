import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DiscussionJump } from "../discussion-jump";
import { DiscussionPositionBar } from "../discussion-position-bar";
afterEach(cleanup);

describe("精简编号定位", () => {
  test.each(["楼层", "回复"] as const)("空列表和单条%s不摆放无效工具，筛选后的单条例外", (subject) => {
    const props = { subject, maxNumber: 9, onJump: vi.fn(), children: <button>筛选</button> };
    const { rerender } = render(<DiscussionPositionBar {...props} total={0} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    rerender(<DiscussionPositionBar {...props} total={1} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    rerender(<DiscussionPositionBar {...props} total={1} filtered />);
    expect(screen.getByRole("button", { name: "筛选" })).toBeVisible();
    expect(screen.getByRole("button", { name: "跳转到" + subject })).toBeEnabled();
    rerender(<DiscussionPositionBar {...props} total={0} filtered onReturn={vi.fn()} />);
    expect(screen.getByRole("button", { name: "回到刚才" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "筛选" })).toBeEnabled();
  });

  test("键盘打开即可输入，Escape 取消后焦点归还给触发器", async () => {
    const user = userEvent.setup();
    const onJump = vi.fn();
    render(<DiscussionJump subject="楼层" total={12} maxNumber={14} onJump={onJump} />);
    const trigger = screen.getByRole("button", { name: "跳转到楼层" });
    trigger.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.getByRole("textbox", { name: "楼层编号" })).toHaveFocus());
    await user.keyboard("5{Escape}");
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(onJump).not.toHaveBeenCalled();
  });
  test("仅保留编号表单，打开不自动聚焦输入，可用 Enter 跳转", async () => {
    const user = userEvent.setup();
    const onJump = vi.fn().mockResolvedValue(undefined);
    render(<DiscussionJump subject="回复" current={128} maxNumber={3286} total={3285} onJump={onJump} />);
    await user.click(screen.getByRole("button", { name: "跳转到回复" }));
    expect(screen.getByText("当前 #128 · 编号至 #3286")).toBeInTheDocument();
    const input = screen.getByRole("textbox", { name: "回复编号" });
    expect(input).not.toHaveFocus();
    expect(screen.queryByRole("button", { name: /最早|中间|最新/ })).not.toBeInTheDocument();
    await user.type(input, "2800{Enter}");
    await waitFor(() => expect(onJump).toHaveBeenCalledWith(2800, expect.any(AbortSignal)));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
  test.each(["0", "-1", "1.5", "abc", "9007199254740993", "4000"])("非法编号 %s 内联错误且不请求", async (number) => {
    const user = userEvent.setup(); const onJump = vi.fn();
    render(<DiscussionJump subject="楼层" maxNumber={3286} total={3000} compact onJump={onJump} />);
    await user.click(screen.getByRole("button", { name: "跳转到楼层" }));
    await user.type(screen.getByRole("textbox"), number);
    await user.click(screen.getByRole("button", { name: "前往" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(onJump).not.toHaveBeenCalled();
  });
  test("请求失败保留输入与表单，关闭后重新打开清理错误", async () => {
    const user = userEvent.setup(); const onJump = vi.fn().mockRejectedValue(new Error("network"));
    render(<DiscussionJump subject="楼层" maxNumber={20} total={20} current={3} compact onJump={onJump} />);
    expect(screen.getByText("#3")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "跳转到楼层" }));
    await user.type(screen.getByRole("textbox"), "18{Enter}");
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("18");
    await user.click(screen.getByRole("button", { name: "关闭" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "跳转到楼层" }));
    expect(screen.getByRole("textbox")).toHaveValue("");
  });
  test("空讨论入口禁用", () => {
    render(<DiscussionJump subject="回复" maxNumber={0} total={0} onJump={vi.fn()} />);
    expect(screen.getByRole("button", { name: "跳转到回复" })).toBeDisabled();
  });
  test("取消后重开，旧响应不能关闭或污染新面板", async () => {
    const user = userEvent.setup(); let finish!: () => void;
    const onJump = vi.fn().mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    render(<DiscussionJump subject="回复" maxNumber={3000} total={3000} onJump={onJump} />);
    await user.click(screen.getByRole("button", { name: "跳转到回复" }));
    await user.type(screen.getByRole("textbox"), "2000{Enter}");
    await waitFor(() => expect(onJump).toHaveBeenCalledOnce());
    await user.click(screen.getByRole("button", { name: "关闭" }));
    expect(onJump.mock.calls[0][1].aborted).toBe(true);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "跳转到回复" }));
    await user.type(screen.getByRole("textbox"), "128");
    await act(async () => finish());
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("128");
  });

  test("打开面板时立即通知控制器取消旧定位", async () => {
    const user = userEvent.setup(); const onOpen = vi.fn();
    render(<DiscussionJump subject="回复" maxNumber={3000} total={3000} onJump={vi.fn()} onOpen={onOpen} />);
    await user.click(screen.getByRole("button", { name: "跳转到回复" }));
    expect(onOpen).toHaveBeenCalledOnce();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

});

test("一次越过整行回复统计，显示编号入口，跳回行前时收起", () => {
  const observers = new Map<Element, (visible: boolean) => void>();
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private notify: IntersectionObserverCallback) {}
    observe(target: Element) {
      observers.set(target, (visible) => this.notify([{
        target, isIntersecting: visible, boundingClientRect: target.getBoundingClientRect(),
      } as IntersectionObserverEntry], this as unknown as IntersectionObserver));
    }
    disconnect() { observers.clear(); }
  });
  try {
    const { container, unmount } = render(
      <DiscussionPositionBar subject="回复" current={500} total={999} maxNumber={1000} onJump={vi.fn()} />,
    );
    const anchor = container.querySelector('[data-slot="discussion-position-anchor"]')!;
    const row = anchor.nextElementSibling!;
    let top = 440;
    vi.spyOn(row, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, top, 320, 32));
    act(() => observers.get(row)?.(false));
    expect(screen.queryByText("#500")).not.toBeInTheDocument();

    // 统计行从视口下方直接跳到上方，前后均不可见，只有吸顶锚点发生交叉变化。
    top = -460;
    act(() => observers.get(anchor)?.(true));
    expect(screen.getByText("#500")).toBeInTheDocument();
    top = 440;
    act(() => observers.get(anchor)?.(false));
    expect(screen.queryByText("#500")).not.toBeInTheDocument();

    top = -8;
    act(() => observers.get(row)?.(true));
    expect(screen.queryByText("#500")).not.toBeInTheDocument();
    top = -36;
    act(() => observers.get(row)?.(false));
    expect(screen.getByText("#500")).toBeInTheDocument();
    unmount();
    expect(observers.size).toBe(0);
  } finally {
    vi.unstubAllGlobals();
  }
});
