/** ChangePasswordForm 组件测试：校验/提交/成功后登出跳转 */

import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { AUTH_SESSION_MARKER_KEY, clearAuthSession, setAuthSession } from "@/lib/auth-store";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const { mockChangePassword } = vi.hoisted(() => ({
  mockChangePassword: { mutateAsync: vi.fn() },
}));

vi.mock("@/api/hooks/use-auth-actions", () => ({
  useChangePassword: () => mockChangePassword,
}));

const { mockLogout } = vi.hoisted(() => ({ mockLogout: vi.fn() }));
const { mockReplace } = vi.hoisted(() => ({ mockReplace: vi.fn() }));

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { id: "u1" }, isInitialized: true, logout: mockLogout }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { toast } from "sonner";
import { ChangePasswordForm } from "@/components/user/change-password-form";

function createWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  }
  Wrapper.displayName = "QueryClientWrapper";
  return Wrapper;
}

function fillForm() {
  fireEvent.change(document.getElementById("old-password")!, { target: { value: "OldPass123" } });
  fireEvent.change(document.getElementById("new-password")!, { target: { value: "NewPass456" } });
  fireEvent.change(document.getElementById("confirm-password")!, { target: { value: "NewPass456" } });
}

const actor = { id: "u1", username: "morenk", email: "me@example.test", role: "USER", avatar: null };

beforeEach(() => {
  vi.clearAllMocks();
  setAuthSession(actor, "test-token");
  mockChangePassword.mutateAsync.mockReset().mockResolvedValue(undefined);
});

afterEach(() => { cleanup(); clearAuthSession(); });

describe("ChangePasswordForm", () => {
  test("提交成功后调用接口并登出跳登录", async () => {
    render(<ChangePasswordForm />, { wrapper: createWrapper() });
    fillForm();
    fireEvent.click(screen.getByRole("button", { name: "保存新密码" }));

    await waitFor(() => {
      expect(mockChangePassword.mutateAsync).toHaveBeenCalledWith({
        oldPassword: "OldPass123",
        newPassword: "NewPass456",
      });
    });
    expect(mockLogout).toHaveBeenCalledWith({ redirectTo: "/login" });
    expect(mockReplace).not.toHaveBeenCalled();
  });

  test.each(["提交前换号", "提交后换号", "提交前跨标签换号", "提交后跨标签换号", "卸载"])("修改密码时%s，不跨账号提交或退出", async (change) => {
    let finish!: () => void;
    mockChangePassword.mutateAsync.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    const view = render(<ChangePasswordForm />, { wrapper: createWrapper() });
    fillForm();
    const another = () => setAuthSession({ ...actor, id: "u2" }, "other-token");
    // 另一标签写入新账号后，本页尚未收到 storage 事件。
    const switchInAnotherTab = () => localStorage.setItem(AUTH_SESSION_MARKER_KEY, JSON.stringify({ userId: "u2" }));
    if (change === "提交前换号") another();
    if (change === "提交前跨标签换号") switchInAnotherTab();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "保存新密码" })); });
    if (change === "提交前换号" || change === "提交前跨标签换号") {
      expect(mockChangePassword.mutateAsync).not.toHaveBeenCalled();
      return;
    }
    if (change === "提交后换号") another();
    else if (change === "提交后跨标签换号") switchInAnotherTab();
    else view.unmount();
    await act(async () => finish());
    if (change === "卸载") expect(mockLogout).toHaveBeenCalledExactlyOnceWith();
    else expect(mockLogout).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  test("两次新密码不一致时不提交", async () => {
    render(<ChangePasswordForm />, { wrapper: createWrapper() });
    fireEvent.change(document.getElementById("old-password")!, { target: { value: "OldPass123" } });
    fireEvent.change(document.getElementById("new-password")!, { target: { value: "NewPass456" } });
    fireEvent.change(document.getElementById("confirm-password")!, { target: { value: "Wrong456" } });
    fireEvent.click(screen.getByRole("button", { name: "保存新密码" }));

    await waitFor(() => {
      expect(screen.getByText("两次输入的新密码不一致")).toBeInTheDocument();
    });
    expect(mockChangePassword.mutateAsync).not.toHaveBeenCalled();
  });

  test("新密码不合规时提示需求", async () => {
    render(<ChangePasswordForm />, { wrapper: createWrapper() });
    fireEvent.change(document.getElementById("old-password")!, { target: { value: "OldPass123" } });
    fireEvent.change(document.getElementById("new-password")!, { target: { value: "short" } });
    fireEvent.change(document.getElementById("confirm-password")!, { target: { value: "short" } });
    fireEvent.click(screen.getByRole("button", { name: "保存新密码" }));

    await waitFor(() => {
      expect(screen.getByText("密码至少 8 位")).toBeInTheDocument();
    });
    expect(mockChangePassword.mutateAsync).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });
});

test("提交期间不能重复修改，失败保留密码并显示表单错误", async () => {
  let reject!: (error: unknown) => void;
  mockChangePassword.mutateAsync.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
  render(<ChangePasswordForm />, { wrapper: createWrapper() });
  fillForm();
  fireEvent.click(screen.getByRole("button", { name: "保存新密码" }));
  await waitFor(() => expect(document.getElementById("old-password")).toBeDisabled());
  expect(screen.getByRole("button", { name: "保存中…" })).toBeDisabled();
  reject({ message: "当前密码错误", code: 40000 });
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("当前密码错误"));
  expect(document.getElementById("new-password")).toHaveValue("NewPass456");
  expect(mockLogout).not.toHaveBeenCalled();
});
