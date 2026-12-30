import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import AccountPage from "./page";

const state = vi.hoisted(() => ({
  user: null as { id: string } | null,
  initialized: true,
  loading: false,
  error: null as Error | null,
  walletError: null as Error | null,
  refetch: vi.fn(),
  walletRefetch: vi.fn(),
  meHook: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: state.user, isInitialized: state.initialized }) }));
vi.mock("@/api/hooks/use-me", () => ({ useMe: () => {
  state.meHook();
  return {
    data: { username: "测试读者", avatar: null, level: 4, experience: 150, currentLevelExperience: 100, nextLevelExperience: 200, _count: { followers: 9, following: 7 } },
    isLoading: state.loading, error: state.error, refetch: state.refetch,
  };
} }));
vi.mock("@/api/hooks/use-economy", () => ({ useWallet: () => ({ data: state.walletError ? null : { balance: "41" }, error: state.walletError, refetch: state.walletRefetch }) }));
vi.mock("@/api/hooks/use-user-recent-replies", () => ({ useUserRecentReplies: () => ({ data: [], refetch: vi.fn() }) }));
vi.mock("@/components/user/app-preferences", () => ({ AppPreferences: () => <div>应用设置入口</div> }));
vi.mock("@/components/user/user-created-threads", () => ({ UserCreatedThreads: () => <div>主题列表</div> }));
vi.mock("@/components/user/user-played-threads", () => ({ UserPlayedThreads: () => <div>参与列表</div> }));
vi.mock("@/components/user/user-recent-replies", () => ({ UserRecentReplies: () => <div>回复列表</div> }));
vi.mock("@/components/moment/user-moments-section", () => ({ UserMomentsSection: () => <div>动态列表</div> }));
beforeEach(() => {
  state.user = null;
  state.initialized = true;
  state.loading = false;
  state.error = state.walletError = null;
  vi.clearAllMocks();
});
afterEach(cleanup);

test("游客保留登录回跳、注册及应用设置，不请求私有资料", () => {
  render(<AccountPage />);
  const login = new URL(screen.getByRole("link", { name: "登录" }).getAttribute("href")!, location.origin);
  expect(login.pathname).toBe("/login");
  expect(login.searchParams.get("next")).toBe("/account");
  const signup = new URL(screen.getByRole("link", { name: "注册账号" }).getAttribute("href")!, location.origin);
  expect(signup.pathname).toBe("/register");
  expect(signup.searchParams.get("next")).toBe("/account");
  expect(screen.queryByText("游客")).toBeNull();
  expect(screen.queryByRole("navigation", { name: "我的工具" })).toBeNull();
  expect(screen.getByText("应用设置入口")).toBeVisible();
  expect(state.meHook).not.toHaveBeenCalled();
});

test("认证恢复期间不闪现登录表单，也不请求私有资料", () => {
  state.initialized = false;
  render(<AccountPage />);
  expect(screen.queryByRole("link", { name: "登录" })).toBeNull();
  expect(screen.queryByText("应用设置入口")).toBeNull();
  expect(state.meHook).not.toHaveBeenCalled();
});

test("登录后个人资料、所有工具和四类内容可达", async () => {
  state.user = { id: "me" };
  render(<AccountPage />);
  expect(screen.getByRole("link", { name: "查看个人主页" })).toHaveAttribute("href", "/users/me");
  for (const [name, href] of [["收藏夹", "/bookmarks"], ["草稿箱", "/threads/create"], ["温油", "/wallet"], ["设置", "/me"]]) {
    expect(screen.getByRole("navigation", { name: "我的工具" }).querySelector(`a[href="${href}"]`)).toHaveTextContent(name);
  }
  expect(screen.getByRole("progressbar", { name: "等级经验" })).toHaveAttribute("value", "50");
  expect(screen.getByText("主题列表")).toBeVisible();
  for (const [tab, content] of [["动态", "动态列表"], ["参与", "参与列表"], ["回复", "回复列表"]]) {
    await userEvent.click(screen.getByRole("tab", { name: tab }));
    await waitFor(() => expect(screen.getByText(content)).toBeVisible());
  }
  expect(screen.queryByText("应用设置入口")).toBeNull();
});

test("资料和钱包出错仍保留工具与独立重试，不挡住设置入口", async () => {
  state.user = { id: "me" };
  state.error = state.walletError = new Error("offline");
  render(<AccountPage />);
  expect(screen.getByText("资料加载失败")).toBeVisible();
  expect(screen.getByRole("link", { name: "设置" })).toHaveAttribute("href", "/me");
  await userEvent.click(screen.getByRole("button", { name: /^重试$/ }));
  await userEvent.click(screen.getByRole("button", { name: "温油加载失败，重试" }));
  expect(state.refetch).toHaveBeenCalledOnce();
  expect(state.walletRefetch).toHaveBeenCalledOnce();
});

test("退出后卸载个人内容和工具，恢复访客入口", () => {
  state.user = { id: "me" };
  const view = render(<AccountPage />);
  expect(screen.getByText("测试读者")).toBeVisible();
  state.user = null;
  view.rerender(<AccountPage />);
  expect(screen.queryByText("测试读者")).toBeNull();
  expect(screen.queryByText("主题列表")).toBeNull();
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(screen.queryByRole("link", { name: "设置" })).toBeNull();
  expect(screen.getByRole("link", { name: "注册账号" })).toBeVisible();
});
