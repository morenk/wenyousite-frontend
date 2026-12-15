import { expect, type Page } from "@playwright/test";
import { test, expectFunctionalTitles } from "./fixtures/typography";
import { requireIsolationRunner } from "../scripts/e2e-isolation-gate.mjs";

// 浏览器输出目录随本轮回收。仅在基线不符时，保留两张完全由固定脱敏 mock 渲染的版式候选。
async function verifyLayout(page: Page, name: "station-announcements-1920.png" | "station-users-1600.png") {
  const options = { animations: "disabled", fullPage: true, caret: "hide" } as const;
  try {
    await expect(page).toHaveScreenshot(name, { ...options, maxDiffPixels: 20 });
  } catch (error) {
    const { manifest } = await requireIsolationRunner();
    await page.screenshot({ ...options, path: `.artifacts/admin/evidence/${manifest.runId}/${name}` });
    throw error;
  }
}

const fixedNow = "2026-08-23T12:00:00.000Z";

const adminSession = {
  csrfToken: "station-layout-csrf",
  user: { id: "station-layout-admin", username: "布局站务员", role: "SUPER_ADMIN" },
  session: {
    id: "station-layout-session",
    createdAt: fixedNow,
    lastActiveAt: fixedNow,
    expiresAt: "2026-08-24T12:00:00.000Z",
    elevatedUntil: "2026-08-24T12:00:00.000Z",
  },
};

const managedUser = {
  id: "station-layout-user",
  username: "长用户名布局测试用户",
  email: "station-layout-user@example.test",
  role: "USER",
  moderationStatus: "ACTIVE",
  currentSanction: null,
  createdAt: "2026-08-01T08:00:00.000Z",
};

const moderationCase = {
  id: "station-layout-case",
  targetType: "THREAD",
  targetId: "station-layout-thread",
  status: "OPEN",
  createdAt: "2026-08-20T08:00:00.000Z",
  updatedAt: "2026-08-20T09:00:00.000Z",
  resolvedAt: null,
  _count: { reports: 2 },
  reports: [{
    id: "station-layout-report",
    reasonCode: "HARASSMENT",
    details: "持续发布针对其他用户的攻击性内容，需要站务复核上下文。",
    targetSnapshot: { title: "被举报主题" },
    status: "PENDING",
    createdAt: "2026-08-20T08:00:00.000Z",
    reporter: { id: "reporter-1", username: "举报用户", role: "USER" },
  }],
  decisions: [],
};

const campaign = {
  id: "station-layout-campaign",
  title: "维护窗口提醒",
  content: "今晚将进行短时维护，请提前保存尚未发布的内容。",
  status: "SCHEDULED",
  scheduledAt: "2026-08-23T20:00:00.000Z",
  sentAt: null,
  estimatedCount: 128,
  recipientCount: 0,
  createdAt: fixedNow,
  createdBy: { id: adminSession.user.id, username: adminSession.user.username },
};

