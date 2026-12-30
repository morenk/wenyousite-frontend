import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { MobileHomeHeader, MobileSearchLink, MobileNavigation, MobileBackBar, isMobileMainPage } from "../mobile-navigation";
import { UnreadCountsProvider } from "../unread-counts-context";

const mocks = vi.hoisted(() => ({ path: "/", user: null as { id: string } | null, back: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => mocks.path, useRouter: () => ({ back: mocks.back }) }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: mocks.user }) }));
beforeEach(() => { mocks.path = "/"; mocks.user = null; mocks.back.mockClear(); window.history.replaceState({}, ""); });
afterEach(cleanup);

test("首页默认搜主题，动态入口默认搜动态", () => {
  const view = render(<MobileHomeHeader />);
  expect(screen.getByRole("link", { name: "搜索主题" })).toHaveAttribute("href", "/search");
  mocks.path = "/moments";
  view.rerender(<MobileSearchLink />);
  expect(screen.getByRole("link", { name: "搜索全站内容" })).toHaveAttribute("href", "/search?tab=moments");
});

test("游客四个主分支可达，发布保留两个登录回跳目标", async () => {
  render(<MobileNavigation />);
  for (const [name, href] of [["首页", "/"], ["动态", "/moments"], ["消息", "/notifications"], ["我的", "/account"]]) {
    expect(screen.getByRole("link", { name })).toHaveAttribute("href", href);
  }
  await userEvent.click(screen.getByRole("button", { name: "打开发布菜单" }));
  for (const [name, next] of [["发布主题帖", "/threads/create"], ["发布动态", "/moments/create"]]) {
    const href = new URL(screen.getByRole("link", { name: new RegExp(name) }).getAttribute("href")!, location.origin);
    expect(href.pathname).toBe("/login"); expect(href.searchParams.get("next")).toBe(next);
  }
});

test("通知与私聊合计未读；私聊仍选中消息分支；99+ 仅缩短视觉数字", () => {
  mocks.path = "/messages"; mocks.user = { id: "me" };
  render(<UnreadCountsProvider notificationCount={98} directMessageCount={4}><MobileNavigation /></UnreadCountsProvider>);
  expect(screen.getByRole("link", { name: "消息，102 条未读" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByText("99+")).toBeInTheDocument();
});

test("登录后的发布选项进入现有主题草稿或动态发布器", async () => {
  mocks.user = { id: "me" };
  render(<MobileNavigation />);
  await userEvent.click(screen.getByRole("button", { name: "打开发布菜单" }));
  expect(screen.getByRole("link", { name: /发布主题帖/ })).toHaveAttribute("href", "/threads/create");
  expect(screen.getByRole("link", { name: /发布动态/ })).toHaveAttribute("href", "/moments/create");
});

test("发布文字和图标属于同一按钮；文字激活后可关闭并恢复焦点", async () => {
  render(<MobileNavigation />);
  const label = screen.getByText("发布", { exact: true });
  const trigger = screen.getByRole("button", { name: "打开发布菜单" });
  expect(trigger).toContainElement(label);
  await userEvent.click(label);
  expect(screen.getByRole("navigation", { name: "发布选项" })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "关闭发布菜单" }));
  expect(screen.queryByRole("navigation", { name: "发布选项" })).toBeNull();
  expect(trigger).toHaveFocus();
});

test.each(["/search", "/threads/t1", "/threads/create", "/messages/c1", "/me", "/login"])("%s 二级页不遮挡底部操作；独立深链提供返回", path => {
  mocks.path = path;
  expect(isMobileMainPage(path)).toBe(false);
  render(<><MobileNavigation /><MobileBackBar /></>);
  expect(screen.queryByRole("navigation", { name: "移动主导航" })).toBeNull();
  expect(screen.getByRole("link", { name: "返回" })).toHaveAttribute("href", path.startsWith("/messages") ? "/messages" : path === "/me" ? "/account" : "/");
});

test("有已记录站内历史时返回实际上一页；由现有导航守卫处理未保存内容", () => {
  mocks.path = "/search";
  window.history.replaceState({ __wenyouHistory: { index: 1 } }, "");
  render(<MobileBackBar />);
  fireEvent.click(screen.getByRole("link", { name: "返回" }));
  expect(mocks.back).toHaveBeenCalledOnce();
  expect(screen.queryByRole("link", { name: "搜索全站内容" })).toBeNull();
});

test.each([
  ["/", 0, 2, 0, "/messages", "消息，2 条未读"],
  ["/moments", 0, 1, 1, "/messages", "消息，1 条消息请求"],
  ["/account", 3, 0, 0, "/notifications", "消息，3 条未读"],
  ["/", 1, 3, 2, "/notifications", "消息，2 条未读，2 条消息请求"],
  ["/", 0, 0, 0, "/notifications", "消息"],
  ["/messages", 2, 0, 0, "/messages", "消息，2 条未读"],
  ["/notifications", 0, 5, 0, "/notifications", "消息，5 条未读"],
] as const)("从 %s 进入消息，通知 %i，私聊合计 %i，其中请求 %i", (path, notifications, direct, requests, href, name) => {
  mocks.user = { id: "me" };
  mocks.path = path;
  render(<UnreadCountsProvider notificationCount={notifications} directMessageCount={direct} pendingRequestCount={requests}>
    <MobileNavigation />
  </UnreadCountsProvider>);
  expect(screen.getByRole("link", { name })).toHaveAttribute("href", href);
});

test("未读计数未齐时不推断另一分区为零，轮询改变链接不替换焦点", () => {
  mocks.user = { id: "me" };
  const nav = (ready: boolean) => <UnreadCountsProvider notificationCount={0} directMessageCount={1} countsReady={ready}>
    <MobileNavigation />
  </UnreadCountsProvider>;
  const view = render(nav(false));
  const entry = screen.getByRole("link", { name: /消息/ });
  entry.focus();
  expect(entry).toHaveAttribute("href", "/notifications");
  view.rerender(nav(true));
  expect(entry).toHaveFocus();
  expect(entry).toHaveAttribute("href", "/messages");
});
