import dayjs from 'dayjs'
import { getDb } from '../db'
import { listCompletedSince } from './taskService'
import type { Energy, Mood, Review, ReviewInput, ReviewToday } from '@shared/types'

interface ReviewRow {
  date: string
  done: string
  blockers: string
  tomorrow: string
  summary: string
  energy: number
  mood: Mood | null
  created_at: string
  updated_at: string
}

/** 连续天数最多回溯一年，足够覆盖任何真实使用节奏。 */
const STREAK_LOOKBACK = 400

function toReview(row: ReviewRow): Review {
  return {
    date: row.date,
    done: row.done,
    blockers: row.blockers,
    tomorrow: row.tomorrow,
    summary: row.summary,
    energy: row.energy as Energy,
    mood: row.mood,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function todayDate(): string {
  return dayjs().format('YYYY-MM-DD')
}

function getReviewRow(date: string): ReviewRow | undefined {
  return getDb().prepare('SELECT * FROM reviews WHERE date = ?').get(date) as ReviewRow | undefined
}

/** 按本地日期取一份复盘：日报、周报共用这个只读入口。 */
export function getReviewByDate(date: string): Review | null {
  const row = getReviewRow(date)
  return row ? toReview(row) : null
}

/** 取某个日期区间内的复盘，按日期升序，供周报聚合。 */
export function listReviewsBetween(startDate: string, endDate: string): Review[] {
  const rows = getDb()
    .prepare('SELECT * FROM reviews WHERE date BETWEEN ? AND ? ORDER BY date ASC')
    .all(startDate, endDate) as ReviewRow[]
  return rows.map(toReview)
}

/**
 * 第一问的草稿：把今天完成的任务直接铺好。
 * 让用户从「有内容的文本」开始编辑，比面对空白框更容易写完。
 */
function buildAutoDone(): string {
  const tasks = listCompletedSince(dayjs().startOf('day').toISOString())
  if (tasks.length === 0) return ''
  const lines = tasks.map((task) => `· ${task.title}`).join('\n')
  return `完成了 ${tasks.length} 件事：\n${lines}`
}

/** 从今天（若今天未写则从昨天）往前数连续有复盘的天数。 */
function countStreak(): number {
  const rows = getDb()
    .prepare('SELECT date FROM reviews ORDER BY date DESC LIMIT ?')
    .all(STREAK_LOOKBACK) as Array<{ date: string }>

  const written = new Set(rows.map((row) => row.date))
  let cursor = dayjs().startOf('day')
  if (!written.has(cursor.format('YYYY-MM-DD'))) cursor = cursor.subtract(1, 'day')

  let streak = 0
  while (written.has(cursor.format('YYYY-MM-DD'))) {
    streak += 1
    cursor = cursor.subtract(1, 'day')
  }
  return streak
}

export function getTodayReview(): ReviewToday {
  const date = todayDate()
  const row = getReviewRow(date)

  return {
    date,
    review: row ? toReview(row) : null,
    autoDone: buildAutoDone(),
    streak: countStreak()
  }
}

/**
 * 按日期 upsert：同一天反复编辑只保留一份，created_at 保持首次写入时间。
 * 这里不用先查再写，避免两次往返之间出现空档。
 */
export function saveReview(input: ReviewInput): Review {
  const db = getDb()
  const date = input.date ?? todayDate()
  const now = new Date().toISOString()

  db.prepare(
    `INSERT INTO reviews (date, done, blockers, tomorrow, summary, energy, mood, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET
       done       = excluded.done,
       blockers   = excluded.blockers,
       tomorrow   = excluded.tomorrow,
       summary    = excluded.summary,
       energy     = excluded.energy,
       mood       = excluded.mood,
       updated_at = excluded.updated_at`
  ).run(
    date,
    input.done,
    input.blockers,
    input.tomorrow,
    input.summary,
    input.energy,
    input.mood,
    now,
    now
  )

  const row = getReviewRow(date)
  if (!row) throw new Error('复盘保存失败')
  return toReview(row)
}
