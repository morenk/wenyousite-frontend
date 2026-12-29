/** 帖内楼层搜索面板测试：覆盖短词、四态、分页与精确定位。 */

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ThreadPostSearch } from "@/components/thread/thread-post-search";

const { mockUseThreadSearchPosts, mockFetchNextPage } = vi.hoisted(() => ({
  mockUseThreadSearchPosts: vi.fn(),
  mockFetchNextPage: vi.fn(),
}));

vi.mock("@/api/hooks/use-search", () => ({
  isPostSearchKeywordValid: (q: string) => Array.from(q.trim()).length >= 2,
  useThreadSearchPosts: mockUseThreadSearchPosts,
}));

vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    onClick,
  }: {
    children: React.ReactNode;
    href: string;
    onClick?: () => void;
  }) => <a href={href} onClick={onClick}>{children}</a>,
}));

const post = {
  id: "reply-1",
  floorNumber: null,
  parentPostId: "floor-1",
  content: "这是匹配的楼中楼回复",
  createdAt: "2026-01-01T00:00:00Z",
  author: { id: "u1", username: "测试用户" },
  thread: { id: "t1", title: "测试主题帖" },
  subthread: { id: "s2", title: "第二幕" },
};

const idleQuery = {
  data: undefined,
  isLoading: false,
  isError: false,
  hasNextPage: false,
  isFetchingNextPage: false,
  fetchNextPage: mockFetchNextPage,
  refetch: vi.fn(),
};

