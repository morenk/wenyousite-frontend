import type { AdminContentType } from "@/api/admin-types";
import { INTERNAL_REFERENCE_PRODUCTION_ORIGIN } from "@/lib/internal-reference";

export interface AdminContentReference {
  type: AdminContentType;
  id: string;
}

const identifier = /^[a-zA-Z0-9_-]+$/;
const threadIdentifier = /^[a-z0-9]{24,26}$/;

/** 只接受本站完整链接或根相对路径，拒绝带凭据、路径穿越和含混的坐标。 */
function asUrl(value: string) {
  if (!/^(?:https?:\/\/[^/]+)?\/(?:threads|moments)\//i.test(value) ||
    /[\s\\]/.test(value) || /\/(?:\.|%2e){1,2}(?:\/|$)/i.test(value)) return null;
  try {
    const url = new URL(value, INTERNAL_REFERENCE_PRODUCTION_ORIGIN);
    if (url.username || url.password) return null;
    if (url.origin !== INTERNAL_REFERENCE_PRODUCTION_ORIGIN && url.origin !== "https://www.wenyou.site" &&
      (typeof window === "undefined" || url.origin !== window.location.origin)) return null;
    const segments = url.pathname.replace(/\/$/, "").slice(1).split("/").map(decodeURIComponent);
    if (!segments.every(segment => identifier.test(segment))) return null;
    if ([...url.searchParams.keys()].some(key => url.searchParams.getAll(key).length !== 1)) return null;
    return { segments, params: url.searchParams, hash: url.hash };
  } catch {
    return null;
  }
}

/** 通知只支持主题本身，不能把具体楼层或讨论链接静默改成另一个目标。 */
export function parseNotificationThreadId(value: string): string | null {
  const normalized = value.trim();
  if (threadIdentifier.test(normalized)) return normalized;
  const route = asUrl(normalized);
  if (!route || route.segments.length !== 2 || route.segments[0] !== "threads" || route.hash) return null;
  const order = route.params.get("order");
  if ([...route.params.keys()].some(key => key !== "order") ||
    (order !== null && order !== "OLDEST" && order !== "NEWEST")) return null;
  const id = route.segments[1];
  return threadIdentifier.test(id) ? id : null;
}

/** App 复制的正文与楼层链接只能提供待确认的所属主题，不保留原坐标。 */
export function notificationParentThreadId(value: string): string | null {
  const parts = value.trim().split("?");
  if (parts.length !== 2 || !/^(?:post|subthread)=[a-z0-9]{24,26}$/.test(parts[1])) return null;
  const parent = parts[1].startsWith("post=")
    ? parts[0].replace(/\/posts\/[a-z0-9]{24,26}\/replies$/, "")
    : parts[0];
  const id = parseNotificationThreadId(parent);
  return id && parent.endsWith(`/threads/${id}`) ? id : null;
}

/** 标题可包含版本号和冒号。只对筛选做全角归一，不把链接、坐标或凭据片段送进查询串。 */
export function notificationThreadSearch(value: string) {
  const term = value.trim();
  if (!term || Array.from(term).length > 100 || parseNotificationThreadId(term)) return "";
  const text = term.normalize("NFKC");
  // 仅排除能判定为普通标题的标点。查询参数、路径、编码片段和未知组合仍不外发。
  const plain = text.replace(/[!?。…]+$/, "").replace(/\bQ&A\b/gi, "QA")
    .replace(/(\d)%(?=\s|$)/g, "$1").replace(/\s\/(?=\s)/g, " ");
  if (!plain.trim() || /[\\/@?&=%#]/.test(plain) || /[a-z0-9_-]{20,}/i.test(text) ||
    /\b\d{1,3}(?:\.\d{1,3}){3}\b/.test(text) || text.replace(/(\d)\.(?=\d)/g, "$1").includes(".") ||
    /(?:\b(?:https?|wss?|file|data|javascript|mailto|tel|ftp)\s*:|[a-z0-9+.-]+\s*:\S)/i.test(text) ||
    /(?:\b(?:bearer|basic|authorization|api[_ -]?key|password|passwd|token|secret|csrf|cookie|session(?:id)?)\b|密码|口令|验证码|令牌|密钥)(?:\s*:|\s+\S)/i.test(text)) return "";
  return term;
}

/** 将站内内容链接或裸编号归一为站务处置目标。 */
export function parseAdminContentReference(
  value: string,
  fallbackType: AdminContentType,
): AdminContentReference | null {
  const normalized = value.trim();
  if (identifier.test(normalized)) return { type: fallbackType, id: normalized };
  const route = asUrl(normalized);
  if (!route) return null;
  const { segments, params } = route;
  const [kind, id, child, parentPostId, replies] = segments;

  if (kind === "threads" && (segments.length === 2 ||
    (segments.length === 5 && child === "posts" && replies === "replies"))) {
    const postId = params.get("post") ?? parentPostId;
    if (postId != null) return identifier.test(postId) ? { type: "post", id: postId } : null;
    return { type: "thread", id };
  }

  if (kind === "moments" && segments.length === 2) {
    const commentId = params.get("reply") ?? params.get("comment");
    if (commentId != null) return identifier.test(commentId) ? { type: "moment_comment", id: commentId } : null;
    return { type: "moment", id };
  }
  return null;
}
