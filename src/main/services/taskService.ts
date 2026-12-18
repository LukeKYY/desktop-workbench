import { randomUUID } from 'node:crypto'
import dayjs from 'dayjs'
import { getDb } from '../db'
import { TODAY_CAPACITY } from '@shared/types'
import type {
  Priority,
  Task,
  TaskCounts,
  TaskCreateInput,
  TaskPatch,
  TaskQuery,
  TaskStatus
} from '@shared/types'

/** 数据库行的原始形态（snake_case），只在仓储层内部流通。 */
interface TaskRow {
  id: string
  title: string
  note: string | null
  status: TaskStatus
  priority: number
  estimate_min: number | null
  due_date: string | null
  parent_id: string | null
  sort_order: number
  created_at: string
  updated_at: string
  completed_at: string | null
}

function toTask(row: TaskRow, tags: string[] = []): Task {
  return {
    id: row.id,
    title: row.title,
    note: row.note,
    status: row.status,
    priority: row.priority as Priority,
    estimateMin: row.estimate_min,
    dueDate: row.due_date,
    parentId: row.parent_id,
    sortOrder: row.sort_order,
    tags,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at
  }
}

/**
 * 标签用二次查询批量装配，而不是在列表 SQL 里 group_concat。
 * 理由：避免分隔符污染（标签名可能含逗号），也让单条列表 SQL 保持可读。
 */
function attachTags(tasks: Task[]): Task[] {
  if (tasks.length === 0) return tasks

  const ids = tasks.map((task) => task.id)
  const placeholders = ids.map(() => '?').join(',')
  const rows = getDb()
    .prepare(
      `SELECT tt.task_id AS taskId, g.name AS name
         FROM task_tags tt
         JOIN tags g ON g.id = tt.tag_id
        WHERE tt.task_id IN (${placeholders})
        ORDER BY g.name ASC`
    )
    .all(...ids) as Array<{ taskId: string; name: string }>

  const bucket = new Map<string, string[]>()
  for (const row of rows) {
    const list = bucket.get(row.taskId)
    if (list) list.push(row.name)
    else bucket.set(row.taskId, [row.name])
  }

  return tasks.map((task) => ({ ...task, tags: bucket.get(task.id) ?? [] }))
}

/** 新任务排在所属视图末尾；使用 REAL 便于将来插入到任意两条之间。 */
function nextSortOrder(status: TaskStatus): number {
  const row = getDb()
    .prepare('SELECT COALESCE(MAX(sort_order), 0) AS maxOrder FROM tasks WHERE status = ?')
    .get(status) as { maxOrder: number }
  return row.maxOrder + 1
}

/**
 * 今日三件是产品规则，不能只靠界面禁用按钮。
 * 收件箱的「今日」按钮、恢复已完成任务、composer 都走这里，主进程是唯一裁判。
 */
function assertTodayCapacity(): void {
  const row = getDb()
    .prepare("SELECT COUNT(*) AS total FROM tasks WHERE status = 'today'")
    .get() as { total: number }
  if (row.total >= TODAY_CAPACITY) {
    throw new Error(`今日三件已满：先完成或移出一件，再加新的`)
  }
}

function ensureTagId(name: string): string {
  const db = getDb()
  const existing = db.prepare('SELECT id FROM tags WHERE name = ?').get(name) as
    | { id: string }
    | undefined
  if (existing) return existing.id

  const id = randomUUID()
  db.prepare('INSERT INTO tags (id, name, created_at) VALUES (?, ?, ?)').run(
    id,
    name,
    new Date().toISOString()
  )
  return id
}

function replaceTags(taskId: string, tagNames: string[]): void {
  const db = getDb()
  db.prepare('DELETE FROM task_tags WHERE task_id = ?').run(taskId)
  const unique = [...new Set(tagNames.map((name) => name.trim()).filter(Boolean))]
  const link = db.prepare('INSERT INTO task_tags (task_id, tag_id) VALUES (?, ?)')
  for (const name of unique) {
    link.run(taskId, ensureTagId(name))
  }
}

