import consumer from "@/test/admin-delivery-consumer.json";
import type { components } from "@/api/types";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { AppChrome, getAppChromeMode } from "@/components/layout/app-chrome";

describe("AppChrome 路由模式", () => {
  test.each(["/", "/search", "/threads/t1", "/users/u1", "/wallet", "/moments", "/moments/m1"])(
    "%s 使用社区三栏",
    (pathname) => {
      expect(getAppChromeMode(pathname)).toBe("community");
    },
  );

  test.each(["/me", "/me/appearance", "/me/privacy", "/me/security", "/me/password", "/me/email", "/bookmarks", "/messages", "/messages/c1", "/threads/create", "/threads/t1/edit"])(
    "%s 使用宽工作区",
    (pathname) => {
      expect(getAppChromeMode(pathname)).toBe("workspace");
    },
  );

  test.each(["/login", "/register", "/forgot-password", "/reset-password"])(
    "%s 使用认证页骨架",
    (pathname) => {
      expect(getAppChromeMode(pathname)).toBe("auth");
    },
  );
});


const { mockPathname, mockAuth, mockMeta } = vi.hoisted(() => ({ mockPathname: vi.fn(), mockAuth: vi.fn(), mockMeta: vi.fn() }));
vi.mock("@/api/hooks/use-api-meta", () => ({ useApiMeta: mockMeta }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ back: vi.fn() }), usePathname: () => mockPathname() }));
vi.mock("@/lib/auth", () => ({ useAuth: () => mockAuth() }));
vi.mock("@/api/hooks/use-unread-count", () => ({ useUnreadCount: () => ({ data: 0 }) }));
const mockDirectUnread = vi.hoisted(() => vi.fn(() => ({ data: { total: 0, pendingRequestCount: 0 } })));
vi.mock("@/api/hooks/use-direct-conversations", () => ({ useDirectUnreadCount: mockDirectUnread }));
vi.mock("@/components/layout/nav-bar", () => ({ NavBar: () => <aside aria-label="全局导航" /> }));
vi.mock("@/components/layout/app-context-rail", () => ({ AppContextRail: () => <aside aria-label="快捷信息" /> }));
vi.mock("@/components/layout/theme-menu", () => ({ ThemeMenu: () => <button aria-label="外观" /> }));

beforeEach(() => { vi.clearAllMocks(); mockMeta.mockReturnValue({}); mockAuth.mockReturnValue({ user: null }); });
afterEach(cleanup);

test("社区与工作区切换持续保留同一右栏与网格", () => {
  mockPathname.mockReturnValue("/");
  const { container, rerender } = render(<AppChrome>内容</AppChrome>);
  const rail = screen.getByRole("complementary", { name: "快捷信息" });
  const grid = container.querySelector('[data-slot="app-chrome"]')?.className;
  for (const path of ["/bookmarks", "/me", "/messages", "/threads/create", "/moments"]) {
    mockPathname.mockReturnValue(path);
    rerender(<AppChrome>内容</AppChrome>);
    expect(screen.getByRole("complementary", { name: "快捷信息" })).toBe(rail);
    expect(container.querySelector('[data-slot="app-chrome"]')?.className).toBe(grid);
  }
});

test.each(["/login", "/station"])("%s 不挂主站账户栏或查询", (path) => {
  mockPathname.mockReturnValue(path);
  render(<AppChrome>内容</AppChrome>);
  expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  expect(mockAuth).not.toHaveBeenCalled();
  expect(mockMeta).not.toHaveBeenCalled();
});

const data = {
  title: "临时维护", content: "暂时只读，稍后恢复。",
  startsAt: "2026-11-01T12:00:00.000Z", endsAt: "2026-11-01T13:00:00.000Z",
};

