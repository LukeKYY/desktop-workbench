import { app } from 'electron'
import dayjs from 'dayjs'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { WeeklyReport } from '@shared/types'
import { ENERGY_LABEL, MOOD_LABEL } from '@shared/types'
import { getPortableDataDir } from '../portable'
import { getFocusBetween } from './focusService'
import { getReviewByDate } from './reviewService'
import { listCompletedBetween } from './taskService'

/**
 * vault 是长期资产，数据库只是快查询。
 * 因此这里只用最朴素的 Markdown：任何编辑器能打开，进 Git 直接可读 diff。
 */
export function getVaultDir(): string {
  // 便携模式下 vault 跟着程序目录走，连同数据库一起搬动
  const portable = getPortableDataDir()
  if (portable) return join(portable, 'vault')
  return join(app.getPath('documents'), '个人复利工作台', 'vault')
}

export function ensureDir(dir: string): string {
  mkdirSync(dir, { recursive: true })
  return dir
}

function quote(text: string): string {
  return text.trim().replace(/\r\n/g, '\n')
}

function section(title: string, body: string): string {
  const text = quote(body)
  return `## ${title}\n\n${text || '_（未填写）_'}\n`
}

function taskLine(title: string, tags: string[]): string {
  const suffix = tags.length > 0 ? ` \`${tags.join(' ')}\`` : ''
  return `- [x] ${title}${suffix}`
}

/**
 * 把某一天的复盘、已完成任务、专注数据渲染成 vault/daily/YYYY-MM-DD.md。
 * 每次保存复盘后与每天 23:59 都会调用，内容始终按数据库现状整体重写。
 */
export function writeDailyMarkdown(date: string): string {
  const day = dayjs(date)
  const startIso = day.startOf('day').toISOString()
  const endIso = day.add(1, 'day').startOf('day').toISOString()

  const review = getReviewByDate(date)
  const tasks = listCompletedBetween(startIso, endIso, 200)
  const focus = getFocusBetween(startIso, endIso)

  const lines: string[] = [
    '---',
    `date: ${date}`,
    `energy: ${review ? review.energy : ''}`,
    `mood: ${review?.mood ?? ''}`,
    `focus_minutes: ${focus.minutes}`,
    `completed_tasks: ${tasks.length}`,
    '---',
    '',
    `# ${day.format('YYYY 年 M 月 D 日')} 周${'日一二三四五六'[day.day()]}`,
    '',
    section('今天完成了什么', review?.done ?? ''),
    section('哪里卡住了', review?.blockers ?? ''),
    section('明天先做什么', review?.tomorrow ?? ''),
    section('值得记一句什么', review?.summary ?? ''),
    '## 当日数据',
    '',
    `- 完成任务：${tasks.length} 件`,
    `- 专注：${focus.sessions} 轮 / ${focus.minutes} 分钟`,
    `- 中断：${focus.interruptions} 次`,
    review ? `- 精力：${ENERGY_LABEL[review.energy]}（${review.energy}/5）` : '- 精力：未记录',
    review?.mood ? `- 情绪：${MOOD_LABEL[review.mood]}` : '- 情绪：未记录',
    '',
    '## 完成的任务',
    '',
    tasks.length > 0 ? tasks.map((task) => taskLine(task.title, task.tags)).join('\n') : '_今天没有完成的任务_',
    ''
  ]

  const file = join(ensureDir(join(getVaultDir(), 'daily')), `${date}.md`)
  writeFileSync(file, lines.join('\n'), 'utf8')
  return file
}

/** 周报落盘：正文已经是 Markdown，补一层标题与区间即可。 */
export function writeWeeklyMarkdown(report: WeeklyReport): string {
  const header = [
    '---',
    `period: ${report.period}`,
    `start: ${report.startDate}`,
    `end: ${report.endDate}`,
    `updated_at: ${report.updatedAt}`,
    '---',
    ''
  ].join('\n')

  const file = join(ensureDir(join(getVaultDir(), 'weekly')), `${report.period}.md`)
  writeFileSync(file, `${header}${report.bodyMd.trim()}\n`, 'utf8')
  return file
}
