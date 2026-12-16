import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { PostData } from "@/api/hooks/use-floors";
import { FloorList } from "@/components/thread/floor-list";

const { mockUseInfiniteScroll } = vi.hoisted(() => ({
  mockUseInfiniteScroll: vi.fn(),
}));

const virtual = vi.hoisted(() => ({ props: vi.fn() }));
vi.mock("@/components/shared/discussion-virtual-list", () => ({
  DiscussionVirtualList: (props: { items: PostData[]; numberOf: (item: PostData) => number; renderItem: (item: PostData) => React.ReactNode }) => {
    virtual.props(props);
    return <>{props.items.map((item) => <div key={item.id} data-number={props.numberOf(item)}>{props.renderItem(item)}</div>)}</>;
  },
}));

vi.mock("@/hooks/use-infinite-scroll", () => ({
  useInfiniteScroll: (...args: unknown[]) => mockUseInfiniteScroll(...args),
}));

vi.mock("@/components/thread/floor-card", () => ({
  FloorCard: ({ floor }: {
    floor: { id: string };
  }) => (
    <div data-testid="floor" id={`post-${floor.id}`}>
      {floor.id}
    </div>
  ),
}));

const floors = [{ id: "p1" }, { id: "p2" }] as PostData[];

function renderList(overrides: Partial<React.ComponentProps<typeof FloorList>> = {}) {
  const props: React.ComponentProps<typeof FloorList> = {
    floors,
    hasNextPage: false,
    isFetchingNextPage: false,
    isLoading: false,
    error: null,
    onLoadMore: vi.fn(),
    onRetry: vi.fn(),
    ...overrides,
  };
  return { ...render(<FloorList {...props} />), props };
}

beforeEach(() => {
  mockUseInfiniteScroll.mockReturnValue(vi.fn());
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("FloorList", () => {
  test("加载、错误和空态互斥显示", async () => {
    const user = userEvent.setup();
    const loading = renderList({ isLoading: true });
    expect(screen.getByRole("status", { name: "正在加载楼层" })).toBeInTheDocument();
    expect(loading.container.querySelector('[data-slot="skeleton"]')).toBeInTheDocument();
    loading.unmount();

    const error = renderList({ floors: [], error: new Error("network") });
    expect(screen.getByText("加载失败")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(error.props.onRetry).toHaveBeenCalledOnce();
    error.unmount();

    renderList({ floors: [] });
    expect(screen.getByText("暂无回复")).toBeInTheDocument();
  });

  test("置顶楼层显示在普通楼层前，且保留接口返回顺序", () => {
    renderList({
      floors: [
        { id: "floor-2", pinnedAt: null },
        { id: "pinned-1", pinnedAt: "2026-01-02T00:00:00Z" },
        { id: "pinned-2", pinnedAt: "2026-01-03T00:00:00Z" },
      ] as PostData[],
    });

    expect(screen.getByTestId("pinned-floors")).toBeInTheDocument();
    expect(screen.getAllByTestId("floor").map((card) => card.textContent)).toEqual([
      "pinned-1",
      "pinned-2",
      "floor-2",
    ]);
  });

  test("把分页状态和加载回调交给无限滚动 hook", () => {
    const onLoadMore = vi.fn();
    renderList({ hasNextPage: true, isFetchingNextPage: true, onLoadMore });

    expect(mockUseInfiniteScroll).toHaveBeenCalledWith({
      hasNextPage: true,
      isFetchingNextPage: true,
      onLoadMore,
    });
    expect(document.querySelector(".animate-spin")).toBeInTheDocument();
    fireEvent.scroll(window);
  });

  test("精确目标遮罩定位期间停用列表哨兵，避免同一页重复加载", () => {
    const onLoadMore = vi.fn();
    renderList({
      hasNextPage: true,
      onLoadMore,
      targetFloorId: "p2",
    });

    expect(mockUseInfiniteScroll).toHaveBeenCalledWith({
      hasNextPage: false,
      isFetchingNextPage: false,
      onLoadMore,
    });
    expect(screen.getByTestId("discussion-target-mask")).toBeInTheDocument();
    expect(onLoadMore).not.toHaveBeenCalled();
  });

  test("最后一页不渲染多余的结束占位", () => {
    const { container } = renderList();
    expect(screen.queryByText("没有更多了")).toBeNull();
    expect(container.querySelector('[data-slot="floor-list-sentinel"]')).toBeNull();
  });
  test("窗口置顶去重，当前阅读位置优先实际可见的置顶条目", () => {
    const pin = { id: "p9", floorNumber: 9, pinnedAt: "2026-01-01" } as PostData;
    const ordinary = { id: "p1", floorNumber: 1 } as PostData;
    const onPosition = vi.fn(); const onLoadPrevious = vi.fn();
    renderList({ windowed: true, floors: [pin, ordinary], pinnedItems: [pin], onPosition, onLoadPrevious });
    expect(screen.getAllByTestId("floor").map((node) => node.textContent)).toEqual(["p9", "p1"]);
    const node = document.getElementById("post-p9")!;
    vi.spyOn(node, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 32, 400, 100));
    act(() => virtual.props.mock.calls.at(-1)![0].onPosition({ id: "p1", number: 1, offset: 200 }));
    expect(onPosition).toHaveBeenLastCalledWith({ id: "p9", number: 9, offset: 8 });
    virtual.props.mock.calls.at(-1)![0].onBefore();
    expect(onLoadPrevious).not.toHaveBeenCalled();
    vi.spyOn(node, "getBoundingClientRect").mockReturnValue(new DOMRect(0, -200, 400, 100));
    act(() => virtual.props.mock.calls.at(-1)![0].onPosition({ id: "p1", number: 1, offset: 0 }));
    expect(onPosition).toHaveBeenLastCalledWith({ id: "p1", number: 1, offset: 0 });
    virtual.props.mock.calls.at(-1)![0].onBefore();
    expect(onLoadPrevious).toHaveBeenCalledOnce();
  });
  test("阅读线进入普通楼层后不再逐帧测量已经离屏的置顶区", () => {
    const pin = { id: "pin", floorNumber: 5 } as PostData;
    const onPosition = vi.fn();
    renderList({ windowed: true, pinnedItems: [pin], onPosition });
    const measure = vi.spyOn(document.getElementById("post-pin")!, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, 15, 400, 100));
    const sample = virtual.props.mock.calls.at(-1)![0].onPosition;
    sample({ id: "p1", number: 1, viewportTop: 143, offset: 80 });
    expect(onPosition).toHaveBeenLastCalledWith({ id: "pin", number: 5, offset: -48 });
    sample({ id: "p1", number: 1, viewportTop: 13, offset: -50 });
    expect(measure).toHaveBeenCalledOnce();
    expect(onPosition).toHaveBeenLastCalledWith(expect.objectContaining({ id: "p1", offset: -50 }));
  });

  test("窗口网络失败保留正文可重试，内容失效则不保留正文", async () => {
    const user = userEvent.setup();
    const view = renderList({ windowed: true, error: new Error("network") });
    expect(screen.getAllByTestId("floor")).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(view.props.onRetry).toHaveBeenCalledOnce();
    view.unmount();
    renderList({ windowed: true, error: { code: 40403 } });
    expect(screen.queryByTestId("floor")).not.toBeInTheDocument();
  });

});