describe("ThreadPostSearch", () => {
  beforeEach(() => {
    mockFetchNextPage.mockReset();
    mockUseThreadSearchPosts.mockImplementation(
      (_threadId: string, _q: string, enabled: boolean) => enabled
        ? {
            ...idleQuery,
            data: {
              pages: [{
                data: [post],
                meta: { cursor: "next", hasMore: true },
              }],
            },
            hasNextPage: true,
          }
        : idleQuery,
    );
  });

  afterEach(() => cleanup());

  test("编辑或重新提交关键词时取消上一次选择", async () => {
    const onQueryChange = vi.fn();
    render(<ThreadPostSearch threadId="t1" onClose={vi.fn()} onQueryChange={onQueryChange} />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "新词" } });
    expect(onQueryChange).toHaveBeenCalledOnce();
    fireEvent.submit(screen.getByRole("search"));
    expect(onQueryChange).toHaveBeenCalledTimes(2);
  });

  test("短词提交只显示友好提示且不启用请求", async () => {
    const user = userEvent.setup();
    render(<ThreadPostSearch threadId="t1" onClose={vi.fn()} />);

    await user.type(screen.getByRole("searchbox", { name: "搜索本帖正文及楼层" }), "字");
    await user.click(screen.getByRole("button", { name: "搜索" }));

    expect(mockUseThreadSearchPosts).toHaveBeenLastCalledWith("t1", "字", false, undefined);
    expect(screen.getByText("请输入至少 2 个字符")).toBeInTheDocument();
  });

  test("搜索全部子贴并复用精确跳转和加载更多结果", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <ThreadPostSearch
        threadId="t1"
        onClose={vi.fn()}
        onSelect={onSelect}
      />,
    );

    await user.type(screen.getByRole("searchbox", { name: "搜索本帖正文及楼层" }), "测试");
    await user.click(screen.getByRole("button", { name: "搜索" }));

    expect(mockUseThreadSearchPosts).toHaveBeenLastCalledWith("t1", "测试", true, undefined);
    const result = screen.getByRole("link", { name: /这是匹配的楼中楼回复/ });
    expect(result).toHaveAttribute(
      "href",
      "/threads/t1/posts/floor-1/replies?post=reply-1",
    );

    await user.click(result);
    expect(onSelect).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "加载更多楼层" }));
    expect(mockFetchNextPage).toHaveBeenCalledTimes(1);
  });

  test("楼层搜索链接保留倒序，改用新标签页时不关闭搜索或触发当前页面跳转", async () => {
    const floor = { ...post, id: "p6", kind: "FLOOR", parentPostId: null, floorNumber: 6, content: "目标发言" };
    mockUseThreadSearchPosts.mockReturnValue({
      ...idleQuery,
      data: { pages: [{ data: [floor] }] },
    });
    const onSelect = vi.fn((_post, event) => event.preventDefault());
    render(<ThreadPostSearch threadId="t1" onClose={vi.fn()} onSelect={onSelect} floorOrder="NEWEST" />);
    const user = userEvent.setup();
    await user.type(screen.getByRole("searchbox"), "发言");
    await user.click(screen.getByRole("button", { name: "搜索" }));
    const link = screen.getByRole("link", { name: /目标.*发言/ });
    expect(link).toHaveAttribute("href", "/threads/t1?post=p6&order=NEWEST");
    fireEvent.click(link, { ctrlKey: true });
    fireEvent.click(link, { metaKey: true });
    fireEvent.click(link, { button: 1 });
    expect(onSelect).not.toHaveBeenCalled();
    await user.click(link);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(floor, expect.anything(), "发言");
  });

  test("正文命中跳转到所属子贴并显示正文标签", async () => {
    mockUseThreadSearchPosts.mockReturnValue({
      ...idleQuery,
      data: { pages: [{ data: [{ ...post, kind: "BODY", parentPostId: null, content: "第二幕正文" }] }] },
    });
    render(<ThreadPostSearch threadId="t1" onClose={vi.fn()} viewerId="viewer" />);
    const user = userEvent.setup();
    await user.type(screen.getByRole("searchbox"), "正文");
    await user.click(screen.getByRole("button", { name: "搜索" }));
    const link = screen.getByRole("link", { name: /第二幕.*正文/ });
    expect(link).toHaveAttribute("href", "/threads/t1?subthread=s2");
    expect(link).toHaveTextContent("正文 · 第二幕");
    expect(link).not.toHaveTextContent("楼中楼");
    expect(mockUseThreadSearchPosts).toHaveBeenLastCalledWith("t1", "正文", true, "viewer");
  });

  test("搜索预览隐藏骰子协议和链接地址", async () => {
    const user = userEvent.setup();
    const protocolPost = {
      ...post,
      content:
        "概率 [[dice:v1:0f16151d-6e9e-415d-b9ae-c91829a52888:2d50]]，查看 [规则](https://example.com/rule)",
    };
    mockUseThreadSearchPosts.mockReturnValue({
      ...idleQuery,
      data: {
        pages: [{
          data: [protocolPost],
          meta: { cursor: null, hasMore: false },
        }],
      },
    });
    render(<ThreadPostSearch threadId="t1" onClose={vi.fn()} />);

    await user.type(
      screen.getByRole("searchbox", { name: "搜索本帖正文及楼层" }),
      "概率",
    );
    await user.click(screen.getByRole("button", { name: "搜索" }));

    expect(screen.getByRole("link")).toHaveTextContent("概率 [2d50]，查看 [规则]");
    expect(screen.getByText("概率", { selector: "mark" })).toBeVisible();
    expect(screen.queryByText(/dice:v1/)).not.toBeInTheDocument();
    expect(screen.queryByText(/example\.com/)).not.toBeInTheDocument();
  });

  test("无匹配结果显示空态", async () => {
    const user = userEvent.setup();
    mockUseThreadSearchPosts.mockReturnValue({
      ...idleQuery,
      data: {
        pages: [{ data: [], meta: { cursor: null, hasMore: false } }],
      },
    });
    render(<ThreadPostSearch threadId="t1" onClose={vi.fn()} />);

    await user.type(screen.getByRole("searchbox", { name: "搜索本帖正文及楼层" }), "测试");
    await user.click(screen.getByRole("button", { name: "搜索" }));

    expect(screen.getByText("本帖没有匹配的正文或楼层")).toBeInTheDocument();
  });

  test("请求失败可重试", async () => {
    const user = userEvent.setup();
    const refetch = vi.fn();
    mockUseThreadSearchPosts.mockReturnValue({
      ...idleQuery,
      isError: true,
      refetch,
    });
    render(<ThreadPostSearch threadId="t1" onClose={vi.fn()} />);

    await user.type(screen.getByRole("searchbox", { name: "搜索本帖正文及楼层" }), "测试");
    await user.click(screen.getByRole("button", { name: "搜索" }));
    await user.click(screen.getByRole("button", { name: "重试" }));

    expect(refetch).toHaveBeenCalledTimes(1);
  });
});
