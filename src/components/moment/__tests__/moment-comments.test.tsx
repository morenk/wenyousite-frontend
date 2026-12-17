import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const {
  mockConfirm,
  mockUseAuth,
  mockCreate,
  mockDelete,
  mockPush,
  mockSearchParams,
  mockFetchReplies,
  mockRefetchComments,
  mockRefetchContext,
  mockUseMomentCommentContext,
  mockUseMomentComments,
  mockUseMomentReplies,
  mockCompress,
  mockUpload,
  mockValidate,
  mockFetchComments,
  mockToastError,
  mockToastInfo,
  mockToastDismiss,
  mockRemoveQueries,
} = vi.hoisted(() => ({
  mockConfirm: vi.fn(),
  mockUseAuth: vi.fn(),
  mockCreate: vi.fn(),
  mockDelete: vi.fn(),
  mockPush: vi.fn(),
  mockSearchParams: vi.fn(),
  mockFetchReplies: vi.fn(),
  mockRefetchComments: vi.fn(),
  mockRefetchContext: vi.fn(),
  mockUseMomentCommentContext: vi.fn(),
  mockUseMomentComments: vi.fn(),
  mockUseMomentReplies: vi.fn(),
  mockCompress: vi.fn(),
  mockUpload: vi.fn(),
  mockValidate: vi.fn(),
  mockFetchComments: vi.fn(),
  mockToastError: vi.fn(),
  mockToastInfo: vi.fn(),
  mockToastDismiss: vi.fn(),
  mockRemoveQueries: vi.fn(),
}));

vi.mock("@/api/hooks/use-content-access-cache", () => ({
  useContentAccessCache: () => ({
    clearMoment: mockRemoveQueries,
    clearMomentComments: mockRemoveQueries,
  }),
}));

const reply = {
  id: "reply-1",
  momentId: "moment-1",
  author: { id: "user-2", username: "回复者", avatar: null },
  content: "楼中楼内容",
  media: null,
  sticker: null,
  parentCommentId: "root-1",
  replyToComment: null,
  deleted: false,
  canDelete: false,
  createdAt: "2026-08-08T12:01:00.000Z",
};
const root = {
  id: "root-1",
  momentId: "moment-1",
  author: { id: "user-1", username: "主评论者", avatar: null },
  content: "主评论内容",
  media: null,
  sticker: null,
  parentCommentId: null,
  replyToComment: null,
  deleted: false,
  canDelete: true,
  createdAt: "2026-08-08T12:00:00.000Z",
  replyCount: 2,
  replies: [reply],
};

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => "/moments/moment-1",
  useSearchParams: () => mockSearchParams(),
}));
vi.mock("@/components/ui/confirm-provider", () => ({ useConfirm: () => mockConfirm }));
vi.mock("@/lib/auth", () => ({ useAuth: () => mockUseAuth() }));
vi.mock("@/lib/moment-image", () => ({
  validateMomentImageFile: (...args: unknown[]) => mockValidate(...args),
  compressMomentImage: (...args: unknown[]) => mockCompress(...args),
}));
vi.mock("@/lib/upload-image", () => ({
  uploadImageFile: (...args: unknown[]) => mockUpload(...args),
  isUploadAbortError: (error: unknown) => error instanceof DOMException && error.name === "AbortError",
}));
vi.mock("@/components/sticker/sticker-picker-popover", () => ({
  StickerPickerPopover: ({ onSelect, disabled }: {
    onSelect: (sticker: Record<string, unknown>) => unknown;
    disabled?: boolean;
  }) => (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onSelect({
        id: "favorite-1",
        asset: {
          id: "sticker-1",
          url: "https://cdn.example.com/sticker.webp",
          thumbnailUrl: "https://cdn.example.com/sticker-thumb.webp",
          animated: true,
        },
      })}
    >
      选择测试表情包
    </button>
  ),
}));
vi.mock("@/api/hooks/use-moments", () => ({
  useMomentCommentContext: (...args: unknown[]) => mockUseMomentCommentContext(...args),
  useMomentComments: (...args: unknown[]) => mockUseMomentComments(...args),
  useMomentReplies: (...args: unknown[]) => mockUseMomentReplies(...args),
  useCreateMomentComment: () => ({ mutateAsync: mockCreate, isPending: false }),
  useDeleteMomentComment: () => ({ mutateAsync: mockDelete, isPending: false }),
}));
vi.mock("sonner", () => ({
  toast: {
    info: mockToastInfo,
    dismiss: mockToastDismiss,
    error: mockToastError,
    success: vi.fn(),
    warning: vi.fn(),
  },
}));

import { MomentComments } from "@/components/moment/moment-comments";

const rect = (overrides: Partial<DOMRect> = {}) => ({
  x: 0,
  y: 0,
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  width: 0,
  height: 0,
  toJSON: () => ({}),
  ...overrides,
}) as DOMRect;

function clipboardData(text: string) {
  return { getData: (type: string) => type === "text/plain" ? text : "" };
}

