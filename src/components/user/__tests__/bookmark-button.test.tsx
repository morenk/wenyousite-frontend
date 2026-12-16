/** BookmarkButton 组件测试：收藏/取消切换 */

import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AUTH_SESSION_MARKER_KEY, clearAuthSession, setAuthSession } from "@/lib/auth-store";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { mockUseBookmarkActions } = vi.hoisted(() => ({
  mockUseBookmarkActions: vi.fn(),
}));

vi.mock("@/api/hooks/use-bookmark-actions", () => ({
  useBookmarkActions: () => mockUseBookmarkActions(),
}));

vi.mock("@/components/user/bookmark-folder-picker-dialog", () => ({
  BookmarkFolderPickerDialog: ({
    open,
    onConfirm,
  }: {
    open: boolean;
    onConfirm: (folderId: string) => Promise<void>;
  }) => open ? (
    <div role="dialog" aria-label="收藏到">
      <button type="button" onClick={() => void onConfirm("folder-1").catch(() => undefined)}>确认收藏</button>
    </div>
  ) : null,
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
import { BookmarkButton } from "@/components/user/bookmark-button";

function renderWithQC(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe("BookmarkButton", () => {
  beforeEach(() => {
    setAuthSession({ id: "viewer", username: "本人", email: "me@example.test", role: "USER", avatar: null }, "test-token");
    vi.clearAllMocks();
    mockUseBookmarkActions.mockReturnValue({
      add: { isPending: false, mutateAsync: vi.fn().mockResolvedValue(undefined) },
      remove: { isPending: false, mutateAsync: vi.fn().mockResolvedValue(undefined) },
    });
  });

  afterEach(() => { cleanup(); clearAuthSession(); });

  test("未收藏先打开选择弹窗，确认后带收藏夹调用 add", async () => {
    const user = userEvent.setup();
    const addMutate = vi.fn().mockResolvedValue(undefined);
    mockUseBookmarkActions.mockReturnValue({
      add: { isPending: false, mutateAsync: addMutate },
      remove: { isPending: false, mutateAsync: vi.fn() },
    });

    renderWithQC(<BookmarkButton threadId="t1" isBookmarked={false} bookmarkId={null} />);
    const btn = screen.getByRole("button", { name: "收藏" });
    await user.click(btn);

    expect(addMutate).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "收藏到" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "确认收藏" }));
    expect(addMutate).toHaveBeenCalledWith("folder-1");
    expect(toast.success).not.toHaveBeenCalled();
  });

  test("已收藏显示「已收藏」，点击调用 remove(bookmarkId)", async () => {
    const user = userEvent.setup();
    const removeMutate = vi.fn().mockResolvedValue(undefined);
    mockUseBookmarkActions.mockReturnValue({
      add: { isPending: false, mutateAsync: vi.fn() },
      remove: { isPending: false, mutateAsync: removeMutate },
    });

    renderWithQC(<BookmarkButton threadId="t1" isBookmarked={true} bookmarkId="bm1" />);
    const btn = screen.getByRole("button", { name: "收藏" });
    expect(btn).toHaveTextContent("已收藏");
    expect(btn).toHaveAttribute("aria-pressed", "true");
    expect(btn).toHaveClass("bg-transparent", "text-foreground");
    expect(btn).not.toHaveClass("bg-bookmark-soft");
    expect(btn.querySelector('[data-slot="interaction-toggle-icon"]'))
      .toHaveClass("text-bookmark");
    expect(btn.querySelector('[data-slot="interaction-toggle-icon"]'))
      .toHaveAttribute("data-icon-variant", "filled");
    await user.click(btn);

    expect(removeMutate).toHaveBeenCalledWith("bm1");
    expect(toast.success).not.toHaveBeenCalled();
  });

  test.each([false, true])("退出后忽略主题帖收藏操作的错误，原收藏状态 %s", async (active) => {
    const user = userEvent.setup();
    let fail!: () => void;
    const mutation = { isPending: false, mutateAsync: () => new Promise((_, reject) => {
      fail = () => reject(new Error("旧账号错误"));
    }) };
    mockUseBookmarkActions.mockReturnValue({ add: mutation, remove: mutation });
    renderWithQC(<BookmarkButton threadId="t1" isBookmarked={active} bookmarkId={active ? "bm1" : null} />);
    await user.click(screen.getByRole("button", { name: "收藏" }));
    if (!active) await user.click(screen.getByRole("button", { name: "确认收藏" }));
    clearAuthSession();
    await act(async () => fail());
    expect(toast.error).not.toHaveBeenCalled();
  });

  test.each([false, true])("跨标签换号后不提交主题帖收藏变更，原收藏状态 %s", async (active) => {
    const user = userEvent.setup();
    const mutateAsync = vi.fn();
    const mutation = { isPending: false, mutateAsync };
    mockUseBookmarkActions.mockReturnValue({ add: mutation, remove: mutation });
    renderWithQC(<BookmarkButton threadId="t1" isBookmarked={active} bookmarkId={active ? "bm1" : null} />);
    if (!active) await user.click(screen.getByRole("button", { name: "收藏" }));
    localStorage.setItem(AUTH_SESSION_MARKER_KEY, JSON.stringify({ userId: "another" }));
    await user.click(screen.getByRole("button", { name: active ? "收藏" : "确认收藏" }));
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  test("收藏失败时保留错误提示", async () => {
    const user = userEvent.setup();
    mockUseBookmarkActions.mockReturnValue({
      add: { isPending: false, mutateAsync: vi.fn().mockRejectedValue(new Error("failed")) },
      remove: { isPending: false, mutateAsync: vi.fn() },
    });

    renderWithQC(<BookmarkButton threadId="t1" isBookmarked={false} bookmarkId={null} />);
    await user.click(screen.getByRole("button", { name: "收藏" }));
    await user.click(screen.getByRole("button", { name: "确认收藏" }));

    expect(toast.error).toHaveBeenCalledWith("操作失败，请稍后重试");
  });
});
