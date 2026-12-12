import type BetterSqlite3 from 'better-sqlite3'

/**
 * 迁移以 TS 常量形式内联，而不是外部 .sql 文件。
 * 原因：打包成 asar 后外部资源路径容易失效，内联可保证任何运行形态下都能执行。
 */
export interface Migration {
  version: number
  name: string
  sql: string
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'init_task_core',
    sql: /* sql */ `
      CREATE TABLE tasks (
        id          TEXT PRIMARY KEY,
        title       TEXT NOT NULL,
        note        TEXT,
        status      TEXT NOT NULL DEFAULT 'inbox'
                    CHECK (status IN ('inbox', 'today', 'week', 'done', 'dropped')),
        priority    INTEGER NOT NULL DEFAULT 1 CHECK (priority BETWEEN 0 AND 2),
        estimate_min INTEGER,
        due_date    TEXT,
        parent_id   TEXT REFERENCES tasks(id) ON DELETE CASCADE,
        sort_order  REAL NOT NULL DEFAULT 0,
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL,
        completed_at TEXT
      );

      CREATE INDEX idx_tasks_status_due ON tasks (status, due_date);
      CREATE INDEX idx_tasks_parent     ON tasks (parent_id);
      CREATE INDEX idx_tasks_created    ON tasks (created_at DESC);

      CREATE TABLE tags (
        id         TEXT PRIMARY KEY,
        name       TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL
      );

      CREATE TABLE task_tags (
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        tag_id  TEXT NOT NULL REFERENCES tags(id)  ON DELETE CASCADE,
        PRIMARY KEY (task_id, tag_id)
      );

      CREATE INDEX idx_task_tags_tag ON task_tags (tag_id);
    `
  },
  {
    version: 2,
    name: 'focus_and_review',
    sql: /* sql */ `
      -- 一次番茄 = 一行。开始时就落库，结束后回填时长与中断；
      -- 这样即使应用崩溃，也能从「未结束的会话」里恢复计时状态。
      CREATE TABLE focus_sessions (
        id               TEXT PRIMARY KEY,
        task_id          TEXT REFERENCES tasks(id) ON DELETE SET NULL,
        started_at       TEXT NOT NULL,
        ended_at         TEXT,
        planned_min      INTEGER NOT NULL CHECK (planned_min BETWEEN 1 AND 180),
        duration_min     INTEGER NOT NULL DEFAULT 0 CHECK (duration_min >= 0),
        interruptions    INTEGER NOT NULL DEFAULT 0 CHECK (interruptions >= 0),
        interrupt_reason TEXT CHECK (interrupt_reason IN ('person', 'task', 'distraction')),
        completed        INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1))
      );

      CREATE INDEX idx_focus_started ON focus_sessions (started_at DESC);
      CREATE INDEX idx_focus_task    ON focus_sessions (task_id);

      -- 每天一份复盘，date 作为主键天然保证唯一。
      CREATE TABLE reviews (
        date       TEXT PRIMARY KEY,
        done       TEXT NOT NULL DEFAULT '',
        blockers   TEXT NOT NULL DEFAULT '',
        tomorrow   TEXT NOT NULL DEFAULT '',
        summary    TEXT NOT NULL DEFAULT '',
        energy     INTEGER NOT NULL DEFAULT 3 CHECK (energy BETWEEN 1 AND 5),
        mood       TEXT CHECK (mood IN ('calm', 'steady', 'energized', 'tired', 'stuck')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `
  },
  {
    version: 3,
    name: 'notes_reports',
    sql: /* sql */ `
      -- 标题唯一：[[标题]] 是用户唯一愿意手写的引用方式，必须能唯一定位。
      CREATE TABLE notes (
        id         TEXT PRIMARY KEY,
        title      TEXT NOT NULL UNIQUE,
        content    TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX idx_notes_updated ON notes (updated_at DESC);

      -- 链接存 id 而不是标题：改标题不会让历史反向链接失效。
      CREATE TABLE note_links (
        from_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
        to_id   TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
        PRIMARY KEY (from_id, to_id)
      );

      CREATE INDEX idx_note_links_to ON note_links (to_id);

      -- 正文与标题在写入前切成 bigram（双字）再入索引。
      -- unicode61 会把整句中文当成一个词，不预切分则中文检索完全失效。
      CREATE VIRTUAL TABLE notes_fts USING fts5 (
        title,
        content_bigram,
        tokenize = 'unicode61'
      );

      -- 周报以「YYYY-Www」为主键，同一周只保留一份可编辑草稿。
      CREATE TABLE reports (
        period     TEXT PRIMARY KEY,
        start_date TEXT NOT NULL,
        end_date   TEXT NOT NULL,
        body_md    TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `
  },
  {
    version: 4,
    name: 'app_settings',
    sql: /* sql */ `
      -- 简单的键值设置表：目前只存导出目录，后续偏好项可以直接加 key。
      CREATE TABLE settings (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `
  }
]

/**
 * 用 SQLite 内置的 user_version 记录迁移进度，不额外建表。
 * 每个版本在独立事务中执行：迁移中途失败不会留下半张表。
 */
export function runMigrations(db: BetterSqlite3.Database): void {
  const current = db.pragma('user_version', { simple: true }) as number
  const pending = MIGRATIONS.filter((m) => m.version > current).sort((a, b) => a.version - b.version)

  for (const migration of pending) {
    const apply = db.transaction(() => {
      db.exec(migration.sql)
      db.pragma(`user_version = ${migration.version}`)
    })

    try {
      apply()
      console.log(`[db] migrated -> v${migration.version} (${migration.name})`)
    } catch (error) {
      console.error(`[db] migration failed at v${migration.version} (${migration.name})`, error)
      throw error
    }
  }
}
