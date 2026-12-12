import { useRef, useState } from 'react'
import type { TaskStatus } from '@shared/types'
import { errorMessage } from '../lib/ipc'
import { useTaskMutations } from '../lib/queries'

interface Props {
  status: TaskStatus
  /** 今日名额已满：仍然保留输入框，提交时才说明原因，避免整块输入区消失。 */
  full?: boolean
  fullHint?: string
}

export function TaskComposer({ status, full, fullHint }: Props): JSX.Element {
  const [value, setValue] = useState('')
  const [blocked, setBlocked] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const { create } = useTaskMutations()

  const submit = (): void => {
    const title = value.trim()
    if (!title || create.isPending) return

    if (full) {
      setBlocked(true)
      return
    }

    setBlocked(false)
    create.mutate(
      { title, status },
      {
        onSuccess: () => {
          setValue('')
          setBlocked(false)
        },
        onError: () => setValue(title)
      }
    )
  }

  return (
    <div
      className="cursor-text border-b border-rule"
      onMouseDown={(event) => {
        // 整行都可点：命中区域小于视觉行高时，用户点行内空白会以为输入框坏了
        const target = event.target as HTMLElement
        if (target.closest('button') || target.tagName === 'INPUT') return
        event.preventDefault()
        inputRef.current?.focus()
      }}
    >
      <div className="flex items-center gap-3 py-3.5">
        <span className="font-mono text-[13px] text-muted">+</span>
        <input
          ref={inputRef}
          value={value}
          onChange={(event) => {
            setValue(event.target.value)
            if (blocked) setBlocked(false)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              submit()
            }
            if (event.key === 'Escape') event.currentTarget.blur()
          }}
          placeholder={full ? '今日已满，先完成或移出一件' : '添加一条任务，回车即可'}
          className="h-7 w-full bg-transparent text-[14.5px] text-ink placeholder:text-[#a8a49a]"
          spellCheck={false}
        />
        {value.trim().length > 0 ? (
          <button
            type="button"
            onClick={submit}
            disabled={create.isPending}
            className="flex-none font-mono text-[10.5px] tracking-[0.1em] text-accent hover:underline disabled:opacity-50"
          >
            ENTER
          </button>
        ) : null}
      </div>

      {blocked ? (
        <p className="-mt-1 pb-3 text-[12px] text-warn">{fullHint ?? '当前视图暂不可添加'}</p>
      ) : null}

      {create.error ? (
        <p className="-mt-1 pb-3 text-[12px] text-warn">{errorMessage(create.error)}</p>
      ) : null}
    </div>
  )
}
