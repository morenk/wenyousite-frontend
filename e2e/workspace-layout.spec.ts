import { test } from "./fixtures/typography";
import { expect, type Page } from "@playwright/test";

const layoutUser = {
  id: "workspace-layout-user",
  email: "workspace-layout@example.test",
  username: "布局测试用户",
  avatar: null,
  role: "USER",
};

async function mockWorkspaceSession(page: Page) {
  await page.route("**/api/v1/**", (route) => {
    const { pathname } = new URL(route.request().url());
    const response = (data: unknown, meta?: Record<string, unknown>) => route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ code: 0, message: "ok", data, ...(meta ? { meta } : {}) }),
    });

    if (pathname.endsWith("/auth/refresh")) {
      return response({ accessToken: "workspace-layout-token", user: layoutUser });
    }
    if (pathname.endsWith("/wallet")) {
      return response({ balance: "0" });
    }
    if (pathname.endsWith("/wallet/check-in")) {
      return response({ claimedNow: false, rewardAmount: "0", balance: "0" });
    }
    if (pathname.endsWith("/notifications/unread")) {
      return response({ unreadCount: 0 });
    }
    if (pathname.endsWith("/direct-conversations/unread")) {
      return response({ unreadMessageCount: 0, pendingRequestCount: 0, total: 0 });
    }
    if (pathname.endsWith("/threads/draft")) {
      return response([]);
    }
    if (pathname.endsWith("/direct-conversations")) {
      return response([], { cursor: null, hasMore: false });
    }
    return response(null);
  });
}

async function expectCompactWorkspaceNav(page: Page) {
  const nav = page.getByRole("complementary", { name: "全局导航" });
  await expect(nav).toHaveAttribute("data-compact", "true");
  await expect(nav.getByText("温油站", { exact: true })).toBeHidden();
  await expect(nav.getByText("发现", { exact: true })).toBeHidden();
  const contextRail = page.getByRole("complementary", { name: "快捷信息" });
  await expect(contextRail).toBeVisible();
  for (const name of ["通知", "私聊", "收藏", "设置"]) {
    await expect(contextRail.getByRole("link", { name, exact: true })).toBeVisible();
  }
  for (const name of ["通知", "私聊", "收藏"]) {
    await expect(nav.getByRole("link", { name, exact: true })).toHaveCount(0);
  }
  expect((await contextRail.boundingBox())!.width).toBe(272);
  await expect(nav.getByRole("link", { name: layoutUser.username })).toBeVisible();
  await expect(nav.getByRole("button", { name: "打开发布菜单" })).toBeVisible();
  await expect(nav.getByRole("button", { name: "退出" })).toBeVisible();

  const visibleControls = await nav.locator("a, button").evaluateAll((elements) =>
    elements
      .filter((element) => {
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
      })
      .map((element) =>
        element.getAttribute("aria-label") ??
        element.getAttribute("title") ??
        element.textContent?.trim() ??
        "",
      ),
  );
  expect(visibleControls).toEqual([
    "温油站首页",
    "打开发布菜单",
    "发现",
    "动态",
    "搜索",
    "外观：跟随系统",
    layoutUser.username,
    "退出",
  ]);

  const box = await nav.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBe(72);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1440);
}

test("游客访问失效的普通和嵌入书签时，首屏返回站内 404 且主导航可用", async ({ page }) => {
  await page.route("**/api/v1/auth/refresh", (route) =>
    route.fulfill({ status: 401, json: { code: 40100, message: "未登录" } }),
  );
  for (const url of ["/tools", "/tools/embed"]) {
    const response = await page.goto(url);
    expect(response?.status(), url).toBe(404);
    expect(await response?.text(), url).toContain("没有找到这个页面");
    const pages = page.getByRole("navigation", { name: "主要页面" });
    await expect(pages.getByRole("link")).toHaveCount(3);
    for (const [name, href] of [["发现", "/"], ["动态", "/moments"], ["搜索", "/search"]]) {
      await expect(pages.getByRole("link", { name, exact: true })).toHaveAttribute("href", href);
    }
    await expect(page.getByRole("button", { name: "打开发布菜单" })).toHaveCount(0);
  }
});

