import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authInitialized: true,
  threadPaused: false,
  threadFetching: false,
  staleDirectory: false,
  resolveBody: vi.fn(),
  disabledRefetch: vi.fn(),
  targetQuery: vi.fn(),
  parentQuery: vi.fn(),
  useFloors: vi.fn(),
  latest: vi.fn(),
  locate: vi.fn(),
  prepareFirstPage: vi.fn(),
  mount: vi.fn(),
  setCoordinate: vi.fn(),
  routerPush: vi.fn(),
  routerReplace: vi.fn(),
  routerBack: vi.fn(),
  closeComposer: vi.fn().mockResolvedValue(true),
  clearPost: vi.fn(),
  clearThread: vi.fn(),
  scrollIntoView: vi.fn(),
}));

let initialPostId: string | null = "floor-42";
let initialSubthreadId: string | null = null;

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "thread-1" }),
  useRouter: () => ({
    push: mocks.routerPush,
    replace: mocks.routerReplace,
    back: mocks.routerBack,
  }),
}));

vi.mock("nuqs", () => {
  const parser = {
    withDefault: () => parser,
    withOptions: () => parser,
  };
  return {
    parseAsString: parser,
    parseAsStringLiteral: () => parser,
    useQueryStates: () => {
      const [coordinate, setCoordinate] = React.useState({
        order: "OLDEST",
        post: initialPostId,
        subthread: initialSubthreadId,
      });
      return [
        coordinate,
        async (next: { post?: string | null; subthread?: string | null }, options?: unknown) => {
          mocks.setCoordinate(next, options);
          setCoordinate((current) => ({ ...current, ...next }));
        },
      ];
    },
  };
});

vi.mock("@/api/hooks/use-thread-detail", () => ({
  useResolveThreadSubthread: () => mocks.resolveBody,
  useThreadDetail: () => {
    React.useEffect(() => { mocks.mount(); }, []);
    return {
      data: mocks.authInitialized ? {
        id: "thread-1",
        title: "主题标题",
        ownerId: "owner-1",
        defaultSubthreadId: "sub-1",
        published: true,
        _count: { posts: 2 },
        subthreads: [
          { id: "sub-1", title: "默认子贴", _count: { posts: 1 } },
          ...(mocks.staleDirectory ? [] : [{ id: "sub-2", title: "剧情子贴", _count: { posts: 1 } }]),
        ],
      } : undefined,
      isLoading: false,
      isFetching: mocks.threadFetching,
      isPaused: mocks.threadPaused,
      isFetchedAfterMount: !mocks.threadPaused && !mocks.threadFetching,
      error: null,
      refetch: vi.fn(),
    };
  },
}));

vi.mock("@/api/hooks/use-post", () => ({
  usePost: (id?: string) => {
    if (id === "floor-parent") return mocks.parentQuery();
    if (id) return mocks.targetQuery();
    return { ...readyQuery(undefined), refetch: mocks.disabledRefetch };
  },
}));

vi.mock("@/api/hooks/use-floors", () => ({
  useFloors: (subthreadId?: string) => mocks.useFloors(subthreadId),
  usePrefetchFloors: () => vi.fn(),
}));

vi.mock("@/api/hooks/use-discussion-window", () => ({
  useFloorWindow: (subthreadId?: string) => ({ ...mocks.useFloors(subthreadId), total: 2, maxNumber: 42, pinnedItems: [], viewerScope: "anonymous", locate: mocks.locate, prepareFirstPage: mocks.prepareFirstPage, fetchPreviousPage: vi.fn(), hasPreviousPage: false, isFetchingPreviousPage: false }),
}));

vi.mock("@/api/hooks/use-discussion-authors", () => ({
  useFloorAuthors: () => ({
    data: [],
    isLoading: false,
    isError: false,
    isSuccess: true,
    refetch: vi.fn(),
  }),
}));

