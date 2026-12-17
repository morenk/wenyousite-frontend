import { expect } from "@playwright/test";
import { test } from "./fixtures/isolation";
import { mediaDisplayFixture } from "./helpers/media-display";

test("长原楼下的定位失败可见且能用键盘重试，重新读取窗口后聚焦目标回复", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 720 });
  const { floor } = await mediaDisplayFixture(page, baseURL!);
  const root = {
    ...floor,
    content: "雾里传来三声汽笛，守塔人摘下了灯罩。\n\n".repeat(72),
    _count: { replies: 1 },
  };
  const reply = {
    ...floor, id: "retry-reply", parentPostId: root.id, floorNumber: null, replyNumber: 1,
    content: "钟楼还亮着，船已经回港。", replyToPost: null,
  };

  let rootReads = 0;
  let replyReads = 0;
  const windows: (string | null)[] = [];
  await page.route(`**/api/v1/posts/${root.id}`, route => {
    rootReads++;
    return route.fulfill({ json: { code: 0, data: root } });
  });
  await page.route(`**/api/v1/posts/${reply.id}`, route => {
    replyReads++;
    return route.fulfill({ json: { code: 0, data: reply } });
  });
  await page.route(`**/api/v1/posts/${root.id}/replies/window?**`, route => {
    windows.push(new URL(route.request().url()).searchParams.get("postId"));
    if (windows.length === 1) {
      return route.fulfill({ status: 503, json: { code: 50000, message: "稍后重试", data: null } });
    }
    return route.fulfill({ json: { code: 0, data: {
      items: [reply], total: 1, maxNumber: 1, target: { id: reply.id, number: 1 },
      hasBefore: false, beforeCursor: null, hasAfter: false, afterCursor: null,
    } } });
  });

  await page.goto(`/threads/${root.threadId}/posts/${root.id}/replies?post=${reply.id}`);
  const mask = page.getByTestId("discussion-target-mask");
  const retry = mask.getByRole("button", { name: "重试" });
  await expect(retry).toBeInViewport({ ratio: 1 });
  await expect(mask.getByRole("button", { name: "返回上一页" })).toBeInViewport({ ratio: 1 });
  await expect(retry).toBeFocused();
  await expect(page.locator(`#post-${reply.id}`)).toHaveCount(0);
  expect(windows).toEqual([reply.id]);
  await page.keyboard.press("Enter");
  await expect(mask).toHaveCount(0);
  const target = page.locator(`#post-${reply.id}`);
  await expect(target).toBeFocused();
  await expect(target).toBeInViewport();
  await expect(target).toContainText(reply.content);
  expect(windows).toEqual([reply.id, reply.id]);
  expect(rootReads).toBe(2);
  expect(replyReads).toBe(2);
});
