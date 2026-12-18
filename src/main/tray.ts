import { Menu, Tray, app, nativeImage } from 'electron'
import { join } from 'node:path'
import { checkForUpdates } from './updater'
import { showMainWindow, toggleCaptureWindow } from './window'

let tray: Tray | null = null

/** 开发态读工程目录，打包后读 resources 目录。 */
function resolveIcon(): Electron.NativeImage {
  const candidates = [
    join(process.resourcesPath, 'icon.png'),
    join(__dirname, '../../resources/icon.png')
  ]

  for (const candidate of candidates) {
    const image = nativeImage.createFromPath(candidate)
    if (!image.isEmpty()) return image
  }
  return nativeImage.createEmpty()
}

export function createTray(): void {
  if (tray) return

  const icon = resolveIcon()
  if (icon.isEmpty()) {
    console.warn('[tray] 未找到图标，托盘不可用')
    return
  }

  tray = new Tray(icon.resize({ width: 16, height: 16 }))
  tray.setToolTip('个人复利工作台')

  const menu = Menu.buildFromTemplate([
    { label: '打开今日', click: () => showMainWindow('today') },
    { label: '打开收件箱', click: () => showMainWindow('inbox') },
    { label: '快速捕获', accelerator: 'Ctrl+Shift+Space', click: () => toggleCaptureWindow() },
    { type: 'separator' },
    { label: '检查更新', click: () => void checkForUpdates() },
    { label: '退出', click: () => app.quit() }
  ])

  tray.setContextMenu(menu)
  tray.on('click', () => showMainWindow())
}

export function destroyTray(): void {
  tray?.destroy()
  tray = null
}
