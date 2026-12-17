import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authInitialized: true,
  focused: true,
  rootQuery: vi.fn(),
  replyQuery: vi.fn(),
  closeComposer: vi.fn().mockResolvedValue(true),
  removeQueries: vi.fn(),
  routerBack: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "thread-1", postId: "root-1" }),
  useRouter: () => ({ back: mocks.routerBack }),
  useSearchParams: () => new URLSearchParams(mocks.focused ? "post=reply-1" : ""),
}));
vi.mock("@/api/hooks/use-content-access-cache", () => ({
  useContentAccessCache: () => ({
    clearPost: mocks.removeQueries,
    clearThread: mocks.removeQueries,
  }),
}));
vi.mock("@/api/hooks/use-post", () => ({
  usePost: (id?: string) => id === "root-1" ? mocks.rootQuery() : mocks.replyQuery(),
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ isInitialized: mocks.authInitialized }) }));
vi.mock("@/components/thread/thread-composer-context", () => ({
  ThreadComposerProvider: ({ children }: { children: React.ReactNode }) => children,
  useThreadComposerSession: () => ({ close: mocks.closeComposer }),
}));
vi.mock("@/components/thread/thread-permissions-context", () => ({
  ThreadPermissionsProvider: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/components/thread/reply-discussion", () => ({
  ReplyDiscussion: ({ rootPost, targetReplyId, onTargetRetry }: {
    rootPost: { content: string };
    targetReplyId?: string;
    onTargetRetry?: () => void;
  }) => (
    <div id="reply-discussion-start" data-target={targetReplyId}>
      {rootPost.content}
      <section>回复列表开头</section>
      <button type="button" onClick={onTargetRetry}>重试定位</button>
      <button type="button">回复原楼层</button>
    </div>
  ),
}));
vi.mock("@/components/thread/discussion-target-mask", () => ({
  DiscussionTargetRouteFallback: () => <div>正在定位目标楼层…</div>,
}));

vi.mock("@/components/layout/page-route-fallback", () => ({
  PageRouteFallback: () => <div>正在加载讨论…</div>,
}));

import ReplyDiscussionPage from "@/app/threads/[id]/posts/[postId]/replies/page";

const rootPost = {
  id: "root-1",
  kind: "FLOOR",
  subthreadId: "sub-1",
  thread: { id: "thread-1" },
  parentPostId: null,
  floorNumber: 1,
  content: "不应穿透的缓存正文",
};
const replyPost = {
  id: "reply-1",
  kind: "FLOOR",
  subthreadId: "sub-1",
  thread: { id: "thread-1" },
  parentPostId: "root-1",
  floorNumber: null,
  content: "目标回复正文",
};

function readyQuery(data: unknown, error: unknown = null) {
  return {
    data,
    error,
    isLoading: false,
    isFetching: false,
    isFetchedAfterMount: true,
  };
}

