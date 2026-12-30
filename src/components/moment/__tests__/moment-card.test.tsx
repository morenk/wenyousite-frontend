import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const {
  mockPush,
  mockLike,
  mockBookmark,
  mockUseAuth,
  mockToastError,
  mockLikePending,
  mockMarkReturn,
} = vi.hoisted(() => ({
  mockPush: vi.fn(),
  mockLike: vi.fn(),
  mockBookmark: vi.fn(),
  mockUseAuth: vi.fn(),
  mockToastError: vi.fn(),
  mockLikePending: vi.fn(),
  mockMarkReturn: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => "/moments",
}));
vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    onNavigate,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
    onNavigate?: () => void;
  }) => (
    <a
      href={href}
      onClick={(event) => {
        event.preventDefault();
        onNavigate?.();
      }}
      {...props}
    >
      {children}
    </a>
  ),
}));
vi.mock("@/lib/moment-navigation", () => ({ markMomentFeedReturn: mockMarkReturn }));
vi.mock("@/lib/auth", () => ({ useAuth: () => mockUseAuth() }));
vi.mock("@/api/hooks/use-moments", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/hooks/use-moments")>();
  return {
    ...actual,
    useMomentLike: () => ({ mutateAsync: mockLike, isPending: mockLikePending() }),
    useMomentBookmark: () => ({ mutateAsync: mockBookmark, isPending: false }),
  };
});
vi.mock("sonner", () => ({ toast: { error: mockToastError } }));
vi.mock("@/components/economy/wenyou-tip-button", () => ({
  WenyouTipButton: () => <button type="button">加油</button>,
}));

import { MomentCard } from "@/components/moment/moment-card";

const moment = {
  id: "moment-1",
  authorId: "author-1",
  author: { id: "author-1", username: "作者", avatar: null, level: 1, deletedAt: null },
  title: "动态标题",
  contentExcerpt: "一段普通文字正文",
  coverType: "TEXT" as const,
  coverMedia: null,
  textCoverTheme: "ROSE" as const,
  imageCount: 0,
  likeCount: 2,
  commentCount: 3,
  bookmarkCount: 4,
  tipTotal: "5",
  viewerLiked: false,
  viewerBookmarked: false,
  createdAt: "2026-08-08T12:00:00.000Z",
  updatedAt: "2026-08-08T12:00:00.000Z",
};

