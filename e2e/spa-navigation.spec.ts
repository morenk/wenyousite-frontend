import { expect, type Page, type Route } from "@playwright/test";
import { test } from "./fixtures/isolation";

const fixedNow = new Date("2026-08-08T12:00:00Z");

async function readLongThreadMiddle(page: Page) {
  await page.mouse.move(540, 400);
  await page.mouse.wheel(0, 1200);
  // 浏览器会分帧滚动，单次位移也可能受窗口高度限制。等实际阅读位置稳定后再操作。
  let previous = 0;
  await expect.poll(async () => {
    const top = await page.evaluate(() => window.scrollY);
    const settled = top === previous;
    previous = top;
    return settled ? top : 0;
  }).toBeGreaterThan(500);
  return previous;
}

function makeThread(index: number) {
  const id = `spa-thread-${index}`;
  const category = index % 2 === 0 ? "RPG" : "NATION";
  return {
    id,
    title: `漫游记录 ${String(index).padStart(2, "0")}`,
    category,
    categoryInfo: {
      slug: category,
      name: category === "NATION" ? "国策" : "角色扮演",
      isActive: true,
    },
    status: "RECRUITING",
    visibility: "PUBLIC",
    published: true,
    pinned: false,
    createdAt: "2026-08-07T08:00:00Z",
    updatedAt: "2026-08-08T11:30:00Z",
    deletedAt: null,
    tipTotal: String(index),
    owner: {
      id: `spa-user-${index}`,
      username: `旅人 ${index}`,
      avatar: null,
      level: (index % 9) + 1,
    },
    defaultSubthread: {
      id: `spa-subthread-${index}`,
      title: "主帖",
      lastPostAt: null,
    },
    topicTags: [],
    _count: { members: 4, players: 3, posts: index },
    preview: `这是第 ${index} 条用于验证列表返回位置的公开主题帖摘要。`,
    coverImages: [],
  };
}

function makeThreadDetail(index: number, postCount = 0) {
  const listItem = makeThread(index);
  return {
    id: listItem.id,
    title: listItem.title,
    ownerId: listItem.owner.id,
    category: listItem.category,
    categoryInfo: listItem.categoryInfo,
    status: listItem.status,
    visibility: listItem.visibility,
    published: true,
    publishedAt: listItem.createdAt,
    pinned: false,
    pinnedAt: null,
    viewCount: 18,
    version: 1,
    likeCount: 2,
    tipTotal: listItem.tipTotal,
    defaultSubthreadId: listItem.defaultSubthread.id,
    createdAt: listItem.createdAt,
    updatedAt: listItem.updatedAt,
    deletedAt: null,
    owner: listItem.owner,
    subthreads: [
      {
        id: listItem.defaultSubthread.id,
        threadId: listItem.id,
        title: "主帖",
        sortOrder: 0,
        postingPolicy: "PARTICIPANTS",
        version: 1,
        lastPostAt: null,
        deletedAt: null,
        createdAt: listItem.createdAt,
        bodyPost: null,
        _count: { posts: postCount },
      },
    ],
    topicTags: [],
    _count: { members: 4, players: 3, posts: index },
  };
}

function makeFloor(index: number) {
  const thread = makeThread(index);
  return {
    id: `spa-floor-${index}`,
    threadId: thread.id,
    subthreadId: thread.defaultSubthread.id,
    authorId: thread.owner.id,
    kind: "FLOOR",
    floorNumber: 1,
    parentPostId: null,
    replyToPostId: null,
    clientRequestId: null,
    content: "这是主题内最新发布的主楼层。",
    diceRolls: [],
    version: 1,
    createdAt: "2026-08-08T11:55:00Z",
    updatedAt: "2026-08-08T11:55:00Z",
    deletedAt: null,
    author: thread.owner,
    _count: { replies: 0 },
    replies: [],
  };
}

function makeNextFloor(index: number) {
  const floor = makeFloor(index);
  const author = makeThread(index + 1).owner;
  return {
    ...floor,
    id: `${floor.id}-next`,
    author,
    authorId: author.id,
    content: "另一位旅人留下的发言。",
    floorNumber: 2,
  };
}

function makePostDetail(index: number) {
  const floor = makeFloor(index);
  const thread = makeThread(index);
  return {
    ...floor,
    thread: { id: thread.id, title: thread.title },
    subthread: {
      id: thread.defaultSubthread.id,
      title: thread.defaultSubthread.title,
    },
    parentPost: null,
  };
}