vi.mock("@/api/hooks/use-content-access-cache", () => ({
  useContentAccessCache: () => ({
    clearPost: mocks.clearPost,
    clearThread: mocks.clearThread,
  }),
}));

vi.mock("@/api/hooks/use-latest-thread-post", () => ({
  useLatestThreadPost: () => ({ mutateAsync: mocks.latest, isPending: false }),
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: null, isInitialized: mocks.authInitialized }),
}));

vi.mock("@/components/thread/thread-composer-context", () => ({
  ThreadComposerProvider: ({ children }: { children: React.ReactNode }) => children,
  useThreadComposerSession: () => ({ close: mocks.closeComposer }),
}));

vi.mock("@/components/thread/thread-permissions-context", () => ({
  ThreadPermissionsProvider: ({ children }: { children: React.ReactNode }) => children,
  useThreadPermissions: () => {
    const [authorFilter, setAuthorFilter] = React.useState<{ subthreadId: string; authorId: string }>();
    return { isThreadManager: false, authorFilter, setAuthorFilter };
  },
}));

vi.mock("@/components/thread/discussion-target-mask", () => ({
  DiscussionTargetRouteFallback: () => <div>正在定位目标楼层…</div>,
}));

vi.mock("@/components/thread/thread-reading-bar", () => ({
  ThreadReadingBar: () => null,
}));
vi.mock("@/components/thread/thread-detail-header", () => ({
  ThreadDetailHeader: ({ children, onJumpToLatest, onSearch }: {
    children: React.ReactNode; onJumpToLatest: () => void; onSearch: () => void;
  }) => (
    <div>
      <button onClick={onJumpToLatest}>跳到最新发言</button>
      <button onClick={onSearch}>搜索本帖</button>
      {children}
    </div>
  ),
}));
vi.mock("@/components/thread/subthread-body", () => ({
  SubthreadBody: ({ subthread, ref }: { subthread: { title: string }; ref?: React.Ref<HTMLElement> }) =>
    <section ref={ref} tabIndex={-1}>{subthread.title}</section>,
}));
vi.mock("@/components/thread/floor-list-controls", () => ({
  FloorListControls: ({ order, onOrderChange }: { order: string; onOrderChange: (next: string) => void }) => (
    <button aria-label="楼层排序" aria-pressed={order === "NEWEST"}
      onClick={() => onOrderChange(order === "NEWEST" ? "OLDEST" : "NEWEST")}>楼层控制行</button>
  ),
}));
vi.mock("@/components/thread/floor-list", () => ({
  FloorList: ({ floors, isLoading, targetFloorId, onTargetRetry }: {
    onTargetRetry: () => Promise<unknown>;
    floors: Array<{ content: string }>;
    isLoading: boolean;
    targetFloorId?: string;
  }) => (
    <div data-testid="floor-list" data-loading={isLoading} data-target={targetFloorId}>
      {floors.map((floor) => floor.content).join("|")}
      <button onClick={() => void onTargetRetry()}>重试定位</button>
    </div>
  ),
}));
vi.mock("@/components/thread/thread-post-search", () => ({
  ThreadPostSearch: ({ onSelect, onClose, onQueryChange }: {
    onSelect: (post: unknown, event: React.MouseEvent) => void;
    onClose: () => void;
    onQueryChange: () => void;
  }) => (
    <>
      <button onClick={onClose}>关闭搜索</button>
      <button onClick={onQueryChange}>换词搜索</button>
      <button onClick={(event) => onSelect({ ...targetFloor, thread: { id: "other" } }, event)}>异帖结果</button>
      <button onClick={(event) => onSelect(targetFloor, event)}>楼层搜索结果</button>
      <button onClick={(event) => onSelect({ ...targetFloor, kind: "BODY" }, event)}>正文搜索结果</button>
      <button onClick={(event) => onSelect({ ...targetFloor, id: "reply-9", parentPostId: targetFloor.id }, event)}>回复搜索结果</button>
    </>
  ),
}));
vi.mock("@/components/thread/floor-form", () => ({
  FloorForm: () => null,
  getFloorComposerAnchorId: () => "floor-composer",
}));
vi.mock("@/components/thread/floating-composer-dock", () => ({
  FloatingComposerDock: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock("@/components/layout/page-route-fallback", () => ({
  PageRouteFallback: () => <div>正在加载讨论…</div>,
}));

import ThreadDetailPage from "@/app/threads/[id]/page";

const targetFloor = {
  id: "floor-42",
  threadId: "thread-1",
  subthreadId: "sub-2",
  authorId: "author-1",
  kind: "FLOOR",
  floorNumber: 42,
  parentPostId: null,
  content: "不应穿透的缓存目标正文",
  author: { id: "author-1", username: "作者" },
  thread: { id: "thread-1", title: "主题标题" },
  subthread: { id: "sub-2", title: "剧情子贴" },
  _count: { replies: 0 },
};

function readyQuery(data: unknown, error: unknown = null) {
  return {
    data,
    error,
    isLoading: false,
    isFetching: false,
    isFetchedAfterMount: true,
    refetch: vi.fn(),
  };
}

function floorsResult(subthreadId?: string) {
  return {
    data: subthreadId
      ? { pages: [{ data: [{ id: "cached-floor", content: "缓存中的列表首屏" }] }] }
      : undefined,
    fetchNextPage: vi.fn(),
    hasNextPage: false,
    isFetchingNextPage: false,
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  };
}

describe("主题详情精确楼层阅读态", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveBody.mockReset();
    mocks.closeComposer.mockReset().mockResolvedValue(true);
    mocks.authInitialized = true;
    mocks.threadPaused = false;
    mocks.threadFetching = false;
    mocks.staleDirectory = false;
    initialSubthreadId = null;
    mocks.latest.mockResolvedValue({ id: "floor-42", parentPostId: null });
    mocks.locate.mockResolvedValue({ target: { id: "floor-42", number: 42 } });
    initialPostId = "floor-42";
    mocks.targetQuery.mockReturnValue(readyQuery(targetFloor));
    mocks.parentQuery.mockReturnValue(readyQuery(undefined));
    mocks.useFloors.mockImplementation(floorsResult);
    vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(
      mocks.scrollIntoView,
    );
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  test("精确楼层切序只写一次历史，清除旧目标并保留实际子贴", async () => {
    render(<ThreadDetailPage />);
    const body = screen.getByText("剧情子贴");
    fireEvent.click(screen.getByRole("button", { name: "楼层排序" }));
    await waitFor(() => expect(mocks.setCoordinate).toHaveBeenCalledWith(
      { order: "NEWEST", post: null, subthread: "sub-2" },
      { history: "push", shallow: true },
    ));
    expect(mocks.setCoordinate).toHaveBeenCalledOnce();
    expect(screen.getByTestId("floor-list")).not.toHaveAttribute("data-target");
    expect(screen.getByRole("button", { name: "楼层排序" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("剧情子贴")).toBe(body);
    expect(mocks.mount).toHaveBeenCalledOnce();
    expect(mocks.prepareFirstPage).toHaveBeenCalledWith({ order: "NEWEST" });
    expect(mocks.locate).not.toHaveBeenCalled();

    // 再进入同一精确链接时仍要重新校验，不能沿用刚才的阅读区。
    fireEvent.click(screen.getByText("跳到最新发言"));
    await waitFor(() => expect(mocks.mount).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId("floor-list")).toHaveAttribute("data-target", "floor-42");
  });

  test("编辑器拒绝关闭时切序不改定位、URL 或窗口", async () => {
    mocks.closeComposer.mockResolvedValue(false);
    render(<ThreadDetailPage />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "楼层排序" })));
    expect(mocks.closeComposer).toHaveBeenCalledOnce();
    expect(mocks.setCoordinate).not.toHaveBeenCalled();
    expect(mocks.prepareFirstPage).not.toHaveBeenCalled();
    expect(screen.getByTestId("floor-list")).toHaveAttribute("data-target", "floor-42");
  });

  test("正文、排序和回复串共用不透明的主题阅读底色", () => {
    initialPostId = null;
    render(<ThreadDetailPage />);

    const surface = screen.getByTestId("floor-list").closest('[data-slot="page-shell"]');
    expect(surface).toHaveClass("bg-background", "max-w-feed");
    expect(surface).toContainElement(screen.getByText("默认子贴"));
    expect(surface).toContainElement(screen.getByText("楼层控制行"));
    expect(surface).toContainElement(screen.getByTestId("floor-list"));
  });

  test.each(["主题", "目标"])("%s校验离线暂停时遮挡缓存，恢复联网并通过校验后再进入楼层", (subject) => {
    mocks.threadPaused = subject === "主题";
    if (subject === "目标") {
      mocks.targetQuery.mockReturnValue({
        ...readyQuery(targetFloor), isPaused: true, isFetchedAfterMount: false,
      });
    }
    const view = render(<ThreadDetailPage />);
    expect(screen.getByText("正在定位目标楼层…")).toBeInTheDocument();
    expect(screen.queryByTestId("floor-list")).toBeNull();
    expect(mocks.useFloors).toHaveBeenLastCalledWith(undefined);

    mocks.threadPaused = false;
    mocks.targetQuery.mockReturnValue(readyQuery(targetFloor));
    view.rerender(<ThreadDetailPage />);
    expect(screen.getByTestId("floor-list")).toHaveAttribute("data-target", "floor-42");
  });

  test("离线恢复后复核失败时保留重试入口，重试成功再展示楼层", () => {
    mocks.targetQuery.mockReturnValue({
      ...readyQuery(targetFloor), isPaused: true, isFetchedAfterMount: false,
    });
    const view = render(<ThreadDetailPage />);
    expect(screen.queryByTestId("floor-list")).toBeNull();
    const failed = readyQuery(targetFloor, new Error("连接中断"));
    mocks.targetQuery.mockReturnValue(failed);
    view.rerender(<ThreadDetailPage />);
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(failed.refetch).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("floor-list")).toBeNull();

    mocks.targetQuery.mockReturnValue(readyQuery(targetFloor));
    view.rerender(<ThreadDetailPage />);
    expect(screen.getByTestId("floor-list")).toBeInTheDocument();
  });

  test.each(["请求中", "已暂停"])("主题复核%s时旧目录不应清除新增子贴的链接或提前拉取默认楼层", (state) => {
    initialPostId = null;
    initialSubthreadId = "sub-2";
    mocks.staleDirectory = true;
    mocks.threadFetching = state === "请求中";
    mocks.threadPaused = state === "已暂停";
    const view = render(<ThreadDetailPage />);
    expect(mocks.setCoordinate).not.toHaveBeenCalled();
    expect(mocks.useFloors).toHaveBeenLastCalledWith(undefined);

    mocks.staleDirectory = mocks.threadFetching = mocks.threadPaused = false;
    view.rerender(<ThreadDetailPage />);
    expect(screen.getByText("剧情子贴")).toBeVisible();
    expect(mocks.useFloors).toHaveBeenLastCalledWith("sub-2");
    expect(mocks.setCoordinate).not.toHaveBeenCalled();
  });

  test("目标先返回时不根据旧目录判错，也不强制清除草稿或目标缓存", () => {
    mocks.staleDirectory = mocks.threadFetching = true;
    const view = render(<ThreadDetailPage />);
    expect(screen.getByText("正在定位目标楼层…")).toBeInTheDocument();
    expect(mocks.closeComposer).not.toHaveBeenCalled();
    expect(mocks.clearPost).not.toHaveBeenCalled();

    mocks.staleDirectory = mocks.threadFetching = false;
    view.rerender(<ThreadDetailPage />);
    expect(screen.getByTestId("floor-list")).toHaveAttribute("data-target", "floor-42");
    expect(mocks.clearPost).not.toHaveBeenCalled();
  });

  test("未复核的过期目标不会触发清稿，校验通过后再定位", () => {
    mocks.targetQuery.mockReturnValue({
      ...readyQuery({ ...targetFloor, subthreadId: "old" }),
      isPaused: true,
      isFetchedAfterMount: false,
    });
    const view = render(<ThreadDetailPage />);
    expect(mocks.closeComposer).not.toHaveBeenCalled();
    expect(mocks.clearPost).not.toHaveBeenCalled();
    mocks.targetQuery.mockReturnValue(readyQuery(targetFloor));
    view.rerender(<ThreadDetailPage />);
    expect(screen.getByTestId("floor-list")).toHaveAttribute("data-target", "floor-42");
  });

  test.each([null, "floor-42"])("重试窗口只复核实际存在的定位详情 %s", (post) => {
    initialPostId = post;
    const detail = readyQuery(targetFloor);
    mocks.targetQuery.mockReturnValue(detail);
    const windowQuery = floorsResult("sub-2");
    mocks.useFloors.mockReturnValue(windowQuery);
    render(<ThreadDetailPage />);
    fireEvent.click(screen.getByRole("button", { name: "重试定位" }));
    expect(windowQuery.refetch).toHaveBeenCalledOnce();
    expect(mocks.disabledRefetch).not.toHaveBeenCalled();
    expect(detail.refetch).toHaveBeenCalledTimes(post ? 1 : 0);
  });

  test("慢请求复核完成前不展示缓存正文且不预取所属子贴", () => {
    mocks.targetQuery.mockReturnValue({
      ...readyQuery(targetFloor),
      isFetching: true,
      isFetchedAfterMount: false,
    });

    render(<ThreadDetailPage />);

    expect(screen.getByText("正在定位目标楼层…")).toBeInTheDocument();
    expect(screen.queryByText("不应穿透的缓存目标正文")).toBeNull();
    expect(mocks.useFloors).toHaveBeenCalledWith(undefined);
  });

  test("目标不在首屏时直接进入所属子贴并把目标交给窗口定位层", () => {
    render(<ThreadDetailPage />);

    expect(screen.queryByText("不应穿透的缓存目标正文")).toBeNull();
    expect(screen.getByTestId("floor-list")).toHaveTextContent("缓存中的列表首屏");
    expect(screen.getByTestId("floor-list")).toHaveAttribute("data-target", "floor-42");
    expect(screen.queryByRole("button", { name: "查看完整讨论" })).toBeNull();
    expect(mocks.useFloors).toHaveBeenCalledWith("sub-2");
  });

  test.each(["最新发言", "楼层搜索结果"])("%s 使用浅层历史但重新挂载阅读区，复核期间不展示缓存", async (source) => {
    initialPostId = null;
    render(<ThreadDetailPage />);
    expect(mocks.mount).toHaveBeenCalledOnce();
    mocks.targetQuery.mockReturnValue({
      ...readyQuery(targetFloor),
      isFetching: true,
      isFetchedAfterMount: false,
    });
    if (source === "楼层搜索结果") fireEvent.click(screen.getByText("搜索本帖"));
    fireEvent.click(screen.getByText(source === "最新发言" ? "跳到最新发言" : source));
    await waitFor(() => expect(mocks.setCoordinate).toHaveBeenCalledWith(
      { post: "floor-42", subthread: null }, { history: "push", shallow: true },
    ));
    expect(mocks.routerPush).not.toHaveBeenCalled();
    expect(mocks.mount).toHaveBeenCalledTimes(2);
    expect(screen.getByText("正在定位目标楼层…")).toBeInTheDocument();
    expect(screen.queryByTestId("floor-list")).toBeNull();
    expect(mocks.useFloors).toHaveBeenLastCalledWith(undefined);
  });

  test.each(["最新发言", "楼层搜索结果"])("重复点击%s，目标已不在当前窗口则按原 ID 找回，不堆叠历史", async (source) => {
    render(<ThreadDetailPage />);
    if (source === "楼层搜索结果") fireEvent.click(screen.getByText("搜索本帖"));
    fireEvent.click(screen.getByText(source === "最新发言" ? "跳到最新发言" : source));
    await waitFor(() => expect(mocks.locate).toHaveBeenCalledWith(
      { postId: "floor-42" }, undefined, expect.any(AbortSignal),
    ));
    expect(mocks.setCoordinate).not.toHaveBeenCalled();
    expect(mocks.routerPush).not.toHaveBeenCalled();
  });

  test.each([null, "floor-42"])("搜索正文从 %s 定位到子贴开头，重复选择不写入多余历史", async (postId) => {
    initialPostId = postId;
    render(<ThreadDetailPage />);
    for (const expected of [1, 2]) {
      fireEvent.click(screen.getByText("搜索本帖"));
      fireEvent.click(screen.getByText("正文搜索结果"));
      await waitFor(() => expect(mocks.scrollIntoView).toHaveBeenCalledTimes(expected));
      expect(screen.getByText("剧情子贴")).toHaveFocus();
      expect(mocks.scrollIntoView).toHaveBeenLastCalledWith({ behavior: "instant", block: "start" });
    }
    expect(mocks.setCoordinate).toHaveBeenCalledOnce();
    expect(mocks.setCoordinate).toHaveBeenCalledWith(
      { post: null, subthread: "sub-2" }, { history: "push", shallow: true },
    );
    expect(mocks.routerPush).not.toHaveBeenCalled();
  });

  test.each(["异帖结果", "正文搜索结果"])("%s 归属未核实时拦住原链接，保留搜索和手稿", async (label) => {
    initialPostId = null;
    mocks.staleDirectory = true;
    mocks.resolveBody.mockResolvedValueOnce(undefined);
    render(<ThreadDetailPage />);
    fireEvent.click(screen.getByText("搜索本帖"));
    await act(async () => { expect(fireEvent.click(screen.getByText(label))).toBe(false); });
    expect(mocks.resolveBody).toHaveBeenCalledTimes(label === "异帖结果" ? 0 : 1);
    expect(mocks.closeComposer).not.toHaveBeenCalled();
    expect(mocks.setCoordinate).not.toHaveBeenCalled();
    expect(mocks.routerPush).not.toHaveBeenCalled();
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  test.each([false, true])("搜索命中新目录，先验证再申请关闭，允许离开为 %s", async (allowed) => {
    initialPostId = null;
    mocks.staleDirectory = true;
    const apply = vi.fn(() => {
      mocks.staleDirectory = false;
      return { defaultSubthreadId: "sub-1" };
    });
    mocks.resolveBody.mockResolvedValueOnce(apply);
    mocks.closeComposer.mockResolvedValueOnce(allowed);
    render(<ThreadDetailPage />);
    fireEvent.click(screen.getByText("搜索本帖"));
    await act(async () => { expect(fireEvent.click(screen.getByText("正文搜索结果"))).toBe(false); });
    expect(mocks.resolveBody).toHaveBeenCalledWith("sub-2", expect.any(AbortSignal));
    expect(mocks.closeComposer).toHaveBeenCalledOnce();
    expect(apply).toHaveBeenCalledTimes(allowed ? 1 : 0);
    expect(mocks.setCoordinate).toHaveBeenCalledTimes(allowed ? 1 : 0);
    if (allowed) {
      expect(mocks.setCoordinate).toHaveBeenCalledWith(
        { post: null, subthread: "sub-2" }, { history: "push", shallow: true },
      );
      await waitFor(() => expect(screen.getByText("剧情子贴")).toHaveFocus());
    } else {
      expect(screen.getByText("正文搜索结果")).toBeInTheDocument();
    }
  });

  test.each(["关闭搜索", "换词搜索"])("%s 中断慢目录验证，迟到结果不关闭编辑器或改地址", async (action) => {
    initialPostId = null;
    mocks.staleDirectory = true;
    let resolve!: (apply: () => void) => void;
    const apply = vi.fn();
    mocks.resolveBody.mockReturnValueOnce(new Promise((done) => { resolve = done; }));
    render(<ThreadDetailPage />);
    fireEvent.click(screen.getByText("搜索本帖"));
    fireEvent.click(screen.getByText("正文搜索结果"));
    fireEvent.click(screen.getByText(action));
    expect(mocks.resolveBody.mock.calls[0]?.[1].aborted).toBe(true);
    await act(async () => { resolve(apply); });
    expect(apply).not.toHaveBeenCalled();
    expect(mocks.closeComposer).not.toHaveBeenCalled();
    expect(mocks.setCoordinate).not.toHaveBeenCalled();
  });

  test.each(["正文搜索结果", "回复搜索结果"])("编辑器拒绝离开时 %s 不关闭搜索或离页", async (label) => {
    initialPostId = null;
    mocks.closeComposer.mockResolvedValueOnce(false);
    render(<ThreadDetailPage />);
    fireEvent.click(screen.getByText("搜索本帖"));
    await act(async () => { fireEvent.click(screen.getByText(label)); });
    expect(mocks.closeComposer).toHaveBeenCalledOnce();
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(mocks.setCoordinate).not.toHaveBeenCalled();
    expect(mocks.routerPush).not.toHaveBeenCalled();
    expect(mocks.scrollIntoView).not.toHaveBeenCalled();
  });

  test("确认离开后，楼中楼搜索结果直达回复路由", async () => {
    render(<ThreadDetailPage />);
    fireEvent.click(screen.getByText("搜索本帖"));
    fireEvent.click(screen.getByText("回复搜索结果"));
    await waitFor(() => expect(mocks.routerPush).toHaveBeenCalledWith(
      "/threads/thread-1/posts/floor-42/replies?post=reply-9",
    ));
    expect(mocks.closeComposer).toHaveBeenCalledOnce();
    expect(screen.queryByText("回复搜索结果")).toBeNull();
  });

  test("同帖详情返回其他楼层时拒绝错误目标，保留不可访问态", () => {
    mocks.targetQuery.mockReturnValue(readyQuery({ ...targetFloor, id: "floor-99" }));
    render(<ThreadDetailPage />);
    expect(screen.getByText("内容不存在或已被删除")).toBeInTheDocument();
    expect(screen.queryByTestId("floor-list")).toBeNull();
    expect(mocks.useFloors).toHaveBeenLastCalledWith(undefined);
  });

  test.each(["离页", "打开搜索", "选择搜索结果"])("%s后中断最新发言，迟到结果不能关闭编辑器或改地址", async (action) => {
    initialPostId = null;
    let complete!: () => void;
    mocks.latest.mockImplementationOnce(() => new Promise((resolve) => {
      complete = () => resolve({ id: "late-reply", parentPostId: "floor-parent" });
    }));
    const view = render(<ThreadDetailPage />);
    fireEvent.click(screen.getByText("跳到最新发言"));
    if (action === "离页") {
      view.unmount();
    } else {
      fireEvent.click(screen.getByText("搜索本帖"));
      if (action === "选择搜索结果") {
        fireEvent.click(screen.getByText("楼层搜索结果"));
        await waitFor(() => expect(mocks.setCoordinate).toHaveBeenCalledOnce());
      }
    }
    await act(async () => { complete(); });
    expect(mocks.routerPush).not.toHaveBeenCalled();
    expect(mocks.closeComposer).toHaveBeenCalledTimes(action === "选择搜索结果" ? 1 : 0);
    expect(mocks.latest.mock.calls[0][0].signal?.aborted).toBe(true);
    if (action === "打开搜索") {
      expect(screen.getByText("楼层搜索结果")).toBeInTheDocument();
      expect(mocks.setCoordinate).not.toHaveBeenCalled();
    }
  });

  test("编辑器未同意离开时不跳转，楼中楼仍走独立路由", async () => {
    initialPostId = null;
    mocks.closeComposer.mockResolvedValueOnce(false);
    render(<ThreadDetailPage />);
    fireEvent.click(screen.getByText("跳到最新发言"));
    await waitFor(() => expect(mocks.closeComposer).toHaveBeenCalledOnce());
    expect(mocks.setCoordinate).not.toHaveBeenCalled();
    expect(mocks.routerPush).not.toHaveBeenCalled();
    mocks.latest.mockResolvedValueOnce({ id: "reply-1", parentPostId: "parent" });
    fireEvent.click(screen.getByText("跳到最新发言"));
    await waitFor(() => expect(mocks.routerPush).toHaveBeenCalledWith(
      "/threads/thread-1/posts/parent/replies?post=reply-1",
    ));
    expect(mocks.setCoordinate).not.toHaveBeenCalled();
  });

  test("目标删除后丢弃缓存正文并显示统一不可访问态", async () => {
    mocks.targetQuery.mockReturnValue(
      readyQuery(targetFloor, { code: 40403, message: "帖子不存在" }),
    );

    render(<ThreadDetailPage />);

    expect(screen.getByText("内容不存在或已被删除")).toBeInTheDocument();
    expect(screen.queryByText("不应穿透的缓存目标正文")).toBeNull();
    await waitFor(() => {
      expect(mocks.clearPost).toHaveBeenCalledWith("floor-42", {
        preserveActive: true,
      });
    });
  });

  test("旧楼中楼链接的父楼仍在复核时不依据缓存重定向", () => {
    initialPostId = "reply-8";
    mocks.targetQuery.mockReturnValue(readyQuery({
      ...targetFloor, id: "reply-8", parentPostId: "floor-parent", floorNumber: null,
    }));
    mocks.parentQuery.mockReturnValue({
      ...readyQuery({ ...targetFloor, id: "floor-parent", floorNumber: 7 }),
      isFetching: true,
      isFetchedAfterMount: false,
    });
    render(<ThreadDetailPage />);
    expect(screen.getByText("正在定位目标楼层…")).toBeInTheDocument();
    expect(mocks.routerReplace).not.toHaveBeenCalled();
  });

  test("旧楼中楼链接只在目标与父楼归属复核后跳到独立讨论页", async () => {
    initialPostId = "reply-8";
    mocks.targetQuery.mockReturnValue(readyQuery({
      ...targetFloor,
      id: "reply-8",
      parentPostId: "floor-parent",
      floorNumber: null,
      content: "旧楼中楼链接目标",
    }));
    mocks.parentQuery.mockReturnValue(readyQuery({
      ...targetFloor,
      id: "floor-parent",
      floorNumber: 7,
    }));

    render(<ThreadDetailPage />);

    expect(screen.getByText("正在定位目标楼层…")).toBeInTheDocument();
    expect(screen.queryByText("旧楼中楼链接目标")).toBeNull();
    await waitFor(() => {
      expect(mocks.routerReplace).toHaveBeenCalledWith(
        "/threads/thread-1/posts/floor-parent/replies?post=reply-8",
      );
    });
  });

  test.each([null, "floor-42"])("认证恢复前详情 %s 保持现有加载态", (target) => {
    mocks.authInitialized = false;
    initialPostId = target;
    mocks.targetQuery.mockReturnValue(readyQuery(undefined));
    render(<ThreadDetailPage />);
    expect(screen.getByText(target ? "正在定位目标楼层…" : "正在加载讨论…")).toBeInTheDocument();
    expect(screen.queryByText("内容不存在或已被删除")).toBeNull();
    expect(screen.queryByText("主题帖不存在或已被删除")).toBeNull();
  });
});
