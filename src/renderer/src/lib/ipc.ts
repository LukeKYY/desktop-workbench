import type { WorkbenchApi } from '@shared/ipc'

/**
 * 渲染进程访问主进程的唯一入口。
 * 统一错误归一化：IPC 抛出的 Error.message 已经过主进程清洗，可直接展示。
 */
function resolveApi(): WorkbenchApi {
  const api = (window as unknown as { workbench?: WorkbenchApi }).workbench
  if (!api) {
    throw new Error('主进程通信未就绪：请通过 Electron 启动应用，而不是浏览器')
  }
  return api
}

export const ipc: WorkbenchApi = new Proxy({} as WorkbenchApi, {
  get(_target, groupKey) {
    const api = resolveApi()
    return (api as unknown as Record<string, unknown>)[groupKey as string]
  }
})

export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    // Electron 会把主进程异常包装成 "Error invoking remote method ...: Error: xxx"
    const stripped = error.message.replace(/^Error invoking remote method '[^']+':\s*/i, '')
    return stripped.replace(/^Error:\s*/i, '')
  }
  return '操作失败'
}
