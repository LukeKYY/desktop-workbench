import { app } from 'electron'
import Database from 'better-sqlite3'
import { join } from 'node:path'
import { runMigrations } from './migrations'

let instance: Database.Database | null = null

/**
 * 单例连接。better-sqlite3 是同步 API，单连接即可满足个人级数据量，
 * 也避免了连接池带来的并发写冲突。
 */
export function getDb(): Database.Database {
  if (instance) return instance

  const file = join(app.getPath('userData'), 'workbench.db')
  const db = new Database(file)

  // WAL：读写不互相阻塞；NORMAL 在 WAL 下已足够安全且明显更快。
  db.pragma('journal_mode = WAL')
  db.pragma('synchronous = NORMAL')
  db.pragma('foreign_keys = ON')

  runMigrations(db)

  instance = db
  console.log(`[db] opened ${file}`)
  return instance
}

/** 应用退出前调用，确保 WAL 落盘、文件句柄释放。 */
export function closeDb(): void {
  if (!instance) return
  instance.close()
  instance = null
}
