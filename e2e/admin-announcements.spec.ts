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

async function openInbox(page: Page) {
  const loaded = page.waitForResponse(response =>
    new URL(response.url()).pathname === "/api/v1/notifications" && response.request().method() === "GET" && response.ok());
  await page.goto("/notifications");
  return (await (await loaded).json()).data as {
    id: string; content: string | null; payload?: { title?: string }; isRead: boolean;
    target: { state: string; kind: string; threadId: string | null };
  }[];
}

test("真实站内通知从后台指定、定时取消和角色发送到收件箱，关联主题帖可达", async ({
  page, browser, isolationNetwork,
}) => {
  test.setTimeout(210_000);
  const run = await requireIsolationRunner();
  const context = await browser.newContext({
    baseURL: process.env.E2E_BASE_URL, proxy: { server: isolationNetwork.origin }, serviceWorkers: "block",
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
    const suffix = Date.now();
    const topic = "读书会报名 " + suffix;
    const body = "活动时间及规则见本帖。";
    const title = "开放报名 " + suffix;
    const content = "第一场活动开始报名。\n请查看主题帖。";
    const roleContent = "![方案](/plan.png)\n归档位置 C:\\方案\\一";
    const roleTitle = "普通用户邀请 " + suffix;
    const canceledTitle = "活动预告 " + suffix;
    await loginAsE2eUser(page);
    await openFreshThreadDraft(page);
    await page.getByLabel("主题帖标题").fill(topic);
    await page.locator(".ProseMirror").fill(body);
    await page.getByRole("button", { name: "发布", exact: true }).click();
    await page.waitForURL(url => /^\/threads\/[a-z0-9]{24,26}$/.test(url.pathname));
    const path = new URL(page.url()).pathname;
    const threadId = path.split("/").at(-1);

    await loginIsolatedAdmin(admin, "/station/announcements");
    const direct = await edit(admin, title, content, "指定用户");
    await direct.getByLabel("关联主题帖").fill(`https://wenyou.site${path}`);
    try {
      await direct.getByLabel("收件人").fill(run.credentials.E2E_USERNAME);
      await direct.getByRole("button", { name: `添加 ${run.credentials.E2E_USERNAME}`, exact: true }).click();
    } catch { throw new Error("隔离收件人检索失败，敏感诊断已隐藏"); }
    const capture = (item: Locator, label: string) => item.screenshot({
      path: `.artifacts/admin/evidence/${run.manifest.runId}/${label}.png`, animations: "disabled",
    });
    const directReview = await preview(direct, topic, path);
    // 截取纯虚构内容区域，不记录登录资料、收件账号或完整页面。
    await capture(directReview.getByRole("article"), "direct-review");
    await expect(directReview.getByText("预计 1 人")).toBeVisible();
    await directReview.getByRole("button", { name: "确认发送" }).click();
    const receipt = admin.getByRole("row").filter({ hasText: title });
    await expect(receipt.getByText("未读", { exact: true })).toBeVisible();

    const received = (await openInbox(page)).filter(item => item.payload?.title === title);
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

    const canceled = await edit(admin, canceledTitle, content, "普通用户");
    await selectOption(admin, "发送方式", "定时发送");
    await canceled.getByLabel("发送时间").fill("2050-03-02T12:00");
    await canceled.getByRole("button", { name: "预览通知" }).click();
    await admin.getByRole("dialog", { name: "核对通知" }).getByRole("button", { name: "确认定时发送" }).click();
    const cancelRow = admin.getByRole("row").filter({ hasText: canceledTitle });
    await cancelRow.getByRole("button", { name: "取消", exact: true }).click();
    await admin.getByRole("alertdialog").getByRole("button", { name: "确认取消" }).click();
    await expect(cancelRow.getByText("已取消")).toBeVisible();

    const group = await edit(admin, roleTitle, roleContent, "普通用户");
    await group.getByLabel("关联主题帖").fill(topic);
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
    await roleLink.click();
    await expect(page).toHaveURL(url => url.pathname === path);
    await expect(page.getByText(body, { exact: true }).first()).toBeVisible();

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
      [title, roleTitle, canceledTitle].includes(item.payload?.title ?? ""))).toBe(false);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