async function mockStation(page: Page) {
  await page.clock.setFixedTime(new Date(fixedNow));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/api/v1/**", (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const response = (data: unknown, meta?: Record<string, unknown>) => route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ code: 0, message: "ok", data, ...(meta ? { meta } : {}) }),
    });

    if (pathname.endsWith("/admin/auth/session")) return response(adminSession);
    if (pathname.endsWith("/admin/operations/settings")) return response({
      id: "default", updatedAt: fixedNow,
      registrationPausedUntil: null, contentWritesPausedUntil: null,
      maintenanceTitle: null, maintenanceContent: null, maintenanceStartsAt: null, maintenanceEndsAt: null,
    });
    if (pathname.endsWith("/admin/users/" + managedUser.id)) return response({ ...managedUser, bio: "中文资料", level: 3, lastActiveDate: "2026-08-23", contentCounts: { thread: 2, post: 3, moment: 1, moment_comment: 2 } });
    if (pathname.endsWith("/admin/users")) {
      return response([managedUser], { cursor: null, hasMore: false });
    }
    if (pathname.endsWith(`/admin/cases/${moderationCase.id}`)) return response(moderationCase);
    if (pathname.endsWith("/admin/cases")) {
      return response([moderationCase], { cursor: null, hasMore: false });
    }
    if (pathname.endsWith("/admin/notification-campaigns")) {
      return response([campaign], { cursor: null, hasMore: false });
    }
    return response([]);
  });
}

test.describe("站务台流体工作区布局", () => {
  test.beforeEach(async ({ page }) => {
    await mockStation(page);
  });

  test("1366×768 用户台账首屏至少 12 行，键盘可跳过完整导航", async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    const users = Array.from({ length: 20 }, (_, index) => ({
      ...managedUser, id: `reader-${index}`, username: `读者${index + 1}`, email: `reader-${index}@example.test`,
    }));
    await page.route("**/api/v1/admin/users**", route => route.fulfill({
      json: { code: 0, message: "ok", data: users, meta: { cursor: null, hasMore: false } },
    }));
    await page.goto("/station/users");
    const rows = page.locator("tbody tr");
    await expect(rows).toHaveCount(20);
    await expect(rows.first()).toBeInViewport({ ratio: 0.99 });
    await expect(rows.nth(11)).toBeInViewport({ ratio: 0.99 });
    await expect(page.getByRole("link", { name: "操作日志" })).toBeInViewport({ ratio: 0.99 });
    await expect(page.getByRole("button", { name: "退出登录" })).toBeInViewport({ ratio: 0.99 });
    const skip = page.getByRole("link", { name: "跳到工作区" });
    await skip.focus();
    await skip.press("Enter");
    await expect(page.locator("#station-workspace")).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  for (const width of [320, 390]) {
    test(`${width}px 邀请核对普通账号，接受后直接进入站务登录`, async ({ page }) => {
      const username = "海边读书社的第七位写作者".repeat(4);
      await page.setViewportSize({ width, height: width * 2 });
      await page.emulateMedia({ colorScheme: width === 320 ? "dark" : "light" });
      await page.route("**/api/v1/auth/refresh", route => route.fulfill({
        json: { code: 0, message: "ok", data: {
          accessToken: "offline", user: { ...managedUser, username, avatar: null },
        } },
      }));
      await page.route("**/api/v1/admin/auth/session", route => route.fulfill({
        status: 401, json: { code: 1001, message: "unauthorized" },
      }));
      let accepted = 0;
      await page.route("**/api/v1/admin-invitations/*/accept", async route => {
        expect(route.request().method()).toBe("POST");
        accepted += 1;
        await route.fulfill({ json: { code: 0, message: "ok", data: { message: "已接受" } } });
      });
      await page.goto("/station/invite?token=sample");
      await expect(page.getByText(username)).toBeVisible();
      const invitation = page.locator('[data-slot="admin-invite"]');
      expect(await invitation.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const confirm = invitation.getByRole("button", { name: "接受邀请并进入站务台" });
      await expect(confirm).toBeInViewport({ ratio: 0.99 });
      await confirm.press("Enter");
      await expect(page).toHaveURL(/\/station$/);
      await expect(page.getByRole("heading", { name: "温油站管理后台" })).toBeVisible();
      expect(accepted).toBe(1);
    });
  }

  test("复核失败隐藏站务弹窗，同一身份可恢复草稿，切换身份必须清空", async ({ page }) => {
    let state = "initial";
    let submissions = 0;
    await page.route("**/api/v1/admin/auth/session", route => {
      if (state === "failed") return route.fulfill({ status: 503, json: { code: 50000, message: "offline" } });
      const current = state === "other" ? {
        ...adminSession,
        user: { ...adminSession.user, id: "other-admin", username: "新管理员" },
        session: { ...adminSession.session, id: "other-session" },
      } : adminSession;
      return route.fulfill({ json: { code: 0, message: "ok", data: current } });
    });
    page.on("request", request => {
      if (request.method() === "POST" && request.url().includes("/api/v1/admin/notification")) submissions += 1;
    });
    await page.goto("/station/announcements");
    const create = page.getByRole("button", { name: "新建通知" });
    await create.click();
    const editor = page.getByRole("dialog", { name: "新建站内通知" });
    await editor.getByLabel("标题", { exact: true }).fill("仅原管理员可见");
    await editor.getByLabel("正文", { exact: true }).fill("草稿不应出现在其他账号下");

    state = "failed";
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.getByText("暂时无法验证登录状态")).toBeVisible();
    await expect(editor).toBeHidden();
    await expect(page.getByLabel("标题", { exact: true })).toBeHidden();
    await expect(page.getByText(adminSession.user.username).first()).toBeHidden();
    state = "initial";
    await page.getByRole("button", { name: "重试", exact: true }).click();
    await expect(editor.getByLabel("标题", { exact: true })).toHaveValue("仅原管理员可见");
    await expect(editor.getByLabel("正文", { exact: true })).toHaveValue("草稿不应出现在其他账号下");

    state = "other";
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.getByText("新管理员").first()).toBeVisible();
    await expect(editor).toBeHidden();
    await create.click();
    await expect(editor.getByLabel("标题", { exact: true })).toHaveValue("");
    await expect(editor.getByLabel("正文", { exact: true })).toHaveValue("");
    expect(submissions).toBe(0);
  });

  test("1600px 下用户台账占满工作区，管理动作按需弹出", async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto("/station/users");
    await expect(page.getByRole("heading", { name: "用户管理" })).toBeVisible();
    await expect(page.getByText(managedUser.username)).toBeVisible();

    const shell = page.locator('[data-slot="station-shell"]');
    const workspace = page.locator('[data-layout="full-table"]');
    const tableScroller = page.locator('[data-slot="admin-table-scroll"]');
    const pageWidth = await page.evaluate(() => ({
      client: document.documentElement.clientWidth,
      scroll: document.documentElement.scrollWidth,
    }));
    expect(pageWidth.scroll).toBeLessThanOrEqual(pageWidth.client);

    const shellBox = await shell.boundingBox();
    const workspaceBox = await workspace.boundingBox();
    expect(shellBox).not.toBeNull();
    expect(workspaceBox).not.toBeNull();
    expect(shellBox!.width).toBeCloseTo(pageWidth.scroll, 0);
    expect(workspaceBox!.x).toBeCloseTo(224, 0);
    expect(workspaceBox!.x + workspaceBox!.width).toBeCloseTo(shellBox!.width - 16, 0);
    await expect(page.locator('[data-slot="admin-action-rail"]')).toHaveCount(0);

    const tableBox = await tableScroller.boundingBox();
    expect(tableBox).not.toBeNull();
    expect(tableBox!.width).toBeGreaterThan(1280);
    expect(await tableScroller.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(false);

    await page.getByRole("link", { name: "查看", exact: true }).click();
    await expect(page.getByRole("heading", { name: "用户详情" })).toBeVisible();
    await page.getByRole("button", { name: "修改状态" }).click();
    const dialog = page.getByRole("dialog", { name: "账号状态" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "暂停账号" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "永久封禁" })).toBeVisible();
    await expectFunctionalTitles(page.getByRole("heading"));
    expect(await page.evaluate(() => (
      document.documentElement.scrollWidth <= document.documentElement.clientWidth
    ))).toBe(true);
    await verifyLayout(page, "station-users-1600.png");

    // 二次确认必须支持完整取消，避免对原账号作出任何写入。
    let writes = 0;
    page.on("request", request => {
      if (new URL(request.url()).pathname.startsWith("/api/v1/admin/users/") && request.method() !== "GET") writes++;
    });
    const reason = dialog.getByLabel("处罚理由", { exact: true });
    await reason.fill("核对案件后再处理");
    await dialog.getByRole("button", { name: "永久封禁" }).click();
    const confirm = page.getByRole("alertdialog", { name: "永久封禁账号？" });
    await expect(confirm.getByText(new RegExp(managedUser.username))).toBeVisible();
    await expect(confirm.getByRole("button", { name: "确认封禁" })).toBeVisible();
    await confirm.getByRole("button", { name: "取消", exact: true }).click();
    await expect(reason).toHaveValue("核对案件后再处理");
    await dialog.getByRole("button", { name: "关闭账号状态", exact: true }).click();
    // 等待弹窗解除滚动锁和桌面边距，再切换窄屏测量实际详情列。
    await expect(page.locator("[data-admin-action-dialog]")).toHaveCount(0);
    expect(writes).toBe(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('[data-slot="station-content"]')).toHaveCSS("padding-left", "0px");
    const email = page.getByText(managedUser.email, { exact: true });
    await expect(email).toBeVisible();
    expect(await email.evaluate(el => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  });

  test("1920px 下通知台账全宽展示，新建表单按需弹出", async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto("/station/announcements");
    await expect(page.getByRole("heading", { name: "站内通知", exact: true })).toBeVisible();
    await expect(page.getByText(campaign.title)).toBeVisible();

    const workspaceBox = await page.locator('[data-layout="full-table"]').boundingBox();
    expect(workspaceBox).not.toBeNull();
    expect(workspaceBox!.width).toBeGreaterThan(1600);
    await expect(page.locator('[data-slot="admin-action-rail"]')).toHaveCount(0);

    await page.getByRole("button", { name: "新建通知" }).click();
    const dialog = page.getByRole("dialog", { name: "新建站内通知" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("标题")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "预览通知" })).toBeVisible();
    await expectFunctionalTitles(page.getByRole("heading"));
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1920);
    await verifyLayout(page, "station-announcements-1920.png");
  });

  test("1366px 下页面不横向滚动，案件台账占满导航右侧", async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto("/station/cases");
    await expect(page.getByRole("heading", { name: "举报处理" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "形成治理决定" })).toHaveCount(0);

    const pageWidth = await page.evaluate(() => ({
      client: document.documentElement.clientWidth,
      scroll: document.documentElement.scrollWidth,
    }));
    expect(pageWidth.client).toBe(1366);
    expect(pageWidth.scroll).toBeLessThanOrEqual(pageWidth.client);
    const workspace = page.locator('[data-layout="full-table"]');
    const queue = workspace.locator("section").first();
    const queueBox = await queue.boundingBox();
    expect(queueBox).not.toBeNull();
    expect(queueBox!.x).toBeCloseTo(208, 0);
    expect(queueBox!.width).toBeCloseTo(pageWidth.scroll - 208, 0);
    expect(queueBox!.x + queueBox!.width).toBeCloseTo(pageWidth.scroll, 0);
    await expect(page.locator('[data-slot="admin-action-rail"]')).toHaveCount(0);

    const tableScroller = queue.locator('[data-slot="admin-table-scroll"]');
    await tableScroller.evaluate((element) => {
      element.scrollLeft = element.scrollWidth;
    });
    const scrollBox = await tableScroller.boundingBox();
    const actionCellBox = await queue.getByRole("cell", { name: "处理", exact: true }).boundingBox();
    expect(scrollBox).not.toBeNull();
    expect(actionCellBox).not.toBeNull();
    expect(actionCellBox!.x + actionCellBox!.width).toBeCloseTo(scrollBox!.x + scrollBox!.width, 0);

    await queue.getByRole("button", { name: "处理", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "主题帖治理案件" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "形成治理决定" })).toBeVisible();
    await expectFunctionalTitles(page.getByRole("heading"));
    const dialogBox = await dialog.boundingBox();
    expect(dialogBox).not.toBeNull();
    expect(dialogBox!.width).toBeGreaterThan(1100);
  });

  test("案件未决提交阻止重复写入与 Escape、遮罩关闭", async ({ page }) => {
    let release!: () => void;
    let requests = 0;
    await page.route("**/admin/cases/*/resolve", async (route) => {
      requests += 1;
      await new Promise<void>((resolve) => { release = resolve; });
      await route.fulfill({ status: 409, json: { code: 40900, message: "案件状态已更新，请重试" } });
    });
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto("/station/cases");
    await page.getByRole("button", { name: "处理", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "主题帖治理案件" });
    await dialog.getByRole("button", { name: "确认并结案" }).click();
    await expect(dialog.getByRole("combobox", { name: "处置动作" })).toHaveAttribute("aria-invalid", "true");
    await expect(dialog.getByRole("textbox", { name: "公开说明" })).toHaveAttribute("aria-invalid", "true");
    await dialog.getByRole("combobox", { name: "处置动作" }).click();
    await page.getByRole("option", { name: "隐藏内容" }).click();
    await dialog.getByRole("textbox", { name: "公开说明" }).fill("已核对举报证据");
    await dialog.getByRole("button", { name: "确认并结案" }).click();
    await expect.poll(() => requests).toBe(1);
    await expect(dialog.getByRole("button", { name: "正在写入决定…" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(dialog).toBeVisible();
    await dialog.locator("form").evaluate((form: HTMLFormElement) => form.requestSubmit());
    expect(requests).toBe(1);
    release();
    await expect(dialog.getByRole("button", { name: "确认并结案" })).toBeEnabled();
    await expect(dialog.getByRole("textbox", { name: "公开说明" })).toHaveValue("已核对举报证据");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`${colorScheme} 下运行设置与站务入口均使用系统字体 body 角色`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.emulateMedia({ colorScheme });
      await page.goto("/station/operations");
      await expect(page.getByRole("heading", { name: "新用户注册" })).toBeVisible();
      await expectFunctionalTitles(page.getByRole("heading"));

      await page.route("**/api/v1/admin/auth/session", (route) => route.fulfill({
        status: 401, json: { code: 1001, message: "unauthorized" },
      }));
      await page.goto("/station");
      await expect(page.getByRole("heading", { name: "温油站管理后台" })).toBeVisible();
      await expectFunctionalTitles(page.getByRole("heading"));

      await page.route("**/api/v1/auth/refresh", (route) => route.fulfill({
        json: { code: 0, message: "ok", data: {
          accessToken: "station-font-token",
          user: { ...adminSession.user, email: "station-font@example.test", avatar: null },
        } },
      }));
      await page.goto("/station/invite");
      await expect(page.getByRole("heading", { name: "接受温油站务邀请" })).toBeVisible();
      await expectFunctionalTitles(page.getByRole("heading"));
    });
  }

  test("窄桌面下只有表格容器横向滚动，操作列固定在表格右缘", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.goto("/station/announcements");
    await expect(page.getByRole("heading", { name: "站内通知", exact: true })).toBeVisible();
    await expect(page.getByText(campaign.title)).toBeVisible();

    const tableScroller = page.locator('[data-slot="admin-table-scroll"]');
    const tableOverflow = await tableScroller.evaluate((element) => ({
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
    }));
    expect(tableOverflow.clientWidth).toBeLessThan(tableOverflow.scrollWidth);
    expect(tableOverflow.scrollWidth).toBeGreaterThanOrEqual(1024);

    const actions = page.getByRole("cell").filter({ has: page.getByRole("button", { name: "取消", exact: true }) });
    await expect(actions.getByRole("button", { name: "详情", exact: true })).toBeVisible();
    const deadline = await page.getByRole("columnheader", { name: "计划时间" }).boundingBox();
    const initialActions = await actions.boundingBox();
    expect(deadline).not.toBeNull();
    expect(initialActions).not.toBeNull();
    expect(deadline!.x + deadline!.width).toBeLessThanOrEqual(initialActions!.x + 1);

    await tableScroller.evaluate((element) => {
      element.scrollLeft = element.scrollWidth;
    });
    expect(await tableScroller.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.scrollingElement?.scrollLeft ?? 0)).toBe(0);
    expect(await page.evaluate(() => (
      document.documentElement.scrollWidth <= document.documentElement.clientWidth
    ))).toBe(true);

    const scrollBox = await tableScroller.boundingBox();
    const actionCellBox = await actions.boundingBox();
    expect(scrollBox).not.toBeNull();
    expect(actionCellBox).not.toBeNull();
    expect(actionCellBox!.x + actionCellBox!.width).toBeCloseTo(scrollBox!.x + scrollBox!.width, 0);
  });
});

