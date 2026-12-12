import dayjs from 'dayjs'
import isoWeek from 'dayjs/plugin/isoWeek'
import { getDb } from '../db'
import type { ReportDraft, ReportSaveInput, WeeklyReport } from '@shared/types'
import { getFocusBetween, getFocusByTag } from './focusService'
import { listReviewsBetween } from './reviewService'
import { listCompletedBetween } from './taskService'
import { writeWeeklyMarkdown } from './vaultService'

dayjs.extend(isoWeek)

interface ReportRow {
  period: string
  start_date: string
  end_date: string
  body_md: string
  created_at: string
  updated_at: string
}

interface WeekWindow {
  period: string
  startDate: string
  endDate: string
  startIso: string
  endIso: string
}

/**
 * 周报模板用纯字符串 + {{占位符}}。
 * 不做可视化模板编辑器：章节顺序是产品判断，不该让用户花时间配置。
 */
const TEMPLATE = `# {{period}} 周报

_{{range}}_

## 本周产出

{{produced}}

## 时间去向

{{time}}

## 关键卡点

{{blockers}}

## 数据曲线

{{curve}}

## 下周计划

{{tomorrow}}
`

function toReport(row: ReportRow): WeeklyReport {
  return {
    period: row.period,
    startDate: row.start_date,
    endDate: row.end_date,
    bodyMd: row.body_md,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function formatPeriod(start: dayjs.Dayjs): string {
  return `${start.isoWeekYear()}-W${String(start.isoWeek()).padStart(2, '0')}`
}

/** 周一为一周起点；period 与 vault/weekly/YYYY-Wnn.md 一一对应。 */
function resolveWeek(period?: string): WeekWindow {
  let start: dayjs.Dayjs

  if (period) {
    const matched = /^(\d{4})-W(\d{2})$/.exec(period)
    if (!matched) throw new Error('周报周期格式应为 YYYY-Www')
    // ISO 第 1 周是包含 1 月 4 日的那一周
    start = dayjs(`${matched[1]}-01-04`)
      .startOf('isoWeek')
      .add(Number(matched[2]) - 1, 'week')
  } else {
    start = dayjs().startOf('isoWeek')
  }

  const end = start.add(6, 'day')
  return {
    period: formatPeriod(start),
    startDate: start.format('YYYY-MM-DD'),
    endDate: end.format('YYYY-MM-DD'),
    startIso: start.toISOString(),
    endIso: end.add(1, 'day').startOf('day').toISOString()
  }
}

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => values[key] ?? '')
}

/** 把复盘中自由书写的段落拆成可去重的条目。 */
function splitLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-·\d.\s]+/, '').trim())
    .filter(Boolean)
}

