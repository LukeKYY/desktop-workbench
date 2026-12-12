import { BrowserWindow, app, screen, shell } from 'electron'
import { join } from 'node:path'
import { IPC } from '@shared/ipc'
import type { NavTarget } from '@shared/types'

/** electron-vite 在 dev 模式注入的渲染进程地址；打包后为空。 */
const devServerUrl = process.env['ELECTRON_RENDERER_URL']

let mainWindow: BrowserWindow | null = null
let captureWindow: BrowserWindow | null = null

function preloadPath(): string {
  return join(__dirname, '../preload/index.js')
}

function rendererFile(): string {
  return join(__dirname, '../renderer/index.html')
}

/**
 * 统一的安全策略：外部链接一律交给系统浏览器，应用内不允许跳转到非自身页面。
 * 开发模式下放行，避免影响 Vite 的热更新整页刷新。
 */
function hardenWebContents(win: BrowserWindow): void {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  if (app.isPackaged) {
    win.webContents.on('will-navigate', (event, url) => {
      if (url !== win.webContents.getURL()) event.preventDefault()
    })
  }
}

export function createMainWindow(): BrowserWindow {
  if (mainWindow && !mainWindow.isDestroyed()) return mainWindow

  // 按主屏可用工作区收敛尺寸：小屏笔记本上窗口大于屏幕会导致标题栏按钮被裁掉
  const workArea = screen.getPrimaryDisplay().workAreaSize
  const width = Math.min(1200, Math.max(880, workArea.width - 80))
  const height = Math.min(820, Math.max(560, workArea.height - 80))

  const win = new BrowserWindow({
    width,
    height,
    minWidth: 880,
    minHeight: 560,
    show: false,
    frame: false,
    backgroundColor: '#FAF9F6',
    title: '个人复利工作台',
    icon: join(__dirname, '../../resources/icon.png'),
    webPreferences: {
      preload: preloadPath(),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  })

  hardenWebContents(win)

  // 开发模式下把渲染进程的报错转发到终端，避免必须打开 DevTools 才能看到问题
  if (devServerUrl) {
    win.webContents.on('console-message', (_event, level, message, line, sourceId) => {
      console.log(`[renderer:${level}] ${message} (${sourceId}:${line})`)
    })
    win.webContents.on('did-fail-load', (_event, code, description, url) => {
      console.error(`[renderer] 加载失败 ${code} ${description} ${url}`)
    })
  }

  // 显式 focus：无边框窗口在部分 Windows 环境下只 show 不 focus 时，
  // 第一次点击会被用来激活窗口，表现为输入框点不进去
  win.once('ready-to-show', () => {
    win.show()
    win.focus()
  })
  win.on('closed', () => {
    mainWindow = null
  })

  if (devServerUrl) void win.loadURL(devServerUrl)
  else void win.loadFile(rendererFile())

  mainWindow = win
  return win
}

export function getMainWindow(): BrowserWindow | null {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
}

function createCaptureWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 680,
    height: 152,
    resizable: false,
    movable: true,
    frame: false,
    show: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: '#FAF9F6',
    webPreferences: {
      preload: preloadPath(),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  })

  hardenWebContents(win)

  // 失焦即收起，符合「随手记一下就走」的定位；调试工具打开时不收起。
  win.on('blur', () => {
    if (!win.webContents.isDevToolsOpened()) win.hide()
  })
  win.on('closed', () => {
    captureWindow = null
  })

  if (devServerUrl) void win.loadURL(`${devServerUrl}#capture`)
  else void win.loadFile(rendererFile(), { hash: 'capture' })

  captureWindow = win
  return win
}

export function toggleCaptureWindow(): void {
  const win = captureWindow ?? createCaptureWindow()

  if (win.isVisible()) {
    win.hide()
    return
  }

  win.show()
  win.focus()
}

export function hideCaptureWindow(): void {
  captureWindow?.hide()
}

/** 唤起主窗口，可选地切换到指定视图。 */
export function showMainWindow(target?: NavTarget): void {
  const win = getMainWindow() ?? createMainWindow()

  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()

  if (target) {
    const send = (): void => win.webContents.send(IPC.app.navigate, target)
    // 窗口刚创建时渲染进程尚未就绪，等首帧后再下发导航指令
    if (win.webContents.isLoading()) win.webContents.once('did-finish-load', send)
    else send()
  }
}
