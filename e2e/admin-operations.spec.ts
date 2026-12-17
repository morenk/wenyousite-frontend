import { expect, type Page } from "@playwright/test";
import { elevateIsolatedAdmin, loginIsolatedAdmin } from "./fixtures/admin";
import { test } from "./fixtures/isolation";

test.use({ trace: "off", screenshot: "off", video: "off", timezoneId: "Asia/Shanghai" });

async function apply(page: Page) {
  await page.getByRole("button", { name: "保存运行设置" }).click();
  const review = page.getByRole("dialog", { name: "确认运行设置" });
  await expect(review).toBeVisible();
  const response = page.waitForResponse(result =>
    result.request().method() === "PATCH" && new URL(result.url()).pathname === "/api/v1/admin/operations/settings");
  await review.getByRole("button", { name: "确认保存" }).click();
  const saved = await response;
  expect(saved.ok()).toBe(true);
  const payload = saved.request().postDataJSON();
  expect(payload.expectedUpdatedAt).toBeTruthy();
  expect(payload).not.toHaveProperty("registrationPausedUntil");
  expect(payload).not.toHaveProperty("contentWritesPausedUntil");
  await expect(review).toHaveCount(0);
}

test("超级管理员升阶确认维护公告后社区可读，关闭可记忆，清空后停止展示", async ({ page }) => {
  test.setTimeout(120_000);
  await loginIsolatedAdmin(page, "/station/operations", "SUPER_ADMIN");
  await page.getByRole("button", { name: "发送邮箱验证码", exact: true })
    .or(page.getByLabel("公告标题")).first().waitFor();
  await elevateIsolatedAdmin(page, "SUPER_ADMIN");
  const title = "临时维护 " + Date.now();
  const content = "![方案](/plan.png)\n归档位置 C:\\方案\\一";
  const local = (offset: number) => new Date(Date.now() + (480 + offset) * 60_000).toISOString().slice(0, 16);
  await page.getByLabel("公告标题").fill(title);
  await page.getByLabel("公告正文").fill(content);
  await page.getByLabel("开始", { exact: true }).fill(local(-5));
  await page.getByLabel("结束", { exact: true }).fill(local(60));
  await apply(page);
  const community = await page.context().newPage();
  try {
    await expect(page.getByText("展示中", { exact: true })).toBeVisible();
    await community.goto("/");
    const notice = community.getByRole("region", { name: "维护公告" });
    const disclosure = notice.getByRole("button", { name: title });
    await disclosure.focus();
    await community.keyboard.press("Enter");
    await expect(notice.getByText(content, { exact: true })).toBeVisible();
    await expect(notice.locator("img,a")).toHaveCount(0);
    await notice.getByRole("button", { name: "关闭维护公告" }).click();
    const meta = community.waitForResponse(response => new URL(response.url()).pathname === "/api/v1/meta");
    await community.reload();
    expect((await (await meta).json()).data.maintenanceNotice.title).toBe(title);
    await expect(notice).toHaveCount(0);
  } finally {
    await community.close();
    await page.getByRole("button", { name: "清空公告" }).click();
    await apply(page);
  }
  const cleared = page.waitForResponse(response => new URL(response.url()).pathname === "/api/v1/meta");
  await page.goto("/");
  expect((await (await cleared).json()).data.maintenanceNotice).toBeUndefined();
  await expect(page.getByRole("region", { name: "维护公告" })).toHaveCount(0);
});