function makeReply(index: number) {
  const floor = makeFloor(index);
  const author = {
    id: `spa-reply-user-${index}`,
    username: `回声 ${index}`,
    avatar: null,
    level: 2,
  };
  return {
    id: `spa-reply-${index}`,
    threadId: floor.threadId,
    subthreadId: floor.subthreadId,
    authorId: author.id,
    kind: "FLOOR",
    floorNumber: null,
    replyNumber: index,
    parentPostId: floor.id,
    replyToPostId: floor.id,
    clientRequestId: null,
    content: "这是主题内最新发布的楼中楼回复。",
    diceRolls: [],
    version: 1,
    createdAt: "2026-08-08T11:59:00Z",
    updatedAt: "2026-08-08T11:59:00Z",
    deletedAt: null,
    author,
    replyToPost: {
      id: floor.id,
      authorId: floor.authorId,
      author: floor.author,
    },
  };
}

function makeReplyPostDetail(index: number) {
  const reply = makeReply(index);
  const floor = makeFloor(index);
  const thread = makeThread(index);
  return {
    ...reply,
    thread: { id: thread.id, title: thread.title },
    subthread: {
      id: thread.defaultSubthread.id,
      title: thread.defaultSubthread.title,
    },
    parentPost: floor,
    _count: { replies: 0 },
  };
}

function makeMultiSubthreadDetail(index: number) {
  const detail = makeThreadDetail(index);
  const makeSubthread = (id: string, title: string, sortOrder: number) => ({
    ...detail.subthreads[0],
    id,
    title,
    sortOrder,
    bodyPost: {
      id: `body-${id}`,
      content: `${title}正文`,
      version: 1,
      diceRolls: [],
    },
  });
  return {
    ...detail,
    subthreads: [
      makeSubthread(detail.defaultSubthreadId, "主帖", 0),
      makeSubthread(`${detail.defaultSubthreadId}-setting`, "设定区", 1),
      makeSubthread(`${detail.defaultSubthreadId}-plot`, "剧情区", 2),
      makeSubthread(`${detail.defaultSubthreadId}-chat`, "闲聊区", 3),
    ],
  };
}

async function fulfill(route: Route, data: unknown, meta?: Record<string, unknown>) {
  await route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({ code: 0, message: "ok", data, ...(meta ? { meta } : {}) }),
  });
}

