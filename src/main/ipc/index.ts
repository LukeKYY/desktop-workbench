import { ipcMain } from 'electron'
import { ZodError } from 'zod'
import { IPC } from '@shared/ipc'
import * as exportService from '../services/exportService'
import * as focusService from '../services/focusService'
import * as noteService from '../services/noteService'
import * as reportService from '../services/reportService'
import * as reviewService from '../services/reviewService'
import * as taskService from '../services/taskService'
import { writeDailyMarkdown } from '../services/vaultService'
import { getMainWindow, hideCaptureWindow } from '../window'
import {
  exportRunSchema,
  focusDiscardSchema,
  focusFinishSchema,
  focusStartSchema,
  idPayloadSchema,
  noteCreateSchema,
  noteIdPayloadSchema,
  noteQuerySchema,
  noteSaveSchema,
  noteSearchSchema,
  openFolderSchema,
  reportGenerateSchema,
  reportPeriodSchema,
  reportSaveSchema,
  reviewSaveSchema,
  statusPayloadSchema,
  taskCreateSchema,
  taskQuerySchema,
  updatePayloadSchema
} from './schemas'
import * as updater from '../updater'

/** 服务层主动抛出的、可以原样展示给用户的业务错误前缀。 */
const EXPOSABLE_PREFIXES = [
  '任务不存在',
  '专注记录不存在',
  '笔记不存在',
  '笔记标题不能为空',
  '同名笔记已存在',
  '周报周期格式',
  '今日三件已满',
  '任务标题不能为空'
]

/**
 * zod 的报错信息面向用户，其余异常一律收敛成通用文案。
 * 目的：不把 SQL 语句、文件路径这类内部细节泄露到渲染进程。
 */
function toUserMessage(error: unknown): string {
  if (error instanceof ZodError) {
    return error.issues[0]?.message ?? '参数校验失败'
  }
  if (error instanceof Error && EXPOSABLE_PREFIXES.some((p) => error.message.startsWith(p))) {
    return error.message
  }
  return '操作失败，请重试'
}

function handle<TPayload>(channel: string, handler: (payload: TPayload) => unknown): void {
  ipcMain.handle(channel, async (_event, payload: unknown) => {
    try {
      return await handler(payload as TPayload)
    } catch (error) {
      console.error(`[ipc] ${channel} 处理失败`, error)
      throw new Error(toUserMessage(error))
    }
  })
}

export function registerIpcHandlers(): void {
  handle(IPC.task.list, (payload) => taskService.listTasks(taskQuerySchema.parse(payload ?? {})))

  handle(IPC.task.create, (payload) => taskService.createTask(taskCreateSchema.parse(payload)))

  handle(IPC.task.update, (payload) => {
    const { id, patch } = updatePayloadSchema.parse(payload)
    return taskService.updateTask(id, patch)
  })

  handle(IPC.task.setStatus, (payload) => {
    const { id, status } = statusPayloadSchema.parse(payload)
    return taskService.setTaskStatus(id, status)
  })

  handle(IPC.task.remove, (payload) => {
    const { id } = idPayloadSchema.parse(payload)
    taskService.removeTask(id)
    return null
  })

  handle(IPC.task.counts, () => taskService.getTaskCounts())

  handle(IPC.focus.start, (payload) => focusService.startFocus(focusStartSchema.parse(payload)))

  handle(IPC.focus.finish, (payload) =>
    focusService.finishFocus(focusFinishSchema.parse(payload))
  )

  handle(IPC.focus.discard, (payload) => {
    const { sessionId } = focusDiscardSchema.parse(payload)
    focusService.discardFocus(sessionId)
    return null
  })

  handle(IPC.focus.overview, () => focusService.getOverview())

  handle(IPC.review.today, () => reviewService.getTodayReview())

  handle(IPC.review.save, (payload) => {
    const review = reviewService.saveReview(reviewSaveSchema.parse(payload))
    // 复盘一保存就落一份 Markdown：vault 必须随时是最新的，不能只等 23:59
    try {
      writeDailyMarkdown(review.date)
    } catch (error) {
      console.error('[vault] 日报写出失败', error)
    }
    return review
  })

  handle(IPC.note.list, (payload) => noteService.listNotes(noteQuerySchema.parse(payload ?? {})))

  handle(IPC.note.get, (payload) => {
    const { id } = noteIdPayloadSchema.parse(payload)
    return noteService.getNote(id)
  })

  handle(IPC.note.create, (payload) => noteService.createNote(noteCreateSchema.parse(payload)))

  handle(IPC.note.save, (payload) => {
    const { id, patch } = noteSaveSchema.parse(payload)
    return noteService.saveNote(id, patch)
  })

  handle(IPC.note.remove, (payload) => {
    const { id } = noteIdPayloadSchema.parse(payload)
    noteService.removeNote(id)
    return null
  })

  handle(IPC.note.search, (payload) => {
    const { keyword } = noteSearchSchema.parse(payload)
    return noteService.searchNotes(keyword)
  })

  handle(IPC.report.get, (payload) => {
    const { period } = reportPeriodSchema.parse(payload ?? {})
    return reportService.getReportDraft(period)
  })

  handle(IPC.report.generate, (payload) => {
    const { period } = reportGenerateSchema.parse(payload ?? {})
    return reportService.generateReportDraft(period)
  })

  handle(IPC.report.save, (payload) => reportService.saveReport(reportSaveSchema.parse(payload)))

  handle(IPC.export.run, (payload) => exportService.runExport(exportRunSchema.parse(payload)))

  handle(IPC.export.dirInfo, () => exportService.getExportDirInfo())

  handle(IPC.export.chooseDir, () => exportService.chooseExportDir())

  handle(IPC.export.resetDir, () => exportService.resetExportDir())

  ipcMain.on(IPC.export.openFolder, (_event, payload: unknown) => {
    const parsed = openFolderSchema.safeParse(payload)
    if (parsed.success) exportService.openExportFolder(parsed.data.folder)
  })

  ipcMain.on(IPC.export.openVault, () => exportService.openVault())

  // 窗口控制是单向指令，不需要返回值
  ipcMain.on(IPC.window.minimize, () => getMainWindow()?.minimize())
  ipcMain.on(IPC.window.toggleMaximize, () => {
    const win = getMainWindow()
    if (!win) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })
  ipcMain.on(IPC.window.close, () => getMainWindow()?.close())
  ipcMain.on(IPC.window.hideCapture, () => hideCaptureWindow())

  // 自动更新：检查是异步动作，安装是单向指令
  handle(IPC.updater.state, () => updater.getUpdaterState())
  handle(IPC.updater.check, () => updater.checkForUpdates())
  ipcMain.on(IPC.updater.install, () => updater.installUpdate())
}
