import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryKeys } from "@/api/query-keys";
import { useUnreadCount } from "@/api/hooks/use-unread-count";
import { useNotificationActions } from "@/api/hooks/use-notification-actions";
import { UnreadCountsProvider } from "@/components/layout/unread-counts-context";
import { NotificationList } from "../notification-list";

const api = vi.hoisted(() => ({ user: "u1", GET: vi.fn(), PATCH: vi.fn(), POST: vi.fn(), DELETE: vi.fn() }));
vi.mock("@/api/client", () => ({ apiClient: api }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { id: api.user } }) }));
vi.mock("@/hooks/use-infinite-scroll", () => ({ useInfiniteScroll: () => null }));
vi.mock("@/components/notification/notification-item", () => ({
  NotificationItem: ({ notification }: { notification: { content: string; isRead: boolean } }) =>
    <p>{notification.content}{notification.isRead ? "（已读）" : ""}</p>,
}));

const system = "tip,level_up,system";
function records(content?: string, cursor: string | null = null) {
  const data = content ? [{ id: content, content, isRead: false }] : [];
  return { data: { code: 0, data, meta: { cursor, hasMore: Boolean(cursor) } } };
}

function inbox(notificationCount: number, type?: string) {
  return <UnreadCountsProvider notificationCount={notificationCount} directMessageCount={0}>
    <NotificationList type={type} onTypeChange={vi.fn()} />
  </UnreadCountsProvider>;
}

