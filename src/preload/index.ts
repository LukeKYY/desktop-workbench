import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '@shared/ipc'
import type { WorkbenchApi } from '@shared/ipc'
import type { NavTarget, UpdaterState } from '@shared/types'

/**
 * 只暴露一个语义化对象，不暴露 ipcRenderer 本身。
 * 渲染进程因此无法向任意通道发消息，跨进程攻击面被限制在这份白名单内。
 */
const api: WorkbenchApi = {
  task: {
    list: (query) => ipcRenderer.invoke(IPC.task.list, query ?? {}),
    create: (input) => ipcRenderer.invoke(IPC.task.create, input),
    update: (id, patch) => ipcRenderer.invoke(IPC.task.update, { id, patch }),
    setStatus: (id, status) => ipcRenderer.invoke(IPC.task.setStatus, { id, status }),
    remove: (id) => ipcRenderer.invoke(IPC.task.remove, { id }),
    counts: () => ipcRenderer.invoke(IPC.task.counts)
  },
  focus: {
    start: (input) => ipcRenderer.invoke(IPC.focus.start, input),
    finish: (input) => ipcRenderer.invoke(IPC.focus.finish, input),
    discard: (sessionId) => ipcRenderer.invoke(IPC.focus.discard, { sessionId }),
    overview: () => ipcRenderer.invoke(IPC.focus.overview)
  },
  review: {
    today: () => ipcRenderer.invoke(IPC.review.today),
    save: (input) => ipcRenderer.invoke(IPC.review.save, input)
  },
  note: {
    list: (query) => ipcRenderer.invoke(IPC.note.list, query ?? {}),
    get: (id) => ipcRenderer.invoke(IPC.note.get, { id }),
    create: (input) => ipcRenderer.invoke(IPC.note.create, input),
    save: (id, patch) => ipcRenderer.invoke(IPC.note.save, { id, patch }),
    remove: (id) => ipcRenderer.invoke(IPC.note.remove, { id }),
    search: (keyword) => ipcRenderer.invoke(IPC.note.search, { keyword })
  },
  report: {
    get: (period) => ipcRenderer.invoke(IPC.report.get, period ? { period } : {}),
    generate: (period) => ipcRenderer.invoke(IPC.report.generate, period ? { period } : {}),
    save: (input) => ipcRenderer.invoke(IPC.report.save, input)
  },
  export: {
    run: (input) => ipcRenderer.invoke(IPC.export.run, input),
    openFolder: (folder) => ipcRenderer.send(IPC.export.openFolder, { folder }),
    openVault: () => ipcRenderer.send(IPC.export.openVault),
    dirInfo: () => ipcRenderer.invoke(IPC.export.dirInfo),
    chooseDir: () => ipcRenderer.invoke(IPC.export.chooseDir),
    resetDir: () => ipcRenderer.invoke(IPC.export.resetDir)
  },
  window: {
    minimize: () => ipcRenderer.send(IPC.window.minimize),
    toggleMaximize: () => ipcRenderer.send(IPC.window.toggleMaximize),
    close: () => ipcRenderer.send(IPC.window.close),
    hideCapture: () => ipcRenderer.send(IPC.window.hideCapture)
  },
  app: {
    onNavigate: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, target: NavTarget): void =>
        listener(target)
      ipcRenderer.on(IPC.app.navigate, handler)
      return () => {
        ipcRenderer.removeListener(IPC.app.navigate, handler)
      }
    }
  },
  updater: {
    state: () => ipcRenderer.invoke(IPC.updater.state),
    check: () => ipcRenderer.invoke(IPC.updater.check),
    install: () => ipcRenderer.send(IPC.updater.install),
    onState: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, state: UpdaterState): void =>
        listener(state)
      ipcRenderer.on(IPC.updater.state, handler)
      return () => {
        ipcRenderer.removeListener(IPC.updater.state, handler)
      }
    }
  }
}

if (process.contextIsolated) {
  contextBridge.exposeInMainWorld('workbench', api)
} else {
  // 仅在极端降级场景下发生；正常配置不会走到这里
  ;(window as unknown as { workbench: WorkbenchApi }).workbench = api
}
