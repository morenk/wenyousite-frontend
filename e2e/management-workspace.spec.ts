import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { test, expectFunctionalTitles } from "./fixtures/typography";

const owner = {
  id: "management-owner",
  email: "management-owner@example.test",
  username: "雾港记录员",
  avatar: null,
  role: "USER",
};

const defaultSubthread = {
  id: "management-main",
  threadId: "management-visual-thread",
  title: "雾港夜航调查录",
  sortOrder: 0,
  postingPolicy: "PARTICIPANTS",
  version: 3,
  lastPostAt: "2026-08-11T20:00:00.000Z",
  deletedAt: null,
  createdAt: "2026-08-01T08:00:00.000Z",
  bodyPost: {
    id: "management-main-body",
    content: "港口连续七夜出现没有船籍的灯号。请记录目击时间、潮位与当晚在场人员。",
    version: 4,
    diceRolls: [],
  },
  _count: { posts: 18 },
};

const subthreads = [
  defaultSubthread,
  {
    ...defaultSubthread,
    id: "management-setting",
    title: "航线与港区设定",
    sortOrder: 1,
    postingPolicy: "COLLABORATORS",
    version: 2,
    bodyPost: {
      id: "management-setting-body",
      content: "北堤封锁，旧灯塔仅在退潮后可以抵达。",
      version: 2,
      diceRolls: [],
    },
    _count: { posts: 7 },
  },
  {
    ...defaultSubthread,
    id: "management-clues",
    title: "线索归档",
    sortOrder: 2,
    postingPolicy: "PLAYERS",
    version: 1,
    bodyPost: {
      id: "management-clues-body",
      content: "按发现顺序整理证词、航海日志和失物。",
      version: 1,
      diceRolls: [],
    },
    _count: { posts: 11 },
  },
];

const thread = {
  id: "management-visual-thread",
  title: "雾港夜航调查录",
  ownerId: owner.id,
  category: "DEDUCTION",
  categoryInfo: { slug: "DEDUCTION", name: "演绎", isActive: true },
  status: "RECRUITING",
  visibility: "PRIVATE",
  published: true,
  publishedAt: "2026-08-01T08:30:00.000Z",
  pinned: false,
  pinnedAt: null,
  viewCount: 126,
  version: 8,
  likeCount: 9,
  tipTotal: "36",
  defaultSubthreadId: defaultSubthread.id,
  createdAt: "2026-08-01T08:00:00.000Z",
  updatedAt: "2026-08-11T20:00:00.000Z",
  deletedAt: null,
  owner: { ...owner, level: 6 },
  subthreads,
  topicTags: [
    {
      id: "management-tag-relation-1",
      threadId: "management-visual-thread",
      tagId: "management-tag-1",
      tag: {
        id: "management-tag-1",
        name: "都市奇谈",
        color: null,
        description: null,
        sortOrder: 10,
        isActive: true,
      },
    },
    {
      id: "management-tag-relation-2",
      threadId: "management-visual-thread",
      tagId: "management-tag-2",
      tag: {
        id: "management-tag-2",
        name: "长期调查",
        color: null,
        description: null,
        sortOrder: 20,
        isActive: true,
      },
    },
  ],
  _count: { members: 12, players: 6, posts: 36 },
  isBookmarked: false,
  bookmarkId: null,
  isLiked: false,
  currentMembership: {
    id: "management-owner-membership",
    userId: owner.id,
    role: "OWNER",
    playerMarked: true,
  },
  capabilities: {
    isOwner: true,
    canManageThread: true,
    canManageMembers: true,
    canPost: true,
  },
};

const categories = [
  {
    id: "management-category-deduction",
    slug: "DEDUCTION",
    name: "演绎",
    description: "共同推演事件与线索",
    icon: null,
    sortOrder: 10,
    isActive: true,
    mergedIntoId: null,
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
  },
];

