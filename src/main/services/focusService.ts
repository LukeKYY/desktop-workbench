import { randomUUID } from 'node:crypto'
import dayjs from 'dayjs'
import { getDb } from '../db'
import type {
  FocusFinishInput,
  FocusOverview,
  FocusSession,
  FocusStartInput,
  InterruptReason
} from '@shared/types'

/** 数据库行的原始形态（snake_case），只在仓储层内部流通。 */
interface FocusRow {
  id: string
  task_id: string | null
  task_title: string | null
  started_at: string
  ended_at: string | null
  planned_min: number
  duration_min: number
  interruptions: number
  interrupt_reason: InterruptReason | null
  completed: number
}

interface FocusAggregate {
  sessions: number
  minutes: number
  interruptions: number
}

/**
 * 未结束的会话超过这个时长视为残留（应用被强杀、机器休眠）。
 * 清理而不是补记，避免把不属于专注的时间算进统计。
 */
const STALE_RUNNING_HOURS = 6

const SELECT_SESSION = /* sql */ `
  SELECT f.id, f.task_id, f.started_at, f.ended_at, f.planned_min, f.duration_min,
         f.interruptions, f.interrupt_reason, f.completed, t.title AS task_title
    FROM focus_sessions f
    LEFT JOIN tasks t ON t.id = f.task_id
`

function toSession(row: FocusRow): FocusSession {
  return {
    id: row.id,
    taskId: row.task_id,
    taskTitle: row.task_title,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    plannedMin: row.planned_min,
    durationMin: row.duration_min,
    interruptions: row.interruptions,
    interruptReason: row.interrupt_reason,
    completed: row.completed === 1
  }
}

/** 本地零点对应的 UTC 时刻；ISO 字符串可直接做大小比较。 */
function dayStartIso(offsetDays = 0): string {
  return dayjs().startOf('day').add(offsetDays, 'day').toISOString()
}

/** dayjs 的一周从周日开始，这里按国内习惯从周一切分。 */
function weekStartIso(): string {
  const today = dayjs().startOf('day')
  return today.subtract((today.day() + 6) % 7, 'day').toISOString()
}

function findRunning(): FocusSession | null {
  const row = getDb()
    .prepare(`${SELECT_SESSION} WHERE f.ended_at IS NULL ORDER BY f.started_at DESC LIMIT 1`)
    .get() as FocusRow | undefined
  return row ? toSession(row) : null
}

function getSession(id: string): FocusSession {
  const row = getDb().prepare(`${SELECT_SESSION} WHERE f.id = ?`).get(id) as FocusRow | undefined
  if (!row) throw new Error('专注记录不存在')
  return toSession(row)
}

function closeStaleSessions(): void {
  const cutoff = dayjs().subtract(STALE_RUNNING_HOURS, 'hour').toISOString()
  const result = getDb()
    .prepare('DELETE FROM focus_sessions WHERE ended_at IS NULL AND started_at < ?')
    .run(cutoff)
  if (result.changes > 0) {
    console.warn(`[focus] 清理残留会话 ${result.changes} 条`)
  }
}

function aggregateSince(fromIso: string): FocusAggregate {
  return getDb()
    .prepare(
      `SELECT COUNT(*) AS sessions,
              COALESCE(SUM(duration_min), 0) AS minutes,
              COALESCE(SUM(interruptions), 0) AS interruptions
         FROM focus_sessions
        WHERE ended_at IS NOT NULL AND started_at >= ?`
    )
    .get(fromIso) as FocusAggregate
}

/** 任意时间窗口的专注汇总：日报取一天，周报取一周。 */
export function getFocusBetween(fromIso: string, untilIso: string): FocusAggregate {
  return getDb()
    .prepare(
      `SELECT COUNT(*) AS sessions,
              COALESCE(SUM(duration_min), 0) AS minutes,
              COALESCE(SUM(interruptions), 0) AS interruptions
         FROM focus_sessions
        WHERE ended_at IS NOT NULL AND started_at >= ? AND started_at < ?`
    )
    .get(fromIso, untilIso) as FocusAggregate
}

export interface FocusByTag {
  label: string
  minutes: number
  sessions: number
}

/**
 * 按任务的首个标签聚合专注时长，供周报「时间去向」使用。
 * 多标签任务只取字典序第一个，避免同一段时间被多个标签重复计入。
 */
export function getFocusByTag(fromIso: string, untilIso: string): FocusByTag[] {
  return getDb()
    .prepare(
      `SELECT COALESCE((
                SELECT g.name FROM task_tags tt
                  JOIN tags g ON g.id = tt.tag_id
                 WHERE tt.task_id = f.task_id
                 ORDER BY g.name ASC LIMIT 1
              ), '未绑定任务') AS label,
              COALESCE(SUM(f.duration_min), 0) AS minutes,
              COUNT(*) AS sessions
         FROM focus_sessions f
        WHERE f.ended_at IS NOT NULL AND f.started_at >= ? AND f.started_at < ?
        GROUP BY label
        ORDER BY minutes DESC, sessions DESC`
    )
    .all(fromIso, untilIso) as FocusByTag[]
}

/**
 * 开始一轮专注。
 * 已有进行中的会话时不新开一行，直接返回它——这样重复点击、崩溃后重开都收敛到同一条记录。
 */
export function startFocus(input: FocusStartInput): FocusSession {
  const db = getDb()
  closeStaleSessions()

  const running = findRunning()
  if (running) return running

  if (input.taskId) {
    const exists = db.prepare('SELECT id FROM tasks WHERE id = ?').get(input.taskId)
    if (!exists) throw new Error('任务不存在')
  }

  const id = randomUUID()
  db.prepare(
    `INSERT INTO focus_sessions (id, task_id, started_at, planned_min)
     VALUES (?, ?, ?, ?)`
  ).run(id, input.taskId ?? null, new Date().toISOString(), input.plannedMin)

  return getSession(id)
}

/** 结束并记入。重复调用返回同一条已结束记录，天然幂等。 */
export function finishFocus(input: FocusFinishInput): FocusSession {
  const current = getSession(input.sessionId)
  if (current.endedAt) return current

  getDb()
    .prepare(
      `UPDATE focus_sessions
          SET ended_at = ?, duration_min = ?, interruptions = ?,
              interrupt_reason = ?, completed = ?
        WHERE id = ?`
    )
    .run(
      new Date().toISOString(),
      input.durationMin,
      input.interruptions,
      input.interruptReason ?? null,
      input.completed ? 1 : 0,
      input.sessionId
    )

  return getSession(input.sessionId)
}

/**
 * 放弃本轮：整行删除。
 * 选择删除而不是标记，是因为「放弃的番茄」不该出现在任何统计里，也不该被复盘翻出来。
 */
export function discardFocus(sessionId: string): void {
  getDb().prepare('DELETE FROM focus_sessions WHERE id = ?').run(sessionId)
}

export function getOverview(): FocusOverview {
  closeStaleSessions()

  const todayRows = getDb()
    .prepare(
      `${SELECT_SESSION}
        WHERE f.ended_at IS NOT NULL AND f.started_at >= ?
        ORDER BY f.started_at DESC
        LIMIT 50`
    )
    .all(dayStartIso()) as FocusRow[]

  const today = aggregateSince(dayStartIso())
  const week = aggregateSince(weekStartIso())

  return {
    running: findRunning(),
    todaySessions: todayRows.map(toSession),
    todayMinutes: today.minutes,
    weekMinutes: week.minutes,
    weekSessionCount: week.sessions,
    interruptionsToday: today.interruptions
  }
}
