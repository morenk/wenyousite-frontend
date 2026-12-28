import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";

const { mockCard, mockLanes, mockGap } = vi.hoisted(() => ({ mockCard: vi.fn(), mockLanes: vi.fn(), mockGap: vi.fn() }));

vi.mock("@tanstack/react-virtual", () => ({
  useWindowVirtualizer: ({ count, lanes, gap }: { count: number; lanes: number; gap: number }) => {
    mockGap(gap);
    mockLanes(lanes);
    return {
      getVirtualItems: () => Array.from({ length: count }, (_, index) => ({
        key: `item-${index}`,
        index,
        lane: index % lanes,
        start: index * 390,
      })),
      getTotalSize: () => count * 390,
      measureElement: vi.fn(),
    };
  },
}));
vi.mock("@/components/moment/moment-card", () => ({
  MomentCard: ({ moment }: { moment: { id: string; title: string } }) => {
    mockCard(moment.id);
    return <article>{moment.title}</article>;
  },
}));

import { MomentMasonry } from "@/components/moment/moment-masonry";

const item = (id: string) => ({ id, title: `动态 ${id}` });

describe("MomentMasonry", () => {
  beforeAll(() => {
    class ResizeObserverStub {
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  test("去重并只渲染虚拟项，接近末尾时加载下一页", async () => {
    const onLoadMore = vi.fn();
    render(
      <MomentMasonry
        moments={[item("1"), item("1"), item("2")] as never}
        hasNextPage
        onLoadMore={onLoadMore}
      />,
    );

    expect(screen.getByRole("feed", { name: "动态瀑布流" })).toBeInTheDocument();
    expect(screen.getAllByText(/动态 [12]/)).toHaveLength(2);
    expect(new Set(mockCard.mock.calls.map(([id]) => id))).toEqual(new Set(["1", "2"]));
    await waitFor(() => expect(onLoadMore).toHaveBeenCalled());
  });

  test("分别展示加载、失败、空列表和翻页状态", () => {
    const { rerender } = render(<MomentMasonry moments={[]} isLoading />);
    expect(screen.getByRole("status", { name: "正在加载动态" })).toBeInTheDocument();

    rerender(<MomentMasonry moments={[]} error={new Error("offline")} onRetry={vi.fn()} />);
    expect(screen.getByText("动态加载失败")).toBeInTheDocument();

    rerender(<MomentMasonry moments={[]} emptyTitle="暂无便笺" emptyDescription="来写一条" />);
    expect(screen.getByText("暂无便笺")).toBeInTheDocument();

    rerender(<MomentMasonry moments={[item("1")] as never} isFetchingNextPage hasNextPage />);
    expect(screen.getByRole("status")).toHaveTextContent("正在加载更多");
  });

  test("搜索空结果不附带发布引导，调用方仍可提供有效说明", () => {
    const { rerender } = render(<MomentMasonry moments={[]} emptyTitle="没有匹配的动态" />);
    expect(screen.getByText("没有匹配的动态")).toBeInTheDocument();
    expect(screen.queryByText("发布后会显示在这里。")).not.toBeInTheDocument();
    rerender(<MomentMasonry moments={[]} emptyTitle="暂无动态" emptyDescription="仅显示公开内容" />);
    expect(screen.getByText("仅显示公开内容")).toBeInTheDocument();
  });

  test("首屏加载骨架与内容都使用三列", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      width: 648,
      height: 400,
      top: 180,
      left: 396,
      right: 1044,
      bottom: 580,
      x: 396,
      y: 180,
      toJSON: () => ({}),
    });
    const { rerender } = render(<MomentMasonry moments={[]} isLoading />);

    await waitFor(() => {
      const skeleton = screen.getByRole("status", { name: "正在加载动态" });
      expect(skeleton).toHaveClass("grid-cols-3");
      expect(skeleton.children).toHaveLength(6);
      expect(skeleton.getAttribute("style")).toContain("gap: var(--collection-card-gap)");
    });

    rerender(<MomentMasonry moments={[item("1"), item("2")] as never} />);

    await waitFor(() => expect(mockLanes).toHaveBeenLastCalledWith(3));
    expect(mockGap).toHaveBeenLastCalledWith(8);
  });

  test.each([
    [600, 2],
    [520, 2],
    [366, 2],
    [336, 2],
    [296, 2],
    [279, 1],
  ])("容器宽度 %ipx 时使用 %i 列", async (width, lanes) => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      width,
      height: 400,
      top: 180,
      left: 396,
      right: 396 + width,
      bottom: 580,
      x: 396,
      y: 180,
      toJSON: () => ({}),
    });

    render(<MomentMasonry moments={[item("1"), item("2")] as never} />);

    await waitFor(() => expect(mockLanes).toHaveBeenLastCalledWith(lanes));
  });

  test("资料页预览可隐藏无限列表的翻页状态区", () => {
    render(
      <MomentMasonry
        moments={[item("1"), item("2")] as never}
        showPaginationStatus={false}
      />,
    );

    expect(screen.queryByText("没有更多了")).not.toBeInTheDocument();
    expect(screen.queryByText("正在加载更多")).not.toBeInTheDocument();
  });

 test("续页错误保留动态并暂停自动续页，重试成功后恢复", async () => {
   const more = vi.fn();
   const retry = vi.fn();
   const props = { moments: [item("1")] as never, hasNextPage: true, onLoadMore: more, onRetry: retry };
   const { rerender } = render(<MomentMasonry {...props} error={new Error("offline")} />);
   expect(screen.getByText("动态 1")).toBeInTheDocument();
   expect(more).not.toHaveBeenCalled();
   fireEvent.click(screen.getByRole("button", { name: "重试" }));
   expect(retry).toHaveBeenCalledTimes(1);
   rerender(<MomentMasonry {...props} />);
   await waitFor(() => expect(more).toHaveBeenCalled());
   rerender(<MomentMasonry {...props} error={{ code: 40401 }} />);
   expect(screen.queryByText("动态 1")).not.toBeInTheDocument();
 });

});
