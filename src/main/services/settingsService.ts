import { getDb } from '../db'

/**
 * 键值设置。只放「用户自己改过、且需要跨次启动保留」的偏好，
 * 界面状态一律留在渲染进程，不进库。
 */
export function getSetting(key: string): string | null {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined
  return row ? row.value : null
}

/** value 传 null 表示删除该设置，回落到默认值。 */
export function setSetting(key: string, value: string | null): void {
  const db = getDb()
  if (value === null) {
    db.prepare('DELETE FROM settings WHERE key = ?').run(key)
    return
  }
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, value)
}
