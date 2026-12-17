import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { test } from "./fixtures/isolation";

const firstThread = "cmtjrn0xc05rp7qvw9t7zs1iv";
const longPost = "cmtvt31qc00497qc2xwuu6ama";
const secondThread = "cmtrvxfsy004s7q8a240qqb29";
const root = "cmtwi05qf00i57qvy2gl4hd1j";
const shortReply = "cmtwkqods000m7q1it9sf3vm1";
const fixturePath = process.env.DISCUSSION_REPRO_FILE;

type SamplePost = { id: string; floorNumber: number | null; replyNumber?: number | null; createdAt: string; pinnedAt?: string | null };
type SamplePage = { data: SamplePost[]; meta: { hasMore: boolean } };

// 旧快照只有完整的正序列表，未采集的默认子贴仍按空列表处理。
function sampleWindow(url: URL, page?: SamplePage) {
  const params = url.searchParams;
  const rows = page?.data ?? [];
  if ((page && (!Array.isArray(rows) || page.meta?.hasMore !== false)) ||
    rows.some((row, i) => row.pinnedAt || (i > 0 && row.createdAt < rows[i - 1].createdAt)) ||
    params.has("authorId") || params.has("cursor") || rows.length > Number(params.get("limit") ?? 20)) {
    throw new Error("原始快照无法还原筛选或分页窗口");
  }
  const replies = url.pathname.endsWith("/replies/window");
  const items = rows.map((post, index) =>
    replies ? { ...post, replyNumber: post.replyNumber ?? index + 1 } : post);
  const positions = items.map(({ id, floorNumber, replyNumber }) => {
    const number = replies ? replyNumber : floorNumber;
    if (!number) throw new Error("快照缺少讨论编号");
    return { id, number };
  });
  const target = params.has("postId")
    ? positions.find(row => row.id === params.get("postId"))
    : params.has("number") ? positions.find(row => row.number === Number(params.get("number"))) : null;
  if (target === undefined) throw new Error("快照缺少指定楼层或回复");
  if (params.get("order") === "NEWEST") items.reverse();
  return {
    items, pinnedItems: [], target, total: items.length, maxNumber: positions.at(-1)?.number ?? null,
    beforeCursor: null, afterCursor: null, hasBefore: false, hasAfter: false,
  };
}

test.describe("负责人原地址的实际正文", () => {
  test.skip(!fixturePath, "原始正文仅在本地提供，使用 DISCUSSION_REPRO_FILE 指向只读接口快照");
  test.beforeEach(async ({ page }) => {
    const records = JSON.parse(readFileSync(fixturePath!, "utf8"));
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.route("**/api/v1/**", async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      if (path.endsWith("/auth/refresh")) return route.fulfill({ status: 401, json: { code: 40100, message: "未登录", data: null } });
      if (path.endsWith("/posts/latest")) return route.fulfill({ json: { code: 0, message: "ok", data: { id: longPost, threadId: firstThread, subthreadId: records[`/api/v1/posts/${longPost}`].data.subthreadId, parentPostId: null } } });
      if (records[path]) return route.fulfill({ json: records[path] });
      if (path.endsWith("/window")) {
        const data = sampleWindow(url, records[path.slice(0, -"/window".length)]);
        return route.fulfill({ json: { code: 0, message: "ok", data } });
      }
      return route.fulfill({ json: { code: 0, message: "ok", data: [], meta: { cursor: null, hasMore: false } } });
    });
  });
  async function aligned(page: Page, id: string, bar: "thread-reading" | "discussion-position") {
    const target = page.locator(`#post-${id}`);
    await expect(target).toBeVisible();
    const gap = () => target.evaluate((element, name) => {
      const nav = document.querySelector<HTMLElement>(`[data-slot="${name}-bar"]`);
      if (!nav) return Number.NaN;
      return element.getBoundingClientRect().top - nav.getBoundingClientRect().bottom;
    }, bar);
    await expect.poll(gap).toBeCloseTo(24, 0);
    await page.waitForTimeout(1300);
    expect(await gap()).toBeCloseTo(24, 0);
    await expect(target.locator('a[href^="/users/"]').first()).toBeInViewport();
  }
  test("主楼原坐标的长正文位于阅读栏下方", async ({ page }) => {
    await page.goto(`/threads/${firstThread}?post=${longPost}`);
    await aligned(page, longPost, "thread-reading");
  });
  test("最新发言入口定位同一长正文", async ({ page }) => {
    await page.goto(`/threads/${firstThread}`);
    await page.getByRole("button", { name: "跳到最新发言", exact: true }).first().click();
    await aligned(page, longPost, "thread-reading");
  });
  for (const width of [1024, 1440]) {
    test(`AT 长短回复混排保留指定短回复 ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/threads/${secondThread}/posts/${root}/replies?post=${shortReply}`);
      await aligned(page, shortReply, "discussion-position");
    });
  }
});
