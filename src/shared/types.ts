/**
 * 领域模型：跨进程共享的唯一事实来源。
 * 渲染进程、主进程、preload 都从这里取类型，避免三处各写一份导致漂移。
 */

/** 任务所处的工作流阶段。done / dropped 是终态，不计入今日与本周视图。 */
export type TaskStatus = 'inbox' | 'today' | 'week' | 'done' | 'dropped'

export const ACTIVE_STATUSES: readonly TaskStatus[] = ['inbox', 'today', 'week']

/** 三档优先级：0 最高。刻意不提供第四档，避免选择瘫痪。 */
export type Priority = 0 | 1 | 2

export const PRIORITY_LABEL: Record<Priority, string> = {
  0: 'P0',
  1: 'P1',
  2: 'P2'
}

/** 今日视图的硬上限：超过三条即拒绝。 */
export const TODAY_CAPACITY = 3

export interface Task {
  id: string
  title: string
  note: string | null
  status: TaskStatus
  priority: Priority
  estimateMin: number | null
  /** 本地日期 YYYY-MM-DD */
  dueDate: string | null
  parentId: string | null
  sortOrder: number
  tags: string[]
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export interface TaskQuery {
  statuses?: TaskStatus[]
  search?: string
  limit?: number
}

export interface TaskCreateInput {
  title: string
  note?: string | null
  status?: TaskStatus
  priority?: Priority
  estimateMin?: number | null
  dueDate?: string | null
  tags?: string[]
}

export interface TaskPatch {
  title?: string
  note?: string | null
  status?: TaskStatus
  priority?: Priority
  estimateMin?: number | null
  dueDate?: string | null
  tags?: string[]
}

export interface TaskCounts {
  inbox: number
  today: number
  week: number
  doneToday: number
}

/** 任务视图。与「专注 / 复盘」区分开，任务视图才有状态与容量概念。 */
export type TaskViewKey = 'today' | 'inbox' | 'week'

/** 主进程可以要求渲染进程切换视图（托盘菜单、快捷键触发）。 */
export type NavTarget = TaskViewKey | 'focus' | 'review' | 'notes' | 'report'

/* ------------------------------------------------------------------ *
 * 专注（番茄）
 * ------------------------------------------------------------------ */

/** 预设时长。刻意只给三档：选择越多，开始越慢。 */
export type FocusPreset = 25 | 45 | 90

export const FOCUS_PRESETS: readonly FocusPreset[] = [25, 45, 90]

/**
 * 暂停归因。用户暂停时必须选一个，把「分心」变成可统计的数据。
 * person = 别人打断我；task = 别的事插进来；distraction = 自己走神。
 */
export type InterruptReason = 'person' | 'task' | 'distraction'

export const INTERRUPT_REASON_LABEL: Record<InterruptReason, string> = {
  person: '人找我',
  task: '事找我',
  distraction: '自己分心'
}

export const INTERRUPT_REASON_HINT: Record<InterruptReason, string> = {
  person: '同事、家人、客户打断了你',
  task: '临时冒出来的事抢走了注意力',
  distraction: '自己刷手机、走神、换任务'
}

export interface FocusSession {
  id: string
  /** 绑定的任务；任务被删除后由外键置空，但会话本身保留。 */
  taskId: string | null
  taskTitle: string | null
  startedAt: string
  /** 仍在进行中的会话为 null。 */
  endedAt: string | null
  plannedMin: number
  /** 实际专注分钟数：提前结束按真实时长，放弃则为 0（行会被删除）。 */
  durationMin: number
  interruptions: number
  /** 最近一次暂停的原因，用于按原因聚合中断。 */
  interruptReason: InterruptReason | null
  /** 是否完整走完预设时长。 */
  completed: boolean
}

export interface FocusStartInput {
  taskId?: string | null
  plannedMin: FocusPreset
}

export interface FocusFinishInput {
  sessionId: string
  durationMin: number
  interruptions: number
  interruptReason?: InterruptReason | null
  completed: boolean
}

/** 专注页一次性拿全的数据：避免为了几个数字发多次 IPC。 */
export interface FocusOverview {
  running: FocusSession | null
  /** 今日已结束的会话，按开始时间倒序。 */
  todaySessions: FocusSession[]
  todayMinutes: number
  weekMinutes: number
  weekSessionCount: number
  interruptionsToday: number
}

/* ------------------------------------------------------------------ *
 * 每日复盘
 * ------------------------------------------------------------------ */

export type Energy = 1 | 2 | 3 | 4 | 5

export const ENERGY_LABEL: Record<Energy, string> = {
  1: '耗尽',
  2: '偏低',
  3: '一般',
  4: '不错',
  5: '充沛'
}

export type Mood = 'calm' | 'steady' | 'energized' | 'tired' | 'stuck'

export const MOODS: readonly Mood[] = ['calm', 'steady', 'energized', 'tired', 'stuck']

export const MOOD_LABEL: Record<Mood, string> = {
  calm: '平静',
  steady: '稳',
  energized: '有劲',
  tired: '疲惫',
  stuck: '卡住'
}

export interface Review {
  /** 本地日期 YYYY-MM-DD，一天只允许一份。 */
  date: string
  /** 四问：完成了什么 / 卡在哪里 / 明天先做什么 / 值得记一句。 */
  done: string
  blockers: string
  tomorrow: string
  summary: string
  energy: Energy
  mood: Mood | null
  createdAt: string
  updatedAt: string
}

export interface ReviewInput {
  /** 省略则写今天；允许补写过去的日期。 */
  date?: string
  done: string
  blockers: string
  tomorrow: string
  summary: string
  energy: Energy
  mood: Mood | null
}

export interface ReviewToday {
  date: string
  review: Review | null
  /** 当天已完成任务拼成的第一问草稿，仅在还没有复盘时作为初始值。 */
  autoDone: string
  /** 连续复盘天数（含今天；今天没写则从昨天往前数）。 */
  streak: number
}

/* ------------------------------------------------------------------ *
 * 笔记
 * ------------------------------------------------------------------ */

/** 列表项：只带摘要，正文只在详情页取。 */
export interface NoteSummary {
  id: string
  title: string
  /** 正文压缩后的预览文本，命中关键词的片段优先。 */
  excerpt: string
  createdAt: string
  updatedAt: string
}

/** 双链的一端：足够跳转即可，不带正文。 */
export interface NoteRef {
  id: string
  title: string
}

export interface Note extends NoteSummary {
  content: string
  /** 本文引用到的笔记（已解析存在的）。 */
  links: NoteRef[]
  /** 引用本文的笔记。 */
  backlinks: NoteRef[]
}

export interface NoteQuery {
  search?: string
  limit?: number
}

export interface NoteCreateInput {
  title: string
  content?: string
}

export interface NotePatch {
  title?: string
  content?: string
}

/* ------------------------------------------------------------------ *
 * 周报
 * ------------------------------------------------------------------ */

/** period 形如 2026-W50，与 vault/weekly/YYYY-Wnn.md 一一对应。 */
export interface WeeklyReport {
  period: string
  startDate: string
  endDate: string
  bodyMd: string
  createdAt: string
  updatedAt: string
}

export interface ReportDraft {
  period: string
  startDate: string
  endDate: string
  /** 已保存过则回填保存内容，否则为按本周数据生成的草稿。 */
  bodyMd: string
  saved: boolean
  updatedAt: string | null
}

export interface ReportSaveInput {
  period: string
  bodyMd: string
}

/* ------------------------------------------------------------------ *
 * 导出
 * ------------------------------------------------------------------ */

/** 日报（可指定历史日期）/ 周报。 */
export type ExportRange = 'day' | 'week'

export type ExportFormat = 'png' | 'pdf' | 'md'

export interface ExportRequest {
  range: ExportRange
  formats: ExportFormat[]
  /** 仅 range=day 时使用：要导出哪一天，省略则今天。 */
  date?: string
  /** 仅 range=week 时使用；省略则取当前周。 */
  period?: string
}

export interface ExportResult {
  /** 实际落盘的文件绝对路径。 */
  files: string[]
  folder: string
}

export interface ExportDirInfo {
  /** 实际落盘目录：自定义目录或默认的 vault/exports。 */
  dir: string
  /** 是否由用户自定义过。 */
  custom: boolean
}

/* ------------------------------------------------------------------ *
 * 自动更新
 * ------------------------------------------------------------------ */

export type UpdaterPhase =
  | 'idle'
  | 'disabled'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'error'

export interface UpdaterState {
  phase: UpdaterPhase
  /** 当前运行版本。 */
  currentVersion: string
  /** 可下载的新版本号，没有则为 null。 */
  version: string | null
  /** 下载进度百分比，未下载时为 null。 */
  percent: number | null
  /** 失败原因或不可用原因。 */
  message: string | null
}