export function listTasks(query: TaskQuery = {}): Task[] {
  const conditions: string[] = []
  const params: Array<string | number> = []

  if (query.statuses && query.statuses.length > 0) {
    conditions.push(`status IN (${query.statuses.map(() => '?').join(',')})`)
    params.push(...query.statuses)
  }

  const keyword = query.search?.trim()
  if (keyword) {
    conditions.push('(title LIKE ? OR IFNULL(note, \'\') LIKE ?)')
    params.push(`%${keyword}%`, `%${keyword}%`)
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
  const limit = query.limit ?? 200

  const rows = getDb()
    .prepare(`SELECT * FROM tasks ${where} ORDER BY sort_order ASC, created_at ASC LIMIT ?`)
    .all(...params, limit) as TaskRow[]

  return attachTags(rows.map((row) => toTask(row)))
}

export function getTask(id: string): Task {
  const row = getDb().prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow | undefined
  if (!row) throw new Error(`任务不存在：${id}`)
  return attachTags([toTask(row)])[0]
}

export function createTask(input: TaskCreateInput): Task {
  const db = getDb()
  const now = new Date().toISOString()
  const id = randomUUID()
  const status = input.status ?? 'inbox'

  if (status === 'today') assertTodayCapacity()

  // 直接建成已完成的任务也要写完成时间，否则日报/周报按 completed_at 取不到它
  const completedAt = status === 'done' ? now : null

  const insert = db.transaction(() => {
    db.prepare(
      `INSERT INTO tasks
         (id, title, note, status, priority, estimate_min, due_date, parent_id,
          sort_order, created_at, updated_at, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`
    ).run(
      id,
      input.title.trim(),
      input.note ?? null,
      status,
      input.priority ?? 1,
      input.estimateMin ?? null,
      input.dueDate ?? null,
      nextSortOrder(status),
      now,
      now,
      completedAt
    )
    replaceTags(id, input.tags ?? [])
  })

  insert()
  return getTask(id)
}

/**
 * 增量更新：只有显式传入的字段会写库。
 * 切换 status 时同步维护 completed_at 与 sort_order，避免终态排序错乱。
 */
export function updateTask(id: string, patch: TaskPatch): Task {
  const db = getDb()
  const current = getTask(id)

  const sets: string[] = []
  const params: Array<string | number | null> = []

  if (patch.title !== undefined) {
    // trim 之后再判空：否则一个空格就能把标题改成空串，列表里出现无标题行
    const title = patch.title.trim()
    if (!title) throw new Error('任务标题不能为空')
    sets.push('title = ?')
    params.push(title)
  }
  if (patch.note !== undefined) {
    sets.push('note = ?')
    params.push(patch.note)
  }
  if (patch.priority !== undefined) {
    sets.push('priority = ?')
    params.push(patch.priority)
  }
  if (patch.estimateMin !== undefined) {
    sets.push('estimate_min = ?')
    params.push(patch.estimateMin)
  }
  if (patch.dueDate !== undefined) {
    sets.push('due_date = ?')
    params.push(patch.dueDate)
  }
  if (patch.status !== undefined) {
    // 只有从别的状态进入 today 才占名额；已在 today 的任务改其他字段不受影响
    if (patch.status === 'today' && current.status !== 'today') assertTodayCapacity()
    sets.push('status = ?')
    params.push(patch.status)
    sets.push('completed_at = ?')
    params.push(patch.status === 'done' ? new Date().toISOString() : null)
    if (patch.status !== current.status) {
      sets.push('sort_order = ?')
      params.push(nextSortOrder(patch.status))
    }
  }

  sets.push('updated_at = ?')
  params.push(new Date().toISOString())

  const write = db.transaction(() => {
    db.prepare(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ?`).run(...params, id)
    if (patch.tags !== undefined) replaceTags(id, patch.tags)
  })

  write()
  return getTask(id)
}

export function setTaskStatus(id: string, status: TaskStatus): Task {
  return updateTask(id, { status })
}

export function removeTask(id: string): void {
  getDb().prepare('DELETE FROM tasks WHERE id = ?').run(id)
}

/**
 * 供复盘自动带入：某时刻之后完成的任务，按完成时间倒序。
 * 单独开一个只读函数，而不是让复盘服务自己写 tasks 的 SQL——任务表的读法只有一处。
 */
export function listCompletedSince(fromIso: string, limit = 100): Task[] {
  return listCompletedBetween(fromIso, null, limit)
}

/** 某一时间窗口内完成的任务：日报、周报都按天/按周取这一段。 */
export function listCompletedBetween(
  fromIso: string,
  untilIso: string | null,
  limit = 500
): Task[] {
  const rows = getDb()
    .prepare(
      `SELECT * FROM tasks
        WHERE status = 'done' AND completed_at >= ? AND (? IS NULL OR completed_at < ?)
        ORDER BY completed_at DESC
        LIMIT ?`
    )
    .all(fromIso, untilIso, untilIso, limit) as TaskRow[]

  return attachTags(rows.map((row) => toTask(row)))
}

export function getTaskCounts(): TaskCounts {  const db = getDb()

  const rows = db
    .prepare(
      `SELECT status, COUNT(*) AS total FROM tasks
        WHERE status IN ('inbox', 'today', 'week')
        GROUP BY status`
    )
    .all() as Array<{ status: TaskStatus; total: number }>

  const byStatus = new Map(rows.map((row) => [row.status, row.total]))

  // ISO 字符串可直接比较大小，这里用本地零点换算出的 UTC 时刻作为分界
  const todayStart = dayjs().startOf('day').toISOString()
  const doneRow = db
    .prepare(`SELECT COUNT(*) AS total FROM tasks WHERE status = 'done' AND completed_at >= ?`)
    .get(todayStart) as { total: number }

  return {
    inbox: byStatus.get('inbox') ?? 0,
    today: byStatus.get('today') ?? 0,
    week: byStatus.get('week') ?? 0,
    doneToday: doneRow.total
  }
}
