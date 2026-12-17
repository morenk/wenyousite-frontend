import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { NotificationList } from "@/components/notification/notification-list";
import { BookmarkList } from "@/components/user/bookmark-list";

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/api/client", () => ({ apiClient: { GET: get } }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/components/layout/unread-counts-context", () => ({
  useUnreadCounts: () => ({ notificationCount: 0 }),
}));
vi.mock("@/api/hooks/use-notification-actions", () => ({
  useNotificationActions: () => ({ markAllRead: { isPending: false } }),
}));
vi.mock("@/components/notification/notification-item", () => ({
  NotificationItem: ({ notification }: { notification: { id: string } }) => <div>{notification.id}</div>,
}));
vi.mock("@/components/user/bookmark-thread-card", () => ({
  BookmarkThreadCard: ({ thread }: { thread: { id: string } }) => <div>{thread.id}</div>,
}));

function page(id: string, cursor: string | null = null) {
  return { data: { data: [{ id }], meta: { cursor, hasMore: !!cursor } } };
}

const intersections = new Set<() => void>();
beforeEach(() => {
  get.mockReset().mockResolvedValueOnce(page("首条", "next"));
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private notify: (entries: { isIntersecting: boolean }[]) => void) {}
    enter = () => this.notify([{ isIntersecting: true }]);
    observe() { intersections.add(this.enter); }
    disconnect() { intersections.delete(this.enter); }
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  intersections.clear();
});

describe.each(["通知", "收藏"])("%s 翻页恢复", (kind) => {
  function mount() {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    const list = (scope: string) => (
      <QueryClientProvider client={client}>
        {kind === "通知"
          ? <NotificationList type={scope} onTypeChange={vi.fn()} />
          : <BookmarkList folderId={scope} />}
      </QueryClientProvider>
    );
    const { rerender } = render(list("mention"));
    return (scope: string) => rerender(list(scope));
  }

  test("续页临时失败后保留首条，暂停自动加载，只手动重试原游标一次", async () => {
    const retry = Promise.withResolvers<ReturnType<typeof page>>();
    get.mockRejectedValueOnce(new TypeError("offline")).mockReturnValueOnce(retry.promise);
    mount();
    const first = await screen.findByText("首条");
    expect(intersections.size).toBe(1);
    await act(async () => { intersections.forEach((enter) => enter()); });
    const button = await screen.findByRole("button", { name: "加载失败，重试" });
    expect(screen.getByText("首条")).toBe(first);
    await act(async () => { intersections.forEach((enter) => enter()); });
    expect(get).toHaveBeenCalledTimes(2);
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeDisabled());
    fireEvent.click(button);
    expect(get).toHaveBeenCalledTimes(3);
    expect(get.mock.calls[1][1].params.query.cursor).toBe("next");
    const [failedPath, { signal: failedSignal, ...failedOptions }] = get.mock.calls[1];
    const [retryPath, { signal: retrySignal, ...retryOptions }] = get.mock.calls[2];
    expect([retryPath, retryOptions]).toEqual([failedPath, failedOptions]);
    expect(failedSignal).toBeInstanceOf(AbortSignal);
    expect(retrySignal).toBeInstanceOf(AbortSignal);
    expect(retrySignal).not.toBe(failedSignal);
    expect(retrySignal.aborted).toBe(false);
    retry.resolve(page("末条"));
    expect(await screen.findByText("末条")).toBeVisible();
    expect(screen.getByText("首条")).toBe(first);
    expect(screen.getByText("没有更多了")).toBeVisible();
  });

  test("首屏失败保留整页重试入口", async () => {
    get.mockReset().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(page("首条"));
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "重试" }));
    expect(await screen.findByText("首条")).toBeVisible();
    expect(get.mock.calls[1][1].params.query).not.toHaveProperty("cursor");
  });

  test.each([{ code: 40101 }, { status: 403 }, { code: 40403 }, { code: 40007 }])(
    "访问或游标失效时隐藏旧项，从第一页恢复 %j",
    async (error) => {
      get.mockResolvedValueOnce({ error }).mockResolvedValueOnce(page("新结果"));
      mount();
      fireEvent.click(await screen.findByRole("button", { name: "加载更多" }));
      const reload = await screen.findByRole("button", { name: "重试" });
      expect(screen.queryByText("首条")).toBeNull();
      fireEvent.click(reload);
      expect(await screen.findByText("新结果")).toBeVisible();
      expect(get.mock.calls[2][1].params.query).not.toHaveProperty("cursor");
    },
  );

  test("失败后切换筛选不复用旧数据、重试入口和游标", async () => {
    get.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(page("新结果"));
    const change = mount();
    fireEvent.click(await screen.findByRole("button", { name: "加载更多" }));
    await screen.findByRole("button", { name: "加载失败，重试" });
    change("other");
    expect(screen.queryByText("首条")).toBeNull();
    expect(screen.queryByRole("button", { name: "加载失败，重试" })).toBeNull();
    expect(await screen.findByText("新结果")).toBeVisible();
    expect(get.mock.calls[2][1].params.query).toEqual(expect.objectContaining(
      kind === "通知" ? { type: "other" } : { folderId: "other" },
    ));
    expect(get.mock.calls[2][1].params.query).not.toHaveProperty("cursor");
  });
});