async function mockPublicBrowsing(
  page: Page,
  detailDelayMs = 0,
  detailFactory: (index: number, postCount: number) => unknown = makeThreadDetail,
  options: {
    withLatestPost?: boolean;
    withDiscussion?: boolean;
    latestPostKind?: "floor" | "reply";
  } = {},
) {
  const threads = Array.from({ length: 40 }, (_, index) => makeThread(index + 1));
  await page.clock.setFixedTime(fixedNow);
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const { pathname } = url;

    if (pathname.endsWith("/auth/refresh")) {
      return route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ code: 1001, message: "unauthorized" }),
      });
    }
    if (pathname.endsWith("/thread-categories")) {
      return fulfill(route, [
        {
          id: "spa-category-rpg",
          slug: "RPG",
          name: "角色扮演",
          description: null,
          icon: null,
          sortOrder: 0,
          isActive: true,
          mergedIntoId: null,
          createdAt: "2026-08-01T00:00:00Z",
          updatedAt: "2026-08-01T00:00:00Z",
        },
        {
          id: "spa-category-nation",
          slug: "NATION",
          name: "国策",
          description: null,
          icon: null,
          sortOrder: 1,
          isActive: true,
          mergedIntoId: null,
          createdAt: "2026-08-01T00:00:00Z",
          updatedAt: "2026-08-01T00:00:00Z",
        },
      ]);
    }
    if (pathname.endsWith("/threads")) {
      const secondPage = url.searchParams.get("cursor") === "spa-page-2";
      return fulfill(
        route,
        secondPage ? threads.slice(20) : threads.slice(0, 20),
        secondPage
          ? { cursor: null, hasMore: false }
          : { cursor: "spa-page-2", hasMore: true },
      );
    }

    const latestPostMatch = pathname.match(
      /\/threads\/spa-thread-(\d+)\/posts\/latest$/,
    );
    if (latestPostMatch && options.withLatestPost) {
      const index = Number(latestPostMatch[1]);
      const floor = makeFloor(index);
      const target = options.latestPostKind === "reply"
        ? makeReply(index)
        : floor;
      return fulfill(route, {
        id: target.id,
        threadId: target.threadId,
        subthreadId: target.subthreadId,
        parentPostId: target.parentPostId,
        createdAt: target.createdAt,
      });
    }

    const detailMatch = pathname.match(/\/threads\/spa-thread-(\d+)$/);
    if (detailMatch) {
      if (detailDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, detailDelayMs));
      }
      const index = Number(detailMatch[1]);
      const postCount = options.withDiscussion ? 2 : options.withLatestPost ? 1 : 0;
      return fulfill(route, detailFactory(index, postCount));
    }

    const postDetailMatch = pathname.match(/\/posts\/spa-floor-(\d+)$/);
    if (postDetailMatch && options.withLatestPost) {
      return fulfill(route, makePostDetail(Number(postDetailMatch[1])));
    }

    const replyDetailMatch = pathname.match(/\/posts\/spa-reply-(\d+)$/);
    if (replyDetailMatch && options.withLatestPost) {
      return fulfill(route, makeReplyPostDetail(Number(replyDetailMatch[1])));
    }

    const repliesMatch = pathname.match(/\/posts\/spa-floor-(\d+)\/replies(?:\/window)?$/);
    if (repliesMatch && options.withLatestPost) {
      const items = options.latestPostKind === "reply" ? [makeReply(Number(repliesMatch[1]))] : [];
      return fulfill(route, pathname.endsWith("/window") ? { items, pinnedItems: [], total: items.length, maxNumber: items[0]?.replyNumber ?? null, target: items[0] ? { id: items[0].id, number: items[0].replyNumber } : null, beforeCursor: null, afterCursor: null, hasBefore: false, hasAfter: false } : items, { cursor: null, hasMore: false });
    }

    const floorAuthorMatch = pathname.match(/\/subthreads\/spa-subthread-(\d+)[^/]*\/posts\/authors$/);
    if (floorAuthorMatch) {
      const index = Number(floorAuthorMatch[1]);
      return fulfill(route, [
        {
          id: `spa-user-${index}`,
          username: `旅人 ${index}`,
          avatar: null,
          level: (index % 9) + 1,
          role: "OWNER",
          playerMarked: false,
        },
        ...(options.withDiscussion ? [{
          ...makeThread(index + 1).owner,
          role: "PARTICIPANT",
          playerMarked: true,
        }] : []),
      ]);
    }

    const floorsMatch = pathname.match(
      /\/subthreads\/(spa-subthread-(\d+)[^/]*)\/posts(?:\/window)?$/,
    );
    if (floorsMatch) {
      const index = Number(floorsMatch[2]);
      const floor = makeFloor(index);
      const floors = options.withDiscussion
        ? [floor, makeNextFloor(index)]
        : options.withLatestPost ? [floor] : [];
      const authorId = url.searchParams.get("authorId");
      const items = floors.filter((item) => !authorId || item.authorId === authorId)
        .map((item) => ({ ...item, subthreadId: floorsMatch[1] }));
      if (url.searchParams.get("order") === "NEWEST") items.reverse();
      const id = url.searchParams.get("postId");
      const number = Number(url.searchParams.get("number"));
      const target = id || number
        ? items.find((item) => item.id === id || item.floorNumber === number)
        : items[0];
      return fulfill(route, pathname.endsWith("/window") ? {
        items, pinnedItems: [], total: items.length, maxNumber: floors.at(-1)?.floorNumber ?? null,
        target: target ? { id: target.id, number: target.floorNumber } : null,
        beforeCursor: null, afterCursor: null, hasBefore: false, hasAfter: false,
      } : items, { cursor: null, hasMore: false });
    }

    return fulfill(route, null);
  });
}