test.describe("工作区导航", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await mockWorkspaceSession(page);
  });

  test("已移除的普通和嵌入链接统一返回站内 404，保留回首页入口", async ({ page }) => {
    for (const root of ["/tools", "/tools/embed"]) {
      for (const suffix of ["", "/vertical", "/morse", "/fancy", "/names"]) {
        const url = root + suffix + (root.endsWith("/embed") ? "?theme=dark" : "");
        const response = await page.goto(url);
        expect(response?.status(), url).toBe(404);
        await expect(page.getByRole("heading", { name: "没有找到这个页面" })).toBeVisible();
        await expect(page.getByRole("link", { name: "返回首页" })).toHaveAttribute("href", "/");
        await expect(page.locator('a[href^="/tools"]')).toHaveCount(0);
      }
    }
  });

  test("创建主题帖在宽屏仍使用图标栏", async ({ page }) => {
    await page.goto("/threads/create");
    await expect(page.getByRole("heading", { name: "创建主题帖" })).toBeVisible();
    await expectCompactWorkspaceNav(page);
    await expect(page).toHaveScreenshot("workspace-create-1440.png", {
      animations: "disabled",
    });
  });

  test("私聊在宽屏仍使用图标栏", async ({ page }) => {
    await page.goto("/messages");
    await expect(page.getByRole("heading", { name: "消息", level: 1 })).toBeVisible();
    const tabs = page.getByRole("navigation", { name: "消息中心分类" });
    await expect(tabs.getByRole("link", { name: "私聊" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("region", { name: "私聊" })).toBeVisible();
    await expect(page.getByText("在对方主页点击「私聊」即可开始对话")).toBeVisible();
    await expect(page.getByText("选择一条私聊")).toHaveCount(0);
    await expectCompactWorkspaceNav(page);
    await expect(page).toHaveScreenshot("workspace-messages-1440.png", {
      animations: "disabled",
    });
  });
});

test("私聊空首页与首聊页可前进后退，窄窗不遮挡发消息入口", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await mockWorkspaceSession(page);
  await page.route("**/api/v1/users/peer", (route) => route.fulfill({ json: {
    code: 0, message: "ok", data: {
      id: "peer", username: "林岚", avatar: null, isDeactivated: false,
      profileCover: null, bio: "", role: "USER", level: 1, receivedTipTotal: "0", receivedTipCount: 0,
      showRecentReplies: true, showPlayerBadges: true, showBookmarks: false, accountStatus: "ACTIVE",
      createdAt: "2026-08-06T20:00:00Z", _count: { followers: 0, following: 0, threads: 0, posts: 0 },
      isFollowing: false, isFollowedBy: false, isBlocked: false, isBlockedBy: false,
    },
  } }));
  await page.route("**/api/v1/direct-conversations/by-user/peer", (route) => route.fulfill({ json: {
    code: 0, message: "ok", data: { conversation: null, contactState: "NONE", canInitiate: true },
  } }));

  const composer = page.getByRole("textbox", { name: "消息内容" });
  const guide = page.getByText("在对方主页点击「私聊」即可开始对话");
  await page.goto("/messages/new/peer");
  await expect(composer).toBeEditable();
  await expect(guide).toHaveCount(0);
  await page.getByRole("link", { name: "返回", exact: true }).press("Enter");
  await expect(page).toHaveURL(/\/messages$/);
  await expect(guide).toBeInViewport();
  await expect(page.getByText("选择一条私聊")).toHaveCount(0);
  await expect(composer).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.goBack();
  await expect(composer).toBeEditable();
  await expect(composer).toBeInViewport();
  await expect(guide).toHaveCount(0);
  await page.goForward();
  await expect(guide).toBeInViewport();
});

test("消息导航 主动退出只回首页，等待时不允许开始新的编辑", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockWorkspaceSession(page);
  const visited: string[] = [];
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) visited.push(new URL(frame.url()).pathname);
  });
  let requests = 0;
  let finish!: () => void;
  const gate = new Promise<void>((resolve) => { finish = resolve; });
  await page.route("**/api/v1/auth/logout", async (route) => {
    requests++;
    await gate;
    await route.fulfill({ json: { code: 0, message: "ok", data: null } });
  });
  await page.route(/\/api\/v1\/(threads|thread-categories)(\?.*)?$/, (route) =>
    route.fulfill({ json: { code: 0, message: "ok", data: [], meta: { cursor: null, hasMore: false } } }));
  await page.goto("/messages");
  const nav = page.getByRole("complementary", { name: "全局导航" });
  await nav.getByRole("button", { name: "退出" }).click();
  try {
    const pending = page.getByRole("dialog", { name: "正在退出" });
    await expect(pending).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Tab");
    await expect(pending).toBeVisible();
    await expect(nav.getByRole("button", { name: "打开发布菜单" })).toHaveCount(0);
    await expect.poll(() => requests).toBe(1);
  } finally {
    finish();
  }
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "发现主题帖" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "登录", exact: true })).toBeVisible();
  expect(visited).not.toContain("/login");
  expect(requests).toBe(1);
});