function buildBody(win: WeekWindow): string {
  const tasks = listCompletedBetween(win.startIso, win.endIso, 500)
  const focus = getFocusBetween(win.startIso, win.endIso)
  const focusByTag = getFocusByTag(win.startIso, win.endIso)
  const reviews = listReviewsBetween(win.startDate, win.endDate)

  // 本周产出：按标签分组，组内最多列 8 条，避免周报变成任务流水账
  const grouped = new Map<string, string[]>()
  for (const task of tasks) {
    const labels = task.tags.length > 0 ? task.tags : ['未分类']
    for (const label of labels) {
      const list = grouped.get(label)
      if (list) list.push(task.title)
      else grouped.set(label, [task.title])
    }
  }

  const producedLines: string[] = [`本周完成 **${tasks.length}** 件事。`]
  if (tasks.length === 0) {
    producedLines.push('', '_本周没有完成的任务记录。_')
  } else {
    producedLines.push('')
    for (const [label, titles] of [...grouped.entries()].sort(
      (a, b) => b[1].length - a[1].length
    )) {
      const shown = titles.slice(0, 8).join('、')
      const rest = titles.length > 8 ? ` 等 ${titles.length} 件` : ''
      producedLines.push(`- **${label}**（${titles.length}）：${shown}${rest}`)
    }
  }

  // 时间去向：占比按分钟算，标签来自任务的首个标签
  const timeLines: string[] = []
  if (focus.minutes === 0) {
    timeLines.push('_本周没有专注记录。_')
  } else {
    timeLines.push(
      `本周专注 **${focus.minutes} 分钟**，共 ${focus.sessions} 轮，平均每轮 ${
        focus.sessions > 0 ? Math.round(focus.minutes / focus.sessions) : 0
      } 分钟；中断 ${focus.interruptions} 次。`,
      ''
    )
    for (const item of focusByTag) {
      const ratio = focus.minutes > 0 ? Math.round((item.minutes / focus.minutes) * 100) : 0
      timeLines.push(`- **${item.label}**：${item.minutes} 分钟 · ${ratio}%`)
    }
  }

  // 关键卡点：把每天复盘的卡点原文摘出来，按文本去重
  const seen = new Set<string>()
  const blockerLines: string[] = []
  for (const review of reviews) {
    const dateLabel = dayjs(review.date).format('M-D')
    for (const line of splitLines(review.blockers)) {
      const key = line.replace(/\s+/g, '')
      if (seen.has(key)) continue
      seen.add(key)
      blockerLines.push(`- ${dateLabel} · ${line}`)
    }
  }
  if (blockerLines.length === 0) blockerLines.push('_本周复盘里没有记录卡点。_')

  // 数据曲线：近 7 天的完成数 + 专注时长，用方块字符代替折线图
  const curveLines: string[] = []
  for (let offset = 6; offset >= 0; offset -= 1) {
    const day = dayjs().subtract(offset, 'day').startOf('day')
    const next = day.add(1, 'day')
    const doneCount = listCompletedBetween(day.toISOString(), next.toISOString(), 200).length
    const dayFocus = getFocusBetween(day.toISOString(), next.toISOString())
    const bar = '█'.repeat(Math.min(12, Math.round(dayFocus.minutes / 15)))
    curveLines.push(
      `- ${day.format('MM-DD')} 周${'日一二三四五六'[day.day()]}：完成 ${doneCount} 件 · 专注 ${dayFocus.minutes} 分钟 ${bar}`
    )
  }

  const tomorrowSeen = new Set<string>()
  const tomorrowLines: string[] = []
  for (const review of reviews) {
    const dateLabel = dayjs(review.date).format('M-D')
    for (const line of splitLines(review.tomorrow)) {
      const key = line.replace(/\s+/g, '')
      if (tomorrowSeen.has(key)) continue
      tomorrowSeen.add(key)
      tomorrowLines.push(`- [ ] ${line}（${dateLabel} 提出）`)
    }
  }
  if (tomorrowLines.length === 0) tomorrowLines.push('_本周复盘里没有写「明天先做什么」。_')

  return fill(TEMPLATE, {
    period: win.period,
    range: `${win.startDate} — ${win.endDate}`,
    produced: producedLines.join('\n'),
    time: timeLines.join('\n'),
    blockers: blockerLines.join('\n'),
    curve: curveLines.join('\n'),
    tomorrow: tomorrowLines.join('\n')
  })
}

function getSavedRow(period: string): ReportRow | undefined {
  return getDb().prepare('SELECT * FROM reports WHERE period = ?').get(period) as
    | ReportRow
    | undefined
}

/** 有保存过的草稿就回填它，否则按本周数据现生成一份。 */
export function getReportDraft(period?: string): ReportDraft {
  const win = resolveWeek(period)
  const row = getSavedRow(win.period)

  return {
    period: win.period,
    startDate: win.startDate,
    endDate: win.endDate,
    bodyMd: row ? row.body_md : buildBody(win),
    saved: Boolean(row),
    updatedAt: row ? row.updated_at : null
  }
}

/** 忽略已保存内容重新生成；周五 18:00 的自动预生成也走这里。 */
export function generateReportDraft(period?: string): ReportDraft {
  const win = resolveWeek(period)
  return {
    period: win.period,
    startDate: win.startDate,
    endDate: win.endDate,
    bodyMd: buildBody(win),
    saved: false,
    updatedAt: null
  }
}

export function saveReport(input: ReportSaveInput): WeeklyReport {
  const db = getDb()
  const win = resolveWeek(input.period)
  const now = new Date().toISOString()

  db.prepare(
    `INSERT INTO reports (period, start_date, end_date, body_md, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(period) DO UPDATE SET
       start_date = excluded.start_date,
       end_date   = excluded.end_date,
       body_md    = excluded.body_md,
       updated_at = excluded.updated_at`
  ).run(win.period, win.startDate, win.endDate, input.bodyMd, now, now)

  const row = getSavedRow(win.period)
  if (!row) throw new Error('周报保存失败')

  const report = toReport(row)
  writeWeeklyMarkdown(report)
  return report
}

/**
 * 定时任务用：当前周还没有草稿时自动生成并落盘。
 * 已有草稿不覆盖——用户可能已经改过。
 */
export function ensureCurrentWeekReport(): void {
  const win = resolveWeek()
  if (getSavedRow(win.period)) return

  const draft = generateReportDraft(win.period)
  saveReport({ period: draft.period, bodyMd: draft.bodyMd })
  console.log(`[report] 已预生成 ${draft.period} 周报草稿`)
}