describe("社区维护公告", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-01T12:59:58Z"));
    mockPathname.mockReturnValue("/");
    sessionStorage.clear();
  });
  afterEach(() => { vi.useRealTimers(); sessionStorage.clear(); });

  test("同一后端跨端样本的维护公告在生效时段可展开", () => {
    const maintenanceNotice: components["schemas"]["MaintenanceNoticeResponseDto"] = consumer.maintenanceNotice;
    vi.setSystemTime(new Date(maintenanceNotice.startsAt));
    mockMeta.mockReturnValue({ data: { maintenanceNotice } });
    render(<AppChrome>内容</AppChrome>);
    fireEvent.click(screen.getByRole("button", { name: "今晚维护" }));
    expect(screen.getByText(maintenanceNotice.content)).toBeVisible();
  });

  test("仅社区展示。仅按需展开正文，到期自动消失", () => {
    mockMeta.mockReturnValue({ data: { maintenanceNotice: data } });
    const view = render(<AppChrome>内容</AppChrome>);
    expect(screen.getByText(data.title)).toBeVisible();
    expect(screen.queryByText(data.content)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: data.title }));
    expect(screen.getByText(data.content)).toBeVisible();
    mockPathname.mockReturnValue("/threads/create");
    view.rerender(<AppChrome>内容</AppChrome>);
    expect(screen.queryByText(data.title)).toBeNull();
    mockPathname.mockReturnValue("/moments");
    view.rerender(<AppChrome>内容</AppChrome>);
    expect(screen.getByText(data.title)).toBeVisible();
    act(() => vi.advanceTimersByTime(2004));
    expect(screen.queryByText(data.title)).toBeNull();
  });

  test("公告标题和正文相同时只保留一处内容及关闭", () => {
    mockMeta.mockReturnValue({ data: { maintenanceNotice: { ...data, content: ` ${data.title} ` } } });
    render(<AppChrome>内容</AppChrome>);
    expect(screen.getAllByText(data.title)).toHaveLength(1);
    expect(screen.queryByRole("button", { name: data.title })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "关闭维护公告" }));
    expect(screen.queryByText(data.title)).toBeNull();
  });

  test("关闭后本次访问不重复提示，正文变化后重新出现，纯文本不会执行", () => {
    mockMeta.mockReturnValue({ data: { maintenanceNotice: data } });
    const first = render(<AppChrome>内容</AppChrome>);
    fireEvent.click(screen.getByRole("button", { name: "关闭维护公告" }));
    expect(screen.queryByText(data.title)).toBeNull();
    first.unmount();
    const next = render(<AppChrome>内容</AppChrome>);
    expect(screen.queryByText(data.title)).toBeNull();
    const content = "<img src=x onerror=alert(1)>";
    mockMeta.mockReturnValue({ data: { maintenanceNotice: { ...data, content } } });
    next.rerender(<AppChrome>内容</AppChrome>);
    fireEvent.click(screen.getByRole("button", { name: data.title }));
    expect(screen.getByText(content)).toBeInTheDocument();
    expect(next.container.querySelector("img")).toBeNull();
  });

  test.each([undefined, {}, { content: " " }, { title: {} }, { endsAt: "not-a-date" }, { startsAt: "2026-12-12T00:00:00Z" }])("缺失或无效公告不干扰社区屏幕 %#", change => {
    const notice = change === undefined ? undefined : Object.keys(change).length ? { ...data, ...change } : {};
    mockMeta.mockReturnValue({ data: { maintenanceNotice: notice } });
    render(<AppChrome>内容</AppChrome>);
    expect(screen.queryByRole("region", { name: "维护公告" })).toBeNull();
    expect(screen.getByText("内容")).toBeVisible();
  });
});

test.each([
  ["5.46.0-dev.20261217.1", false],
  ["5.47.0-dev.20261229.1", true],
  ["5.50.0", true],
  [undefined, false],
] as const)("按已核验的契约和初始化登录状态开放新读取能力 %s", async (contractVersion, expected) => {
  const { useReadingViewer } = await import("../reading-viewer");
  function Probe() { return <span>{useReadingViewer() ?? "无本人能力"}</span>; }
  mockPathname.mockReturnValue("/messages");
  mockMeta.mockReturnValue({ data: { contractVersion } });
  mockAuth.mockReturnValue({ user: { id: "本人甲" }, isInitialized: true });
  const view = render(<AppChrome><Probe /></AppChrome>);
  expect(screen.getByText(expected ? "本人甲" : "无本人能力")).toBeVisible();
  mockAuth.mockReturnValue({ user: { id: "本人甲" }, isInitialized: false });
  view.rerender(<AppChrome><Probe /></AppChrome>);
  expect(screen.getByText("无本人能力")).toBeVisible();
  mockAuth.mockReturnValue({ user: null, isInitialized: true });
  view.rerender(<AppChrome><Probe /></AppChrome>);
  expect(screen.getByText("无本人能力")).toBeVisible();
});

test("恢复中和退出后不展示旧账号未读或请求，登录确认后按未读进入私聊", () => {
  mockPathname.mockReturnValue("/account");
  mockDirectUnread.mockReturnValue({ data: { total: 3, pendingRequestCount: 1 } });
  const account = { id: "u1" };
  try {
    mockAuth.mockReturnValue({ user: account, isInitialized: false });
    const frame = () => <AppChrome>内容</AppChrome>;
    const view = render(frame());
    expect(mockDirectUnread).toHaveBeenLastCalledWith(undefined);
    expect(screen.getByRole("link", { name: "消息" })).toHaveAttribute("href", "/notifications");
    mockAuth.mockReturnValue({ user: account, isInitialized: true });
    view.rerender(frame());
    expect(mockDirectUnread).toHaveBeenLastCalledWith(account.id);
    expect(screen.getByRole("link", { name: "消息，2 条未读，1 条消息请求" })).toHaveAttribute("href", "/messages");
    mockAuth.mockReturnValue({ user: null, isInitialized: true });
    view.rerender(frame());
    expect(mockDirectUnread).toHaveBeenLastCalledWith(undefined);
    expect(screen.getByRole("link", { name: "消息" })).toHaveAttribute("href", "/notifications");
  } finally {
    mockDirectUnread.mockReset();
  }
});
