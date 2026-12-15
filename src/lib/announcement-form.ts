import { isFutureLocalMinute } from "@/lib/admin-time";
import { z } from "zod";
import { notificationParentThreadId, notificationThreadSearch, parseNotificationThreadId } from "@/lib/admin-content-reference";

export const recipientLimit = 100;
export const audienceItems = [
  { value: "DIRECT", label: "指定用户" },
  { value: "USERS", label: "普通用户" },
  { value: "ADMINS", label: "管理组" },
  { value: "ALL", label: "全站所有账号" },
] as const;

export const scheduleItems = [
  { value: "NOW", label: "尽快发送" },
  { value: "SCHEDULED", label: "定时发送" },
] as const;

const recipient = z.object({ id: z.string().regex(/^[a-z0-9]{24,26}$/), username: z.string().min(1) });
export type Recipient = z.infer<typeof recipient>;

/** 没有显式范围绝不允许回退到全站。定时按当前设备本地时区输入。 */
export const announcementSchema = z.object({
  title: z.string().trim().min(1, "请输入标题").refine(value => Array.from(value).length <= 60, "最多 60 个字符"),
  content: z.string().trim().min(1, "请输入正文").refine(value => Array.from(value).length <= 1000, "最多 1000 个字符"),
  audience: z.enum(["", "DIRECT", "USERS", "ADMINS", "ALL"]),
  recipients: z.array(recipient),
  timing: z.enum(["NOW", "SCHEDULED"]),
  scheduledAt: z.string(),
  destinationId: z.string().trim().superRefine((value, ctx) => {
    if (!value || parseNotificationThreadId(value)) return;
    ctx.addIssue({
      code: "custom",
      message: notificationParentThreadId(value) ? "仅支持跳转到主题帖" :
        notificationThreadSearch(value) ? "请从结果中选择主题帖" : "请填写站内主题帖链接或编号",
    });
  }),
}).superRefine(({ audience, recipients, timing, scheduledAt }, ctx) => {
  if (!audience) ctx.addIssue({ code: "custom", path: ["audience"], message: "请选择接收范围" });
  if (audience === "DIRECT") {
    const count = new Set(recipients.map(user => user.id)).size;
    if (!count || count !== recipients.length || count > recipientLimit) {
      ctx.addIssue({ code: "custom", path: ["recipients"], message: `请选择 1 至 ${recipientLimit} 位不同用户` });
    }
    if (timing !== "NOW") {
      ctx.addIssue({ code: "custom", path: ["timing"], message: "指定用户仅支持立即发送" });
    }
  } else if (timing === "SCHEDULED") {
    if (!isFutureLocalMinute(scheduledAt)) {
      ctx.addIssue({ code: "custom", path: ["scheduledAt"], message: "请选择未来的发送时间" });
    }
  }
});

export type AnnouncementDraft = z.infer<typeof announcementSchema>;
export const initialAnnouncement: AnnouncementDraft = {
  title: "", content: "", audience: "", recipients: [], timing: "NOW", scheduledAt: "", destinationId: "",
};

export function campaignAudience(value: AnnouncementDraft["audience"]) {
  switch (value) {
    case "ALL": return {};
    case "USERS": return { roles: ["USER" as const] };
    case "ADMINS": return { roles: ["ADMIN" as const, "SUPER_ADMIN" as const] };
    default: throw new Error("请选择接收范围");
  }
}
