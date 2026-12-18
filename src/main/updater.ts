import { BrowserWindow, app } from 'electron'
import { autoUpdater } from 'electron-updater'
import { IPC } from '@shared/ipc'
import type { UpdaterState } from '@shared/types'
import { isPortableRun } from './portable'

/**
 * 自动更新。
 *
 * 只对安装版生效：便携版的 exe 是用户自己拷来拷去的，主进程没有权限也没有必要
 * 去替换它，界面会提示手动更新。
 */
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000
const FIRST_CHECK_DELAY_MS = 8 * 1000

let state: UpdaterState = {
  phase: 'idle',
  currentVersion: app.getVersion(),
  version: null,
  percent: null,
  message: null
}

let started = false

function setState(patch: Partial<UpdaterState>): void {
  state = { ...state, ...patch }
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.updater.state, state)
  }
}

export function getUpdaterState(): UpdaterState {
  return state
}

function updatesUnavailableReason(): string | null {
  if (!app.isPackaged) return '开发模式不检查更新'
  if (isPortableRun()) return '便携版请手动替换 exe 更新'
  return null
}

export function initUpdater(): void {
  if (started) return
  started = true

  const reason = updatesUnavailableReason()
  if (reason) {
    setState({ phase: 'disabled', message: reason })
    return
  }

  autoUpdater.autoDownload = true
  // 下载完成后不打断当前工作，退出应用时再装
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.logger = null

  autoUpdater.on('checking-for-update', () => setState({ phase: 'checking', message: null }))
  autoUpdater.on('update-available', (info) =>
    setState({ phase: 'available', version: info.version, message: null })
  )
  autoUpdater.on('update-not-available', () =>
    setState({ phase: 'idle', version: null, percent: null, message: null })
  )
  autoUpdater.on('download-progress', (progress) =>
    setState({ phase: 'downloading', percent: Math.round(progress.percent) })
  )
  autoUpdater.on('update-downloaded', (info) =>
    setState({ phase: 'downloaded', version: info.version, percent: 100, message: null })
  )
  autoUpdater.on('error', (error) => setState({ phase: 'error', message: error.message }))

  setTimeout(() => {
    void checkForUpdates()
  }, FIRST_CHECK_DELAY_MS)

  const timer = setInterval(() => {
    void checkForUpdates()
  }, CHECK_INTERVAL_MS)
  timer.unref()
}

export async function checkForUpdates(): Promise<UpdaterState> {
  const reason = updatesUnavailableReason()
  if (reason) {
    setState({ phase: 'disabled', message: reason })
    return state
  }

  // 检查中或正在下载时不重复触发，避免并发写临时文件
  if (state.phase === 'checking' || state.phase === 'downloading') return state

  try {
    await autoUpdater.checkForUpdates()
  } catch (error) {
    setState({ phase: 'error', message: error instanceof Error ? error.message : '检查更新失败' })
  }
  return state
}

export function installUpdate(): void {
  if (state.phase !== 'downloaded') return
  // 静默安装（true）：NSIS 走原地升级，不弹安装向导，也不给用户改目录的机会，
  // 保证是覆盖式更新而不是装出第二份
  autoUpdater.quitAndInstall(true, true)
}
