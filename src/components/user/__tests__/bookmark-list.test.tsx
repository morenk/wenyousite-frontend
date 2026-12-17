/** BookmarkList 组件测试：三态 + 取消收藏 */

import { describe, test, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { act, render, screen, cleanup, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { mockUseBookmarks } = vi.hoisted(() => ({ mockUseBookmarks: vi.fn() }));
const { mockDELETE, mockPOST } = vi.hoisted(() => ({ mockDELETE: vi.fn(), mockPOST: vi.fn() }));

const { prefetch } = vi.hoisted(() => ({ prefetch: vi.fn() }));
vi.mock("@/api/hooks/use-floors", () => ({ usePrefetchFloors: () => prefetch }));

vi.mock("@/api/hooks/use-bookmarks", () => ({
  useBookmarks: () => mockUseBookmarks(),
}));

vi.mock("@/api/client", () => ({
  apiClient: { DELETE: mockDELETE, POST: mockPOST },
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }),
}));

import { toast, type Action } from "sonner";
import { BookmarkList } from "@/components/user/bookmark-list";
import { measureCover } from "@/hooks/cover-playback";
import { AUTH_SESSION_MARKER_KEY, clearAuthSession, setAuthSession } from "@/lib/auth-store";

beforeAll(() => {
  vi.stubGlobal("IntersectionObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});

const actor = { id: "viewer", username: "本人", email: "me@example.test", role: "USER", avatar: null };
afterEach(() => { cleanup(); clearAuthSession(); vi.restoreAllMocks(); });
beforeEach(() => {
  vi.clearAllMocks();
  setAuthSession(actor, "test-token");
  vi.mocked(toast).mockReturnValue("undo");
});

function createWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  }
  Wrapper.displayName = "QueryClientWrapper";
  return Wrapper;
}

const sampleBookmark = {
  id: "t1",
  title: "收藏帖",
  category: "RPG",
  status: "RECRUITING",
  visibility: "PUBLIC",
  published: true,
  pinned: false,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  deletedAt: null,
  owner: { id: "u1", username: "morenk", avatar: null },
  _count: { members: 1, posts: 2 },
  bookmarkId: "bm1",
  bookmarkFolderId: "folder-1",
};

describe("BookmarkList", () => {
  test("自有收藏展示可信静态首帧，封面位于进入详情的链接内", () => {
    mockUseBookmarks.mockReturnValue({
      data: { pages: [{ data: [{ ...sampleBookmark, coverImages: ["/test.gif"],
        coverMedia: { url: "/test.gif", animated: true, posterUrl: "/test-poster.webp" } }], meta: { cursor: null, hasMore: false } }] },
      fetchNextPage: vi.fn(), hasNextPage: false, isFetchingNextPage: false, isLoading: false, isError: false, refetch: vi.fn(),
    });
    render(<BookmarkList />, { wrapper: createWrapper() });
    const poster = document.querySelector("img[data-cover-poster]");
    expect(poster).toHaveAttribute("src", "/test-poster.webp");
    expect(poster?.closest("a")).toHaveAttribute("href", "/threads/t1");
    expect(document.querySelector("img[data-cover-animation]")).toBeNull();

    // 首帧不接收指针事件。图片中心命中自己的链接时仍可播放，命中外部遮挡物则暂停。
    const cover = document.querySelector<HTMLElement>("[data-thread-cover]")!;
    const link = screen.getByRole("link", { name: "收藏帖" });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 144, 81));
    const hit = vi.spyOn(document, "elementFromPoint").mockReturnValue(link);
    expect(measureCover(cover)).not.toBeNull();
    hit.mockReturnValue(document.body);
    expect(measureCover(cover)).toBeNull();
  });

  test("仅在全部视图展示归属，聚焦链接才预取默认子贴，不提前读取详情", () => {
    mockUseBookmarks.mockReturnValue({
      data: { pages: [{ data: [{ ...sampleBookmark, defaultSubthread: { id: "s1" } }] }] },
      fetchNextPage: vi.fn(), hasNextPage: false, isFetchingNextPage: false,
      isLoading: false, isError: false, refetch: vi.fn(),
    });
    const view = render(<BookmarkList folderNames={new Map([["folder-1", "跑团资料"]])} />, { wrapper: createWrapper() });
    expect(screen.getByText("跑团资料")).toBeVisible();
    expect(prefetch).not.toHaveBeenCalled();
    const link = screen.getByRole("link", { name: "收藏帖" });
    expect(link).toHaveAttribute("href", "/threads/t1");
    fireEvent.focus(link);
    expect(prefetch).toHaveBeenCalledWith("s1");
    view.rerender(<BookmarkList folderId="folder-1" />);
    expect(screen.queryByText("跑团资料")).not.toBeInTheDocument();
  });

  test("加载中保留列表骨架", () => {
    mockUseBookmarks.mockReturnValue({
      data: undefined,
      fetchNextPage: vi.fn(),
      hasNextPage: false,
      isFetchingNextPage: false,
      isLoading: true,
      isError: false,
      error: undefined,
      refetch: vi.fn(),
    });
    render(<BookmarkList />, { wrapper: createWrapper() });
    expect(screen.getByRole("status", { name: "正在加载收藏" })).toBeInTheDocument();
  });

  test("空列表显示空状态", () => {
    mockUseBookmarks.mockReturnValue({
      data: { pages: [] },
      fetchNextPage: vi.fn(),
      hasNextPage: false,
      isFetchingNextPage: false,
      isLoading: false,
      isError: false,
      error: undefined,
      refetch: vi.fn(),
    });
    render(<BookmarkList />, { wrapper: createWrapper() });
    expect(screen.getByText("还没有收藏")).toBeInTheDocument();
  });

  async function submitRemoval() {
    const user = userEvent.setup();
    mockUseBookmarks.mockReturnValue({
      data: { pages: [{ data: [sampleBookmark], meta: { cursor: null, hasMore: false } }] },
      fetchNextPage: vi.fn(),
      hasNextPage: false,
      isFetchingNextPage: false,
      isLoading: false,
      isError: false,
      error: undefined,
      refetch: vi.fn(),
    });
    const view = render(<BookmarkList />, { wrapper: createWrapper() });
    expect(screen.getByText("收藏帖")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "更多收藏操作：收藏帖" }));
    await user.click(screen.getByRole("menuitem", { name: "取消收藏" }));

    expect(mockDELETE).toHaveBeenCalledWith("/api/v1/bookmarks/{id}", {
      params: { path: { id: "bm1" } },
    });
    return view;
  }

  const removed = { data: { code: 0, message: "ok", data: { message: "已取消收藏" } } };

  function undo() {
    const options = vi.mocked(toast).mock.calls[0][1]!;
    (options.action as Action).onClick({ preventDefault: vi.fn() } as unknown as React.MouseEvent<HTMLButtonElement>);
  }

  test("同账号卸载列表和刷新凭据后仍可撤销，连续点击只恢复一次", async () => {
    mockDELETE.mockResolvedValueOnce(removed);
    const view = await submitRemoval();
    expect(toast.success).not.toHaveBeenCalled();
    view.unmount();
    setAuthSession(actor, "refreshed-token", { announce: false });
    mockPOST.mockResolvedValueOnce({ data: {} });
    await act(async () => { undo(); undo(); });
    expect(mockPOST).toHaveBeenCalledExactlyOnceWith("/api/v1/bookmarks", { body: { threadId: "t1", folderId: "folder-1" } });
    expect(toast.dismiss).toHaveBeenCalledWith("undo");
  });

  test.each(["成功", "失败"])("取消收藏%s回执晚于切号再切回，不泄漏内容或错误", async (result) => {
    let finish!: () => void;
    mockDELETE.mockImplementationOnce(() => new Promise((resolve) => {
      finish = () => resolve(result === "成功" ? removed : { error: { message: "旧账号错误" } });
    }));
    const view = await submitRemoval();
    view.unmount();
    setAuthSession({ ...actor, id: "another" }, "other-token");
    setAuthSession(actor, "returned-token");
    await act(async () => finish());
    expect(toast).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  test.each(["切换账号", "跨标签换号", "退出再登录"])("%s时撤下已有提示，残留的撤销操作不再发请求", async (change) => {
    mockDELETE.mockResolvedValueOnce(removed);
    const view = await submitRemoval();
    view.unmount();
    if (change === "切换账号") setAuthSession({ ...actor, id: "another" }, "other-token");
    else if (change === "跨标签换号") localStorage.setItem(AUTH_SESSION_MARKER_KEY, JSON.stringify({ userId: "another" }));
    else { clearAuthSession(); setAuthSession(actor, "returned-token"); }
    await act(async () => undo());
    expect(mockPOST).not.toHaveBeenCalled();
    expect(toast.dismiss).toHaveBeenCalledExactlyOnceWith("undo");
  });

  test.each(["onDismiss", "onAutoClose"] as const)("撤销提示关闭后不再执行残留操作或重复关闭（%s）", async (close) => {
    mockDELETE.mockResolvedValueOnce(removed);
    const view = await submitRemoval();
    view.unmount();
    const options = vi.mocked(toast).mock.calls[0][1]!;
    options[close]?.({ id: "undo" });
    await act(async () => undo());
    clearAuthSession();
    expect(mockPOST).not.toHaveBeenCalled();
    expect(toast.dismiss).not.toHaveBeenCalled();
  });

  test("撤销失败可以重试，重试期间换号则不再展示旧错误", async () => {
    mockDELETE.mockResolvedValueOnce(removed);
    const view = await submitRemoval();
    view.unmount();
    mockPOST.mockResolvedValueOnce({ error: { message: "恢复失败" } });
    await act(async () => undo());
    expect(toast.error).toHaveBeenCalledWith("恢复失败");
    expect(toast.dismiss).not.toHaveBeenCalled();

    let finish!: () => void;
    mockPOST.mockImplementationOnce(() => new Promise((resolve) => {
      finish = () => resolve({ error: { message: "旧账号错误" } });
    }));
    await act(async () => undo());
    expect(mockPOST).toHaveBeenCalledTimes(2);
    setAuthSession({ ...actor, id: "another" }, "other-token");
    await act(async () => finish());
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  test("取消收藏失败时显示错误提示", async () => {
    const user = userEvent.setup();
    mockUseBookmarks.mockReturnValue({
      data: { pages: [{ data: [sampleBookmark], meta: { cursor: null, hasMore: false } }] },
      fetchNextPage: vi.fn(),
      hasNextPage: false,
      isFetchingNextPage: false,
      isLoading: false,
      isError: false,
      error: undefined,
      refetch: vi.fn(),
    });
    mockDELETE.mockResolvedValue({ data: undefined, error: { message: "网络错误" } });

    render(<BookmarkList />, { wrapper: createWrapper() });
    await user.click(screen.getByRole("button", { name: "更多收藏操作：收藏帖" }));
    await user.click(screen.getByRole("menuitem", { name: "取消收藏" }));

    expect(toast.error).toHaveBeenCalledWith("网络错误");
  });
});
