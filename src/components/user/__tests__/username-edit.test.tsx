/** UsernameEdit 组件测试：默认只读、未改动不提交、非法字符报错、合法修改调 PATCH */

import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, cleanup } from "@testing-library/react";
import { AUTH_SESSION_MARKER_KEY, clearAuthSession, setAuthSession } from "@/lib/auth-store";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { mockUseAuth } = vi.hoisted(() => ({ mockUseAuth: vi.fn() }));
const { mockUseUpdateProfile } = vi.hoisted(() => ({
  mockUseUpdateProfile: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/ui/confirm-provider", () => ({ useConfirm: () => vi.fn().mockResolvedValue(true) }));

vi.mock("@/lib/auth", () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock("@/api/hooks/use-update-profile", () => ({
  useUpdateProfile: () => mockUseUpdateProfile(),
}));

vi.mock("@tanstack/react-query", async () => {
  const actual = await vi.importActual("@tanstack/react-query");
  return {
    ...actual,
    useQueryClient: () => ({ invalidateQueries: vi.fn().mockResolvedValue(undefined) }),
  };
});

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { toast } from "sonner";
import { UsernameEdit } from "@/components/user/username-edit";

function renderWithQC(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe("UsernameEdit", () => {
  const actor = { id: "u1", username: "morenk", email: "me@example.test", role: "USER", avatar: null };
  const setAuth = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    setAuthSession(actor, "token-1");
    mockUseAuth.mockReturnValue({
      user: { id: "u1", username: "morenk" },
      accessToken: "token-1",
      setAuth,
    });
    mockUseUpdateProfile.mockReturnValue({
      isPending: false,
      mutateAsync: vi.fn().mockResolvedValue(undefined),
    });
  });

  afterEach(() => { cleanup(); clearAuthSession(); });

  test("弹窗回填当前用户名，未修改时不能提交", () => {
    renderWithQC(<UsernameEdit currentUsername="morenk" />);
    expect(screen.getByRole("dialog", { name: "修改用户名" })).toBeInTheDocument();
    expect(screen.getByLabelText("新用户名")).toHaveValue("morenk");
    expect(screen.getByRole("button", { name: "保存" })).toBeDisabled();
  });

  test("非法字符显示校验错误且不调接口", async () => {
    const user = userEvent.setup();
    const mutateAsync = vi.fn().mockResolvedValue(undefined);
    mockUseUpdateProfile.mockReturnValue({ isPending: false, mutateAsync });

    renderWithQC(<UsernameEdit currentUsername="morenk" />);
    await user.clear(screen.getByLabelText("新用户名"));
    await user.type(screen.getByLabelText("新用户名"), "bad name!");
    await user.click(screen.getByRole("button", { name: "保存" }));

    expect(screen.getByText("用户名只能包含字母、数字和中文")).toBeInTheDocument();
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  test("合法修改：PATCH 只传 username 并同步 setAuth", async () => {
    const user = userEvent.setup();
    const mutateAsync = vi.fn().mockResolvedValue(undefined);
    mockUseUpdateProfile.mockReturnValue({ isPending: false, mutateAsync });

    renderWithQC(<UsernameEdit currentUsername="morenk" />);
    await user.clear(screen.getByLabelText("新用户名"));
    await user.type(screen.getByLabelText("新用户名"), "newuser");
    await user.click(screen.getByRole("button", { name: "保存" }));

    expect(mutateAsync).toHaveBeenCalledWith({ username: "newuser" });
    expect(setAuth).toHaveBeenCalledWith(
      expect.objectContaining({ id: "u1", username: "newuser" }),
      "token-1",
    );
    expect(toast.success).toHaveBeenCalledWith("用户名已更新");
  });

  test.each(["续期", "切换账号", "跨标签换号", "退出再登录", "离页"])("修改用户名期间%s，回执只同步当前会话的最新资料", async (change) => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    let finish!: () => void;
    const mutateAsync = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    mockUseUpdateProfile.mockReturnValue({ isPending: false, mutateAsync });
    const view = renderWithQC(<UsernameEdit currentUsername={actor.username} onClose={onClose} />);
    await user.clear(screen.getByLabelText("新用户名"));
    await user.type(screen.getByLabelText("新用户名"), "newuser");
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(mutateAsync).toHaveBeenCalledOnce();
    if (change === "续期") setAuthSession({ ...actor, avatar: "fresh" }, "token-2", { announce: false });
    if (change === "切换账号") setAuthSession({ ...actor, id: "u2" }, "another");
    if (change === "退出再登录") { clearAuthSession(); setAuthSession(actor, "returned"); }
    if (change === "跨标签换号") localStorage.setItem(AUTH_SESSION_MARKER_KEY, JSON.stringify({ userId: "u2" }));
    if (change === "离页") view.unmount();
    await act(async () => finish());
    if (change === "续期") {
      expect(setAuth).toHaveBeenCalledExactlyOnceWith({ ...actor, username: "newuser", avatar: "fresh" }, "token-2");
      expect(onClose).toHaveBeenCalledOnce();
    } else {
      expect(setAuth).not.toHaveBeenCalled();
      expect(toast.success).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
    }
  });

  test("用户名冲突（40900）提示已被占用", async () => {
    const user = userEvent.setup();
    mockUseUpdateProfile.mockReturnValue({
      isPending: false,
      mutateAsync: vi.fn().mockRejectedValueOnce({ code: 40900, message: "用户名已被占用" }),
    });

    renderWithQC(<UsernameEdit currentUsername="morenk" />);
    await user.clear(screen.getByLabelText("新用户名"));
    await user.type(screen.getByLabelText("新用户名"), "taken");
    await user.click(screen.getByRole("button", { name: "保存" }));

    expect(screen.getByText("用户名已被占用")).toBeInTheDocument();
  });

  test("后端 7 天冷却消息原样展示", async () => {
    const user = userEvent.setup();
    mockUseUpdateProfile.mockReturnValue({
      isPending: false,
      mutateAsync: vi.fn().mockRejectedValueOnce({
        code: 40000,
        message: "用户名修改后需间隔 7 天，剩余 6 天",
      }),
    });

    renderWithQC(<UsernameEdit currentUsername="morenk" />);
    await user.clear(screen.getByLabelText("新用户名"));
    await user.type(screen.getByLabelText("新用户名"), "taken");
    await user.click(screen.getByRole("button", { name: "保存" }));

    expect(screen.getByText("用户名修改后需间隔 7 天，剩余 6 天")).toBeInTheDocument();
  });
});
