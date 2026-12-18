import { useCallback, useEffect, useRef, useState } from 'react'
import dayjs from 'dayjs'
import type { Energy, Mood } from '@shared/types'
import { ENERGY_LABEL, MOODS, MOOD_LABEL } from '@shared/types'
import { errorMessage } from '../lib/ipc'
import { useReviewToday, useSaveReview } from '../lib/queries'

type QuestionKey = 'done' | 'blockers' | 'tomorrow' | 'summary'

interface ReviewForm {
  done: string
  blockers: string
  tomorrow: string
  summary: string
  energy: Energy
  mood: Mood | null
}

const QUESTIONS: Array<{
  key: QuestionKey
  label: string
  hint: string
  placeholder: string
  rows: number
}> = [
  {
    key: 'done',
    label: '今天完成了什么？',
    hint: '写事实，不写评价',
    placeholder: '已完成的任务会自动带进来，补充没记下的部分',
    rows: 4
  },
  {
    key: 'blockers',
    label: '哪里卡住了？',
    hint: '卡点就是明天的入口',
    placeholder: '是谁、是什么事、卡在哪一步',
    rows: 3
  },
  {
    key: 'tomorrow',
    label: '明天先做什么？',
    hint: '一条能直接开工的',
    placeholder: '明天打开电脑后的第一件事',
    rows: 3
  },
  {
    key: 'summary',
    label: '值得记下一句什么？',
    hint: '一句就够',
    placeholder: '今天学到的一句话、一个判断',
    rows: 2
  }
]

const ENERGY_LEVELS: readonly Energy[] = [1, 2, 3, 4, 5]

