import { useEffect, useRef, useState } from 'react'
import { errorMessage, ipc } from '../lib/ipc'
import { useTaskMutations } from '../lib/queries'

/**
 * 全局快捷键唤起的迷你窗口。
 * 只做一件事：把一句话安全地放进收件箱，然后立刻消失。
 */
export function CaptureApp(): JSX.Element {
  const [value, setValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const { create } = useTaskMutations()

  useEffect(() => {
    inputRef.current?.focus()

    // 窗口显示时重新聚焦，保证键盘输入永远直达输入框
    const handleFocus = (): void => inputRef.current?.focus()
    window.addEventListener('focus', handleFocus)
    return () => window.removeEventListener('focus', handleFocus)
  }, [])

  const close = (): void => {
    setValue('')
    ipc.window.hideCapture()
  }

  const submit = (): void => {
    const title = value.trim()
    if (!title || create.isPending) return

    create.mutate(
      { title, status: 'inbox' },
      {
        onSuccess: close,
        onError: () => inputRef.current?.focus()
      }
    )
  }

  return (
    <div className="drag flex h-full flex-col justify-center gap-2.5 bg-bg px-7">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] tracking-[0.16em] text-accent">收件箱 · 快速捕获</span>
        <span className="font-mono text-[10px] tracking-[0.08em] text-muted">ENTER 保存 · ESC 取消</span>
      </div>

      <input
        ref={inputRef}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            submit()
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            close()
          }
        }}
        placeholder="现在想到什么？"
        spellCheck={false}
        className="no-drag w-full border-b border-rule bg-transparent pb-2 text-[19px] leading-snug text-ink placeholder:text-[#a8a49a] focus:border-accent"
      />

      {create.error ? (
        <p className="text-[11.5px] text-warn">{errorMessage(create.error)}</p>
      ) : (
        <p className="font-mono text-[10px] tracking-[0.08em] text-muted">
          先记下来，稍后再决定它属于哪天
        </p>
      )}
    </div>
  )
}
