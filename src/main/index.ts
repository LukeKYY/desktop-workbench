import { BrowserWindow, app, session } from 'electron'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeDb, getDb } from './db'
import { registerIpcHandlers } from './ipc'
import { importLegacyData, resolvePortableDataDir } from './portable'
import { startSchedulers, stopSchedulers } from './scheduler'
import { registerGlobalShortcuts, unregisterGlobalShortcuts } from './shortcuts'
import { createTray, destroyTray } from './tray'
import { initUpdater } from './updater'
import { createMainWindow, showMainWindow, toggleCaptureWindow } from './window'

// Windows 通知与任务栏归组需要固定的 AppUserModelId
const APP_ID = 'com.kyy.desktop-workbench'

/**
 * 便携模式必须在 ready 之前完成：单实例锁、数据库、缓存都挂在 userData 下，
 * 一旦 ready 之后再改路径就会分裂成两个数据目录。
 */
const portableDataDir = resolvePortableDataDir()
if (portableDataDir) {
  importLegacyData(portableDataDir)
  app.setPath('userData', portableDataDir)
  // Chromium 的缓存与索引放到系统临时目录，避免便携目录里混进一堆 Cache 文件夹
  app.setPath('sessionData', join(tmpdir(), 'desktop-workbench-cache'))
  console.log('[portable] 数据目录', portableDataDir)
}

/**
 * 只在打包后启用 CSP：开发模式下 Vite 与 React Fast Refresh 需要内联脚本，
 * 生产环境必须收紧到最小集合。
 */
function applyContentSecurityPolicy(): void {
  // 开发模式下页面由 Vite 提供，React Fast Refresh 依赖内联脚本，不能套用生产 CSP。
  // 用 dev server 地址判断而不是 app.isPackaged，避免不同启动方式下判定漂移。
  if (process.env['ELECTRON_RENDERER_URL']) return

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:"
        ]
      }
    })
  })
}

// 单实例：第二次启动只唤起已有窗口，避免两个进程同时写同一个 SQLite 文件
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => showMainWindow())

  app
    .whenReady()
    .then(() => {
      app.setAppUserModelId(APP_ID)
      applyContentSecurityPolicy()

      // 先完成建库与迁移，保证任何 IPC 到达时数据层已就绪
      getDb()
      registerIpcHandlers()
      createMainWindow()
      createTray()
      registerGlobalShortcuts(() => toggleCaptureWindow())
      startSchedulers()
      initUpdater()

      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
      })
    })
    .catch((error) => {
      console.error('[main] 启动失败', error)
      app.quit()
    })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('will-quit', () => {
    stopSchedulers()
    unregisterGlobalShortcuts()
    destroyTray()
    closeDb()
  })
}
