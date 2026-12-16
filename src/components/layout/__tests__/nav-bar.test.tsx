/** NavBar 测试：全局导航与右侧账户入口分工 */

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NavBar } from "@/components/layout/nav-bar";

const { mockUseAuth, mockLogoutMutate, mockToastError } = vi.hoisted(() => ({
  mockUseAuth: vi.fn(),
  mockLogoutMutate: vi.fn(),
  mockToastError: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock("@/api/hooks/use-unread-count", () => ({
  useUnreadCount: () => ({ data: 0 }),
}));

vi.mock("@/api/hooks/use-direct-conversations", () => ({
  useDirectUnreadCount: () => ({
    data: { unreadMessageCount: 0, pendingRequestCount: 0, total: 0 },
  }),
}));

vi.mock("@/api/hooks/use-auth-actions", () => ({
  useLogout: () => ({ mutateAsync: mockLogoutMutate }),
}));

vi.mock("@/api/hooks/use-economy", () => ({
  useWallet: () => ({ data: { balance: "8" } }),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: mockToastError },
}));

vi.mock("@/components/layout/theme-menu", () => ({
  ThemeMenu: () => <button type="button" aria-label="外观：跟随系统" />,
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockLogoutMutate.mockResolvedValue(undefined);
});

afterEach(() => cleanup());

describe("NavBar", () => {
  test.each([null, { id: "u1", username: "用户" }])("访客与登录用户都只保留三个主要页面 %#", (user) => {
    mockUseAuth.mockReturnValue({ user, logout: vi.fn() });
    render(<NavBar compact />);

    const nav = within(screen.getByRole("navigation", { name: "主要页面" }));
    expect(nav.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/", "/moments", "/search",
    ]);
    expect(nav.getByRole("link", { name: "发现" })).toHaveAttribute("aria-current", "page");
    expect(nav.getByRole("link", { name: "动态" })).toHaveAttribute("href", "/moments");
    expect(nav.getByRole("link", { name: "搜索" })).toHaveAttribute("href", "/search");
  });

  test("登录后展示统一发布与个人导航入口", () => {
    mockUseAuth.mockReturnValue({ user: { id: "u1", username: "用户" }, logout: vi.fn() });
    render(<NavBar />);

    expect(screen.getByRole("button", { name: "打开发布菜单" })).toBeInTheDocument();
    expect(screen.getByText("发布")).not.toHaveClass("font-display");
    expect(screen.queryByRole("link", { name: "收藏" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "通知" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "私聊" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "用户" })).toHaveClass("xl:hidden");
  });

  test("未登录时显示登录和注册入口", () => {
    mockUseAuth.mockReturnValue({ user: null, logout: vi.fn() });
    render(<NavBar />);

    const login = screen.getByRole("link", { name: "登录" });
    expect(login).toHaveAttribute("href", "/login");
    expect(screen.getByRole("link", { name: "注册" })).toHaveAttribute("href", "/register");
    expect(login.parentElement).toHaveClass("xl:hidden");
    expect(screen.getByRole("button", { name: "外观：跟随系统" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "打开发布菜单" })).not.toBeInTheDocument();
  });

  test("首页入口使用 Foundation 品牌标识并保持图形装饰语义", () => {
    mockUseAuth.mockReturnValue({ user: null, logout: vi.fn() });
    const { container } = render(<NavBar />);

    const home = screen.getByRole("link", { name: "温油站首页" });
    const mark = home.querySelector("img");
    expect(mark).toHaveAttribute("src", expect.stringContaining("brand-title-icon-128.png"));
    expect(mark).toHaveAttribute("alt", "");
    expect(mark).toHaveAttribute("aria-hidden", "true");
    expect(mark?.parentElement).not.toHaveClass("bg-primary");
    expect(container).toHaveTextContent("温油站");
  });

  test("紧凑轨道去除右栏已有的通知、私聊和收藏，保留个人主页", () => {
    mockUseAuth.mockReturnValue({ user: { id: "u1", username: "用户" }, logout: vi.fn() });
    render(<NavBar compact />);

    expect(screen.getByRole("complementary", { name: "全局导航" })).toHaveAttribute(
      "data-compact",
      "true",
    );
    expect(screen.getByText("温油站")).not.toHaveClass("xl:block");
    expect(screen.getByText("发现")).not.toHaveClass("xl:inline");
    expect(screen.getByText("发布")).not.toHaveClass("xl:inline");
    expect(screen.queryByRole("link", { name: "通知" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "私聊" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "收藏" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "用户" })).not.toHaveClass("xl:hidden");
  });

  test("访客紧凑轨道始终保留登录注册入口", () => {
    mockUseAuth.mockReturnValue({ user: null, logout: vi.fn() });
    render(<NavBar compact />);

    expect(screen.getByRole("link", { name: "登录" }).parentElement).not.toHaveClass(
      "xl:hidden",
    );
  });

  test("服务端未能撤销终端时保留本地登录态并提示重试", async () => {
    const logout = vi.fn();
    mockUseAuth.mockReturnValue({ user: { id: "u1", username: "用户" }, logout });
    mockLogoutMutate.mockRejectedValue({ message: "network" });
    render(<NavBar />);

    await userEvent.click(screen.getByRole("button", { name: "退出" }));

    expect(logout).not.toHaveBeenCalled();
    expect(mockToastError).toHaveBeenCalledWith("退出失败，请检查网络后重试");
  });
});
