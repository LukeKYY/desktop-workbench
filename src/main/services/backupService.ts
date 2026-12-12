import { app } from 'electron'
import dayjs from 'dayjs'
import isoWeek from 'dayjs/plugin/isoWeek'
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { getDb } from '../db'

dayjs.extend(isoWeek)

/** 只保留最近 8 周：再往前的时间点，Markdown 日志本身已经足够回溯。 */
const KEEP_BACKUPS = 8

function backupDir(): string {
  return join(app.getPath('userData'), 'backup')
}

/** 按文件名里的周期排序，删掉最旧的几份。 */
function prune(dir: string): void {
  const files = readdirSync(dir)
    .filter((name) => name.startsWith('workbench-') && name.endsWith('.db'))
    .map((name) => ({ name, mtime: statSync(join(dir, name)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime)

  for (const file of files.slice(KEEP_BACKUPS)) {
    unlinkSync(join(dir, file.name))
    console.log(`[backup] 清理旧备份 ${file.name}`)
  }
}

/**
 * 直接复制 db 文件之前先做一次 WAL checkpoint，
 * 否则最新的写入还留在 -wal 里，备份出来的会是旧数据。
 */
export function backupDatabase(): string | null {
  const source = join(app.getPath('userData'), 'workbench.db')
  if (!existsSync(source)) return null

  const db = getDb()
  db.pragma('wal_checkpoint(TRUNCATE)')

  const dir = backupDir()
  mkdirSync(dir, { recursive: true })

  const now = dayjs()
  const period = `${now.isoWeekYear()}-W${String(now.isoWeek()).padStart(2, '0')}`
  const dest = join(dir, `workbench-${period}.db`)

  copyFileSync(source, dest)
  prune(dir)
  console.log(`[backup] 已备份数据库到 ${dest}`)
  return dest
}
