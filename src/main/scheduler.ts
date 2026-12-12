import dayjs from 'dayjs'
import { backupDatabase } from './services/backupService'
import { ensureCurrentWeekReport } from './services/reportService'
import { writeDailyMarkdown } from './services/vaultService'

/**
 * 主进程只跑一个每分钟一次的轻量时钟，而不是为每个任务注册独立定时器。
 * 好处：休眠唤醒、改系统时间之后不会漏触发，也不会堆积重复任务。
 */
const TICK_MS = 30_000

let timer: NodeJS.Timeout | null = null
const fired = new Set<string>()

/** 同一个时间点只允许触发一次，避免窗口内多次 tick 重复写盘。 */
function fireOnce(key: string): boolean {
  if (fired.has(key)) return false
  fired.add(key)
  return true
}

function tick(): void {
  const now = dayjs()
  const date = now.format('YYYY-MM-DD')
  const hm = now.format('HH:mm')

  // 每天 23:59 把当天复盘与完成任务写进 vault
  if (hm === '23:59' && fireOnce(`daily:${date}`)) {
    try {
      writeDailyMarkdown(date)
      console.log(`[vault] 已写出 ${date} 日报`)
    } catch (error) {
      console.error('[vault] 日报写出失败', error)
    }
  }

  // 每周五 18:00 预生成周报草稿（已有草稿不覆盖）
  if (now.day() === 5 && hm === '18:00' && fireOnce(`weekly:${date}`)) {
    try {
      ensureCurrentWeekReport()
    } catch (error) {
      console.error('[report] 周报预生成失败', error)
    }
  }

  // 每周日 23:30 备份数据库，保留最近 8 份
  if (now.day() === 0 && hm === '23:30' && fireOnce(`backup:${date}`)) {
    try {
      backupDatabase()
    } catch (error) {
      console.error('[backup] 数据库备份失败', error)
    }
  }
}

export function startSchedulers(): void {
  if (timer) return
  tick()
  timer = setInterval(tick, TICK_MS)
  console.log('[scheduler] 已启动每日/每周定时任务')
}

export function stopSchedulers(): void {
  if (!timer) return
  clearInterval(timer)
  timer = null
}
