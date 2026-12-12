import { globalShortcut } from 'electron'

/** 唯一的全局快捷键：任何界面下都能三秒内记下一条东西。 */
const CAPTURE_ACCELERATOR = 'CommandOrControl+Shift+Space'

export function registerGlobalShortcuts(onCapture: () => void): void {
  const registered = globalShortcut.register(CAPTURE_ACCELERATOR, onCapture)
  if (!registered) {
    // 被其它软件占用时降级：不影响应用其余能力，但需要让人知道
    console.warn(`[shortcut] ${CAPTURE_ACCELERATOR} 注册失败，可能已被其它程序占用`)
  }
}

export function unregisterGlobalShortcuts(): void {
  globalShortcut.unregisterAll()
}
