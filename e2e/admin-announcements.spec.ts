import { expect, type Locator, type Page } from "@playwright/test";
import { test } from "./fixtures/isolation";
import { loginIsolatedAdmin } from "./fixtures/admin";
import { loginAsE2eUser, openFreshThreadDraft } from "./fixtures/auth";
import { readAdminFixtures, requireIsolationRunner } from "../scripts/e2e-isolation-gate.mjs";

test.use({ trace: "off", screenshot: "off", video: "off" });

async function selectOption(page: Page, name: string, option: string) {
  await page.getByRole("combobox", { name, exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

async function edit(page: Page, title: string, content: string, audience: string) {
  await page.getByRole("button", { name: "新建通知" }).click();
  const dialog = page.getByRole("dialog", { name: "新建站内通知" });
  await dialog.getByLabel("标题", { exact: true }).fill(title);
  await dialog.getByLabel("正文", { exact: true }).fill(content);
  await selectOption(page, "接收范围", audience);
  return dialog;
}

async function addRecipient(dialog: Locator, username: string) {
  try {
    await dialog.getByLabel("收件人").fill(username);
    await dialog.getByRole("button", { name: `添加 ${username}`, exact: true }).click();
  } catch { throw new Error("隔离收件人检索失败，敏感诊断已隐藏"); }
}

async function preview(dialog: Locator, threadTitle: string, path: string) {
  const page = dialog.page();
  const result = page.waitForResponse(response => response.request().method() === "POST" &&
    ["/api/v1/admin/notification-campaigns/preview", "/api/v1/admin/notifications/system/preview"].includes(new URL(response.url()).pathname));
  await dialog.getByRole("button", { name: "预览通知" }).click();
  const received = await result;
  expect(received.ok()).toBe(true);
  const { data } = await received.json();
  expect(data.recipientCount).toBeGreaterThan(0);
  expect(data.thread?.title).toBe(threadTitle);
  expect("/threads/" + data.thread?.id).toBe(path);
  const review = page.getByRole("dialog", { name: "核对通知" });
  await expect(review.getByRole("link", { name: threadTitle })).toHaveAttribute("href", path);
  return review;
}

async function directAuditRows(page: Page) {
  const loaded = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === "/api/v1/admin/audit-logs" && url.searchParams.get("action") === "SYSTEM_NOTIFICATION_SENT" &&
      url.searchParams.get("targetType") === "SYSTEM_NOTIFICATION" && response.ok();
  });
  await page.goto("/station/audit?action=SYSTEM_NOTIFICATION_SENT&target=SYSTEM_NOTIFICATION");
  const { data, meta } = await (await loaded).json();
  expect(meta?.hasMore).not.toBe(true);
  const rows = page.getByRole("table", { name: "操作日志" }).getByRole("row").filter({ hasText: "发送系统通知" });
  await expect(rows).toHaveCount(data.length);
  return rows;
}

async function nextInbox(page: Page, timeout = 30_000) {
  const response = await page.waitForResponse(result =>
    new URL(result.url()).pathname === "/api/v1/notifications" && result.request().method() === "GET" && result.ok(), { timeout });
  return (await response.json()).data as {
    id: string; content: string | null; payload?: { title?: string }; isRead: boolean;
    target: { state: string; kind: string; threadId: string | null };
  }[];
}

async function openInbox(page: Page) {
  const loaded = nextInbox(page);
  await page.goto("/notifications");
  return loaded;
}

test("真实站内通知从后台指定、定时取消和角色发送到收件箱，关联主题帖可达", async ({
  page, browser, isolationNetwork,
}) => {
  test.setTimeout(210_000);
  const run = await requireIsolationRunner();
  const context = await browser.newContext({
    baseURL: process.env.E2E_BASE_URL, proxy: { server: isolationNetwork.origin }, serviceWorkers: "block",
    timezoneId: "America/New_York",
  });
  const admin = await context.newPage();
  const errors: string[] = [];
  for (const surface of [admin, page]) {
    surface.on("pageerror", () => errors.push("页面异常"));
    surface.on("response", response => {
      if (response.status() >= 500) errors.push(`请求异常 ${response.status()}`);
    });
  }

  try {
    const suffix = `第 ${Date.now() % 9000 + 1000} 期`;
    const topic = "读书会报名 " + suffix;
    const body = "活动时间及规则见本帖。";
    const title = "开放报名 " + suffix;
    const content = "第一场活动开始报名。\n请查看主题帖。";
    const roleContent = "![方案](/plan.png)\n归档位置 C:\\方案\\一";
    const roleTitle = "普通用户邀请 " + suffix;
    const canceledTitle = "活动预告 " + suffix;
    const closingTitle = "读书会安排变更 " + suffix;
    await loginAsE2eUser(page);
    const [createdDraft] = await Promise.all([
      page.waitForResponse(response => response.request().method() === "POST"
        && new URL(response.url()).pathname === "/api/v1/threads"),
      openFreshThreadDraft(page),
    ]);
    expect(createdDraft.ok()).toBe(true);
    const { data: original } = await createdDraft.json();
    const subthreadId = original.defaultSubthreadId ?? original.defaultSubthread?.id;
    expect(subthreadId).toMatch(/^[a-z0-9]{24,26}$/);
    await page.getByLabel("主题帖标题").fill(topic);
    await page.locator(".ProseMirror").fill(body);
    await page.getByRole("button", { name: "发布", exact: true }).click();
    await page.waitForURL(url => /^\/threads\/[a-z0-9]{24,26}$/.test(url.pathname));
    const path = new URL(page.url()).pathname;
    const threadId = path.split("/").at(-1)!;
    expect(threadId).toBe(original.id);

    await loginIsolatedAdmin(admin, "/station/announcements");
    const auditBefore = await (await directAuditRows(admin)).count();
    await admin.goto("/station/announcements");
    const direct = await edit(admin, title, content, "指定用户");
    const directTarget = direct.getByRole("textbox", { name: "关联主题帖", exact: true });
    await directTarget.fill(topic);
    await direct.getByRole("button").filter({ hasText: topic }).press("Enter");
    await expect(directTarget).toHaveValue(topic);
    await expect(directTarget).toBeFocused();
    await addRecipient(direct, run.credentials.E2E_USERNAME);
    const beforeEdit = await preview(direct, topic, path);
    await beforeEdit.getByRole("button", { name: "返回编辑", exact: true }).click();
    await expect(directTarget).toHaveValue(topic);
    await direct.getByRole("button", { name: "清除关联主题帖", exact: true }).click();
    await expect(directTarget).toHaveValue("");
    await expect(directTarget).toBeFocused();
    // 直接向当前焦点输入，不使用会替用户重新定位焦点的 locator.fill。
    const pastedLink = `https://wenyou.site${path}`;
    await admin.keyboard.insertText(pastedLink);
    await expect(directTarget).toHaveValue(pastedLink);
    const capture = (item: Locator, label: string) => item.screenshot({
      path: `.artifacts/admin/evidence/${run.manifest.runId}/${label}.png`, animations: "disabled",
    });
    const directReview = await preview(direct, topic, path);
    // 截取纯虚构内容区域，不记录登录资料、收件账号或完整页面。
    await capture(directReview.getByRole("article"), "direct-review");
    await expect(directReview.getByText("预计 1 人")).toBeVisible();
    // 先打开收件箱，之后不切页、不聚焦、不重载。等待现有 30 秒未读轮询触发列表同步。
    const unread = page.waitForResponse(response =>
      new URL(response.url()).pathname === "/api/v1/notifications/unread" && response.ok());
    const [initial] = await Promise.all([openInbox(page), unread]);
    expect(initial.some(record => record.payload?.title === title)).toBe(false);
    const receipt = admin.getByRole("row").filter({ hasText: title });
    const [incoming] = await Promise.all([
      nextInbox(page, 70_000),
      directReview.getByRole("button", { name: "确认发送" }).click(),
      expect(receipt.getByText("未读", { exact: true })).toBeVisible(),
    ]);

    const received = incoming.filter(item => item.payload?.title === title);
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ content, isRead: false, target: { state: "ACTIVE", kind: "thread", threadId } });
    const link = page.getByRole("link").filter({ hasText: title });
    await expect(link.getByText("查看主题帖", { exact: true })).toBeVisible();
    await expect(link.getByText(content)).toBeVisible();
    await expect(link).toHaveAttribute("href", path);
    await capture(link, "inbox-link");
    const read = page.waitForResponse(response =>
      new URL(response.url()).pathname === "/api/v1/notifications/" + received[0].id &&
      response.request().method() === "PATCH" && response.ok());
    await link.focus();
    await page.keyboard.press("Enter");
    await read;
    await expect(page).toHaveURL(url => url.pathname === path);
    await expect(page.getByText(topic, { exact: true }).first()).toBeVisible();
    await expect(page.getByText(body, { exact: true }).first()).toBeVisible();
    await capture(page.getByText(topic, { exact: true }).first(), "opened-title");
    await capture(page.getByText(body, { exact: true }).first(), "opened-content");
    await page.goBack();
    await expect(page).toHaveURL(/\/notifications$/);
    expect((await openInbox(page)).find(item => item.id === received[0].id)?.isRead).toBe(true);
    await admin.getByRole("button", { name: "刷新记录" }).click();
    await expect(receipt.getByText("已读", { exact: true })).toBeVisible();
    await receipt.getByRole("button", { name: "详情", exact: true }).click();
    const detail = admin.getByRole("dialog", { name: "通知详情" });
    await expect(detail.getByRole("link", { name: topic })).toHaveAttribute("href", path);
    await detail.getByRole("button", { name: "关闭通知详情" }).click();

    const canceled = await edit(admin, canceledTitle, content, "普通用户");
    await selectOption(admin, "发送方式", "定时发送");
    // 当地夏令时跳过 02:00–02:59，不能提交被 Date 静默调整过的输入。
    await canceled.getByLabel("发送时间").fill("2050-03-13T02:30");
    await canceled.getByRole("button", { name: "预览通知" }).click();
    await expect(canceled.getByLabel("发送时间")).toHaveAttribute("aria-invalid", "true");
    await canceled.getByLabel("发送时间").fill("2050-07-11T19:45");
    await canceled.getByRole("button", { name: "预览通知" }).click();
    const scheduled = admin.getByRole("dialog", { name: "核对通知" });
    await expect(scheduled.getByText("2050-07-11 19:45")).toBeVisible();
    const created = admin.waitForResponse(response => response.request().method() === "POST" &&
      new URL(response.url()).pathname === "/api/v1/admin/notification-campaigns" && response.ok());
    await scheduled.getByRole("button", { name: "确认定时发送" }).click();
    expect((await created).request().postDataJSON().scheduledAt).toBe("2050-07-11T23:45:00.000Z");
    const cancelRow = admin.getByRole("row").filter({ hasText: canceledTitle });
    await expect(cancelRow.getByText("2050-07-11 19:45")).toBeVisible();
    await cancelRow.getByRole("button", { name: "取消", exact: true }).click();
    await admin.getByRole("alertdialog").getByRole("button", { name: "确认取消" }).click();
    await expect(cancelRow.getByText("已取消")).toBeVisible();

    const group = await edit(admin, roleTitle, roleContent, "普通用户");
    await group.getByRole("textbox", { name: "关联主题帖", exact: true }).fill(topic);
    const option = group.getByRole("button").filter({ hasText: topic });
    await option.focus();
    await admin.keyboard.press("Enter");
    const groupReview = await preview(group, topic, path);
    await capture(groupReview.getByRole("article"), "role-review");
    await groupReview.getByRole("button", { name: "确认发送" }).click();
    const roleRow = admin.getByRole("row").filter({ hasText: roleTitle });
    await expect(roleRow).toBeVisible();
    await expect.poll(async () => {
      await admin.getByRole("button", { name: "刷新记录" }).click();
      return roleRow.getByText("已发送", { exact: true }).isVisible();
    }, { timeout: 90_000, intervals: [2_000, 5_000, 10_000] }).toBe(true);
    const inbox = await openInbox(page);
    expect(inbox.some(item => item.payload?.title === canceledTitle)).toBe(false);
    expect(inbox.filter(item => item.payload?.title === roleTitle)).toHaveLength(1);
    const roleLink = page.getByRole("link").filter({ hasText: roleTitle });
    await expect(roleLink.getByText(roleContent, { exact: true })).toBeVisible();
    await expect(roleLink.locator("img")).toHaveCount(0);
    const roleRead = page.waitForResponse(response =>
      new URL(response.url()).pathname === "/api/v1/notifications/" + inbox.find(item => item.payload?.title === roleTitle)!.id &&
      response.request().method() === "PATCH" && response.ok());
    await roleLink.click();
    await roleRead;
    await expect(page).toHaveURL(url => url.pathname === path);
    await expect(page.getByText(body, { exact: true }).first()).toBeVisible();

    await test.step("主题在预览后失效时拒发，收件人和原稿可继续编辑", async () => {
      const message = [
        "本周读书会改为线上进行。",
        "周六 20:00 开始，建议提前十分钟入场。",
        "请准备《边城》的前五章。",
        "可以分享一段自己喜欢的文字。",
        "如果临时有事，可在下次活动再参加。",
        "阅读笔记请自行留存，感谢理解。",
      ].join("\n");
      const draft = await edit(admin, closingTitle, message, "指定用户");
      await addRecipient(draft, run.credentials.E2E_USERNAME);
      const target = draft.getByRole("textbox", { name: "关联主题帖", exact: true });
      await target.fill(`https://wenyou.site${path}?subthread=${subthreadId}`);
      await draft.getByRole("button", { name: "关联所在主题帖", exact: true }).press("Enter", { timeout: 10_000 });
      await expect(target).toHaveValue(threadId);
      const review = await preview(draft, topic, path);

      // 只操作当前隔离账号刚刚发布并成功访问的主题，删除前核对路由、标题与所有者入口。
      await expect(page).toHaveURL(url => url.pathname === path);
      await page.goto(path + "/edit");
      await expect(page.getByLabel("主题帖标题")).toHaveValue(topic);
      await page.getByRole("button", { name: "删除主题帖", exact: true }).click();
      const dialog = page.getByRole("alertdialog", { name: `删除「${topic}」` });
      const removed = page.waitForResponse(response => response.request().method() === "DELETE" &&
        new URL(response.url()).pathname === "/api/v1" + path);
      await dialog.getByRole("button", { name: "删除主题帖", exact: true }).click();
      expect((await removed).ok()).toBe(true);
      await expect(page).toHaveURL(url => url.pathname === "/");

      const rejected = admin.waitForResponse(response => response.request().method() === "POST" &&
        new URL(response.url()).pathname === "/api/v1/admin/notifications/system");
      await review.getByRole("button", { name: "确认发送" }).click();
      const response = await rejected;
      expect(response.ok()).toBe(false);
      expect((await response.json()).code).toBe(40402);
      await expect(target).toHaveAccessibleDescription(/主题帖不可用/);
      await expect(target).toBeFocused();
      await expect(draft.getByLabel("标题", { exact: true })).toHaveValue(closingTitle);
      await expect(draft.getByLabel("正文", { exact: true })).toHaveValue(message);
      await expect(draft.getByRole("list", { name: "已选收件人" }).getByRole("listitem")).toHaveCount(1);
      const expired = await openInbox(page);
      expect(expired.some(item => item.payload?.title === closingTitle)).toBe(false);
      for (const prior of [title, roleTitle]) {
        expect(expired.find(item => item.payload?.title === prior)?.target).toMatchObject({
          kind: "none", state: "CONTENT_DELETED", threadId: null,
        });
        const old = page.getByText(prior, { exact: true }).locator("xpath=ancestor::div[1]");
        await expect(old.getByText("主题帖不可用", { exact: true })).toBeVisible();
        await expect(old.getByRole("link")).toHaveCount(0);
        await expect(old.getByText("标为已读", { exact: true })).toHaveCount(0);
      }
      await capture(page.getByText(title, { exact: true }).locator("xpath=ancestor::div[1]"), "unavailable");

      // 实际按下再释放，确保清除按钮不会在按下时移出点击位置。
      await draft.getByRole("button", { name: "清除关联主题帖", exact: true }).click({ timeout: 10_000 });
      await expect(target).toHaveValue("");
      await expect(target).toBeFocused();
      await draft.getByRole("button", { name: "预览通知" }).click();
      await expect(review.getByText("预计 1 人")).toBeVisible();
      await expect(review.getByRole("link")).toHaveCount(0);
      await review.getByRole("button", { name: "确认发送" }).click();
      await expect(admin.getByRole("row").filter({ hasText: closingTitle }).getByText("未读", { exact: true })).toBeVisible();
      const posted = (await openInbox(page)).filter(item => item.payload?.title === closingTitle);
      expect(posted).toHaveLength(1);
      expect(posted[0]).toMatchObject({ content: message, isRead: false, target: { state: "NO_TARGET", kind: "none" } });
      const item = page.getByText(closingTitle, { exact: true }).locator("xpath=ancestor::div[1]");
      await expect(item).toBeVisible();
      await expect(item.getByRole("link")).toHaveCount(0);
      await item.getByRole("button", { name: "展开全文" }).press("Enter");
      await expect(item.getByText(message, { exact: true })).toBeVisible();
      await expect(page).toHaveURL(/\/notifications$/);
      await capture(item, "expanded-no-target");
      const size = page.viewportSize()!;
      await page.setViewportSize({ ...size, height: 320 });
      await page.evaluate(() => window.scrollTo({ top: 90, behavior: "instant" }));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
      expect(await page.evaluate(() => document.scrollingElement?.scrollTop === window.scrollY)).toBe(true);
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      await page.setViewportSize(size);
      await item.getByRole("button", { name: "收起全文" }).click();
      const notificationPath = "/api/v1/notifications/" + posted[0].id;
      const card = item.locator('xpath=ancestor::div[button[@aria-label="删除通知"]][1]');
      const trigger = card.getByRole("button", { name: "删除通知" });
      const confirmation = page.getByRole("alertdialog", { name: "删除这条通知？" });
      let deletes = 0;
      let receipts = 0;
      page.on("request", request => {
        if (new URL(request.url()).pathname !== notificationPath) return;
        if (request.method() === "DELETE") deletes++;
        if (request.method() === "PATCH") receipts++;
      });
      await trigger.press("Enter");
      await expect(confirmation).toBeVisible();
      await expect(item.locator("button", { hasText: "标为已读" })).toBeDisabled();
      await capture(confirmation, "delete-confirm");
      await confirmation.getByRole("button", { name: "取消" }).click();
      await expect(trigger).toBeFocused();
      await expect(item.getByRole("button", { name: "标为已读" })).toBeEnabled();
      expect([deletes, receipts]).toEqual([0, 0]);
      const readReceipt = page.waitForResponse(result => result.request().method() === "PATCH" &&
        new URL(result.url()).pathname === notificationPath);
      await item.getByRole("button", { name: "标为已读" }).click();
      expect((await readReceipt).ok()).toBe(true);
      expect((await openInbox(page)).find(record => record.id === posted[0].id)?.isRead).toBe(true);
      await expect(item.getByRole("button", { name: "标为已读" })).toHaveCount(0);

      await trigger.click();
      const deletion = page.waitForResponse(result => result.request().method() === "DELETE" &&
        new URL(result.url()).pathname === notificationPath);
      await confirmation.getByRole("button", { name: "删除", exact: true }).press("Enter");
      expect((await deletion).ok()).toBe(true);
      await expect(item).toHaveCount(0);
      expect((await openInbox(page)).some(record => record.id === posted[0].id)).toBe(false);
      await expect(page.getByText(title, { exact: true })).toBeVisible();
      await expect(item).toHaveCount(0);
      expect([deletes, receipts]).toEqual([1, 1]);
    });

    await admin.getByRole("tab", { name: "发送计划" }).click();
    await roleRow.getByRole("button", { name: "详情", exact: true }).click();
    await expect(detail.getByText("主题帖不可用", { exact: true })).toBeVisible();
    await expect(detail.getByRole("link")).toHaveCount(0);
    await detail.getByRole("button", { name: "关闭通知详情" }).click();

    // 新增两次成功的指定发送，拒发和计划均不应额外记为直接投递。
    const directAudits = await directAuditRows(admin);
    await expect(directAudits).toHaveCount(auditBefore + 2);
    for (const i of [0, 1]) await expect(directAudits.nth(i).getByText("已发给 1 人", { exact: true })).toBeVisible();
    await capture(directAudits.first().getByText("已发给 1 人", { exact: true }), "direct-audit");

    await admin.goto("/station/operations");
    await expect(admin.getByRole("heading", { name: "新用户注册" })).toBeVisible();
    await expect(admin.getByRole("button", { name: "保存运行设置" })).toHaveCount(0);
    await expect(admin.getByRole("button", { name: "发送邮箱验证码" })).toHaveCount(0);

    // 超级管理员既不是指定用户也不属于 USER，普通站点登录与后台 Cookie 相互独立。
    const outside = await context.newPage();
    const account = readAdminFixtures(run).accounts.find((item: { role: string }) => item.role === "SUPER_ADMIN");
    try {
      await outside.goto("/login");
      await outside.getByLabel("邮箱或用户名").fill(account.email);
      await outside.getByLabel("密码", { exact: true }).fill(account.password);
      await outside.getByRole("button", { name: "登录", exact: true }).click();
      await outside.waitForURL("/");
    } catch { throw new Error("隔离非收件人登录失败，敏感诊断已隐藏"); }
    expect((await openInbox(outside)).some(item =>
      [title, roleTitle, canceledTitle, closingTitle].includes(item.payload?.title ?? ""))).toBe(false);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