describe("楼中楼深链访问复核", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authInitialized = true;
    mocks.focused = true;
    mocks.rootQuery.mockReturnValue(readyQuery(rootPost));
    mocks.replyQuery.mockReturnValue(readyQuery(replyPost));
  });
  afterEach(cleanup);

  test("挂载复核完成前不展示缓存正文或回复入口", () => {
    mocks.rootQuery.mockReturnValue({
      ...readyQuery(rootPost),
      isFetching: true,
      isFetchedAfterMount: false,
    });

    render(<ReplyDiscussionPage />);

    expect(screen.getByText("正在定位目标楼层…")).toBeInTheDocument();
    expect(screen.queryByText("不应穿透的缓存正文")).toBeNull();
    expect(screen.queryByRole("button", { name: "回复原楼层" })).toBeNull();
  });

  test.each(["原楼层", "目标回复"])("%s 缓存复核因离线暂停时不会展示正文或操作", (subject) => {
    const root = subject === "原楼层";
    const query = root ? mocks.rootQuery : mocks.replyQuery;
    const cached = readyQuery(root ? rootPost : replyPost);
    query.mockReturnValue({ ...cached, isPaused: true, isFetchedAfterMount: false });

    const view = render(<ReplyDiscussionPage />);
    expect(screen.getByText("正在定位目标楼层…")).toBeInTheDocument();
    expect(screen.queryByText(rootPost.content)).toBeNull();
    expect(screen.queryByRole("button", { name: "回复原楼层" })).toBeNull();
    expect(mocks.closeComposer).not.toHaveBeenCalled();

    query.mockReturnValue(cached);
    view.rerender(<ReplyDiscussionPage />);
    expect(screen.getByText(rootPost.content)).toBeInTheDocument();
  });

  test.each([true, false])("窗口重试复核原楼层，仅在有目标回复时额外复核它，聚焦 %s", (focused) => {
    mocks.focused = focused;
    const root = vi.fn();
    const reply = vi.fn();
    mocks.rootQuery.mockReturnValue({ ...readyQuery(rootPost), refetch: root });
    mocks.replyQuery.mockReturnValue({ ...readyQuery(focused ? replyPost : undefined), refetch: reply });
    render(<ReplyDiscussionPage />);
    fireEvent.click(screen.getByRole("button", { name: "重试定位" }));
    expect(root).toHaveBeenCalledOnce();
    expect(reply).toHaveBeenCalledTimes(focused ? 1 : 0);
  });

  test.each([
    ["原楼层", "isFetching"], ["原楼层", "isPaused"],
    ["目标回复", "isFetching"], ["目标回复", "isPaused"],
  ])("%s 旧缓存仍处于 %s 时不以归属冲突清稿，新响应到齐后再核对", (subject, status) => {
    const root = subject === "原楼层";
    const query = root ? mocks.rootQuery : mocks.replyQuery;
    const latest = root ? rootPost : replyPost;
    query.mockReturnValue({
      ...readyQuery({ ...latest, subthreadId: "old-subthread" }),
      [status]: true,
      isFetchedAfterMount: false,
    });
    const view = render(<ReplyDiscussionPage />);
    expect(screen.getByText("正在定位目标楼层…")).toBeInTheDocument();
    expect(mocks.closeComposer).not.toHaveBeenCalled();
    expect(mocks.removeQueries).not.toHaveBeenCalled();

    query.mockReturnValue(readyQuery(latest));
    view.rerender(<ReplyDiscussionPage />);
    expect(screen.getByText("回复列表开头")).toBeVisible();
    expect(mocks.closeComposer).not.toHaveBeenCalled();
    expect(mocks.removeQueries).not.toHaveBeenCalled();
  });

  test("原楼层缓存仍在校验时，回复明确不可访问仍关闭编辑并清理该回复", () => {
    mocks.rootQuery.mockReturnValue({
      ...readyQuery(rootPost), isFetching: true, isFetchedAfterMount: false,
    });
    mocks.replyQuery.mockReturnValue(readyQuery(replyPost, { code: 40403 }));
    render(<ReplyDiscussionPage />);
    expect(mocks.closeComposer).toHaveBeenCalledWith({ force: true });
    expect(mocks.removeQueries).toHaveBeenCalledWith("reply-1", { preserveActive: true });
    expect(screen.queryByText(rootPost.content)).toBeNull();
  });

  test("回复先于原楼层返回不会误判为失效、清理缓存或关闭草稿", () => {
    mocks.rootQuery.mockReturnValue({
      ...readyQuery(undefined),
      isLoading: true,
      isFetching: true,
      isFetchedAfterMount: false,
    });

    const view = render(<ReplyDiscussionPage />);
    expect(screen.getByText("正在定位目标楼层…")).toBeInTheDocument();
    expect(mocks.removeQueries).not.toHaveBeenCalled();
    expect(mocks.closeComposer).not.toHaveBeenCalled();

    mocks.rootQuery.mockReturnValue(readyQuery(rootPost));
    view.rerender(<ReplyDiscussionPage />);
    expect(screen.getByText("回复列表开头")).toBeInTheDocument();
  });

  test.each(["原楼层", "目标回复"])("%s ID 错配时不能以其他内容替代", (subject) => {
    if (subject === "原楼层") {
      mocks.focused = false;
      mocks.rootQuery.mockReturnValue(readyQuery({ ...rootPost, id: "another" }));
    } else {
      mocks.replyQuery.mockReturnValue(readyQuery({ ...replyPost, id: "another" }));
    }

    render(<ReplyDiscussionPage />);
    expect(screen.getByText("讨论不存在或无法访问")).toBeInTheDocument();
    expect(screen.queryByText(rootPost.content)).toBeNull();
    expect(mocks.removeQueries).toHaveBeenCalledWith(
      subject === "原楼层" ? "thread-1" : "reply-1",
      { preserveActive: true },
    );
  });

  test("回复复核没有返回目标时不展示原楼层，可重试", () => {
    mocks.replyQuery.mockReturnValue(readyQuery(undefined));
    render(<ReplyDiscussionPage />);
    expect(screen.getByRole("button", { name: "重试" })).toBeInTheDocument();
    expect(screen.queryByText(rootPost.content)).toBeNull();
    expect(mocks.closeComposer).not.toHaveBeenCalled();
  });

  test("管理员隐藏父楼后即使缓存仍有正文也显示统一不可访问态", async () => {
    mocks.rootQuery.mockReturnValue(
      readyQuery(rootPost, { code: 40403, message: "帖子不存在" }),
    );

    render(<ReplyDiscussionPage />);

    expect(screen.getByText("讨论不存在或无法访问")).toBeInTheDocument();
    expect(screen.queryByText("不应穿透的缓存正文")).toBeNull();
    expect(screen.queryByRole("button", { name: "回复原楼层" })).toBeNull();
    await waitFor(() => expect(mocks.closeComposer).toHaveBeenCalledWith({ force: true }));
    expect(mocks.removeQueries).toHaveBeenCalled();
  });

  test("通知指向的子回复已失效时不会回落到仍可回复的父楼页面", async () => {
    mocks.replyQuery.mockReturnValue(
      readyQuery(replyPost, { code: 40403, message: "帖子不存在" }),
    );

    render(<ReplyDiscussionPage />);

    expect(screen.getByText("讨论不存在或无法访问")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "回复原楼层" })).toBeNull();
    await waitFor(() => expect(mocks.closeComposer).toHaveBeenCalledWith({ force: true }));
  });

  test("复核通过后进入完整独立讨论并把目标交给回复分页定位层", () => {
    render(<ReplyDiscussionPage />);

    expect(screen.getByText("不应穿透的缓存正文")).toBeInTheDocument();
    expect(screen.getByText("回复列表开头")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "回复原楼层" })).toBeInTheDocument();
    expect(document.getElementById("reply-discussion-start")).toHaveAttribute(
      "data-target",
      "reply-1",
    );
    expect(screen.queryByText("目标回复正文")).toBeNull();
    expect(screen.queryByRole("button", { name: "查看完整讨论" })).toBeNull();
  });

  test.each([false, true])("认证恢复前楼中楼聚焦 %s 保持加载态", (focused) => {
    mocks.authInitialized = false;
    mocks.focused = focused;
    mocks.rootQuery.mockReturnValue(readyQuery(undefined));
    mocks.replyQuery.mockReturnValue(readyQuery(undefined));
    render(<ReplyDiscussionPage />);
    expect(screen.getByText(focused ? "正在定位目标楼层…" : "正在加载讨论…")).toBeInTheDocument();
    expect(screen.queryByText("讨论不存在或无法访问")).toBeNull();
  });
});
