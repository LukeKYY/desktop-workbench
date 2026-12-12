import { randomUUID } from 'node:crypto'
import { getDb } from '../db'
import type {
  Note,
  NoteCreateInput,
  NotePatch,
  NoteQuery,
  NoteRef,
  NoteSummary
} from '@shared/types'

interface NoteRow {
  rowid: number
  id: string
  title: string
  content: string
  created_at: string
  updated_at: string
}

/** 摘要长度：够看出这篇在讲什么，又不至于把列表撑成正文。 */
const EXCERPT_LENGTH = 140

const CJK_PATTERN = /[\u3400-\u4dbf\u4e00-\u9fff]/

/**
 * 中文 bigram 切分。
 * SQLite 自带的 unicode61 分词器会把「今天的复盘」整体当成一个词，
 * 导致搜「复盘」完全命中不了；写入与查询两侧都切成双字后才能逐词对齐。
 * 英文与数字按整词处理，避免把单词拆成无意义的碎片。
 */
export function toBigram(text: string): string {
  const chunks = text.match(/[\u3400-\u4dbf\u4e00-\u9fff]+|[A-Za-z0-9_]+/g) ?? []
  const tokens = new Set<string>()

  for (const chunk of chunks) {
    if (CJK_PATTERN.test(chunk)) {
      if (chunk.length === 1) {
        tokens.add(chunk)
        continue
      }
      for (let index = 0; index < chunk.length - 1; index += 1) {
        tokens.add(chunk.slice(index, index + 2))
      }
    } else {
      tokens.add(chunk.toLowerCase())
    }
  }

  return [...tokens].join(' ')
}

/** 从正文里抽出 [[标题]]，按出现顺序去重。 */
function parseWikiLinks(content: string): string[] {
  const titles = new Set<string>()
  const pattern = /\[\[([^[\]\n]{1,120})\]\]/g
  let match = pattern.exec(content)
  while (match) {
    const title = match[1].trim()
    if (title) titles.add(title)
    match = pattern.exec(content)
  }
  return [...titles]
}

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** 命中关键词时把窗口挪到关键词附近，否则取开头。 */
function buildExcerpt(content: string, keyword?: string): string {
  const text = collapse(content)
  if (!text) return ''

  const at = keyword ? text.toLowerCase().indexOf(keyword.toLowerCase()) : -1
  if (at < 0) {
    return text.length > EXCERPT_LENGTH ? `${text.slice(0, EXCERPT_LENGTH)}…` : text
  }

  const start = Math.max(0, at - 40)
  const end = Math.min(text.length, at + keyword!.length + 80)
  const prefix = start > 0 ? '…' : ''
  const suffix = end < text.length ? '…' : ''
  return `${prefix}${text.slice(start, end)}${suffix}`
}