async function mockManagementWorkspace(page: Page) {
  let latest = structuredClone(thread);
  const saves: Record<string, unknown>[] = [];
  await page.clock.setFixedTime(new Date("2026-08-12T12:00:00.000Z"));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/api/v1/**", (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const response = (data: unknown, meta?: Record<string, unknown>) => route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ code: 0, message: "ok", data, ...(meta ? { meta } : {}) }),
    });

    if (pathname.endsWith("/meta")) {
      // 既有视觉基线使用基础工具栏；明确声明 v3，不依赖缺失 meta 的隐式回退。
      return response({ markdownContractVersion: 3 });
    }
    if (pathname.endsWith("/auth/refresh")) {
      return response({ accessToken: "management-visual-token", user: owner });
    }
    if (pathname.endsWith("/wallet/check-in")) {
      return response({ claimedNow: false, rewardAmount: "0", balance: "120" });
    }
    if (pathname.endsWith("/notifications/unread")) {
      return response({ unreadCount: 0 });
    }
    if (pathname.endsWith("/direct-conversations/unread")) {
      return response({ unreadMessageCount: 0, pendingRequestCount: 0, total: 0 });
    }
    if (pathname.endsWith("/thread-categories")) {
      return response(categories);
    }
    if (pathname.endsWith("/threads/management-visual-thread/members")) {
      return response([]);
    }
    if (pathname.endsWith("/threads/management-visual-thread/aggregate")) {
      const body = request.postDataJSON();
      saves.push(body);
      latest = {
        ...latest,
        version: latest.version + 1,
        subthreads: latest.subthreads.map((sub) => sub.id === latest.defaultSubthreadId
          ? { ...sub, postingPolicy: body.defaultSubthreadPostingPolicy ?? sub.postingPolicy, version: sub.version + 1 }
          : sub),
      };
      return response(latest);
    }
    if (pathname.endsWith("/threads/management-visual-thread")) {
      return response(latest);
    }
    return response(null);
  });
  return { saves };
}

async function openManagementWorkspace(page: Page, query = "") {
  await mockManagementWorkspace(page);
  await page.goto(`/threads/management-visual-thread/edit${query}`);
  // 只隐藏已有开发指示器，避免 addStyleTag 将 Zod 的 CSP 能力探测误判为样式失败。
  await page.locator("nextjs-portal").evaluateAll((portals) => {
    for (const portal of portals) {
      (portal as HTMLElement).style.setProperty("display", "none", "important");
    }
  });
  await expect(page.getByRole("heading", { name: thread.title })).toBeVisible();
}

test.describe("帖子共同创作管理台", () => {
  test("主贴权限沿用发布设置控件、键盘和统一保存", async ({ page }) => {
    const { saves } = await mockManagementWorkspace(page);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/threads/management-visual-thread/edit");
    const policy = page.getByRole("combobox", { name: "主贴发言权限" });
    await expect(policy.locator('[data-slot="select-value"]')).toHaveText("所有参与人");
    const visibility = page.getByRole("combobox", { name: "可见性" });
    const policyBox = await policy.boundingBox();
    const visibilityBox = await visibility.boundingBox();
    expect(policyBox?.width).toBe(visibilityBox?.width);
    expect(policyBox?.height).toBe(visibilityBox?.height);
    await policy.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("option", { name: "仅玩家" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(policy).toBeFocused();
    await policy.click();
    await page.getByRole("option", { name: "仅玩家" }).click();
    expect(saves).toHaveLength(0);
    await page.keyboard.press("Control+s");
    await expect.poll(() => saves.length).toBe(1);
    expect(saves[0]).toMatchObject({ defaultSubthreadPostingPolicy: "PLAYERS", defaultSubthreadVersion: 3 });
    await expect(page.getByRole("button", { name: "保存帖子" })).toBeDisabled();
    await page.reload();
    await expect(page.getByRole("combobox", { name: "主贴发言权限" }).locator('[data-slot="select-value"]')).toHaveText("仅玩家");
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(results.violations).toEqual([]);
  });

  test("1440px 设置页视觉基线", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await openManagementWorkspace(page);

    await expect(page.getByRole("tab", { name: "帖子设置" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByLabel("主题帖标题")).toHaveValue(thread.title);
    await expect(page.getByRole("heading", { name: "发布设置" })).toBeVisible();
    await expect(page.getByRole("button", { name: "删除主题帖" })).toBeVisible();
    await expectFunctionalTitles(page.getByRole("heading"));
    await expect(page.getByRole("toolbar", { name: "正文格式工具栏" })).toBeVisible();
    // 隔离 runner 中保留不含邀请凭据的候选图，供人工检查后显式更新同名视觉基线。
    await expect(page).toHaveScreenshot("management-settings-1440.png", {
      animations: "disabled",
    }).finally(async () => {
      await page.screenshot({ path: ".e2e-results/management-settings-1440.candidate.png", animations: "disabled" });
    });
  });

  test("单按钮邀请及1024px黑夜剪贴板失败状态", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await openManagementWorkspace(page);
    const copy = page.getByRole("button", { name: "复制邀请链接", exact: true });
    await expect(page.getByRole("button", { name: "重置邀请链接", exact: true })).toHaveCount(0);
    await expect(page.getByText("私密访问", { exact: true })).toHaveCount(0);
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.route("**/api/v1/threads/*/invite-link", (route) => route.fulfill({
      json: { code: 0, data: { threadId: thread.id, token: "PreviewLink00001" } },
    }));
    await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => { throw new Error("clipboard denied"); } } }));
    await copy.click();
    await expect(page.getByRole("status")).toContainText("自动复制失败，请手动复制下方链接");
    await expect(copy).toBeEnabled();
    await expect(page.getByRole("textbox", { name: "当前邀请链接" })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1024);
    await copy.locator("..").screenshot({ path: ".e2e-results/invite-simple-manual-dark-1024.png", animations: "disabled" });
  });

  test("1024px 子贴深链接无横向溢出", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await openManagementWorkspace(
      page,
      "?view=subthreads&subthread=management-setting",
    );

    await expect(page.getByRole("tab", { name: /子贴内容 2/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByLabel("子贴标题")).toHaveValue("航线与港区设定");
    await expect(page.getByText("01")).toBeVisible();
    await expectFunctionalTitles(page.getByRole("heading"));
    expect(await page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(1024);
  });

  test("1920px 黑夜成员权限标题使用系统字体 body 600", async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.emulateMedia({ colorScheme: "dark" });
    await openManagementWorkspace(page, "?view=members");
    await expect(page.getByRole("tab", { name: "成员权限" })).toHaveAttribute("aria-selected", "true");
    await expectFunctionalTitles(page.getByRole("heading"));
  });

  test("阅读标题保留 display 角色，从详情打开的导出设置使用 body 600", async ({ page }) => {
    await mockManagementWorkspace(page);
    await page.goto("/threads/management-visual-thread");
    const title = page.getByRole("heading", { name: thread.title, level: 1 });
    await expect(title).toBeVisible();
    await title.evaluate(async () => { await document.fonts.ready; });
    await expect(title).toHaveCSS("font-family", "system-ui, sans-serif");
    await page.getByRole("button", { name: "更多帖子信息与操作" }).click();
    await page.getByRole("button", { name: "导出帖子", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "导出帖子", exact: true });
    await expect(dialog.getByRole("radio", { name: "HTML" })).toBeChecked();
    await expect(dialog.getByRole("radio")).toHaveCount(3);
    await expect(dialog.getByRole("checkbox")).toHaveCount(0);
    await expectFunctionalTitles(page.getByRole("dialog").getByRole("heading"));
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("管理台无 WCAG A/AA 自动检测违规", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await openManagementWorkspace(page, "?view=subthreads&subthread=management-clues");

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  });
});

for (const navigationApi of [true, false]) {
  test(`管理离页保护 ${navigationApi ? "浏览器默认 API" : "禁用 Navigation API"} 保留草稿、取消返回并确认链接`, async ({ page }) => {
    if (!navigationApi) await page.addInitScript(() => Object.defineProperty(window, "navigation", { value: undefined, configurable: true }));
    await openManagementWorkspace(page, "?view=subthreads&subthread=management-setting");
    await page.evaluate(() => history.pushState(null, "", `${location.href}&checkpoint=1`));
    const title = page.getByRole("textbox", { name: "子贴标题" });
    await expect(page.locator('[contenteditable="true"]')).toHaveText("北堤封锁，旧灯塔仅在退潮后可以抵达。");
    await title.fill("未保存的章节标题");
    await expect(page.getByRole("button", { name: "保存子贴", exact: true })).toBeEnabled();
    await page.evaluate(() => history.back());
    const confirmation = page.getByRole("alertdialog", { name: "放弃未保存修改" });
    await expect(confirmation).toBeVisible();
    await confirmation.getByRole("button", { name: "取消", exact: true }).click();
    await expect(page).toHaveURL(/checkpoint=1$/);
    await expect(title).toHaveValue("未保存的章节标题");
    const nativeDialogs: string[] = [];
    page.on("dialog", async (dialog) => { nativeDialogs.push(dialog.type()); await dialog.dismiss(); });
    const home = page.getByRole("complementary", { name: "全局导航" })
      .getByRole("link", { name: "温油站首页", exact: true });
    await expect(home).toHaveAttribute("href", "/");
    await home.click();
    await expect(confirmation).toBeVisible();
    await confirmation.getByRole("button", { name: "放弃修改", exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    expect(nativeDialogs).toEqual([]);
  });
}
