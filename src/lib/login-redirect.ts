const DEFAULT_NEXT_PATH = "/";

/** 登录完成后只允许返回站内路径，避免开放重定向。 */
export function safeLoginNextPath(value: string | null | undefined) {
  return value?.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\") && !/[\t\r\n]/.test(value)
    ? value
    : DEFAULT_NEXT_PATH;
}

export function buildLoginHref(next: string) {
  return `/login?next=${encodeURIComponent(safeLoginNextPath(next))}`;
}

type AuthRoute = "/login" | "/register" | "/forgot-password" | "/reset-password";

/** 在认证步骤间只传递站内目的地，不拼接账号、邮箱或表单内容。 */
export function buildAuthHref(path: AuthRoute, next: string) {
  const safe = safeLoginNextPath(next);
  if (safe === DEFAULT_NEXT_PATH) return path;
  return path === "/login" ? buildLoginHref(safe) : `${path}?next=${encodeURIComponent(safe)}`;
}