test.describe("公开浏览的单页式导航体验", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
  });

  test("楼层结果定位到跨格式的正文命中，后退恢复搜索词、分类和原位置", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 760 });
    const content = "山谷里的故事。".repeat(100) + "**初**遇的故事";
    await mockPublicBrowsing(page, 0, (index) => {
      const detail = makeMultiSubthreadDetail(index);
      detail.subthreads[2].bodyPost.content = content;
      return detail;
    });
    const hits = Array.from({ length: 20 }, (_, i) => ({
      ...makePostDetail(i + 1),
      id: `body-spa-subthread-${i + 1}-plot`,
      kind: "BODY",
      floorNumber: null,
      subthread: { id: `spa-subthread-${i + 1}-plot`, title: "剧情区" },
      content,
    }));
    await page.route("**/api/v1/search/posts*", (route) =>
      fulfill(route, hits, { cursor: null, hasMore: false }));
    await page.goto("/search?q=初遇");
    await expect(page.getByRole("tab", { name: "主题" })).toHaveAttribute("aria-selected", "true");
    await page.getByRole("tab", { name: /楼层/ }).click();
    const result = page.locator('a[href="/threads/spa-thread-12?subthread=spa-subthread-12-plot"]');
    await expect(result.locator("mark")).toHaveText("初遇");
    await result.evaluate((element) => element.scrollIntoView({ block: "center" }));
    const before = await page.evaluate(() => scrollY);
    expect(before).toBeGreaterThan(300);
    await result.click();
    const body = page.locator('[data-slot="subthread-body"]');
    await expect(body.locator("strong")).toBeInViewport();
    if (await page.evaluate(() => "highlights" in CSS)) {
      await expect.poll(() => page.evaluate(() =>
        Array.from(CSS.highlights.get("search-match") ?? [], (range) => range.toString()),
      )).toEqual(["初遇"]);
      await expect.poll(() => page.evaluate(() => CSS.highlights.has("search-match"))).toBe(false);
    }
    await page.goBack();
    await expect(page.getByRole("tab", { name: /楼层/ })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("textbox", { name: "搜索正文及楼层" })).toHaveValue("初遇");
    await expect(result).toBeInViewport();
    await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(before, 0);
  });

  test("加载多页后进入帖子，后退恢复筛选、内容和滚动位置", async ({ page }) => {
    await mockPublicBrowsing(page);
    await page.goto("/?sort=active");

    await expect(page.getByRole("heading", { name: "发现主题帖" })).toBeVisible();
    await page.getByRole("link", { name: "查看主题帖：漫游记录 20" }).scrollIntoViewIfNeeded();
    await expect(page.getByRole("link", { name: "查看主题帖：漫游记录 25" })).toBeVisible();

    const returnTarget = page.getByRole("link", { name: "查看主题帖：漫游记录 25" });
    await returnTarget.evaluate((element) => element.scrollIntoView({ block: "center" }));
    const scrollBefore = await page.evaluate(() => window.scrollY);

    await returnTarget.click();
    await expect(page).toHaveURL(/\/threads\/spa-thread-25$/);
    await expect(page.getByRole("heading", { name: "漫游记录 25" })).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(/\/?sort=active$/);
    await expect(returnTarget).toBeVisible();
    await expect
      .poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - scrollBefore))
      .toBeLessThanOrEqual(16);
  });

  test("详情响应较慢时保留应用壳，并显示骨架和延迟进度线", async ({ page }) => {
    await mockPublicBrowsing(page, 3000);
    await page.goto("/");
    await expect(page.getByRole("link", { name: "查看主题帖：漫游记录 01" })).toBeVisible();

    await page
      .getByRole("link", { name: "查看主题帖：漫游记录 01" })
      .click({ noWaitAfter: true });
    await expect(page).toHaveURL(/\/threads\/spa-thread-1$/);
    await expect(page.getByRole("complementary", { name: "全局导航" })).toBeVisible();
    await expect(page.getByRole("status", { name: "页面加载中" })).toBeVisible();

    await expect.poll(() => page
      .locator('[data-slot="navigation-progress"]')
      .first()
      .evaluate((element) => Number.parseFloat(getComputedStyle(element).opacity)),
    { timeout: 2000 }).toBeGreaterThan(0);

    await expect(page.getByRole("heading", { name: "漫游记录 01" })).toBeVisible();
    await expect(page.getByRole("status", { name: "页面加载中" })).toHaveCount(0);
  });

  test("子贴使用浅层 URL 切换，并复用预取的楼层缓存", async ({ page }) => {
    const rscRequests: string[] = [];
    const floorRequests: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (
        url.pathname === "/threads/spa-thread-1" &&
        url.searchParams.has("_rsc")
      ) {
        rscRequests.push(request.url());
      }
      if (url.pathname.startsWith("/api/v1/subthreads/") && url.pathname.endsWith("/posts/window")) {
        floorRequests.push(url.pathname);
      }
    });

    await mockPublicBrowsing(page, 0, makeMultiSubthreadDetail);
    await page.goto(
      "/threads/spa-thread-1?subthread=spa-subthread-1&order=NEWEST",
    );
    await expect(page.getByRole("heading", { name: "漫游记录 01" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "主帖", exact: true })).toBeVisible();
    await expect(page).toHaveURL(
      /\/threads\/spa-thread-1\?order=NEWEST$/,
    );
    await expect.poll(() => floorRequests.length).toBeGreaterThanOrEqual(3);

    rscRequests.length = 0;
    const plotFloorPath = "/api/v1/subthreads/spa-subthread-1-plot/posts/window";
    const switchTo = async (label: string) => {
      await page.getByRole("combobox", { name: /切换子贴/ }).first().click();
      await page.getByRole("option", { name: new RegExp(`^${label}`) }).click();
    };

    await switchTo("剧情区");
    await expect(page).toHaveURL((url) =>
      url.pathname === "/threads/spa-thread-1" &&
      url.searchParams.get("subthread") === "spa-subthread-1-plot" &&
      url.searchParams.get("order") === "NEWEST",
    );
    await expect(page.getByRole("heading", { name: "剧情区", exact: true })).toBeVisible();
    await expect.poll(() => floorRequests.filter((path) => path === plotFloorPath).length).toBe(1);
    expect(rscRequests).toHaveLength(0);

    await switchTo("主帖");
    await expect(page).toHaveURL(
      /\/threads\/spa-thread-1\?order=NEWEST$/,
    );
    await expect(page.getByRole("heading", { name: "主帖", exact: true })).toBeVisible();

    await switchTo("剧情区");
    await expect(page.getByRole("heading", { name: "剧情区", exact: true })).toBeVisible();
    await page.waitForTimeout(50);
    expect(floorRequests.filter((path) => path === plotFloorPath)).toHaveLength(1);
    expect(rscRequests).toHaveLength(0);
  });

  test("在长帖中段搜索后取消，保持原阅读位置并返回键盘焦点", async ({ page }) => {
    await mockPublicBrowsing(page, 0, (index) => {
      const thread = makeThreadDetail(index, 2);
      return {
        ...thread,
        subthreads: thread.subthreads.map((subthread) => ({
          ...subthread,
          bodyPost: {
            ...makeFloor(index),
            id: "spa-body-long",
            kind: "BODY",
            floorNumber: null,
            content: "沿着石板路再往前走一段。\n\n".repeat(64),
          },
        })),
      };
    }, { withDiscussion: true });
    await page.goto("/threads/spa-thread-1");
    await expect(page.getByText("沿着石板路再往前走一段。").first()).toBeVisible();
    const start = await readLongThreadMiddle(page);
    const trigger = page.getByRole("navigation", { name: "帖内阅读导航" })
      .getByRole("button", { name: "搜索本帖", exact: true });
    await expect(trigger).toBeVisible();
    await trigger.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "搜索本帖内容" });
    const input = dialog.getByRole("searchbox");
    await expect(input).toBeFocused();
    await input.fill("路");
    await input.press("Enter");
    await expect(dialog.getByRole("alert")).toContainText("至少 2 个字符");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(start, 0);
  });

  test("长文中段切换目录、搜索及重复选择正文都落在开头，不额外请求页面", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mockPublicBrowsing(page, 0, (index) => {
      const thread = makeMultiSubthreadDetail(index);
      return {
        ...thread,
        subthreads: thread.subthreads.map((subthread) => ({
          ...subthread,
          bodyPost: { ...subthread.bodyPost, content: `${subthread.title}的第一段\n\n` + "继续阅读。\n\n".repeat(64) },
        })),
      };
    });
    const result = {
      ...makePostDetail(1),
      id: "body-spa-subthread-1-plot",
      kind: "BODY",
      floorNumber: null,
      subthread: { id: "spa-subthread-1-plot", title: "剧情区" },
      content: "初遇的故事",
    };
    await page.route("**/api/v1/threads/spa-thread-1/search/posts*", (route) =>
      fulfill(route, [result], { cursor: null, hasMore: false }));
    await page.goto("/threads/spa-thread-1?order=NEWEST");
    await expect(page.getByText("主帖的第一段")).toBeVisible();
    const routeRequests: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname === "/threads/spa-thread-1" &&
          (request.isNavigationRequest() || url.searchParams.has("_rsc"))) routeRequests.push(url.href);
    });
    const nav = page.getByRole("navigation", { name: "帖内阅读导航" });
    const readMiddle = async () => {
      await readLongThreadMiddle(page);
      await expect(nav).toBeVisible();
    };
    const expectBody = async (title: string) => {
      await expect(page.getByText(`${title}的第一段`)).toBeInViewport();
      await expect(page.getByRole("region", { name: title, exact: true })).toBeFocused();
    };
    await readMiddle();
    await nav.getByRole("combobox", { name: /切换子贴/ }).click();
    await page.getByRole("option", { name: /^设定区/ }).click();
    await expectBody("设定区");
    for (let attempt = 0; attempt < 2; attempt++) {
      await readMiddle();
      await nav.getByRole("button", { name: "搜索本帖", exact: true }).click();
      const search = page.getByRole("dialog").getByRole("searchbox");
      await search.fill("初遇");
      await search.press("Enter");
      await page.getByRole("link", { name: /初遇\s*的故事/ }).click();
      await expectBody("剧情区");
      await expect(page).toHaveURL((url) =>
        url.searchParams.get("subthread") === result.subthread.id && url.searchParams.get("order") === "NEWEST");
    }
    await page.goBack();
    await expect(page.getByText("设定区的第一段")).toBeVisible();
    expect(routeRequests).toEqual([]);
  });

  test("搜索新子贴先核对目录，目标不可用时留在原页，重试命中只跳一次", async ({ page }) => {
    let published = false;
    let detailReads = 0;
    await mockPublicBrowsing(page, 0, (index) => {
      detailReads++;
      const thread = makeMultiSubthreadDetail(index);
      return published ? thread : { ...thread, subthreads: thread.subthreads.slice(0, 1) };
    });
    const result = {
      ...makePostDetail(1),
      id: "body-spa-subthread-1-plot",
      kind: "BODY",
      floorNumber: null,
      subthread: { id: "spa-subthread-1-plot", title: "剧情区" },
      content: "新章节的故事",
    };
    await page.route("**/api/v1/threads/spa-thread-1/search/posts*", (route) =>
      fulfill(route, [result], { cursor: null, hasMore: false }));
    await page.goto("/threads/spa-thread-1?order=NEWEST");
    await expect(page.getByText("主帖正文", { exact: true })).toBeVisible();
    const initial = page.url();
    const firstReads = detailReads;
    await page.getByRole("button", { name: "搜索本帖楼层", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "搜索本帖内容" });
    const search = dialog.getByRole("searchbox");
    await search.fill("新章节");
    await search.press("Enter");
    const link = dialog.getByRole("link", { name: /新章节\s*的故事/ });
    await link.click();
    await expect(page.getByText("该子贴已不可用", { exact: true })).toBeVisible();
    await expect(page).toHaveURL(initial);
    await expect(search).toHaveValue("新章节");
    expect(detailReads).toBe(firstReads + 1);
    published = true;
    await link.click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("region", { name: "剧情区", exact: true })).toBeFocused();
    await expect(page).toHaveURL((url) => url.searchParams.get("subthread") === result.subthread.id &&
      url.searchParams.get("order") === "NEWEST");
    expect(detailReads).toBe(firstReads + 2);
    await page.goBack();
    await expect(page).toHaveURL(initial);
    await expect(page.getByText("主帖正文", { exact: true })).toBeVisible();
  });

  test("仅一层时免去筛选、排序与跳号，也不请求候选发言者", async ({ page }) => {
    const authorRequests: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.endsWith("/posts/authors")) authorRequests.push(request.url());
    });
    await mockPublicBrowsing(page, 0, makeThreadDetail, { withLatestPost: true });
    await page.goto("/threads/spa-thread-1");
    await expect(page.getByText("这是主题内最新发布的主楼层。")).toBeVisible();
    await expect(page.locator('[data-slot="discussion-toolbar"]')).toHaveCount(0);
    await expect(page.getByRole("button", { name: "跳转到楼层" })).toHaveCount(0);
    expect(authorRequests).toHaveLength(0);
  });

  test("主楼层直接切换时间顺序，并从当前子贴候选只看某人", async ({ page }) => {
    const authorRequests: string[] = [];
    const filteredRequests: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.searchParams.get("authorId")) filteredRequests.push(url.href);
      if (url.pathname.endsWith("/posts/authors")) authorRequests.push(url.href);
    });
    await mockPublicBrowsing(page, 0, makeThreadDetail, { withDiscussion: true });
    await page.goto("/threads/spa-thread-1");

    const sortToggle = page.getByRole("button", { name: "楼层排序" });
    await expect(sortToggle).toContainText("最早在前");
    await sortToggle.click();
    await expect(page).toHaveURL(/\/threads\/spa-thread-1\?order=NEWEST$/);
    await expect(sortToggle).toContainText("最新在前");

    await expect(page.getByText("另一位旅人留下的发言。")).toBeVisible();
    expect(authorRequests).toHaveLength(0);
    const picker = page.getByRole("combobox", { name: "只看某人的楼层" });
    await picker.click();
    await page.getByRole("option", { name: "旅人 1 楼主" }).click();
    expect(authorRequests).toHaveLength(1);
    await expect.poll(() => filteredRequests.length).toBe(1);
    expect(new URL(filteredRequests[0]).searchParams.get("authorId")).toBe("spa-user-1");
    await expect(page.getByText("这是主题内最新发布的主楼层。")).toBeVisible();
    await expect(page.getByText("另一位旅人留下的发言。")).toHaveCount(0);
    await expect(sortToggle).toHaveCount(0);
    await page.getByRole("button", { name: "清除发言者筛选" }).click();
    await expect(page.getByText("另一位旅人留下的发言。")).toBeVisible();
    await expect(sortToggle).toHaveAttribute("aria-pressed", "true");
    await expect(picker).toBeFocused();
    await expect(page).toHaveURL(/\/threads\/spa-thread-1\?order=NEWEST$/);
  });

  test("长正文深链切换排序后工具栏仍在视口内，后退可重新定位", async ({ page }) => {
    await mockPublicBrowsing(page, 150, (index) => {
      const detail = makeMultiSubthreadDetail(index);
      detail.subthreads[0].bodyPost.content = "沿着石板路再往前走一段。\n\n".repeat(64);
      return detail;
    }, { withLatestPost: true, withDiscussion: true });
    await page.goto("/threads/spa-thread-1?post=spa-floor-1");
    const target = page.locator("#post-spa-floor-1");
    await expect(target).toBeFocused();
    const sort = page.getByRole("button", { name: "楼层排序" });
    await sort.click();
    await expect(page).toHaveURL(/\/threads\/spa-thread-1\?order=NEWEST$/);
    await expect(sort).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-discussion-number="2"]')).toBeVisible();
    await expect(sort).toBeInViewport();
    await page.goBack();
    await expect(page).toHaveURL(/\/threads\/spa-thread-1\?post=spa-floor-1$/);
    await expect(target).toBeFocused();
    await expect(target).toBeInViewport();
  });

  test("深链进入非默认子贴后按发言者过滤，清除定位但保留子贴和排序", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mockPublicBrowsing(page, 0, makeMultiSubthreadDetail, {
      withLatestPost: true,
      withDiscussion: true,
    });
    const first = makePostDetail(1);
    const subthreadId = `${first.subthreadId}-plot`;
    await page.route("**/api/v1/posts/spa-floor-1", (route) => fulfill(route, {
      ...first,
      subthreadId,
      subthread: { id: subthreadId, title: "剧情区" },
    }));
    await page.goto("/threads/spa-thread-1?post=spa-floor-1&order=NEWEST");
    await expect(page.locator("#post-spa-floor-1")).toBeFocused();
    await expect(page.getByText("剧情区正文")).toBeVisible();
    const picker = page.getByRole("combobox", { name: "只看某人的楼层" });
    await picker.click();
    await page.getByRole("option", { name: "旅人 2 玩家" }).click();
    await expect(page).toHaveURL((url) =>
      !url.searchParams.has("post") &&
      url.searchParams.get("subthread") === subthreadId &&
      url.searchParams.get("order") === "NEWEST");
    await expect(page.locator("#post-spa-floor-1-next")).toBeVisible();
    await expect(page.locator("#post-spa-floor-1")).toHaveCount(0);
    await page.getByRole("button", { name: "清除发言者筛选" }).click();
    await expect(page.locator("#post-spa-floor-1")).toBeVisible();
    await expect(page.getByText("剧情区正文")).toBeVisible();
    await expect(page.getByRole("button", { name: "楼层排序" })).toHaveAttribute("aria-pressed", "true");
  });

  test("主题头部按需定位最新发言并保留当前楼层顺序", async ({ page }) => {
    const latestRequests: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname.endsWith("/posts/latest")) {
        latestRequests.push(url.pathname);
      }
    });
    await mockPublicBrowsing(page, 0, makeThreadDetail, {
      withLatestPost: true,
    });
    await page.goto("/threads/spa-thread-1?order=NEWEST");

    const latestButton = page
      .getByRole("button", { name: "跳到最新发言" })
      .first();
    await expect(latestButton).toBeEnabled();
    await expect(
      latestButton.locator('[data-icon-semantic="navigation.explore"]'),
    ).toBeVisible();

    await latestButton.click();
    await expect(page).toHaveURL((url) =>
      url.pathname === "/threads/spa-thread-1" &&
      url.searchParams.get("post") === "spa-floor-1" &&
      url.searchParams.get("order") === "NEWEST",
    );
    await expect(page.locator("#post-spa-floor-1")).toBeVisible();
    await expect(page.locator("#post-spa-floor-1")).toHaveClass(/border-primary/);
    expect(latestRequests).toHaveLength(1);

    await expect(page.locator("#post-spa-floor-1")).not.toHaveClass(
      /border-primary/,
      { timeout: 3_000 },
    );

    await page
      .getByRole("button", { name: "跳到最新发言" })
      .first()
      .click();
    await expect.poll(() => latestRequests.length).toBe(2);
    await expect(page.locator("#post-spa-floor-1")).toBeVisible();
    await expect(page.locator("#post-spa-floor-1")).toHaveClass(/border-primary/);
  });

  test("最新发言为楼中楼时直达并高亮具体回复", async ({ page }) => {
    await mockPublicBrowsing(page, 0, makeThreadDetail, {
      withLatestPost: true,
      latestPostKind: "reply",
    });
    await page.goto("/threads/spa-thread-1");

    await page
      .getByRole("button", { name: "跳到最新发言" })
      .first()
      .click();

    await expect(page).toHaveURL((url) =>
      url.pathname === "/threads/spa-thread-1/posts/spa-floor-1/replies" &&
      url.searchParams.get("post") === "spa-reply-1",
    );
    const targetReply = page.locator("#post-spa-reply-1");
    await expect(targetReply).toBeVisible();
    await expect(targetReply).toHaveClass(/border-primary/);
    await expect(targetReply).not.toHaveClass(/border-primary/, {
      timeout: 3_000,
    });
  });
});

