import type {
  ExportDirInfo,
  ExportRequest,
  ExportResult,
  FocusFinishInput,
  FocusOverview,
  FocusSession,
  FocusStartInput,
  NavTarget,
  Note,
  NoteCreateInput,
  NotePatch,
  NoteQuery,
  NoteSummary,
  ReportDraft,
  ReportSaveInput,
  Review,
  ReviewInput,
  ReviewToday,
  Task,
  TaskCounts,
  TaskCreateInput,
  TaskPatch,
  TaskQuery,
  TaskStatus,
  UpdaterState,
  WeeklyReport
} from './types'

/**
 * IPC 通道常量的唯一定义处。
 * 好处：主进程与 preload 引用同一份常量，拼错通道名在编译期就会暴露。
 */
export const IPC = {
  task: {
    list: 'task:list',
    create: 'task:create',
    update: 'task:update',
    setStatus: 'task:set-status',
    remove: 'task:remove',
    counts: 'task:counts'
  },
  focus: {
    start: 'focus:start',
    finish: 'focus:finish',
    discard: 'focus:discard',
    overview: 'focus:overview'
  },
  review: {
    today: 'review:today',
    save: 'review:save'
  },
  note: {
    list: 'note:list',
    get: 'note:get',
    create: 'note:create',
    save: 'note:save',
    remove: 'note:remove',
    search: 'note:search'
  },
  report: {
    get: 'report:get',
    generate: 'report:generate',
    save: 'report:save'
  },
  export: {
    run: 'export:run',
    openFolder: 'export:open-folder',
    openVault: 'export:open-vault',
    dirInfo: 'export:dir-info',
    chooseDir: 'export:choose-dir',
    resetDir: 'export:reset-dir'
  },
  window: {
    minimize: 'window:minimize',
    toggleMaximize: 'window:toggle-maximize',
    close: 'window:close',
    hideCapture: 'window:hide-capture'
  },
  app: {
    navigate: 'app:navigate'
  },
  updater: {
    state: 'updater:state',
    check: 'updater:check',
    install: 'updater:install'
  }
} as const

/**
 * preload 暴露到 window.workbench 的完整契约。
 * 渲染进程只依赖这个接口，不感知 ipcRenderer 的存在。
 */
export interface WorkbenchApi {
  task: {
    list: (query?: TaskQuery) => Promise<Task[]>
    create: (input: TaskCreateInput) => Promise<Task>
    update: (id: string, patch: TaskPatch) => Promise<Task>
    setStatus: (id: string, status: TaskStatus) => Promise<Task>
    remove: (id: string) => Promise<void>
    counts: () => Promise<TaskCounts>
  }
  focus: {
    /** 已在计时则直接返回那条会话，避免重复开表。 */
    start: (input: FocusStartInput) => Promise<FocusSession>
    finish: (input: FocusFinishInput) => Promise<FocusSession>
    /** 放弃本轮：删除会话，不计入统计。 */
    discard: (sessionId: string) => Promise<void>
    overview: () => Promise<FocusOverview>
  }
  review: {
    today: () => Promise<ReviewToday>
    save: (input: ReviewInput) => Promise<Review>
  }
  note: {
    list: (query?: NoteQuery) => Promise<NoteSummary[]>
    get: (id: string) => Promise<Note>
    create: (input: NoteCreateInput) => Promise<Note>
    save: (id: string, patch: NotePatch) => Promise<Note>
    remove: (id: string) => Promise<void>
    /** 全文检索：关键词 300ms 内返回，中文走 bigram 索引。 */
    search: (keyword: string) => Promise<NoteSummary[]>
  }
  report: {
    /** 有已保存草稿则返回它，否则返回按本周数据生成的草稿。 */
    get: (period?: string) => Promise<ReportDraft>
    /** 忽略已保存内容，按数据重新生成一份草稿。 */
    generate: (period?: string) => Promise<ReportDraft>
    save: (input: ReportSaveInput) => Promise<WeeklyReport>
  }
  export: {
    run: (input: ExportRequest) => Promise<ExportResult>
    openFolder: (folder: string) => void
    openVault: () => void
    /** 当前落盘目录；未自定义时为 vault/exports。 */
    dirInfo: () => Promise<ExportDirInfo>
    /** 打开系统目录选择框；用户取消则原样返回当前目录。 */
    chooseDir: () => Promise<ExportDirInfo>
    /** 清掉自定义目录，回到 vault/exports。 */
    resetDir: () => Promise<ExportDirInfo>
  }
  window: {
    minimize: () => void
    toggleMaximize: () => void
    close: () => void
    hideCapture: () => void
  }
  app: {
    /** 订阅主进程发来的视图切换指令，返回取消订阅函数。 */
    onNavigate: (listener: (target: NavTarget) => void) => () => void
  }
  updater: {
    /** 当前更新状态；启动时先取一次，再用 onState 订阅变化。 */
    state: () => Promise<UpdaterState>
    /** 主动检查更新（托盘菜单与界面按钮共用）。 */
    check: () => Promise<UpdaterState>
    /** 下载完成后重启并安装。 */
    install: () => void
    /** 订阅更新状态变化，返回取消订阅函数。 */
    onState: (listener: (state: UpdaterState) => void) => () => void
  }
}
