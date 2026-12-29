import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PostBookmarkList } from "../post-bookmark-list";
import { PostBookmarkItem } from "../post-bookmark-item";
import { Menu } from "@/components/ui/menu";

const api = vi.hoisted(() => ({ GET: vi.fn(), PUT: vi.fn(), DELETE: vi.fn(), push: vi.fn(), viewer: "me" }));
vi.mock("@/api/client", () => ({ apiClient: api }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: api.push }) }));
vi.mock("@/lib/auth-store", () => ({ getAuthSnapshot: () => ({ user: { id: api.viewer } }) }));
vi.mock("@/hooks/use-infinite-scroll", () => ({ useInfiniteScroll: () => null }));
const row = { threadId: "t1", postId: "p1", threadTitle: "航行", subthreadTitle: "港口", floorNumber: 3,
  parentPostId: null, replyNumber: null, preview: "第一条", createdAt: "2026-12-28T10:00:00Z" };
const second = { ...row, postId: "p2", parentPostId: "p1", replyNumber: 2, preview: "第二条" };
const page = (items: unknown[], cursor?: string) => ({ data: { data: items, meta: { cursor, hasMore: !!cursor } } });
const state = (postId: string, isBookmarked: boolean) => ({ data: { data: { postId, isBookmarked } } });
function mount(node = <PostBookmarkList viewer="me" />) {
  return render(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>);
}
afterEach(cleanup);
beforeEach(() => { vi.resetAllMocks(); api.viewer = "me"; });

test("跨页定位楼层和楼中楼前重新查询可见性，取消只发本人记录 ID", async () => {
  api.GET.mockResolvedValueOnce(page([row], "opaque")).mockResolvedValueOnce(page([second]))
    .mockResolvedValueOnce(state("p1", true)).mockResolvedValueOnce(state("p2", true)).mockResolvedValue(page([row]));
  api.DELETE.mockResolvedValue(state("p2", false));
  mount();
  await userEvent.click(await screen.findByRole("button", { name: "加载更多" }));
  expect(await screen.findByText("第二条")).toBeVisible();
  expect(api.GET.mock.calls[1][1].params.query).toEqual({ limit: 20, cursor: "opaque" });
  await userEvent.click(screen.getByText("第一条"));
  await waitFor(() => expect(api.push).toHaveBeenCalledWith("/threads/t1?post=p1"));
  await userEvent.click(screen.getByText("第二条"));
  await waitFor(() => expect(api.push).toHaveBeenCalledWith("/threads/t1/posts/p1/replies?post=p2"));
  await userEvent.click(screen.getAllByRole("button", { name: "取消收藏" })[1]);
  await waitFor(() => expect(screen.queryByText("第二条")).toBeNull());
  expect(api.DELETE).toHaveBeenCalledWith("/api/v1/post-bookmarks/{postId}", { params: { path: { postId: "p2" } } });
});

test("失权移除旧摘要，不再进入目标", async () => {
  api.GET.mockResolvedValueOnce(page([row])).mockResolvedValueOnce({ error: { code: 40403 } }).mockResolvedValue(page([]));
  mount();
  await userEvent.click(await screen.findByText("第一条"));
  await waitFor(() => expect(screen.queryByText("第一条")).toBeNull());
  expect(api.push).not.toHaveBeenCalled();
});

test("菜单读取本人状态并幂等收藏，切号后禁止旧控件取消", async () => {
  api.GET.mockResolvedValue(state("p1", false));
  api.PUT.mockResolvedValue(state("p1", true));
  mount(<Menu.Root><Menu.Trigger>更多</Menu.Trigger><Menu.Content>
    <PostBookmarkItem postId="p1" viewer="me" />
  </Menu.Content></Menu.Root>);
  await userEvent.click(screen.getByText("更多"));
  await userEvent.click(await screen.findByText("收藏此条"));
  expect(await screen.findByText("取消收藏")).toBeVisible();
  expect(api.PUT).toHaveBeenCalledWith("/api/v1/post-bookmarks/{postId}", { params: { path: { postId: "p1" } } });
  api.viewer = "other";
  await userEvent.click(screen.getByText("取消收藏"));
  expect(api.DELETE).not.toHaveBeenCalled();
});
