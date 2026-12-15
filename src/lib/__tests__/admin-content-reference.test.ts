import { describe, expect, test } from "vitest";
import { notificationParentThreadId, notificationThreadSearch, parseAdminContentReference, parseNotificationThreadId } from "@/lib/admin-content-reference";

describe("parseAdminContentReference", () => {
  test("裸编号沿用当前选择的目标类型", () => {
    expect(parseAdminContentReference("  post-1  ", "post")).toEqual({
      type: "post",
      id: "post-1",
    });
  });

  test("从主题帖与楼层链接识别实际处置目标", () => {
    expect(parseAdminContentReference("https://wenyou.site/threads/thread-1", "post")).toEqual({
      type: "thread",
      id: "thread-1",
    });
    expect(parseAdminContentReference("/threads/thread-1?post=floor-2", "thread")).toEqual({
      type: "post",
      id: "floor-2",
    });
    expect(
      parseAdminContentReference(
        "/threads/thread-1/posts/floor-2/replies?post=reply-3",
        "thread",
      ),
    ).toEqual({ type: "post", id: "reply-3" });
  });

  test("从动态链接优先识别精确评论或回复", () => {
    expect(parseAdminContentReference("/moments/moment-1", "thread")).toEqual({
      type: "moment",
      id: "moment-1",
    });
    expect(
      parseAdminContentReference(
        "/moments/moment-1?comment=comment-1&reply=reply-1#moment-comment-reply-1",
        "moment",
      ),
    ).toEqual({ type: "moment_comment", id: "reply-1" });
  });

  test("空值与非站内内容链接不会生成目标", () => {
    expect(parseAdminContentReference("", "moment")).toBeNull();
    expect(parseAdminContentReference("https://example.com/not-content", "moment")).toBeNull();
  });
});

describe("站内内容坐标限制", () => {
  test.each([
    "https://example.com/threads/thread-1",
    "https://wenyou.site@example.org/threads/thread-1",
    "//example.com/threads/thread-1",
    "https://wenyou.site.evil.invalid/threads/other",
    "/threads/%E4",
    "/threads/%2Fother",
    "/other/threads/thread-1",
    "/threads/thread-1/other",
  ])("拒绝站外或畸形输入 %s", (value) => {
    expect(parseAdminContentReference(value, "thread")).toBeNull();
  });
});

describe("通知目标", () => {
  const id = "ck106mv4f000001l9b8nf6s98";
  test.each([id, ` /threads/${id}/ `, `https://www.wenyou.site/threads/${id}`,
    `https://wenyou.site/threads/${id}?order=NEWEST`, `${window.location.origin}/threads/${id}`])(
    "支持裸 ID 和主题链接 %s", input => expect(parseNotificationThreadId(input)).toBe(id),
  );
  test.each(["", "09", id.toUpperCase(), `https://wenyou.site@evil.invalid/threads/${id}`,
    `https://evil.invalid/threads/${id}`, `http://wenyou.site/threads/${id}`, `//wenyou.site/threads/${id}`,
    `/moments/${id}`, `/threads/${id}?post=${id}`, `/threads/${id}?order=NEWEST&order=OLDEST`,
    `/threads/${id}/posts/${id}/replies`, `/threads/x/%2E%2e/${id}`, `/threads/${id}#comment`,
    `/threads/${id}/edit`, `/threads/${id}?order=invalid`])(
    "拒绝站外、畸形和不支持的目标 %s", input => expect(parseNotificationThreadId(input)).toBeNull(),
  );
});

describe("通知关联复制链接的所属主题", () => {
  const id = "ck106mv4f000001l9b8nf6s98";
  const child = "ck106mv4f000001l9b8nf6s99";
  const base = `https://wenyou.site/threads/${id}`;
  const replies = `${base}/posts/ck106mv4f000001l9b8nf6s96/replies`;
  test.each([`${base}?post=${child}`, `${base}?subthread=${child}`, `/threads/${id}?post=${child}`,
    `${replies}?post=${child}`])(
    "仅手动关联所属主题，不查询原链接 %s", value => {
      expect(parseNotificationThreadId(value)).toBeNull();
      expect(notificationThreadSearch(value)).toBe("");
      expect(notificationParentThreadId(value)).toBe(id);
    },
  );
  test.each([
    id, `${id}?post=${child}`, base, `${base}?subthread=`, `${base}?post=invalid`,
    `${base}?post=${child}#next`, `${base}?post=${child}&extra=1`,
    `${base}?post=${child}&post=${child}`, `${base}?post=${child}&subthread=${child}`,
    `${base}?subthread=${child}&order=NEWEST`, `${base}?token=${child}`,
    `${base}/edit?post=${child}`, `/threads/join-by-link/${id}?post=${child}`,
    `https://example.invalid/threads/${id}?post=${child}`, `https://x@wenyou.site/threads/${id}?post=${child}`,
    `${replies}?subthread=${child}`, `${replies}?post=invalid`, `${replies}?post=${child}&post=${child}`,
    `${replies}?post=${child}&unknown=1`, `${replies}?post=${child}#fragment`,
    `${base}/posts/invalid/replies?post=${child}`, `${base}/posts/${child}?post=${child}`,
    `https://example.invalid/threads/${id}/posts/${id}/replies?post=${child}`,
    `/threads/invalid?subthread=${child}`, `/moments/${id}?post=${child}`,
  ])("无关联动作 %s", value => expect(notificationParentThreadId(value)).toBeNull());
});

describe("通知选帖搜索", () => {
  test.each(["今晚读什么？", "谁来参加?", "Q&A 答疑", "100% 完成", "周日 / 周六", "今天吗？！"])(
    "允许实际标题的标点 %s", value => expect(notificationThreadSearch(value)).toBe(value),
  );
  test.each(["V2.1 更新", "答疑: 登录", "答疑：登录", "Q: July", "版本 1.2.3"])("允许普通标题 %s", title => {
    expect(notificationThreadSearch(`  ${title}  `)).toBe(title);
  });

  test.each([
    "", "https://example.invalid", "https：／／example.invalid", "wenyou.site", "127.0.0.1", "/threads/id",
    "负责人 sample@example.invalid", "Bearer placeholder", "token: example", "密码：示例", "name:example", "报名?next", "q=活动", "报名 /threads/示例",
    "token?key=123", "https：／／站点。示例／路径", "%2Fabc", "活动&token", "a/b", "user@localhost",
    "data:text", "ftp: example", "secret=value", "a".repeat(24), "字".repeat(101),
  ])("不把链接、凭据或无效词发往检索 %s", value => {
    expect(notificationThreadSearch(value)).toBe("");
  });
});