let client: QueryClient;
function Wrapper({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe("停留在收件箱时收到新通知", () => {
  beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.resetAllMocks();
    api.user = "u1";
  });
  afterEach(() => {
    cleanup();
    client.clear();
    vi.unstubAllGlobals();
  });

  it("开发模式同步重挂只发送一次首屏请求", async () => {
    api.GET.mockResolvedValue(records("首屏"));
    render(inbox(0), { wrapper: Wrapper, reactStrictMode: true });
    await screen.findByText("首屏");
    expect(api.GET).toHaveBeenCalledOnce();
  });

  it("共用未读数增加时刷新空列表一次，降回或相等不再请求", async () => {
    api.GET.mockResolvedValueOnce(records()).mockResolvedValue(records("新通知"));
    const view = render(inbox(0), { wrapper: Wrapper });
    expect(await screen.findByText("暂无通知")).toBeVisible();
    view.rerender(inbox(1));
    expect(await screen.findByText("新通知")).toBeVisible();
    view.rerender(inbox(1));
    view.rerender(inbox(0));
    expect(api.GET).toHaveBeenCalledTimes(2);
  });

  it.each([false, true])("首个列表尚未返回时未读增加，已有新内容 %s 时只补缺失的请求", async included => {
    let complete!: () => void;
    api.GET.mockReturnValueOnce(new Promise(resolve => {
      complete = () => resolve(records(included ? "新通知" : undefined));
    })).mockResolvedValue(records("新通知"));
    const view = render(inbox(0), { wrapper: Wrapper });
    await waitFor(() => expect(api.GET).toHaveBeenCalledOnce());
    view.rerender(inbox(1));
    expect(api.GET).toHaveBeenCalledOnce();
    complete();
    expect(await screen.findByText("新通知")).toBeVisible();
    expect(api.GET).toHaveBeenCalledTimes(included ? 1 : 2);
  });

  it("保留当前筛选，只令同账号其它分类缓存过期", async () => {
    const current = queryKeys.notifications.list(undefined, "u1");
    const other = queryKeys.notifications.list(undefined, "u2");
    for (const key of [current, other]) {
      client.setQueryData(key, { pages: [records().data], pageParams: [undefined] });
    }
    api.GET.mockResolvedValueOnce(records()).mockResolvedValue(records("系统公告"));
    const view = render(inbox(0, system), { wrapper: Wrapper });
    await screen.findByText("暂无通知");
    view.rerender(inbox(1, system));
    expect(await screen.findByText("系统公告")).toBeVisible();
    expect(api.GET).toHaveBeenLastCalledWith("/api/v1/notifications", {
      signal: expect.any(AbortSignal),
      params: { query: { limit: "20", type: system } },
    });
    expect(client.getQueryState(current)?.isInvalidated).toBe(true);
    expect(client.getQueryState(other)?.isInvalidated).toBe(false);
    expect(api.GET).toHaveBeenCalledTimes(2);
  });

  it("首屏正在向下阅读时等回到顶部再刷新一次", async () => {
    api.GET.mockResolvedValueOnce(records("阅读中")).mockResolvedValue(records("新活动"));
    const view = render(inbox(1), { wrapper: Wrapper });
    await screen.findByText("阅读中");
    vi.stubGlobal("scrollY", 180);
    view.rerender(inbox(2));
    fireEvent.scroll(window);
    expect(api.GET).toHaveBeenCalledOnce();
    vi.stubGlobal("scrollY", 0);
    fireEvent.scroll(window);
    fireEvent.scroll(window);
    expect(await screen.findByText("新活动")).toBeVisible();
    expect(api.GET).toHaveBeenCalledTimes(2);
  });

  it("滚动等待期间切换账号和分类会取消旧刷新", async () => {
    api.GET.mockResolvedValueOnce(records("旧账号")).mockResolvedValue(records("新账号"));
    const view = render(inbox(1), { wrapper: Wrapper });
    await screen.findByText("旧账号");
    vi.stubGlobal("scrollY", 180);
    view.rerender(inbox(2));
    api.user = "u2";
    view.rerender(inbox(3, system));
    expect(await screen.findByText("新账号")).toBeVisible();
    vi.stubGlobal("scrollY", 0);
    fireEvent.scroll(window);
    expect(screen.queryByText("旧账号")).toBeNull();
    expect(api.GET).toHaveBeenCalledTimes(2);
  });

  it("已翻页时未读增加或删除失败不能抢占位置或重新遍历所有旧页", async () => {
    api.GET.mockResolvedValueOnce(records("第一条", "next")).mockResolvedValue(records("更早一条"));
    const view = render(inbox(2), { wrapper: Wrapper });
    fireEvent.click(await screen.findByRole("button", { name: "加载更多" }));
    await screen.findByText("更早一条");
    view.rerender(inbox(3));
    fireEvent.scroll(window);
    const { result } = renderHook(useNotificationActions, { wrapper: Wrapper });
    api.DELETE.mockResolvedValueOnce({ error: { code: 50000 } });
    act(() => result.current.remove.mutate("更早一条"));
    await waitFor(() => expect(result.current.remove.isError).toBe(true));
    expect(screen.getByText("第一条")).toBeVisible();
    expect(screen.getByText("更早一条")).toBeVisible();
    expect(api.GET).toHaveBeenCalledTimes(2);
  });

  it.each(["PATCH", "DELETE", "POST"] as const)("%s 未完成时不能被聚焦或未读增量覆盖", async method => {
    let finish!: () => void;
    api[method].mockReturnValue(new Promise(resolve => { finish = () => resolve({ data: { code: 0 } }); }));
    api.GET.mockResolvedValueOnce(records("待操作")).mockResolvedValue(records("完成后更新"));
    const view = render(inbox(1), { wrapper: Wrapper });
    await screen.findByText("待操作");
    const { result } = renderHook(useNotificationActions, { wrapper: Wrapper });
    act(() => {
      if (method === "PATCH") result.current.markRead.mutate("待操作");
      else if (method === "DELETE") result.current.remove.mutate("待操作");
      else result.current.markAllRead.mutate();
    });
    await waitFor(() => expect(api[method]).toHaveBeenCalledOnce());
    view.rerender(inbox(2));
    fireEvent.focus(window);
    expect(api.GET).toHaveBeenCalledOnce();
    expect(screen.getByText(method === "DELETE" ? "待操作" : "待操作（已读）")).toBeVisible();
    finish();
    expect(await screen.findByText("完成后更新")).toBeVisible();
    expect(api.GET).toHaveBeenCalledTimes(2);
  });

  it.each([
    { read: false, count: 1, expected: 0 },
    { read: false, count: 3, expected: 2 },
    { read: true, count: 1, expected: 1 },
    { read: false, readElsewhere: true, count: 2, expected: 2 },
  ])("删除成功后两种更新均断网，跨筛选只扣本人已知未读 $count → $expected", async ({ read, count, expected, readElsewhere }) => {
    const unreadKey = queryKeys.notifications.unread(api.user);
    const active = queryKeys.notifications.list(system, api.user);
    const other = queryKeys.notifications.list(undefined, "other");
    const otherCount = queryKeys.notifications.unread("other");
    const cached = records("待删项");
    cached.data.data[0].isRead = read;
    const initial = { pages: [cached.data], pageParams: [undefined] };
    client.setQueryData(other, initial);
    client.setQueryData(otherCount, 7);
    const all = structuredClone(initial);
    if (readElsewhere) all.pages[0].data[0].isRead = true;
    client.setQueryData(queryKeys.notifications.list(undefined, api.user), all);
    client.setQueryData(active, initial);
    client.setQueryData(unreadKey, count);
    api.DELETE.mockResolvedValueOnce({ data: { code: 0 } });
    api.GET.mockRejectedValue(new TypeError("offline"));
    function Chrome() {
      const { data } = useUnreadCount(api.user);
      return inbox(data ?? 0, system);
    }
    render(<Chrome />, { wrapper: Wrapper });
    const { result } = renderHook(useNotificationActions, { wrapper: Wrapper });
    await screen.findByText(/待删项/);
    act(() => result.current.remove.mutate("待删项"));
    await screen.findByRole("button", { name: "更新失败，重试" });
    await waitFor(() => expect(client.getQueryState(unreadKey)?.status).toBe("error"));
    expect(client.getQueryData(unreadKey)).toBe(expected);
    expect(Boolean(screen.queryByRole("button", { name: "全部已读" }))).toBe(expected > 0);
    expect(screen.queryByText(/待删项/)).toBeNull();
    expect(client.getQueryData(other)).toEqual(initial);
    expect(client.getQueryData(otherCount)).toBe(7);
  });

  it("仅未读即时移除标读项，失败且断网时恢复原内容和分页能力", async () => {
    let reject!: () => void;
    api.PATCH.mockReturnValueOnce(new Promise(resolve => { reject = () => resolve({ error: { code: 50000 } }); }));
    api.GET.mockResolvedValueOnce(records("第一条", "next")).mockRejectedValueOnce(new TypeError("offline"));
    render(<UnreadCountsProvider notificationCount={1} directMessageCount={0}>
      <NotificationList unreadOnly onTypeChange={vi.fn()} />
    </UnreadCountsProvider>, { wrapper: Wrapper });
    await screen.findByText("第一条");
    const { result } = renderHook(useNotificationActions, { wrapper: Wrapper });
    act(() => result.current.markRead.mutate("第一条"));
    await waitFor(() => expect(screen.queryByText(/第一条/)).toBeNull());
    expect(screen.getByRole("button", { name: "加载更多" })).toBeDisabled();
    await act(async () => reject());
    await screen.findByText("第一条");
    expect(await screen.findByRole("button", { name: "更新失败，重试" })).toBeVisible();
    const cached = client.getQueryData<{ pages: { meta: { cursor: string } }[] }>(
      queryKeys.notifications.list(undefined, "u1", true));
    expect(cached?.pages[0].meta.cursor).toBe("next");
  });

  it("已删除内容在更新失败时不能重新出现，其他通知保留", async () => {
    api.DELETE.mockResolvedValueOnce({ data: { code: 0 } });
    const original = records("删除项");
    original.data.data.push(...records("仍保留").data.data);
    api.GET.mockResolvedValueOnce(original).mockRejectedValueOnce(new TypeError("offline"));
    render(inbox(2), { wrapper: Wrapper });
    await screen.findByText("删除项");
    const { result } = renderHook(useNotificationActions, { wrapper: Wrapper });
    act(() => result.current.remove.mutate("删除项"));
    await screen.findByRole("button", { name: "更新失败，重试" });
    expect(screen.queryByText("删除项")).toBeNull();
    expect(screen.getByText("仍保留")).toBeVisible();
    expect(api.DELETE).toHaveBeenCalledTimes(1);
  });

  it("删除期间未读增加，删除失败后仍能看到原通知与新通知", async () => {
    let finish!: () => void;
    api.DELETE.mockReturnValueOnce(new Promise(resolve => { finish = () => resolve({ error: { code: 50000 } }); }));
    const updated = records("新通知");
    updated.data.data.push(...records("原通知").data.data);
    api.GET.mockResolvedValueOnce(records("原通知")).mockResolvedValue(updated);
    const view = render(inbox(1), { wrapper: Wrapper });
    await screen.findByText("原通知");
    const { result } = renderHook(useNotificationActions, { wrapper: Wrapper });
    act(() => result.current.remove.mutate("原通知"));
    await waitFor(() => expect(api.DELETE).toHaveBeenCalledOnce());
    view.rerender(inbox(2));
    expect(api.GET).toHaveBeenCalledOnce();
    finish();
    expect(await screen.findByText("新通知")).toBeVisible();
    expect(screen.getByText("原通知")).toBeVisible();
    expect(api.GET).toHaveBeenCalledTimes(2);
  });

  it.each([{ status: 403 }, { code: 40007 }])(
    "续页失效 %o 后重试期间及临时失败均不再显示旧通知",
    async error => {
      let fail!: () => void;
      api.GET.mockResolvedValueOnce(records("旧通知", "stale"))
        .mockResolvedValueOnce({ error })
        .mockReturnValueOnce(new Promise((_, reject) => { fail = () => reject(new TypeError("offline")); }))
        .mockResolvedValueOnce(records("新通知"));
      render(inbox(1), { wrapper: Wrapper });
      fireEvent.click(await screen.findByRole("button", { name: "加载更多" }));
      fireEvent.click(await screen.findByRole("button", { name: "重试" }));
      await waitFor(() => expect(api.GET).toHaveBeenCalledTimes(3));
      expect(screen.queryByText("旧通知")).toBeNull();
      expect(api.GET.mock.calls[2][1].params.query).not.toHaveProperty("cursor");
      fail();
      await screen.findByRole("button", { name: /重试/ });
      expect(screen.queryByText("旧通知")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "重试" }));
      expect(await screen.findByText("新通知")).toBeVisible();
      expect(api.GET.mock.calls[3][1].params.query).not.toHaveProperty("cursor");
      expect(screen.queryByText("旧通知")).toBeNull();
    },
  );

  it.each(["PATCH", "POST"] as const)("未出现其他操作时 %s 失败仍还原本人未读状态", async method => {
    const unread = queryKeys.notifications.unread("u1");
    client.setQueryData(unread, 2);
    api[method].mockResolvedValueOnce({ error: { status: 503 } });
    api.GET.mockResolvedValueOnce(records("未读项")).mockRejectedValueOnce(new TypeError("offline"));
    render(inbox(2), { wrapper: Wrapper });
    const { result } = renderHook(useNotificationActions, { wrapper: Wrapper });
    await screen.findByText("未读项");
    act(() => {
      if (method === "PATCH") result.current.markRead.mutate("未读项");
      else result.current.markAllRead.mutate();
    });
    await screen.findByRole("button", { name: "更新失败，重试" });
    expect(screen.getByText("未读项")).toBeVisible();
    expect(client.getQueryData(unread)).toBe(2);
  });

  it("较晚的标读失败不能把已无权查看的旧列表回滚回来", async () => {
    let fail!: () => void;
    api.PATCH.mockReturnValueOnce(new Promise(resolve => { fail = () => resolve({ error: { status: 403 } }); }));
    api.GET.mockResolvedValueOnce(records("旧通知", "stale"))
      .mockResolvedValueOnce({ error: { status: 403 } })
      .mockRejectedValueOnce(new TypeError("offline"));
    render(inbox(1), { wrapper: Wrapper });
    const { result } = renderHook(useNotificationActions, { wrapper: Wrapper });
    await screen.findByText("旧通知");
    act(() => result.current.markRead.mutate("旧通知"));
    await screen.findByText("旧通知（已读）");
    fireEvent.click(screen.getByRole("button", { name: "加载更多" }));
    await screen.findByText("通知加载失败");
    expect(screen.queryByText(/旧通知/)).toBeNull();
    fail();
    await waitFor(() => expect(api.GET).toHaveBeenCalledTimes(3));
    await screen.findByRole("button", { name: /重试/ });
    expect(screen.queryByText(/旧通知/)).toBeNull();
    expect(screen.getByText("通知加载失败")).toBeVisible();
  });

  it("更新失败保留已有内容，可原地重试", async () => {
    api.GET.mockResolvedValueOnce(records("原通知")).mockResolvedValueOnce({ error: { code: 50000 } })
      .mockResolvedValue(records("重新载入"));
    const view = render(inbox(1), { wrapper: Wrapper });
    await screen.findByText("原通知");
    view.rerender(inbox(2));
    const retry = await screen.findByRole("button", { name: "更新失败，重试" });
    expect(screen.getByText("原通知")).toBeVisible();
    fireEvent.click(retry);
    expect(await screen.findByText("重新载入")).toBeVisible();
  });
});
