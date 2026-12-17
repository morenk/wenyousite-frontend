/**
 * 在 queryFn 内同步读取并传入 signal，让最后一个订阅离开时 TanStack Query 能取消 GET。
 * 等当前调用栈结束再检查，跳过 React StrictMode 同步卸载并重挂时取消的第一次读取。
 * 返回原信号，已发出的请求也能随页面切换中止。
 */
export async function activeQuerySignal(signal: AbortSignal): Promise<AbortSignal> {
  await Promise.resolve();
  signal.throwIfAborted();
  return signal;
}
