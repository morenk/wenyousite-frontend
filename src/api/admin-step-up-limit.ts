import { API_ERROR_CODE } from "@/api/errors";

/** 只采用当前升阶窗口内的秒数。旧服务可能返回毫秒，不能据此长时间锁住验证。 */
export class AdminStepUpLimit extends Error {
  readonly code = API_ERROR_CODE.RATE_LIMITED;
  readonly retryAt?: string;

  constructor(header: string | null) {
    super("请求过于频繁，请稍后再试");
    const seconds = header && /^[1-9]\d?$/.test(header) ? Number(header) : 0;
    if (seconds > 0 && seconds <= 60) this.retryAt = new Date(Date.now() + seconds * 1000).toISOString();
  }
}