function toSummary(row: NoteRow, keyword?: string): NoteSummary {
  return {
    id: row.id,
    title: row.title,
    excerpt: buildExcerpt(row.content, keyword),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function rowById(id: string): NoteRow | undefined {
  return getDb().prepare('SELECT rowid, * FROM notes WHERE id = ?').get(id) as NoteRow | undefined
}

/**
 * 重建一篇笔记的索引与出链。
 * 索引与链接都是派生数据，统一在一次事务里随正文一起刷新，避免两者不同步。
 */
function refreshDerived(id: string): void {
  const db = getDb()
  const row = rowById(id)
  if (!row) return

  db.prepare('DELETE FROM notes_fts WHERE rowid = ?').run(row.rowid)
  db.prepare('INSERT INTO notes_fts (rowid, title, content_bigram) VALUES (?, ?, ?)').run(
    row.rowid,
    toBigram(row.title),
    toBigram(row.content)
  )

  db.prepare('DELETE FROM note_links WHERE from_id = ?').run(id)
  const link = db.prepare(
    `INSERT OR IGNORE INTO note_links (from_id, to_id)
     SELECT ?, id FROM notes WHERE title = ? AND id <> ?`
  )
  for (const title of parseWikiLinks(row.content)) {
    link.run(id, title, id)
  }
}

/** 新笔记可能让别的笔记里原本悬空的 [[标题]] 变成有效链接。 */
function relinkReferencesTo(title: string): void {
  const rows = getDb()
    .prepare('SELECT id FROM notes WHERE content LIKE ?')
    .all(`%[[${title}]]%`) as Array<{ id: string }>
  for (const row of rows) refreshDerived(row.id)
}

export function listNotes(query: NoteQuery = {}): NoteSummary[] {
  const keyword = query.search?.trim()
  const limit = query.limit ?? 200
  if (keyword) return searchNotes(keyword, limit)

  const rows = getDb()
    .prepare('SELECT rowid, * FROM notes ORDER BY updated_at DESC LIMIT ?')
    .all(limit) as NoteRow[]
  return rows.map((row) => toSummary(row))
}

export function getNote(id: string): Note {
  const row = rowById(id)
  if (!row) throw new Error('笔记不存在')

  const links = getDb()
    .prepare(
      `SELECT n.id, n.title FROM note_links l
         JOIN notes n ON n.id = l.to_id
        WHERE l.from_id = ?
        ORDER BY n.title ASC`
    )
    .all(id) as NoteRef[]

  const backlinks = getDb()
    .prepare(
      `SELECT n.id, n.title FROM note_links l
         JOIN notes n ON n.id = l.from_id
        WHERE l.to_id = ?
        ORDER BY n.updated_at DESC`
    )
    .all(id) as NoteRef[]

  return {
    ...toSummary(row),
    content: row.content,
    links,
    backlinks
  }
}

export function createNote(input: NoteCreateInput): Note {
  const db = getDb()
  const title = input.title.trim()
  if (!title) throw new Error('笔记标题不能为空')

  const duplicated = db.prepare('SELECT id FROM notes WHERE title = ?').get(title)
  if (duplicated) throw new Error('同名笔记已存在')

  const id = randomUUID()
  const now = new Date().toISOString()

  db.transaction(() => {
    db.prepare(
      'INSERT INTO notes (id, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(id, title, input.content ?? '', now, now)
    refreshDerived(id)
    relinkReferencesTo(title)
  })()

  return getNote(id)
}

export function saveNote(id: string, patch: NotePatch): Note {
  const db = getDb()
  const current = rowById(id)
  if (!current) throw new Error('笔记不存在')

  const nextTitle = patch.title !== undefined ? patch.title.trim() : current.title
  if (!nextTitle) throw new Error('笔记标题不能为空')

  if (nextTitle !== current.title) {
    const duplicated = db
      .prepare('SELECT id FROM notes WHERE title = ? AND id <> ?')
      .get(nextTitle, id)
    if (duplicated) throw new Error('同名笔记已存在')
  }

  const sets: string[] = []
  const params: Array<string> = []

  if (patch.title !== undefined) {
    sets.push('title = ?')
    params.push(nextTitle)
  }
  if (patch.content !== undefined) {
    sets.push('content = ?')
    params.push(patch.content)
  }
  if (sets.length === 0) return getNote(id)

  sets.push('updated_at = ?')
  params.push(new Date().toISOString())

  db.transaction(() => {
    db.prepare(`UPDATE notes SET ${sets.join(', ')} WHERE id = ?`).run(...params, id)
    refreshDerived(id)
    // 改名后，别处 [[新标题]] 的悬空链接也要接上
    if (nextTitle !== current.title) relinkReferencesTo(nextTitle)
  })()

  return getNote(id)
}

export function removeNote(id: string): void {
  const db = getDb()
  const row = rowById(id)
  if (!row) return
  db.transaction(() => {
    db.prepare('DELETE FROM notes_fts WHERE rowid = ?').run(row.rowid)
    db.prepare('DELETE FROM notes WHERE id = ?').run(id)
  })()
}

/**
 * FTS5 检索。双字以上的关键词走索引；
 * 单字关键词没有对应的 bigram，退回 LIKE——这是中文检索必须留的兜底。
 */
export function searchNotes(keyword: string, limit = 50): NoteSummary[] {
  const db = getDb()
  const trimmed = keyword.trim()
  if (!trimmed) return listNotes({ limit })

  const tokens = toBigram(trimmed).split(' ').filter(Boolean)
  const singleChar = trimmed.length === 1

  if (!singleChar && tokens.length > 0) {
    const match = tokens.map((token) => `"${token}"`).join(' ')
    const rows = db
      .prepare(
        `SELECT n.rowid, n.* FROM notes_fts
           JOIN notes n ON n.rowid = notes_fts.rowid
          WHERE notes_fts MATCH ?
          ORDER BY rank
          LIMIT ?`
      )
      .all(match, limit) as NoteRow[]
    if (rows.length > 0) return rows.map((row) => toSummary(row, trimmed))
  }

  const fallback = db
    .prepare(
      `SELECT rowid, * FROM notes
        WHERE title LIKE ? OR content LIKE ?
        ORDER BY updated_at DESC
        LIMIT ?`
    )
    .all(`%${trimmed}%`, `%${trimmed}%`, limit) as NoteRow[]
  return fallback.map((row) => toSummary(row, trimmed))
}
