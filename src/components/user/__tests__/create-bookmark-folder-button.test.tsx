import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AUTH_SESSION_MARKER_KEY, clearAuthSession, setAuthSession } from "@/lib/auth-store";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const {
  mockMutateAsync,
  mockToastError,
  mockToastSuccess,
  mockUseCreateBookmarkFolder,
} = vi.hoisted(() => ({
  mockMutateAsync: vi.fn(),
  mockToastError: vi.fn(),
  mockToastSuccess: vi.fn(),
  mockUseCreateBookmarkFolder: vi.fn(),
}));

vi.mock("@/api/hooks/use-bookmark-folders", () => ({
  useCreateBookmarkFolder: (...args: unknown[]) => mockUseCreateBookmarkFolder(...args),
}));

vi.mock("sonner", () => ({
  toast: { success: mockToastSuccess, error: mockToastError },
}));

import { CreateBookmarkFolderButton } from "@/components/user/create-bookmark-folder-button";

beforeEach(() => {
  setAuthSession({ id: "viewer", username: "本人", email: "me@example.test", role: "USER", avatar: null }, "test-token");
  vi.clearAllMocks();
  mockUseCreateBookmarkFolder.mockReturnValue({
    mutateAsync: mockMutateAsync,
    isPending: false,
  });
  mockMutateAsync.mockResolvedValue({
    id: "folder-1",
    name: "跑团资料",
    isDefault: false,
    itemCount: 0,
    createdAt: "2026-08-16T00:00:00Z",
  });
});

afterEach(() => { cleanup(); clearAuthSession(); });

describe("CreateBookmarkFolderButton", () => {
  test.each([[24, true], [25, false]])("收藏夹名称%s个emoji按后端码点边界验证", async (length, allowed) => {
    const user = userEvent.setup();
    render(<CreateBookmarkFolderButton />);
    await user.click(screen.getByRole("button", { name: "新建主题帖收藏夹" }));
    fireEvent.change(screen.getByLabelText("收藏夹名称"), { target: { value: "😀".repeat(length) } });
    await user.click(screen.getByRole("button", { name: "新建" }));
    if (allowed) expect(mockMutateAsync).toHaveBeenCalledWith("😀".repeat(length));
    else {
      expect(await screen.findByText("名称最多 24 个字符")).toBeInTheDocument();
      expect(mockMutateAsync).not.toHaveBeenCalled();
    }
  });

  test("从明确入口新建收藏夹并回传结果", async () => {
    const user = userEvent.setup();
    const onCreated = vi.fn();
    render(<CreateBookmarkFolderButton onCreated={onCreated} />);

    await user.click(screen.getByRole("button", { name: "新建主题帖收藏夹" }));
    expect(screen.getByRole("dialog", { name: "新建主题帖收藏夹" })).toBeInTheDocument();
    expect(mockUseCreateBookmarkFolder).toHaveBeenCalledWith("threads");
    await user.type(screen.getByLabelText("收藏夹名称"), "  跑团资料  ");
    await user.click(screen.getByRole("button", { name: "新建" }));

    expect(mockMutateAsync).toHaveBeenCalledWith("跑团资料");
    expect(mockToastSuccess).toHaveBeenCalledWith("已新建“跑团资料”");
    expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ id: "folder-1" }));
  });

  test.each(["Escape", "关闭按钮"])("%s 关闭后旧请求不跳转、不覆盖重开的表单", async (method) => {
    const user = userEvent.setup();
    const onCreated = vi.fn();
    let finish!: () => void;
    mockMutateAsync.mockImplementationOnce(() => new Promise((resolve) => {
      finish = () => resolve({ id: "late", name: "旧目录" });
    }));
    render(<CreateBookmarkFolderButton onCreated={onCreated} />);
    const open = screen.getByRole("button", { name: "新建主题帖收藏夹" });
    await user.click(open);
    await user.type(screen.getByLabelText("收藏夹名称"), "旧目录");
    await user.click(screen.getByRole("button", { name: "新建" }));
    expect(mockMutateAsync).toHaveBeenCalledWith("旧目录");
    if (method === "Escape") await user.keyboard("{Escape}");
    else await user.click(screen.getByRole("button", { name: "关闭新建主题帖收藏夹" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(open);
    await user.type(screen.getByLabelText("收藏夹名称"), "下一次");
    await act(async () => finish());
    expect(onCreated).not.toHaveBeenCalled();
    expect(mockToastSuccess).not.toHaveBeenCalled();
    expect(screen.getByLabelText("收藏夹名称")).toHaveValue("下一次");
  });

  test.each(["切换地址", "退出账号", "跨标签换号"])("新建期间%s，即使表单尚未卸载也不返回旧目录", async (change) => {
    const user = userEvent.setup();
    const onCreated = vi.fn();
    const previous = window.location.href;
    let finish!: () => void;
    mockMutateAsync.mockImplementationOnce(() => new Promise((resolve) => {
      finish = () => resolve({ id: "late", name: "旧目录" });
    }));
    try {
      render(<CreateBookmarkFolderButton onCreated={onCreated} />);
      await user.click(screen.getByRole("button", { name: "新建主题帖收藏夹" }));
      await user.type(screen.getByLabelText("收藏夹名称"), "旧目录");
      await user.click(screen.getByRole("button", { name: "新建" }));
      if (change === "切换地址") window.history.replaceState(null, "", "?type=moments");
      else if (change === "跨标签换号") localStorage.setItem(AUTH_SESSION_MARKER_KEY, JSON.stringify({ userId: "another" }));
      else clearAuthSession();
      await act(async () => finish());
      expect(onCreated).not.toHaveBeenCalled();
      expect(mockToastSuccess).not.toHaveBeenCalled();
    } finally {
      window.history.replaceState(null, "", previous);
    }
  });

  test("新建失败时显示接口错误", async () => {
    const user = userEvent.setup();
    mockMutateAsync.mockRejectedValueOnce({ message: "收藏夹名称已存在" });
    render(<CreateBookmarkFolderButton />);

    await user.click(screen.getByRole("button", { name: "新建主题帖收藏夹" }));
    await user.type(screen.getByLabelText("收藏夹名称"), "跑团资料");
    await user.click(screen.getByRole("button", { name: "新建" }));

    expect(mockToastError).toHaveBeenCalledWith("收藏夹名称已存在");
  });

  test("动态入口只新建动态收藏夹", async () => {
    const user = userEvent.setup();
    render(<CreateBookmarkFolderButton kind="moments" />);

    await user.click(screen.getByRole("button", { name: "新建动态收藏夹" }));
    expect(screen.getByRole("dialog", { name: "新建动态收藏夹" })).toBeInTheDocument();
    expect(mockUseCreateBookmarkFolder).toHaveBeenCalledWith("moments");
  });
});
