import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AUTH_SESSION_MARKER_KEY, clearAuthSession, setAuthSession } from "@/lib/auth-store";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const { mockFolders, mockRefetch, mockUseBookmarkFolders } = vi.hoisted(() => ({
  mockFolders: vi.fn(),
  mockRefetch: vi.fn(),
  mockUseBookmarkFolders: vi.fn(),
}));

vi.mock("@/api/hooks/use-bookmark-folders", () => ({
  useBookmarkFolders: (...args: unknown[]) => mockUseBookmarkFolders(...args),
}));

vi.mock("@/components/user/bookmark-folder-form", () => ({
  BookmarkFolderForm: ({
    kind,
    onCreated,
  }: {
    kind: string;
    onCreated: (folder: unknown) => void;
  }) => (
    <button
      type="button"
      data-kind={kind}
      onClick={() => onCreated({
        id: "folder-new",
        name: "新收藏夹",
        isDefault: false,
        itemCount: 0,
        createdAt: "2026-08-18T00:00:00Z",
      })}
    >
      完成新建
    </button>
  ),
}));

import { BookmarkFolderPickerDialog } from "@/components/user/bookmark-folder-picker-dialog";

const folders = [
  {
    id: "folder-default",
    name: "默认收藏夹",
    isDefault: true,
    itemCount: 2,
    createdAt: "2026-08-18T00:00:00Z",
  },
  {
    id: "folder-custom",
    name: "跑团资料",
    isDefault: false,
    itemCount: 1,
    createdAt: "2026-08-18T00:00:00Z",
  },
];

beforeEach(() => {
  setAuthSession({ id: "viewer", username: "本人", email: "me@example.test", role: "USER", avatar: null }, "test-token");
  vi.clearAllMocks();
  mockFolders.mockReturnValue({
    data: folders,
    isLoading: false,
    isError: false,
    refetch: mockRefetch,
  });
  mockUseBookmarkFolders.mockImplementation(() => mockFolders());
});

afterEach(() => { cleanup(); clearAuthSession(); });

describe("BookmarkFolderPickerDialog", () => {
  test("移动预选当前目录、搜索目标；失败保留选择与错误", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn().mockRejectedValue({ message: "移动失败，请重试" });
    const onOpenChange = vi.fn();
    render(<BookmarkFolderPickerDialog open intent="move" initialFolderId="folder-default" onOpenChange={onOpenChange} contentLabel="测试主题" isPending={false} onConfirm={onConfirm} />);
    expect(screen.getByRole("button", { name: "移动" })).toBeDisabled();
    await user.type(screen.getByRole("searchbox"), "跑团");
    expect(screen.queryByRole("radio", { name: /默认/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: /跑团资料/ }));
    await user.click(screen.getByRole("button", { name: "移动" }));
    expect(onConfirm).toHaveBeenCalledWith("folder-custom");
    expect(screen.getByRole("alert")).toHaveTextContent("移动失败，请重试");
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole("radio", { name: /跑团资料/ })).toBeChecked();
  });

  test.each(["成功", "失败"])("移动%s回执晚于退出时不关闭弹窗或显示错误", async (result) => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    let finish!: () => void;
    const onConfirm = () => new Promise<void>((resolve, reject) => {
      finish = () => result === "成功" ? resolve() : reject(new Error("之前的账号"));
    });
    render(<BookmarkFolderPickerDialog open intent="move" initialFolderId="folder-custom" onOpenChange={onOpenChange} contentLabel="测试主题" isPending={false} onConfirm={onConfirm} />);
    await user.click(screen.getByRole("radio", { name: /默认/ }));
    await user.click(screen.getByRole("button", { name: "移动" }));
    clearAuthSession();
    await act(async () => finish());
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  test("跨标签换号后不再提交原收藏夹的移动", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<BookmarkFolderPickerDialog open intent="move" initialFolderId="folder-custom" onOpenChange={vi.fn()} contentLabel="测试主题" isPending={false} onConfirm={onConfirm} />);
    await user.click(screen.getByRole("radio", { name: /默认/ }));
    localStorage.setItem(AUTH_SESSION_MARKER_KEY, JSON.stringify({ userId: "another" }));
    await user.click(screen.getByRole("button", { name: "移动" }));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  test("预选默认收藏夹，选择其他分类后确认", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const onOpenChange = vi.fn();
    render(
      <BookmarkFolderPickerDialog
        open
        onOpenChange={onOpenChange}
        contentLabel="测试主题"
        isPending={false}
        onConfirm={onConfirm}
      />,
    );

    expect(screen.getByRole("dialog", { name: "收藏到" })).toBeInTheDocument();
    expect(mockUseBookmarkFolders).toHaveBeenCalledWith("threads", true);
    expect(screen.getByRole("radio", { name: /默认收藏夹/ })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: /跑团资料/ }));
    await user.click(screen.getByRole("button", { name: "收藏" }));

    expect(onConfirm).toHaveBeenCalledWith("folder-custom");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  test("弹窗内新建收藏夹后将它作为确认目标", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    render(
      <BookmarkFolderPickerDialog
        open
        onOpenChange={vi.fn()}
        contentLabel="测试动态"
        kind="moments"
        isPending={false}
        onConfirm={onConfirm}
      />,
    );

    expect(mockUseBookmarkFolders).toHaveBeenCalledWith("moments", true);
    await user.click(screen.getByRole("button", { name: "新建动态收藏夹" }));
    expect(screen.getByRole("button", { name: "完成新建" })).toHaveAttribute(
      "data-kind",
      "moments",
    );
    await user.click(screen.getByRole("button", { name: "完成新建" }));
    await user.click(screen.getByRole("button", { name: "收藏" }));
    expect(onConfirm).toHaveBeenCalledWith("folder-new");
  });

  test("加载失败时提供重试且禁用确认", async () => {
    const user = userEvent.setup();
    mockFolders.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch: mockRefetch,
    });
    render(
      <BookmarkFolderPickerDialog
        open
        onOpenChange={vi.fn()}
        contentLabel="测试动态"
        isPending={false}
        onConfirm={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "收藏" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(mockRefetch).toHaveBeenCalledOnce();
  });
});