for (const width of [1024, 1440, 1920]) {
  test(`${width}px 温油站管理后台以单列表单完成邮箱确认阶段`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    let challengeCount = 0;
    await page.route("**/api/v1/**", route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/admin/auth/challenge")) {
        challengeCount += 1;
        return route.fulfill({ json: {
          code: 0, message: "ok", data: { challengeId: "layout-challenge", expiresIn: 600 },
        } });
      }
      return route.fulfill({ status: 401, json: { code: 1001, message: "unauthorized" } });
    });
    await page.goto("/station");
    await expect(page.getByRole("heading", { name: "温油站管理后台", level: 1 })).toBeVisible();
    const form = page.getByRole("region", { name: "温油站管理后台" });
    const box = await form.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeLessThanOrEqual(432);
    const mainBox = await form.locator("..").boundingBox();
    expect(mainBox).not.toBeNull();
    expect(box!.x + box!.width / 2).toBeCloseTo(mainBox!.x + mainBox!.width / 2, 0);
    await page.screenshot({ path: testInfo.outputPath("station-login.png") });
    await page.getByLabel("账号", { exact: true }).fill("layout-admin");
    await page.getByLabel("密码", { exact: true }).fill("layout-only-password");
    await page.getByRole("button", { name: "继续", exact: true }).click();
    await expect(page.getByRole("heading", { name: "查收邮箱验证码" })).toBeVisible();
    await expect(page.getByText("验证码 10 分钟内有效。")).toBeVisible();
    await expect(page.getByLabel("6 位验证码")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("station-login-code.png") });
    await page.getByRole("button", { name: "返回修改账号" }).click();
    await expect(page.getByLabel("账号", { exact: true })).toHaveValue("layout-admin");
    expect(challengeCount).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