for (const width of [390, 1280]) {
  test(`消息导航 ${width}：保留通知分类，私聊从末条开始且阅读历史时不抢位置`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mockWorkspaceSession(page);
    const otherUser = { id: "peer", username: "林岚", avatar: null, isDeactivated: false };
    const createdAt = "2026-08-06T20:00:00Z";
    const conversation = {
      id: "harbor", status: "ACCEPTED", requestDirection: "NONE", otherUser,
      lastMessage: null, unreadCount: 0, archivedAt: null, lastMessageAt: createdAt, createdAt,
      canSend: true, canAccept: false, canDecline: false, isBlocked: false,
    };
    const messages = Array.from({ length: 30 }, (_, index) => ({
      id: `m-${index}`, senderId: otherUser.id, recipientId: layoutUser.id, conversationId: conversation.id,
      content: `第 ${index + 1} 条消息，傍晚在码头见。`, media: null, sticker: null, recalledAt: null,
      createdAt: new Date(Date.parse(createdAt) + index * 60_000).toISOString(),
    }));
    // 已读到 A。先收到本人 C 的发送回执，再返回夹在 A、C 之间的来信 B。
    const tail = messages.at(-1)!;
    const incoming = {
      ...tail, id: "incoming", content: "记得带上地图。", createdAt: "2026-08-06T20:30:00Z",
    };
    const sent = {
      ...tail, id: "sent", senderId: layoutUser.id, recipientId: otherUser.id,
      content: "我到码头了。", createdAt: "2026-08-06T20:31:00Z",
    };
    const afterIds: string[] = [];
    const readThrough: string[] = [];
    let releaseUpdates!: () => void;
    const pendingUpdates = new Promise<void>((resolve) => { releaseUpdates = resolve; });
    await page.route(/\/api\/v1\/(notifications|direct-conversations)(\/harbor(\/(messages|read))?)?(\?.*)?$/, async (route) => {
      const url = new URL(route.request().url());
      const reply = (data: unknown) => route.fulfill({ json: {
        code: 0, message: "ok", data, meta: { cursor: null, hasMore: false },
      } });
      if (url.pathname.endsWith("/notifications")) return reply([{
        id: "mention", type: "mention", isRead: true, content: "林岚 提到了你", createdAt,
        fromUserId: otherUser.id, fromUser: otherUser, postId: "reply", threadId: "town",
        thread: { id: "town", title: "雾港" }, post: { id: "reply", floorNumber: null, parentPostId: "floor" },
        target: { kind: "post", state: "ACTIVE", threadId: "town", postId: "reply" },
        payload: { schemaVersion: 1, actorName: otherUser.username, action: "mention", preview: "别忘了带地图。" },
      }]);
      if (url.pathname.endsWith("/read")) {
        readThrough.push(route.request().postDataJSON().throughMessageId);
        return reply(null);
      }
      if (url.pathname.endsWith("/messages")) {
        if (route.request().method() === "POST") return reply(sent);
        const after = url.searchParams.get("after");
        if (!after) return reply(messages);
        afterIds.push(after);
        if (after !== tail.id) return reply([]);
        await pendingUpdates;
        return reply([incoming, sent]);
      }
      if (url.pathname.endsWith("/harbor")) return reply(conversation);
      return reply(url.searchParams.get("view") === "ARCHIVED" ? [] : [conversation]);
    });
    await page.goto("/notifications");
    const tabs = page.getByRole("navigation", { name: "消息中心分类" });
    const interaction = page.getByRole("button", { name: "互动", exact: true });
    await interaction.click();
    await expect(interaction).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL((url) => !!url.searchParams.get("type")?.includes("mention"));
    const filteredURL = page.url();
    const notice = page.getByRole("list", { name: "通知列表" }).getByRole("link", { name: /别忘了带地图/ });
    await expect(notice).toHaveAttribute("href", "/threads/town/posts/floor/replies?post=reply");

    await tabs.getByRole("link", { name: "私聊" }).press("Enter");
    await expect(tabs.getByRole("link", { name: "私聊" })).toHaveAttribute("aria-current", "page");
    const chat = page.getByRole("complementary", { name: "私聊列表" }).getByRole("link", { name: /林岚/ });
    const placeholder = page.getByText("选择一条私聊", { exact: true });
    await expect(chat).toBeInViewport();
    if (width === 390) {
      await expect(placeholder).toBeHidden();
      await expect(page.getByRole("navigation", { name: "移动主导航" })).toBeVisible();
    } else {
      await expect(placeholder).toBeVisible();
    }
    await chat.press("Enter");
    await expect(page).toHaveURL(/\/messages\/harbor$/);
    const current = page.locator('aside[aria-label="私聊列表"] a[href="/messages/harbor"]');
    await expect(current).toHaveAttribute("aria-current", "page");
    if (width === 390) {
      await expect(current).toBeHidden();
      await expect(page.getByRole("link", { name: "返回", exact: true })).toBeVisible();
      await expect(page.getByRole("navigation", { name: "移动主导航" })).toBeHidden();
    } else {
      await expect(chat).toBeVisible();
    }
    const log = page.getByRole("log", { name: "消息记录" });
    const newest = log.getByText(tail.content, { exact: true });
    const distance = () => log.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight);
    await expect(newest).toBeInViewport();
    await expect.poll(distance).toBeLessThanOrEqual(1);
    await log.evaluate((node) => { node.scrollTop = 0; });
    const jump = page.getByRole("button", { name: "回到最新消息" });
    await expect(jump).toBeVisible();
    const input = page.getByRole("textbox", { name: "消息内容" });
    await input.fill("临时草稿\n换一行");
    await expect(log.getByText(messages[0].content, { exact: true })).toBeInViewport();
    await expect(jump).toBeVisible();
    await input.fill("");
    await jump.click();
    await expect.poll(distance).toBeLessThanOrEqual(1);
    await expect(newest).toBeInViewport();
    await expect(jump).toHaveCount(0);

    await expect.poll(() => afterIds).toContain(tail.id);
    const ownMessage = log.getByText(sent.content, { exact: true });
    await input.fill(sent.content);
    await input.press("Enter");
    await expect(ownMessage).toBeInViewport();
    await expect(log.getByText("发送中…")).toHaveCount(0);
    await expect(input).toBeEditable();
    await expect.poll(distance).toBeLessThanOrEqual(1);
    await log.evaluate((node) => { node.scrollTop = 0; });
    await expect(jump).toBeVisible();
    releaseUpdates();
    await expect.poll(() => afterIds).toContain(sent.id);
    await expect(log.getByText(messages[0].content, { exact: true })).toBeInViewport();
    await expect(jump).toBeVisible();
    expect(readThrough).toEqual([]);
    await jump.click();
    await expect(log.getByText(incoming.content, { exact: true })).toBeInViewport();
    await expect(ownMessage).toBeInViewport();
    await expect.poll(() => readThrough).toEqual([incoming.id]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.goBack();
    await expect(page).toHaveURL(/\/messages$/);
    await page.goBack();
    await expect(page).toHaveURL(filteredURL);
    await expect(interaction).toHaveAttribute("aria-pressed", "true");
    await expect(notice).toBeVisible();
  });
}