export function ReviewView(): JSX.Element {
  const { data, isLoading, error } = useReviewToday()
  const save = useSaveReview()

  const [form, setForm] = useState<ReviewForm | null>(null)
  const [dirty, setDirty] = useState(false)

  /**
   * 只在「换了一天」或「保存成功」时用服务端数据重置表单。
   * 否则窗口失焦触发的重取会把正在输入的草稿冲掉。
   */
  const syncedKey = useRef<string | null>(null)
  const syncKey = data ? `${data.date}|${data.review?.updatedAt ?? 'new'}` : null
  const formDate = useRef<string | null>(null)

  useEffect(() => {
    if (!data || !syncKey) return

    const dateChanged = formDate.current !== data.date
    // 正在输入时，后台刷新回来的旧数据不能覆盖草稿；只有换了一天或已保存时才接受服务端值
    if (!dateChanged && dirty) return
    if (!dateChanged && syncedKey.current === syncKey) return

    syncedKey.current = syncKey
    formDate.current = data.date

    setForm({
      done: data.review?.done ?? data.autoDone,
      blockers: data.review?.blockers ?? '',
      tomorrow: data.review?.tomorrow ?? '',
      summary: data.review?.summary ?? '',
      energy: data.review?.energy ?? 3,
      mood: data.review?.mood ?? null
    })
    setDirty(false)
  }, [data, syncKey, dirty])

  const update = <K extends keyof ReviewForm>(key: K, value: ReviewForm[K]): void => {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev))
    setDirty(true)
  }

  const handleSave = useCallback((): void => {
    if (!form || !data) return
    save.mutate(
      { date: data.date, ...form },
      { onSuccess: () => setDirty(false) }
    )
  }, [form, data, save])

  const saveMutate = save.mutate
  const latest = useRef<{ date: string; form: ReviewForm } | null>(null)
  latest.current = data && form ? { date: data.date, form } : null
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty

  // 停手 900ms 自动落库：复盘每天都要写，不能依赖「记得点保存」
  useEffect(() => {
    if (!dirty || !form || !data) return
    const timer = setTimeout(() => {
      saveMutate({ date: data.date, ...form }, { onSuccess: () => setDirty(false) })
    }, 900)
    return () => clearTimeout(timer)
  }, [dirty, form, data, saveMutate])

  // 切换视图会卸载本组件，卸载前把还没落库的草稿补存一次
  useEffect(() => {
    return () => {
      const pending = latest.current
      if (dirtyRef.current && pending) saveMutate({ date: pending.date, ...pending.form })
    }
  }, [saveMutate])

  // 保留 Ctrl+S：想立刻落库时不必等自动保存
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        handleSave()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleSave])

  if (error) {
    return <p className="py-6 text-[13px] text-warn">{errorMessage(error)}</p>
  }

  if (isLoading || !data || !form) {
    return (
      <div className="space-y-6 pt-4">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="h-20 animate-pulse rounded-sm bg-panel" />
        ))}
      </div>
    )
  }

  return (
    <div>
      <header className="mb-8 flex items-start justify-between gap-6">
        <div>
          <p className="font-mono text-[10.5px] tracking-[0.16em] text-muted">
            REVIEW · {dayjs(data.date).format('M 月 D 日')}
          </p>
          <h1 className="mt-1.5 text-[27px] font-extrabold leading-tight tracking-[-0.01em]">
            复盘
          </h1>
          <p className="mt-1.5 text-[12.5px] text-muted">
            四问，两分钟。写下来，今天才算真的过完。
          </p>
        </div>

        <div className="flex-none pt-1 text-right">
          <span className="font-mono text-[24px] tabular-nums leading-none text-accent">
            {data.streak}
          </span>
          <p className="mt-1.5 font-mono text-[10px] tracking-[0.12em] text-muted">连续复盘天数</p>
        </div>
      </header>

      <div className="space-y-7">
        {QUESTIONS.map((question, index) => (
          <div key={question.key}>
            <div className="flex items-baseline justify-between gap-4">
              <label htmlFor={`review-${question.key}`} className="flex items-baseline gap-2.5">
                <span className="font-mono text-[10px] tabular-nums text-muted">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <span className="text-[14px] font-semibold text-ink">{question.label}</span>
              </label>
              <span className="font-mono text-[10px] tracking-[0.06em] text-muted">
                {question.hint}
              </span>
            </div>
            <textarea
              id={`review-${question.key}`}
              value={form[question.key]}
              rows={question.rows}
              placeholder={question.placeholder}
              onChange={(event) => update(question.key, event.target.value)}
              className="mt-2 w-full resize-none rounded-sm border border-rule bg-panel px-3.5 py-2.5 text-[13.5px] leading-relaxed text-ink placeholder:text-[#a8a49a] focus:border-accent"
            />
          </div>
        ))}
      </div>

      <div className="mt-8 grid grid-cols-2 gap-8 border-t border-rule pt-6">
        <div>
          <p className="font-mono text-[10px] tracking-[0.14em] text-muted">精力</p>
          <div className="mt-2 flex gap-2">
            {ENERGY_LEVELS.map((level) => (
              <button
                key={level}
                type="button"
                onClick={() => update('energy', level)}
                className={`flex-1 rounded-sm border py-2 text-center transition-colors ${
                  form.energy === level
                    ? 'border-accent bg-panel'
                    : 'border-rule hover:border-[#c9c4b8]'
                }`}
              >
                <span className="block font-mono text-[13px] tabular-nums text-ink">{level}</span>
                <span className="mt-0.5 block text-[9.5px] text-muted">{ENERGY_LABEL[level]}</span>
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="font-mono text-[10px] tracking-[0.14em] text-muted">情绪</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {MOODS.map((mood) => (
              <button
                key={mood}
                type="button"
                onClick={() => update('mood', form.mood === mood ? null : mood)}
                className={`rounded-sm border px-2.5 py-1.5 text-[12px] transition-colors ${
                  form.mood === mood
                    ? 'border-accent bg-panel text-ink'
                    : 'border-rule text-[#3a3b36] hover:border-[#c9c4b8]'
                }`}
              >
                {MOOD_LABEL[mood]}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-8 flex items-center justify-between border-t border-rule pt-5">
        <p className="font-mono text-[10.5px] tracking-[0.06em] text-muted">
          {save.isPending
            ? '保存中…'
            : dirty
              ? '有未保存的修改，停手后自动保存'
              : data.review
                ? `已于 ${dayjs(data.review.updatedAt).format('HH:mm')} 保存`
                : '今天还没有写'}
        </p>

        <button
          type="button"
          onClick={handleSave}
          disabled={!dirty || save.isPending}
          className="rounded-sm bg-accent px-5 py-2.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#0a5a4a] disabled:opacity-40"
        >
          保存复盘
        </button>
      </div>

      {save.error ? (
        <p className="mt-3 text-[12px] text-warn">{errorMessage(save.error)}</p>
      ) : null}
    </div>
  )
}