describe("MomentComments", () => {
  beforeEach(() => {
    mockConfirm.mockResolvedValue(true);
    vi.clearAllMocks();
    vi.stubGlobal("ResizeObserver", class {
      observe() {}
      disconnect() {}
    });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.dataset.slot === "floating-moment-comment-anchor") {
        return rect({ x: 320, left: 320, right: 832, width: 512 });
      }
      if (this.dataset.slot === "floating-moment-comment-dock") {
        return rect({ height: 72, bottom: 72 });
      }
      return rect();
    });
    mockUseAuth.mockReturnValue({ user: { id: "viewer-1" } });
    mockSearchParams.mockReturnValue(new URLSearchParams());
    mockUseMomentCommentContext.mockReturnValue({
      data: undefined,
      error: null,
      isLoading: false,
      isError: false,
      refetch: mockRefetchContext,
    });
    mockUseMomentReplies.mockImplementation(
      (_momentId: string, _commentId: string, _userId: string, enabled: boolean) => ({
        data: enabled ? { pages: [{ data: [reply] }] } : undefined,
        hasNextPage: false,
        isFetchingNextPage: false,
        fetchNextPage: mockFetchReplies,
      }),
    );
    mockCreate.mockResolvedValue({ id: "comment-new" });
    mockDelete.mockResolvedValue({});
    mockCompress.mockImplementation(async (file: File) => new File(
      [file],
      "comment.webp",
      { type: "image/webp" },
    ));
    mockUpload.mockResolvedValue({ mediaId: "media-1", url: "https://cdn.example.com/comment.webp" });
    mockValidate.mockReturnValue(null);
    mockUseMomentComments.mockReturnValue({
      data: { pages: [{ data: [root] }] },
      isLoading: false,
      isError: false,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: mockFetchComments,
      refetch: mockRefetchComments,
    });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test("主评论、楼中楼及回复目标的头像和用户名可进入对应用户主页", () => {
    mockUseMomentComments.mockReturnValue({
      data: { pages: [{ data: [{
        ...root,
        replies: [{
          ...reply,
          replyToComment: {
            id: "target-comment",
            author: { id: "user-3", username: "被回复者", avatar: null },
          },
        }],
      }] }] },
      isLoading: false,
      isError: false,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: mockFetchComments,
      refetch: mockRefetchComments,
    });

    render(<MomentComments momentId="moment-1" />);

    expect(screen.getByRole("link", { name: "查看主评论者的用户主页" })).toHaveAttribute("href", "/users/user-1");
    expect(screen.getByRole("link", { name: "主评论者" })).toHaveAttribute("href", "/users/user-1");
    expect(screen.getByRole("link", { name: "查看回复者的用户主页" })).toHaveAttribute("href", "/users/user-2");
    expect(screen.getByRole("link", { name: "回复者" })).toHaveAttribute("href", "/users/user-2");
    expect(screen.getByRole("link", { name: "被回复者" })).toHaveAttribute("href", "/users/user-3");
  });

  test("展示两层评论、回复任意评论并删除有权限的评论", async () => {
    render(<MomentComments momentId="moment-1" />);
    expect(screen.queryByRole("heading", { name: "评论" })).toBeNull();
    expect(screen.queryByText("楼中楼")).toBeNull();
    expect(screen.getByText("主评论内容")).toHaveClass("text-base", "leading-7");
    expect(screen.getByText("楼中楼内容")).toHaveClass("text-base", "leading-7");

    const replyButtons = screen.getAllByRole("button", { name: "回复" });
    expect(replyButtons[0]).not.toHaveTextContent("回复");
    expect(replyButtons[0].querySelector("svg")).toHaveAttribute(
      "data-icon-semantic",
      "action.reply",
    );
    expect(replyButtons[0]).toHaveClass(
      "size-8",
      "hover:bg-primary",
      "hover:text-brand-strong",
    );
    const deleteButton = screen.getByRole("button", { name: "删除" });
    expect(deleteButton).not.toHaveTextContent("删除");
    expect(deleteButton).toHaveClass(
      "size-8",
      "hover:bg-primary",
      "hover:text-brand-strong",
    );
    fireEvent.click(replyButtons[1]);
    const editor = await screen.findByPlaceholderText("回复 回复者");
    fireEvent.paste(editor, { clipboardData: clipboardData("继续回复") });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    await waitFor(() => expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({
      content: "继续回复",
      replyToCommentId: "reply-1",
    })));

    fireEvent.click(deleteButton);
    await waitFor(() => expect(mockDelete).toHaveBeenCalledWith("root-1"));
    fireEvent.click(screen.getByRole("button", { name: "展开全部 2 条回复" }));
    expect(screen.getByText("楼中楼内容")).toBeInTheDocument();
    expect(mockUseMomentReplies).toHaveBeenLastCalledWith(
      "moment-1",
      "root-1",
      "viewer-1",
      true,
      { order: "OLDEST" },
    );
  });

  test("回复提交时目标已失效会清空编辑器和动态评论缓存", async () => {
    mockCreate.mockRejectedValueOnce({ code: 40415, message: "目标评论不存在" });
    render(<MomentComments momentId="moment-1" />);

    fireEvent.click(screen.getAllByRole("button", { name: "回复" })[1]);
    const editor = await screen.findByPlaceholderText("回复 回复者");
    fireEvent.paste(editor, { clipboardData: clipboardData("失效回复") });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));

    await waitFor(() => {
      expect(screen.queryByPlaceholderText("回复 回复者")).not.toBeInTheDocument();
    });
    expect(mockToastError).toHaveBeenCalledWith("目标已删除或当前无法访问");
    expect(mockRemoveQueries).toHaveBeenCalled();
  });

  test("通知目标会自动展开楼中楼、定位并高亮具体回复", async () => {
    mockSearchParams.mockReturnValue(
      new URLSearchParams("comment=root-1&reply=reply-1"),
    );
    mockUseMomentCommentContext.mockReturnValue({
      data: { root, target: reply, replyCount: root.replyCount },
      error: null,
      isLoading: false,
      isError: false,
      refetch: mockRefetchContext,
    });
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(4000);
    const { container } = render(<MomentComments momentId="moment-1" />);

    const target = container.querySelector<HTMLElement>("#moment-comment-reply-1")!;
    target.style.scrollMarginTop = "24px";
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 1200, 500, 80));
    expect(target).toHaveAttribute("aria-current", "location");
    expect(mockUseMomentReplies).toHaveBeenLastCalledWith(
      "moment-1",
      "root-1",
      "viewer-1",
      true,
      { order: "OLDEST" },
    );
    expect(mockUseMomentCommentContext).toHaveBeenLastCalledWith(
      "moment-1",
      "reply-1",
      "viewer-1",
    );
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith({ top: 1176, behavior: "instant" }));
  });

  test("通知目标不在首批主评论时直接注入且不扫描后续分页", async () => {
    const laterRoot = {
      ...root,
      id: "root-later",
      content: "后页主评论",
      replyCount: 0,
      replies: [],
    };
    mockSearchParams.mockReturnValue(new URLSearchParams("comment=root-later"));
    mockUseMomentCommentContext.mockReturnValue({
      data: { root: laterRoot, target: laterRoot, replyCount: 0 },
      error: null,
      isLoading: false,
      isError: false,
      refetch: mockRefetchContext,
    });
    mockUseMomentComments.mockReturnValue({
      data: { pages: [{ data: [root] }] },
      isLoading: false,
      isError: false,
      hasNextPage: true,
      isFetchingNextPage: false,
      fetchNextPage: mockFetchComments,
      refetch: mockRefetchComments,
    });

    const { container } = render(<MomentComments momentId="moment-1" />);

    expect(screen.getByText("后页主评论")).toBeInTheDocument();
    expect(container.querySelector("#moment-comment-root-later")).toHaveAttribute(
      "aria-current",
      "location",
    );
    expect(mockFetchComments).not.toHaveBeenCalled();
  });

  test("通知目标不在首批楼中楼时直接注入、去重且不扫描回复分页", () => {
    const laterReply = {
      ...reply,
      id: "reply-later",
      content: "后页楼中楼",
    };
    mockSearchParams.mockReturnValue(
      new URLSearchParams("comment=root-1&reply=reply-later"),
    );
    mockUseMomentCommentContext.mockReturnValue({
      data: { root, target: laterReply, replyCount: root.replyCount },
      error: null,
      isLoading: false,
      isError: false,
      refetch: mockRefetchContext,
    });
    mockUseMomentReplies.mockReturnValue({
      data: { pages: [{ data: [reply] }] },
      hasNextPage: true,
      isFetchingNextPage: false,
      fetchNextPage: mockFetchReplies,
    });

    const { container } = render(<MomentComments momentId="moment-1" />);

    expect(screen.getAllByText("后页楼中楼")).toHaveLength(1);
    expect(container.querySelector("#moment-comment-reply-later")).toHaveAttribute(
      "aria-current",
      "location",
    );
    expect(mockFetchReplies).not.toHaveBeenCalled();
  });

  test.each(["", "&reply=reply-later"])("手动切序退出通知定位并保留其余参数 %s", (suffix) => {
    const previous = window.location.href;
    try {
      window.history.replaceState(null, "", `/moments/moment-1?from=feed&comment=root-later${suffix}#comments`);
      mockSearchParams.mockImplementation(() => new URLSearchParams(window.location.search));
      const later = { ...root, id: "root-later", content: "后页目标" };
      const target = suffix ? { ...reply, id: "reply-later", parentCommentId: later.id } : later;
      mockUseMomentCommentContext.mockImplementation((_, id) => ({
        data: id ? { root: later, target, replyCount: later.replyCount } : undefined,
      }));
      const { container } = render(<MomentComments momentId="moment-1" />);
      expect(container.querySelector(`#moment-comment-${target.id}`)).toHaveAttribute("aria-current", "location");

      fireEvent.click(screen.getByRole("button", { name: "评论排序" }));
      expect(window.location.search + window.location.hash).toBe("?from=feed#comments");
      expect(screen.queryByText("后页目标")).not.toBeInTheDocument();
      expect(screen.getByText("主评论内容")).toBeInTheDocument();
      expect(mockUseMomentCommentContext).toHaveBeenLastCalledWith("moment-1", undefined, "viewer-1");
    } finally {
      window.history.replaceState(null, "", previous);
    }
  });

  test("定位中显示进度，目标不可见时保留普通评论并明确提示", () => {
    mockSearchParams.mockReturnValue(new URLSearchParams("comment=hidden-comment"));
    mockUseMomentCommentContext.mockReturnValue({
      data: undefined,
      error: null,
      isLoading: true,
      isError: false,
      refetch: mockRefetchContext,
    });
    const { rerender } = render(<MomentComments momentId="moment-1" />);
    expect(screen.getByText("正在定位目标回复…")).toBeInTheDocument();

    mockUseMomentCommentContext.mockReturnValue({
      data: {
        root: { ...root, id: "hidden-comment", content: "不应显示的缓存评论" },
        target: { ...root, id: "hidden-comment", content: "不应显示的缓存评论" },
        replyCount: 0,
      },
      error: { code: 40400, message: "目标评论不存在或不可见" },
      isLoading: false,
      isError: true,
      refetch: mockRefetchContext,
    });
    rerender(<MomentComments momentId="moment-1" />);

    expect(screen.getByText("目标回复不存在或不可见")).toBeInTheDocument();
    expect(screen.getByText("主评论内容")).toBeInTheDocument();
    expect(screen.queryByText("不应显示的缓存评论")).toBeNull();
    expect(screen.queryByRole("button", { name: "重试定位" })).toBeNull();
  });

  test("定位临时失败时保留评论并允许重试", () => {
    mockSearchParams.mockReturnValue(new URLSearchParams("comment=target-comment"));
    mockUseMomentCommentContext.mockReturnValue({
      data: undefined,
      error: { code: 50000, message: "服务暂时不可用" },
      isLoading: false,
      isError: true,
      refetch: mockRefetchContext,
    });

    render(<MomentComments momentId="moment-1" />);
    fireEvent.click(screen.getByRole("button", { name: "重试定位" }));

    expect(mockRefetchContext).toHaveBeenCalledOnce();
    expect(screen.getByText("主评论内容")).toBeInTheDocument();
  });

  test("超过十条的已展开楼中楼提供悬浮收起按钮", async () => {
    const largeThread = { ...root, replyCount: 108 };
    mockUseMomentComments.mockReturnValue({
      data: { pages: [{ data: [largeThread] }] },
      isLoading: false,
      isError: false,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: mockFetchComments,
      refetch: mockRefetchComments,
    });
    const scrollIntoView = vi
      .spyOn(HTMLElement.prototype, "scrollIntoView")
      .mockImplementation(() => {});

    render(<MomentComments momentId="moment-1" />);
    fireEvent.click(screen.getByRole("button", { name: "展开全部 108 条回复" }));

    const collapse = screen.getByRole("button", { name: "收起 108 条回复" });
    expect(collapse.closest('[data-slot="moment-replies-collapse-dock"]')).toHaveClass(
      "sticky",
      "top-4",
    );

    fireEvent.click(collapse);
    expect(screen.getByRole("button", { name: "展开全部 108 条回复" })).toBeInTheDocument();
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({
      behavior: "auto",
      block: "start",
    }));
  });

  test("访客看到登录入口并保留当前动态返回地址", () => {
    mockUseAuth.mockReturnValue({ user: null });
    render(<MomentComments momentId="moment-1" />);
    fireEvent.click(screen.getByRole("button", { name: "登录后发表评论" }));
    expect(mockPush).toHaveBeenCalledWith("/login?next=%2Fmoments%2Fmoment-1");
  });

  test("历史动态隐藏发表与回复入口，保留删除旧评论", () => {
    render(<MomentComments momentId="moment-1" canInteract={false} />);

    expect(screen.getByText("历史动态仅供阅读，不再接收新评论")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "回复" })).toBeNull();
    expect(screen.queryByRole("button", { name: "发表评论…" })).toBeNull();
    expect(screen.getByRole("button", { name: "删除" })).toBeInTheDocument();
  });

  test("只用按钮切换正倒序，不显示回复者筛选", async () => {
    render(<MomentComments momentId="moment-1" />);
    expect(screen.queryByRole("combobox")).toBeNull();

    const sortToggle = screen.getByRole("button", { name: "评论排序" });
    expect(sortToggle).toHaveTextContent("最新在前");
    fireEvent.click(sortToggle);

    await waitFor(() => expect(mockUseMomentComments).toHaveBeenLastCalledWith(
      "moment-1",
      "viewer-1",
      { order: "OLDEST" },
    ));
    expect(mockUseMomentReplies).toHaveBeenLastCalledWith(
      "moment-1",
      "root-1",
      "viewer-1",
      false,
      { order: "OLDEST" },
    );
    expect(screen.getByRole("button", { name: "评论排序" })).toHaveTextContent("最早在前");
  });

  test("评论框固定在内容列底部，回复深处评论时聚焦但不滚动页面", async () => {
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    render(<MomentComments momentId="moment-1" />);

    const collapsed = screen.getByRole("button", { name: "发表评论…" });
    const dock = collapsed.closest<HTMLElement>('[data-slot="floating-moment-comment-dock"]');
    expect(dock).toHaveClass("fixed", "bottom-4", "z-[var(--layer-floating)]");
    expect(dock).toHaveStyle({ left: "320px", width: "512px" });
    expect(dock?.parentElement).toBe(document.body);

    fireEvent.click(screen.getAllByRole("button", { name: "回复" })[1]);

    expect(await screen.findByPlaceholderText("回复 回复者")).toBeInTheDocument();
    await waitFor(() => expect(focus).toHaveBeenLastCalledWith({ preventScroll: true }));
  });

  test("评论接受500个emoji且按码点显示计数", async () => {
    render(<MomentComments momentId="moment-1" />);
    fireEvent.click(screen.getByRole("button", { name: "发表评论…" }));
    fireEvent.paste(screen.getByRole("textbox", { name: "评论内容" }), { clipboardData: clipboardData("😀".repeat(500)) });
    expect(screen.getByText(/500\/500/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    await waitFor(() => expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({ content: "😀".repeat(500) })));
  });

  test("一条评论上传一张前端压缩后的图片，允许不填写文字", async () => {
    render(<MomentComments momentId="moment-1" />);
    const original = new File(["image"], "camera.jpg", { type: "image/jpeg" });

    fireEvent.click(screen.getByRole("button", { name: "发表评论…" }));
    fireEvent.change(screen.getByLabelText("上传评论图片"), {
      target: { files: [original] },
    });
    expect(screen.getByAltText("待发送评论图片")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "发送" }));

    await waitFor(() => expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({
      content: "",
      mediaId: "media-1",
    })));
    expect(mockCreate.mock.calls.at(-1)?.[0]).not.toHaveProperty("stickerAssetId");
    expect(mockCompress).toHaveBeenCalledWith(original, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(mockUpload).toHaveBeenCalledWith(
      expect.objectContaining({ name: "comment.webp", type: "image/webp" }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  test("图片压缩上传中仍可从预览移除并取消发送", async () => {
    mockCompress.mockImplementation((_file: File, options: { signal: AbortSignal }) => new Promise(
      (_resolve, reject) => options.signal.addEventListener(
        "abort",
        () => reject(new DOMException("已取消", "AbortError")),
        { once: true },
      ),
    ));
    render(<MomentComments momentId="moment-1" />);
    fireEvent.click(screen.getByRole("button", { name: "发表评论…" }));
    fireEvent.change(screen.getByLabelText("上传评论图片"), {
      target: { files: [new File(["image"], "camera.jpg", { type: "image/jpeg" })] },
    });

    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    await screen.findByRole("button", { name: "正在准备" });
    fireEvent.click(screen.getByRole("button", { name: "移除评论图片" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "发送" })).toBeEnabled());
    expect(mockUpload).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("已有图片再次点击只提示先移除，不打开选择器或改变附件正文", () => {
    render(<MomentComments momentId="moment-1" />);
    fireEvent.click(screen.getByRole("button", { name: "发表评论…" }));
    fireEvent.paste(screen.getByRole("textbox", { name: "评论内容" }), { clipboardData: clipboardData("保留正文") });
    const input = screen.getByLabelText("上传评论图片") as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["first"], "first.jpg", { type: "image/jpeg" })] } });
    const preview = screen.getByAltText("待发送评论图片").getAttribute("src");
    const picker = vi.spyOn(input, "click");
    fireEvent.click(screen.getByRole("button", { name: "图片" }));
    fireEvent.click(screen.getByRole("button", { name: "图片" }));
    expect(picker).not.toHaveBeenCalled();
    expect(mockToastInfo).toHaveBeenCalledWith("评论只能添加一张图片，请先移除已选图片", { id: expect.any(String) });
    expect(mockToastInfo.mock.calls[0][1].id).toBe(mockToastInfo.mock.calls[1][1].id);
    expect(screen.queryByRole("button", { name: "更换图片" })).toBeNull();
    expect(screen.queryByText(/限 1 张/)).toBeNull();
    expect(screen.getByAltText("待发送评论图片")).toHaveAttribute("src", preview);
    expect(screen.getByRole("textbox", { name: "评论内容" })).toHaveTextContent("保留正文");
    expect(screen.getByRole("button", { name: "发送" })).toBeEnabled();
    fireEvent.change(input, { target: { files: [new File(["late"], "late.jpg", { type: "image/jpeg" })] } });
    expect(screen.getByAltText("待发送评论图片")).toHaveAttribute("src", preview);
    expect(mockCompress).not.toHaveBeenCalled();
    expect(mockUpload).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test.each(["移除评论图片", "收起评论框", "卸载"])("关闭附件提示：%s清理本实例提示", (action) => {
    const view = render(<MomentComments momentId="moment-1" />);
    fireEvent.click(screen.getByRole("button", { name: "发表评论…" }));
    fireEvent.change(screen.getByLabelText("上传评论图片"), { target: { files: [new File(["first"], "first.jpg", { type: "image/jpeg" })] } });
    fireEvent.click(screen.getByRole("button", { name: "图片" }));
    const id = mockToastInfo.mock.calls.at(-1)![1].id;
    if (action === "卸载") view.unmount();
    else fireEvent.click(screen.getByRole("button", { name: action }));
    expect(mockToastDismiss).toHaveBeenCalledWith(id);
  });

  test("无图选择器阻止重复打开，取消解锁，移除后同图可重新选择", () => {
    render(<MomentComments momentId="moment-1" />);
    fireEvent.click(screen.getByRole("button", { name: "发表评论…" }));
    const input = screen.getByLabelText("上传评论图片") as HTMLInputElement;
    const picker = vi.spyOn(input, "click");
    const button = screen.getByRole("button", { name: "图片" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(picker).toHaveBeenCalledTimes(1);
    expect(button).toBeDisabled();
    fireEvent(input, new Event("cancel", { bubbles: true }));
    expect(button).toBeEnabled();
    mockValidate.mockReturnValueOnce("图片大小不能超过 10MB");
    fireEvent.change(input, { target: { files: [new File(["bad"], "bad.jpg")] } });
    expect(screen.queryByAltText("待发送评论图片")).toBeNull();
    const original = new File(["first"], "first.jpg", { type: "image/jpeg" });
    fireEvent.change(input, { target: { files: [original] } });
    fireEvent.click(screen.getByRole("button", { name: "移除评论图片" }));
    fireEvent.change(input, { target: { files: [original] } });
    expect(screen.getByAltText("待发送评论图片")).toBeInTheDocument();
    expect(input.value).toBe("");
    expect(mockUpload).not.toHaveBeenCalled();
  });

  test("取消压缩后旧结果晚到不能上传或提交，也不能覆盖新附件", async () => {
    let resolveOld!: (file: File) => void;
    mockCompress.mockImplementationOnce(() => new Promise<File>((resolve) => { resolveOld = resolve; }));
    render(<MomentComments momentId="moment-1" />);
    fireEvent.click(screen.getByRole("button", { name: "发表评论…" }));
    fireEvent.change(screen.getByLabelText("上传评论图片"), {
      target: { files: [new File(["old"], "old.jpg", { type: "image/jpeg" })] },
    });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    await waitFor(() => expect(mockCompress).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "移除评论图片" }));
    fireEvent.click(screen.getByRole("button", { name: "选择测试表情包" }));
    await act(async () => resolveOld(new File(["late"], "late.webp", { type: "image/webp" })));
    expect(mockUpload).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
    expect(screen.getByAltText("待发送表情包")).toBeInTheDocument();
  });

  test("取消上传后旧结果晚到不能提交或解锁新上传", async () => {
    let resolveOld!: (value: { mediaId: string }) => void;
    let resolveNew!: (value: { mediaId: string }) => void;
    mockUpload
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveNew = resolve; }));
    render(<MomentComments momentId="moment-1" />);
    fireEvent.click(screen.getByRole("button", { name: "发表评论…" }));
    const input = screen.getByLabelText("上传评论图片");
    fireEvent.change(input, { target: { files: [new File(["old"], "old.jpg", { type: "image/jpeg" })] } });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "移除评论图片" }));
    fireEvent.change(input, { target: { files: [new File(["new"], "new.jpg", { type: "image/jpeg" })] } });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(2));
    await act(async () => resolveOld({ mediaId: "old-media" }));
    expect(mockCreate).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "正在准备" })).toBeDisabled();
    await act(async () => resolveNew({ mediaId: "new-media" }));
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
    expect(mockCreate.mock.calls[0][0].mediaId).toBe("new-media");
  });

  test("旧上传晚到的finally不能解除新评论提交中的媒体锁", async () => {
    let resolveOld!: (value: { mediaId: string }) => void;
    let resolveCreate!: (value: object) => void;
    mockUpload.mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }))
      .mockResolvedValueOnce({ mediaId: "new-media" });
    mockCreate.mockImplementationOnce(() => new Promise((resolve) => { resolveCreate = resolve; }));
    render(<MomentComments momentId="moment-1" />);
    fireEvent.click(screen.getByRole("button", { name: "发表评论…" }));
    const input = screen.getByLabelText("上传评论图片");
    fireEvent.change(input, { target: { files: [new File(["old"], "old.jpg", { type: "image/jpeg" })] } });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "移除评论图片" }));
    fireEvent.change(input, { target: { files: [new File(["new"], "new.jpg", { type: "image/jpeg" })] } });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
    await act(async () => resolveOld({ mediaId: "old-media" }));
    fireEvent.click(screen.getByRole("button", { name: "移除评论图片" }));
    expect(screen.getByAltText("待发送评论图片")).toBeInTheDocument();
    await act(async () => resolveCreate({ id: "done" }));
    expect(screen.queryByAltText("待发送评论图片")).toBeNull();
  });

  test("连续提交只创建一次，卸载后上传完成不得提交", async () => {
    let resolveUpload!: (value: { mediaId: string }) => void;
    mockUpload.mockImplementationOnce(() => new Promise((resolve) => { resolveUpload = resolve; }));
    const view = render(<MomentComments momentId="moment-1" />);
    fireEvent.click(screen.getByRole("button", { name: "发表评论…" }));
    fireEvent.change(screen.getByLabelText("上传评论图片"), {
      target: { files: [new File(["image"], "image.jpg", { type: "image/jpeg" })] },
    });
    const form = screen.getByRole("button", { name: "发送" }).closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
    view.unmount();
    await act(async () => resolveUpload({ mediaId: "late-media" }));
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("发送失败后先移除再选同名图片也使用新的媒体和幂等标识", async () => {
    mockCreate.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ id: "new" });
    mockUpload.mockResolvedValueOnce({ mediaId: "first-media" }).mockResolvedValueOnce({ mediaId: "second-media" });
    render(<MomentComments momentId="moment-1" />);
    fireEvent.click(screen.getByRole("button", { name: "发表评论…" }));
    const input = screen.getByLabelText("上传评论图片");
    fireEvent.change(input, { target: { files: [new File(["a"], "same.jpg", { type: "image/jpeg", lastModified: 1 })] } });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    await waitFor(() => expect(mockToastError).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "移除评论图片" }));
    fireEvent.change(input, { target: { files: [new File(["b"], "same.jpg", { type: "image/jpeg", lastModified: 1 })] } });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(2));
    expect(mockCreate.mock.calls[1][0].mediaId).toBe("second-media");
    expect(mockCreate.mock.calls[1][0].clientRequestId).not.toBe(mockCreate.mock.calls[0][0].clientRequestId);
  });

  test("媒体403保留草稿，不误清理动态访问缓存", async () => {
    mockUpload.mockRejectedValueOnce({ status: 403, code: 40300, message: "媒体不可用" });
    render(<MomentComments momentId="moment-1" />);
    fireEvent.click(screen.getByRole("button", { name: "发表评论…" }));
    fireEvent.paste(screen.getByRole("textbox", { name: "评论内容" }), { clipboardData: clipboardData("保留正文") });
    fireEvent.change(screen.getByLabelText("上传评论图片"), { target: { files: [new File(["image"], "image.jpg", { type: "image/jpeg" })] } });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    await waitFor(() => expect(mockToastError).toHaveBeenCalled());
    expect(screen.getByRole("textbox", { name: "评论内容" })).toHaveTextContent("保留正文");
    expect(screen.getByAltText("待发送评论图片")).toBeInTheDocument();
    expect(mockRemoveQueries).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("评论请求发出后不能移除附件造成提交状态丢失", async () => {
    let resolveCreate!: (value: object) => void;
    mockCreate.mockImplementationOnce(() => new Promise((resolve) => { resolveCreate = resolve; }));
    render(<MomentComments momentId="moment-1" />);
    fireEvent.click(screen.getByRole("button", { name: "发表评论…" }));
    fireEvent.change(screen.getByLabelText("上传评论图片"), { target: { files: [new File(["image"], "image.jpg", { type: "image/jpeg" })] } });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "移除评论图片" }));
    expect(screen.getByAltText("待发送评论图片")).toBeInTheDocument();
    await act(async () => resolveCreate({ id: "done" }));
    expect(screen.queryByAltText("待发送评论图片")).toBeNull();
  });

  test("表情包会替换已选图片，并可作为无文字评论发送", async () => {
    render(<MomentComments momentId="moment-1" />);
    fireEvent.click(screen.getByRole("button", { name: "发表评论…" }));
    fireEvent.change(screen.getByLabelText("上传评论图片"), {
      target: { files: [new File(["image"], "camera.jpg", { type: "image/jpeg" })] },
    });
    expect(screen.getByAltText("待发送评论图片")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "选择测试表情包" }));
    expect(screen.queryByAltText("待发送评论图片")).toBeNull();
    expect(screen.getByAltText("待发送表情包")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "发送" }));

    await waitFor(() => expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({
      content: "",
      stickerAssetId: "sticker-1",
    })));
    expect(mockCreate.mock.calls.at(-1)?.[0]).not.toHaveProperty("mediaId");
    expect(mockUpload).not.toHaveBeenCalled();
  });

  test("展示评论图片和表情包，但删除评论不展示媒体", () => {
    mockUseMomentComments.mockReturnValue({
      data: {
        pages: [{
          data: [
            {
              ...root,
              media: {
                id: "media-1",
                url: "https://cdn.example.com/comment.webp",
                mediumUrl: "https://cdn.example.com/comment-md.webp",
              },
            },
            {
              ...root,
              id: "root-sticker",
              content: "",
              sticker: {
                id: "sticker-1",
                url: "https://cdn.example.com/sticker.webp",
                thumbnailUrl: "https://cdn.example.com/sticker-thumb.webp",
                mediumUrl: "https://cdn.example.com/sticker.webp",
                animated: false,
              },
            },
            {
              ...root,
              id: "root-deleted",
              content: null,
              media: null,
              deleted: true,
            },
          ],
        }],
      },
      isLoading: false,
      isError: false,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: mockFetchComments,
      refetch: mockRefetchComments,
    });

    render(<MomentComments momentId="moment-1" />);

    expect(screen.getByAltText("评论图片")).toHaveAttribute(
      "src",
      "https://cdn.example.com/comment-md.webp",
    );
    expect(screen.getByAltText("评论表情包")).toHaveAttribute(
      "src",
      "https://cdn.example.com/sticker-thumb.webp",
    );
    expect(screen.getByAltText("评论表情包")).toHaveClass("sticker-display");
    expect(screen.getByAltText("评论表情包").getAttribute("style")).toContain(
      "--sticker-display-max",
    );
    expect(screen.getByText("该评论已删除")).toBeInTheDocument();
  });

  test("评论加载、失败、空态与主评论翻页都可恢复操作", () => {
    mockUseMomentComments.mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: mockFetchComments,
      refetch: mockRefetchComments,
    });
    const { rerender } = render(<MomentComments momentId="moment-1" />);
    expect(screen.getByRole("status")).toBeInTheDocument();

    mockUseMomentComments.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: mockFetchComments,
      refetch: mockRefetchComments,
    });
    rerender(<MomentComments momentId="moment-1" />);
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(mockRefetchComments).toHaveBeenCalledOnce();

    mockUseMomentComments.mockReturnValue({
      data: { pages: [{ data: [] }] },
      isLoading: false,
      isError: false,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: mockFetchComments,
      refetch: mockRefetchComments,
    });
    rerender(<MomentComments momentId="moment-1" />);
    expect(screen.getByText("还没有评论")).toBeInTheDocument();

    mockUseMomentComments.mockReturnValue({
      data: { pages: [{ data: [root] }] },
      isLoading: false,
      isError: false,
      hasNextPage: true,
      isFetchingNextPage: false,
      fetchNextPage: mockFetchComments,
      refetch: mockRefetchComments,
    });
    rerender(<MomentComments momentId="moment-1" />);
    fireEvent.click(screen.getByRole("button", { name: "加载更多评论" }));
    expect(mockFetchComments).toHaveBeenCalledOnce();
  });

  test("空评论在客户端拦截，选择无效图片也不会进入预览", async () => {
    render(<MomentComments momentId="moment-1" />);
    fireEvent.click(screen.getByRole("button", { name: "发表评论…" }));
    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    expect(await screen.findByText("请输入评论或选择一张图片/表情包")).toBeInTheDocument();
    expect(mockCreate).not.toHaveBeenCalled();

    mockValidate.mockReturnValueOnce("动态暂不支持动图");
    fireEvent.change(screen.getByLabelText("上传评论图片"), {
      target: { files: [new File(["gif"], "bad.gif", { type: "image/gif" })] },
    });
    expect(screen.queryByAltText("待发送评论图片")).toBeNull();
    expect(mockToastError).toHaveBeenCalledWith("动态暂不支持动图");
  });

  test("图片评论发送失败后复用已上传媒体与同一个幂等请求 ID", async () => {
    mockCreate
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ id: "comment-new" });
    render(<MomentComments momentId="moment-1" />);
    fireEvent.click(screen.getByRole("button", { name: "发表评论…" }));
    fireEvent.change(screen.getByLabelText("上传评论图片"), {
      target: { files: [new File(["image"], "camera.jpg", { type: "image/jpeg" })] },
    });

    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "发送" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(2));

    expect(mockCompress).toHaveBeenCalledTimes(1);
    expect(mockUpload).toHaveBeenCalledTimes(1);
    expect(mockCreate.mock.calls[1][0]).toMatchObject({
      mediaId: "media-1",
      clientRequestId: mockCreate.mock.calls[0][0].clientRequestId,
    });
    expect(mockToastError).toHaveBeenCalled();
  });

  test("图片上传中断后重试复用同一份压缩文件", async () => {
    mockUpload
      .mockRejectedValueOnce(new Error("upload interrupted"))
      .mockResolvedValueOnce({ mediaId: "media-1", url: "https://cdn.example.com/comment.webp" });
    render(<MomentComments momentId="moment-1" />);
    fireEvent.click(screen.getByRole("button", { name: "发表评论…" }));
    fireEvent.change(screen.getByLabelText("上传评论图片"), {
      target: { files: [new File(["image"], "camera.jpg", { type: "image/jpeg" })] },
    });

    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    await waitFor(() => expect(mockToastError).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "发送" }));

    await waitFor(() => expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({
      mediaId: "media-1",
    })));
    expect(mockCompress).toHaveBeenCalledTimes(1);
    expect(mockUpload).toHaveBeenCalledTimes(2);
  });

  test("删除失败保留评论并给出反馈", async () => {
    mockDelete.mockRejectedValueOnce(new Error("forbidden"));
    render(<MomentComments momentId="moment-1" />);

    fireEvent.click(screen.getByRole("button", { name: "删除" }));

    await waitFor(() => expect(mockToastError).toHaveBeenCalled());
    expect(screen.getByText("主评论内容")).toBeInTheDocument();
  });

 test("删除评论取消确认不发请求", async () => {
   mockConfirm.mockResolvedValueOnce(false);
   render(<MomentComments momentId="moment-1" />);
   fireEvent.click(screen.getByRole("button", { name: "删除" }));
   await waitFor(() => expect(mockConfirm).toHaveBeenCalled());
   expect(mockDelete).not.toHaveBeenCalled();
   expect(screen.getByText("主评论内容")).toBeInTheDocument();
 });

});
