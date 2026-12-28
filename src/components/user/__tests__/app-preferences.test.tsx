import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AppPreferences } from "../app-preferences";

const state = vi.hoisted(() => ({
  user: { id: "me" } as { id: string } | null,
  current: true,
  deferred: false,
  proceed: undefined as (() => void) | undefined,
  request: vi.fn(), logout: vi.fn(), replace: vi.fn(), error: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: state.replace }) }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: state.user, logout: state.logout }) }));
vi.mock("@/lib/auth-store", () => ({ getAuthSnapshot: () => ({ user: state.user }) }));
vi.mock("@/api/hooks/use-auth-actions", () => ({ useLogout: () => ({ mutateAsync: state.request }) }));
vi.mock("@/lib/auth-session-signal", () => ({ getAuthSessionSignal: () => new AbortController().signal, isAuthSessionCurrent: () => state.current }));
vi.mock("@/lib/navigation-history", () => ({ requestGuardedAction: (proceed: () => void) => { if (state.deferred) state.proceed = proceed; else proceed(); } }));
vi.mock("sonner", () => ({ toast: { error: state.error, success: vi.fn() } }));
vi.mock("@/components/layout/theme-menu", () => ({ ThemeMenu: () => <button>外观设置</button> }));
vi.mock("@/components/layout/pwa-install", () => ({ PwaInstall: () => <button>添加到主屏幕</button> }));
vi.mock("@/components/download/app-download-entry", () => ({ AppDownloadEntry: () => <button>下载 APP</button> }));
beforeEach(() => {
  vi.clearAllMocks(); state.user = { id: "me" }; state.current = true;
  state.deferred = false; state.proceed = undefined; state.request.mockResolvedValue(undefined);
});
afterEach(cleanup);

test("游客保留偏好、安装和下载，没有退出动作", () => {
  state.user = null; render(<AppPreferences />);
  expect(screen.getByRole("button", { name: "添加到主屏幕" })).toBeVisible();
  expect(screen.getByRole("button", { name: "下载 APP" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "退出登录" })).toBeNull();
});

test("等待退出期间防重复并阻止开始新编辑；成功才清理会话和返回我的", async () => {
  let resolve!: () => void;
  state.request.mockImplementation(() => new Promise<void>(done => { resolve = done; }));
  render(<AppPreferences />);
  const button = screen.getByRole("button", { name: "退出登录" });
  fireEvent.click(button); fireEvent.click(button);
  expect(state.request).toHaveBeenCalledOnce(); expect(button).toBeDisabled();
  expect(screen.getByRole("dialog", { name: "正在退出" })).toBeVisible();
  expect(state.logout).not.toHaveBeenCalled();
  await act(async () => resolve());
  expect(state.logout).toHaveBeenCalledWith({ redirectTo: "/account" });
  expect(state.replace).toHaveBeenCalledWith("/account");
});

test("退出失败保留会话、显示错误并可重试", async () => {
  state.request.mockRejectedValue(new Error("offline")); render(<AppPreferences />);
  fireEvent.click(screen.getByRole("button", { name: "退出登录" }));
  await waitFor(() => expect(state.error).toHaveBeenCalledWith("退出失败，请检查网络后重试"));
  expect(state.logout).not.toHaveBeenCalled(); expect(state.replace).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "退出登录" })).toBeEnabled();
});

test("离开确认后会话已变化时不退出新账号", async () => {
  state.deferred = true; render(<AppPreferences />);
  fireEvent.click(screen.getByRole("button", { name: "退出登录" }));
  expect(state.request).not.toHaveBeenCalled();
  state.current = false;
  await act(async () => state.proceed?.());
  expect(state.request).not.toHaveBeenCalled(); expect(state.logout).not.toHaveBeenCalled();
});

test("旧退出响应晚于账号切换时不清理新会话或跳转", async () => {
  let resolve!: () => void;
  state.request.mockImplementation(() => new Promise<void>(done => { resolve = done; }));
  render(<AppPreferences />); fireEvent.click(screen.getByRole("button", { name: "退出登录" }));
  state.current = false;
  await act(async () => resolve());
  expect(state.logout).not.toHaveBeenCalled(); expect(state.replace).not.toHaveBeenCalled();
});