describe("MomentCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseAuth.mockReturnValue({ user: { id: "viewer-1" } });
    mockLike.mockResolvedValue({});
    mockBookmark.mockResolvedValue({});
    mockLikePending.mockReturnValue(false);
  });
  afterEach(cleanup);

  test("搜索展示命中的动态摘要，常规列表不重复正文", () => {
    const data = { ...moment, contentExcerpt: "正文".repeat(60) + "灯塔下的信" };
    const view = render(<MomentCard moment={data as never} searchKeyword="灯塔" />);
    expect(screen.getByText("灯塔", { selector: "mark" })).toBeVisible();
    expect(screen.getByRole("link", { name: /动态标题/ })).toHaveTextContent("…文正文灯塔下的信");
    view.rerender(<MomentCard moment={data as never} />);
    expect(screen.queryByText(/灯塔/)).toBeNull();
  });

  test("列表展示封面、标题、作者、回复数和点赞", async () => {
    const { container } = render(<MomentCard moment={moment as never} />);

    const detailLink = screen.getByRole("link", { name: /动态标题/ });
    expect(detailLink).toHaveAttribute("href", "/moments/moment-1");
    fireEvent.click(detailLink);
    expect(mockMarkReturn).toHaveBeenCalledWith("moment-1", "/moments");
    expect(screen.queryByText("一段普通文字正文")).toBeNull();
    expect(screen.queryByText("5 升")).toBeNull();
    expect(screen.queryByRole("button", { name: /收藏/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "加油" })).toBeNull();
    expect(screen.getByLabelText("回复 3")).toHaveTextContent("3");
    expect(container.querySelector('[data-icon-semantic="metric.replies"]')).toBeInTheDocument();
    const likeButton = screen.getByRole("button", { name: "点赞" });
    expect(likeButton).toHaveAccessibleDescription("当前 2 个赞");
    fireEvent.click(likeButton);
    await waitFor(() => expect(mockLike).toHaveBeenCalledTimes(1));
    expect(mockBookmark).not.toHaveBeenCalled();
  });

  test.each([
    [0, "0", "回复 0"],
    [12_800, "1.3万", "回复 12,800"],
  ])("回复数 %i 始终显示，并保留精确无障碍值", (commentCount, visible, accessibleName) => {
    render(<MomentCard moment={{ ...moment, commentCount } as never} />);

    expect(screen.getByLabelText(accessibleName)).toHaveTextContent(visible);
  });

  test("精简文字封面只呈现一次完整标题，进入详情和作者链接仍独立", () => {
    const title = "夏日小镇的最后一班车" + "长标题".repeat(12);
    render(
      <MomentCard moment={{ ...moment, title } as never} compactTextCover>
        <button type="button">更多收藏操作</button>
      </MomentCard>,
    );
    expect(screen.getByRole("article")).toContainElement(screen.getByRole("button", { name: "更多收藏操作" }));
    expect(screen.getAllByText(title)).toHaveLength(1);
    expect(screen.getByRole("heading", { name: title })).toBeVisible();
    expect(screen.getByRole("link", { name: title })).toHaveAttribute("href", "/moments/moment-1");
    expect(screen.getByRole("link", { name: /作者/ })).toHaveAttribute("href", "/users/author-1");
  });

  test("访客操作先跳转登录，并呈现已点赞状态", () => {
    mockUseAuth.mockReturnValue({ user: null });
    const { rerender } = render(<MomentCard moment={moment as never} />);
    fireEvent.click(screen.getByRole("button", { name: "点赞" }));
    expect(mockPush).toHaveBeenCalledWith("/login?next=%2Fmoments");
    expect(mockLike).not.toHaveBeenCalled();

    mockUseAuth.mockReturnValue({ user: { id: "author-1" } });
    rerender(<MomentCard moment={{ ...moment, viewerLiked: true, viewerBookmarked: true } as never} />);
    const likeButton = screen.getByRole("button", { name: "点赞" });
    expect(likeButton).toHaveAttribute("aria-pressed", "true");
    expect(likeButton).toHaveAccessibleDescription("当前 2 个赞");
    expect(likeButton).toHaveClass("bg-transparent", "text-foreground");
    expect(likeButton).not.toHaveClass("bg-like-soft");
    expect(likeButton).not.toHaveClass("text-destructive", "text-brand-strong");
    expect(likeButton.querySelector('[data-slot="interaction-toggle-icon"]'))
      .toHaveClass("text-like");
    expect(likeButton.querySelector('[data-slot="interaction-toggle-icon"]'))
      .toHaveAttribute("data-icon-variant", "filled");
  });

  test("接口失败显示明确错误", async () => {
    mockLike.mockRejectedValue(new Error("offline"));
    render(<MomentCard moment={moment as never} />);
    fireEvent.click(screen.getByRole("button", { name: "点赞" }));
    await waitFor(() => expect(mockToastError).toHaveBeenCalled());
  });

  test("点赞请求中保持原视觉，只阻止重复操作", () => {
    mockLikePending.mockReturnValue(true);
    render(<MomentCard moment={moment as never} />);

    const button = screen.getByRole("button", { name: "点赞" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).not.toBeDisabled();
    expect(button.querySelector('[data-slot="interaction-toggle-icon"]')).toHaveClass(
      "transition-[color,fill]",
      "animate-spin",
    );
  });

  test("历史动态禁止新点赞，但允许取消已有点赞", async () => {
    const { rerender } = render(
      <MomentCard moment={{ ...moment, canInteract: false } as never} />,
    );

    const disabledLike = screen.getByRole("button", { name: "点赞" });
    expect(disabledLike).toBeDisabled();
    expect(disabledLike).toHaveAttribute("title", "作者已注销，历史动态仅供阅读");
    fireEvent.click(disabledLike);
    expect(mockLike).not.toHaveBeenCalled();

    rerender(
      <MomentCard
        moment={{ ...moment, canInteract: false, viewerLiked: true } as never}
      />,
    );
    const unlike = screen.getByRole("button", { name: "点赞" });
    expect(unlike).not.toBeDisabled();
    fireEvent.click(unlike);
    await waitFor(() => expect(mockLike).toHaveBeenCalledOnce());
  });
});
