import { describe, expect, test } from "vitest";
import { announcementSchema, campaignAudience, initialAnnouncement } from "@/lib/announcement-form";

const one = { id: "ck106mv4f000001l9b8nf6s99", username: "小明" };
const draft = { ...initialAnnouncement, title: " 活动 ", content: " 今日报名 ", audience: "DIRECT", recipients: [one] };

describe("通知接收范围", () => {
  test("仅明确选择全站允许空条件，指定用户不得传给计划", () => {
    expect(() => campaignAudience("DIRECT")).toThrow();
    expect(() => campaignAudience("")).toThrow();
    expect(campaignAudience("USERS")).toEqual({ roles: ["USER"] });
    expect(campaignAudience("ADMINS")).toEqual({ roles: ["ADMIN", "SUPER_ADMIN"] });
    expect(campaignAudience("ALL")).toEqual({});
    expect(announcementSchema.safeParse({ ...draft, audience: "" }).success).toBe(false);
  });

  test("指定发送不能用空数组、非法 ID、重复 ID 或无效时间绕过范围", () => {
    for (const patch of [
      { recipients: [] },
      { recipients: [one, one] },
      { recipients: [{ ...one, id: " " }] },
      { timing: "SCHEDULED", scheduledAt: "2050-01-01T12:00" },
      { audience: "USERS", timing: "SCHEDULED", scheduledAt: "2050-02-30T12:00" },
    ]) expect(announcementSchema.safeParse({ ...draft, ...patch }).success).toBe(false);
  });

  test("指定发送上限 100 人，标题正文去首尾空格", () => {
    const recipients = Array.from({ length: 101 }, (_, i) => ({ ...one, id: String(i).padStart(25, "a") }));
    expect(announcementSchema.safeParse({ ...draft, recipients }).success).toBe(false);
    expect(announcementSchema.parse({ ...draft, recipients: recipients.slice(0, 100) })).toMatchObject({ title: "活动", content: "今日报名" });
  });
});
