import { useEffect, useRef, useState } from 'react'
import dayjs from 'dayjs'
import type { Note, NoteSummary } from '@shared/types'
import { MarkdownEditor } from '../components/MarkdownEditor'
import { errorMessage, ipc } from '../lib/ipc'
import { useNote, useNoteMutations, useNotes } from '../lib/queries'

const UNTITLED = '新笔记'

function formatUpdated(iso: string): string {
  const at = dayjs(iso)
  return at.isSame(dayjs(), 'day') ? at.format('HH:mm') : at.format('MM-DD')
}

function NoteListItem({
  note,
  active,
  onSelect
}: {
  note: NoteSummary
  active: boolean
  onSelect: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`w-full rounded-sm border px-3 py-2.5 text-left transition-colors ${
        active ? 'border-accent bg-panel' : 'border-transparent hover:border-rule hover:bg-panel'
      }`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-[13px] font-semibold text-ink">{note.title}</span>
        <span className="flex-none font-mono text-[9.5px] tabular-nums text-muted">
          {formatUpdated(note.updatedAt)}
        </span>
      </div>
      <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-muted">
        {note.excerpt || '空白笔记'}
      </p>
    </button>
  )
}

function LinkList({
  title,
  notes,
  onSelect,
  empty
}: {
  title: string
  notes: Array<{ id: string; title: string }>
  onSelect: (id: string) => void
  empty: string
}): JSX.Element {
  return (
    <div>
      <p className="font-mono text-[10px] tracking-[0.14em] text-muted">
        {title} · {notes.length}
      </p>
      {notes.length === 0 ? (
        <p className="mt-2 text-[11.5px] text-muted">{empty}</p>
      ) : (
        <ul className="mt-2 space-y-1">
          {notes.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onSelect(item.id)}
                className="text-left text-[12px] text-accent hover:underline"
              >
                {item.title}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function NotesView(): JSX.Element {
  const [keywordInput, setKeywordInput] = useState('')
  const [keyword, setKeyword] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [draft, setDraft] = useState<{ title: string; content: string } | null>(null)
  const [dirty, setDirty] = useState(false)
  /** 无边框窗口里原生 confirm 不可靠，删除改成按钮上的二次确认。 */
  const [confirmDelete, setConfirmDelete] = useState(false)

  const { data: notes, isLoading, error: listError } = useNotes(keyword)
  const { data: note } = useNote(selectedId)
  const { create, save, remove } = useNoteMutations()

  /** 用 updatedAt 做版本号：只有服务端内容真的变了才回填，避免打字时被冲掉。 */
  const syncedKey = useRef('')

  // 输入停顿 200ms 再查，避免每个字都打一次 FTS
  useEffect(() => {
    const timer = setTimeout(() => setKeyword(keywordInput), 200)
    return () => clearTimeout(timer)
  }, [keywordInput])

  // 没有选中项时自动落在第一篇，空列表则保持空态
  useEffect(() => {
    if (selectedId || !notes || notes.length === 0) return
    setSelectedId(notes[0].id)
  }, [notes, selectedId])

  useEffect(() => {
    if (!note) return
    const key = `${note.id}|${note.updatedAt}`
    if (syncedKey.current === key) return
    if (dirty) return
    syncedKey.current = key
    setDraft({ title: note.title, content: note.content })
  }, [note, dirty])

  const selectedIdRef = useRef(selectedId)
  selectedIdRef.current = selectedId

  // 自动保存：停手 900ms 落一次库，同时保留手动的 Ctrl+S
  const saveMutate = save.mutate
  useEffect(() => {
    if (!dirty || !selectedId || !draft || !draft.title.trim()) return
    const timer = setTimeout(() => {
      saveMutate(
        { id: selectedId, patch: { title: draft.title, content: draft.content } },
        { onSuccess: () => setDirty(false) }
      )
    }, 900)
    return () => clearTimeout(timer)
  }, [draft, dirty, selectedId, saveMutate])

  const flushSave = (): void => {
    if (!dirty || !selectedId || !draft || !draft.title.trim()) return
    saveMutate(
      { id: selectedId, patch: { title: draft.title, content: draft.content } },
      { onSuccess: () => setDirty(false) }
    )
  }

  const selectNote = (id: string): void => {
    if (id === selectedId) return
    flushSave()
    setDirty(false)
    setConfirmDelete(false)
    setSelectedId(id)
  }

  // 二次确认 4 秒后自动收回，避免一直停在危险态
  useEffect(() => {
    if (!confirmDelete) return
    const timer = setTimeout(() => setConfirmDelete(false), 4000)
    return () => clearTimeout(timer)
  }, [confirmDelete])

  const handleCreate = (): void => {
    create.mutate(`${UNTITLED} ${dayjs().format('MM-DD HH:mm:ss')}`, {
      onSuccess: (created) => {
        setKeywordInput('')
        setKeyword('')
        setDirty(false)
        setSelectedId(created.id)
      }
    })
  }

  const handleDelete = (target: Note): void => {
    remove.mutate(target.id, {
      onSuccess: () => {
        setConfirmDelete(false)
        setSelectedId(null)
        setDraft(null)
        syncedKey.current = ''
      }
    })
  }

  const updateDraft = (patch: Partial<{ title: string; content: string }>): void => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev))
    setDirty(true)
  }

  const searching = keyword.trim().length > 0

  return (
    <div>
      <header className="mb-6 flex items-end justify-between gap-6">
        <div>
          <p className="font-mono text-[10.5px] tracking-[0.16em] text-muted">NOTES · 知识沉淀</p>
          <h1 className="mt-1.5 text-[27px] font-extrabold leading-tight tracking-[-0.01em]">
            笔记
          </h1>
          <p className="mt-1.5 text-[12.5px] text-muted">
            用 [[笔记标题]] 建立双链。任务与复盘都能追到这里，反过来也能追回去。
          </p>
        </div>

        <div className="flex flex-none items-center gap-2">
          <button
            type="button"
            onClick={() => ipc.export.openVault()}
            className="rounded-sm border border-rule px-3 py-2 text-[12px] text-[#3a3b36] transition-colors hover:border-[#c9c4b8]"
          >
            打开 vault
          </button>
          <button
            type="button"
            onClick={handleCreate}
            className="rounded-sm bg-accent px-4 py-2 text-[12.5px] font-semibold text-white transition-colors hover:bg-[#0a5a4a]"
          >
            新建笔记
          </button>
        </div>
      </header>

      <div className="grid grid-cols-[246px_minmax(0,1fr)] items-start gap-7">
        <aside className="border-r border-rule pr-5">
          <div className="relative">
            <input
              value={keywordInput}
              onChange={(event) => setKeywordInput(event.target.value)}
              placeholder="搜索标题与正文"
              className="w-full rounded-sm border border-rule bg-panel px-3 py-2 pr-7 text-[12px] text-ink placeholder:text-[#a8a49a] focus:border-accent"
            />
            {keywordInput ? (
              <button
                type="button"
                aria-label="清空搜索"
                onClick={() => setKeywordInput('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[12px] text-muted hover:text-ink"
              >
                ×
              </button>
            ) : null}
          </div>

          <p className="mt-3 font-mono text-[10px] tracking-[0.12em] text-muted">
            {searching ? `命中 ${notes?.length ?? 0} 篇` : `全部 ${notes?.length ?? 0} 篇`}
          </p>

          <div className="mt-2 space-y-1">
            {isLoading ? (
              <div className="space-y-1">
                {[0, 1, 2].map((index) => (
                  <div key={index} className="h-14 animate-pulse rounded-sm bg-panel" />
                ))}
              </div>
            ) : notes && notes.length > 0 ? (
              notes.map((item) => (
                <NoteListItem
                  key={item.id}
                  note={item}
                  active={item.id === selectedId}
                  onSelect={() => selectNote(item.id)}
                />
              ))
            ) : listError ? (
              <p className="pt-2 text-[11.5px] leading-relaxed text-warn">
                {errorMessage(listError)}
              </p>
            ) : (
              <p className="pt-2 text-[11.5px] leading-relaxed text-muted">
                {searching ? '没有匹配的笔记。换个关键词试试。' : '还没有笔记。先记下今天的一个判断。'}
              </p>
            )}
          </div>

          {create.error || remove.error ? (
            <p className="mt-3 text-[11.5px] text-warn">
              {errorMessage(create.error ?? remove.error)}
            </p>
          ) : null}
        </aside>

        <section className="min-w-0">
          {!selectedId || !draft ? (
            <div className="flex h-[420px] flex-col items-center justify-center rounded-sm border border-dashed border-rule">
              <p className="text-[13px] text-muted">选择左侧一篇笔记，或者新建一篇</p>
              <p className="mt-2 font-mono text-[10.5px] tracking-[0.08em] text-muted">
                行首输入 / 调出斜杠命令
              </p>
            </div>
          ) : (
            <div>
              <div className="flex items-start justify-between gap-4 border-b border-rule pb-3">
                <div className="min-w-0 flex-1">
                  <input
                    value={draft.title}
                    onChange={(event) => updateDraft({ title: event.target.value })}
                    onBlur={flushSave}
                    aria-label="笔记标题"
                    className="w-full bg-transparent text-[21px] font-extrabold leading-tight tracking-[-0.01em] text-ink placeholder:text-[#a8a49a]"
                  />
                  <p className="mt-2 font-mono text-[10px] tracking-[0.06em] text-muted">
                    {save.isPending
                      ? '保存中…'
                      : dirty
                        ? '有未保存的修改'
                        : note
                          ? `已保存 ${dayjs(note.updatedAt).format('MM-DD HH:mm')}`
                          : ''}
                    {' · '}
                    {draft.content.length} 字
                  </p>
                </div>

                <div className="flex flex-none items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={flushSave}
                    disabled={!dirty || save.isPending}
                    className="rounded-sm border border-rule px-3 py-1.5 text-[11.5px] text-[#3a3b36] transition-colors hover:border-[#c9c4b8] disabled:opacity-40"
                  >
                    保存
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!note) return
                      if (!confirmDelete) {
                        setConfirmDelete(true)
                        return
                      }
                      handleDelete(note)
                    }}
                    className={`rounded-sm border px-2.5 py-1.5 text-[11.5px] transition-colors ${
                      confirmDelete
                        ? 'border-[#c42b1c] bg-[#c42b1c] text-white'
                        : 'border-rule text-muted hover:border-[#c42b1c] hover:text-[#c42b1c]'
                    }`}
                  >
                    {confirmDelete ? '确认删除' : '删除'}
                  </button>
                </div>
              </div>

              <div className="mt-3 rounded-sm border border-rule bg-[#fdfcf9]">
                <MarkdownEditor
                  value={draft.content}
                  onChange={(content) => updateDraft({ content })}
                  onSave={flushSave}
                  placeholder="记录想法、结论、待验证的假设…"
                />
              </div>

              {save.error ? (
                <p className="mt-3 text-[12px] text-warn">{errorMessage(save.error)}</p>
              ) : null}

              <div className="mt-5 grid grid-cols-2 gap-6 border-t border-rule pt-4">
                <LinkList
                  title="引用"
                  notes={note?.links ?? []}
                  onSelect={selectNote}
                  empty="还没有用 [[标题]] 引用其它笔记。"
                />
                <LinkList
                  title="反向链接"
                  notes={note?.backlinks ?? []}
                  onSelect={selectNote}
                  empty="还没有其它笔记引用这一篇。"
                />
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