for (const zoom of [1, 2]) {
  test(`系统字体：私聊正文中文混排 ${zoom * 100}% 等效缩放`, async ({ page }) => {
    await page.setViewportSize({ width: 2560, height: 1800 });
    await mockWorkspaceSession(page);
    const content = "今晚记录城市与旅途中的温暖故事 ".repeat(8) + "Web 2026 🎲🌙";
    const conversation = {
      id: "font-conversation", status: "ACCEPTED", requestDirection: "NONE",
      otherUser: { id: "font-peer", username: "混排用户 Web 123 🌙", avatar: null, isDeactivated: false },
      lastMessage: null, unreadCount: 0, archivedAt: null,
      lastMessageAt: "2026-08-06T20:00:00Z", createdAt: "2026-08-06T19:00:00Z",
      canSend: true, canAccept: false, canDecline: false, isBlocked: false,
    };
    await page.route("**/api/v1/direct-conversations/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      const data = path.endsWith("/messages") ? [{
        id: "font-message", conversationId: conversation.id, senderId: "font-peer",
        content, media: null, sticker: null, recalledAt: null, createdAt: "2026-08-06T20:00:00Z",
      }] : path.endsWith("/unread") ? { total: 0 } : path.endsWith("/font-conversation") ? conversation : [];
      return route.fulfill({ json: { code: 0, message: "ok", data, meta: { cursor: null, hasMore: false } } });
    });
    await page.goto("/messages/font-conversation");
    await page.locator("html").evaluate((element, scale) => { element.style.zoom = String(scale); }, zoom);
    const bubble = page.locator("p").filter({ hasText: content });
    await expect(bubble).toBeVisible();
    await expect(bubble).toHaveCSS("font-family", "system-ui, sans-serif");
    await expect(bubble).toHaveCSS("font-size", "16px");
    await expect(bubble).toHaveCSS("line-height", "28px");
    const geometry = await bubble.evaluate((element) => ({ width: element.clientWidth, scroll: element.scrollWidth, height: element.clientHeight }));
    expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1);
    expect(geometry.height).toBeGreaterThan(28);
  });
}
