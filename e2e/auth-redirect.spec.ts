import { expect } from "@playwright/test";
import { test } from "./fixtures/isolation";

test.describe("匿名登录回跳", () => {
  test("受保护页面保留完整 pathname、query 和 hash", async ({ page }) => {
    await page.goto("/bookmarks?folder=folder-1#saved");

    await expect(page).toHaveURL((url) => (
      url.pathname === "/login"
      && url.searchParams.get("next") === "/bookmarks?folder=folder-1#saved"
    ));
    await expect(page.getByText("登录温油站", { exact: true })).toBeVisible();
  });

  test("公开页登录入口复用同一返回地址规则", async ({ page }) => {
    await page.goto("/moments?source=navigation#following");
    await page.getByRole("tab", { name: "关注" }).click();
    await page.getByRole("button", { name: "登录" }).click();

    await expect(page).toHaveURL((url) => (
      url.pathname === "/login"
      && url.searchParams.get("next") === "/moments?source=navigation#following"
    ));
  });

  test("游客停留在消息，登录与注册可来回切换且保留消息筛选", async ({ page }) => {
    await page.goto("/notifications?type=reply#inbox");
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: "消息" })).toBeVisible();
    await expect(main.getByRole("button", { name: "全部已读" })).toHaveCount(0);
    await main.getByRole("link", { name: "登录", exact: true }).click();
    await main.getByRole("link", { name: "注册账号" }).click();
    await expect(page).toHaveURL((url) => url.pathname === "/register"
      && url.searchParams.get("next") === "/notifications?type=reply#inbox");
    await main.getByRole("link", { name: "返回登录" }).click();
    await expect(page).toHaveURL((url) => url.pathname === "/login"
      && url.searchParams.get("next") === "/notifications?type=reply#inbox");
  });
});