test("同帖跳转保留排序和焦点，重复定位不堆叠历史，返回时先复核目标", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockPublicBrowsing(page, 0, makeThreadDetail, { withLatestPost: true, withDiscussion: true });
  const first = makeFloor(1);
  const second = makeNextFloor(1);
  const result = { ...makePostDetail(1), ...second };
  await page.route("**/api/v1/posts/spa-floor-1-next", (route) => fulfill(route, result));
  await page.route("**/api/v1/threads/spa-thread-1/search/posts*", (route) =>
    fulfill(route, [result], { cursor: null, hasMore: false }));
  await page.goto("/threads/spa-thread-1?order=NEWEST");
  await expect(page.locator(`#post-${first.id}`)).toBeVisible();

  const routeRequests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/threads/spa-thread-1" &&
        (request.isNavigationRequest() || url.searchParams.has("_rsc"))) {
      routeRequests.push(url.href);
    }
  });
  const expectTarget = async (id: string) => {
    await expect(page).toHaveURL((url) =>
      url.searchParams.get("order") === "NEWEST" && url.searchParams.get("post") === id);
    await expect(page.locator(`#post-${id}`)).toBeFocused();
    await expect(page.locator(`#post-${id}`)).toBeInViewport();
  };
  const jumpToNumber = async (floor: typeof first) => {
    await page.getByRole("button", { name: "跳转到楼层", exact: true }).first().click();
    const input = page.getByRole("textbox", { name: "楼层编号" });
    await input.fill(String(floor.floorNumber));
    await input.press("Enter");
    await expect(page.locator(`#post-${floor.id}`)).toBeFocused();
  };
  const selectResult = async () => {
    await page.getByRole("button", { name: /^搜索本帖(楼层)?$/ }).first().click();
    const dialog = page.getByRole("dialog", { name: "搜索本帖内容" });
    const input = dialog.getByRole("searchbox", { name: "搜索本帖正文及楼层" });
    await input.fill("旅人");
    await input.press("Enter");
    const link = dialog.getByRole("link", { name: /另一位\s*旅人\s*留下的发言/ });
    await expect(link).toHaveAttribute("href", `/threads/spa-thread-1?post=${second.id}&order=NEWEST`);
    await link.click();
    await expect(dialog).toHaveCount(0);
    await expectTarget(second.id);
  };
  const latest = page.getByRole("button", { name: "跳到最新发言" }).first();
  await latest.click();
  await expectTarget(first.id);
  await jumpToNumber(second);
  await latest.click();
  await expectTarget(first.id);
  await selectResult();
  await jumpToNumber(first);
  await selectResult();

  await page.goBack();
  await expectTarget(first.id);
  await page.goForward();
  await expectTarget(second.id);
  expect(routeRequests).toEqual([]);

  // 同一目标在历史中已缓存。延迟本次校验，既不能先挂上旧正文，也不能跳过 404。
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/v1/posts/spa-floor-1", async (route) => {
    await gate;
    await route.fulfill({ status: 404, json: { code: 40403, message: "不可访问", data: null } });
  });
  try {
    await page.goBack();
    await expect(page.getByRole("status", { name: "正在定位目标楼层" })).toBeVisible();
    await expect(page.locator(`#post-${first.id}`)).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page.getByText("内容不存在或已被删除", { exact: true })).toBeVisible();
  await expect(page.locator(`#post-${first.id}`)).toHaveCount(0);
});
