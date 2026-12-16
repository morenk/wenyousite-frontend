/** 账号设置只在确认当下尝试一次。网络失败立即反馈，重连后不可代用户重复提交。 */
export const accountWriteOptions = {
  networkMode: "always",
  retry: false,
  gcTime: 0,
} as const;
