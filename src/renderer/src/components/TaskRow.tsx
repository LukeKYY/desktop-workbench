import { useState } from 'react'
import type { Priority, Task } from '@shared/types'
import { PRIORITY_LABEL } from '@shared/types'

interface Props {
  task: Task
  onToggle: (task: Task) => void
  onCyclePriority: (task: Task) => void
  onMoveToToday?: (task: Task) => void
  onMoveToWeek?: (task: Task) => void
  /** 今日名额已满：按钮保留但置灰，避免点了才报错。 */
  todayFull?: boolean
  onRemove: (task: Task) => void
}

const PRIORITY_STYLE: Record<Priority, string> = {
  0: 'border-accent text-accent',
  1: 'border-[#b8b2a4] text-[#6c6b66]',
  2: 'border-rule text-[#9a968b]'
}

export function TaskRow({
  task,
  onToggle,
  onCyclePriority,
  onMoveToToday,
  onMoveToWeek,
  todayFull = false,
  onRemove
}: Props): JSX.Element {
  const done = task.status === 'done'
  // 行内二次确认：不使用 window.confirm。原生模态框关闭后会丢输入法上下文，
  // 表现为「删除之后文本框打不进字」。
  const [confirming, setConfirming] = useState(false)

  return (
    <div className="group flex items-start gap-3 border-b border-rule py-3.5">
      <button
        type="button"
        onClick={() => onToggle(task)}
        aria-label={done ? '恢复任务' : '完成任务'}
        className={`mt-0.5 flex h-[18px] w-[18px] flex-none items-center justify-center rounded-full border transition-colors ${
          done ? 'border-accent bg-accent text-white' : 'border-[#c9c4b8] hover:border-accent'
        }`}
      >
        {done ? (
          <svg width="9" height="9" viewBox="0 0 10 10" aria-hidden>
            <path d="M1 5.2 L3.8 8 L9 2" stroke="currentColor" strokeWidth="1.6" fill="none" />
          </svg>
        ) : null}
      </button>

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span
            className={`text-[14.5px] leading-snug ${
              done ? 'text-muted line-through decoration-[#c9c4b8]' : 'text-ink'
            }`}
          >
            {task.title}
          </span>
        </div>

        {task.note ? (
          <p className="mt-1 line-clamp-2 text-[12.5px] leading-relaxed text-muted">{task.note}</p>
        ) : null}

        {task.tags.length > 0 ? (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {task.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-sm bg-panel px-1.5 py-0.5 font-mono text-[10px] tracking-[0.04em] text-muted"
              >
                {tag}
              </span>
            ))}
          </div>
        ) : null}
      </div>

      <div className="flex flex-none items-center gap-2 pt-0.5">
        <button
          type="button"
          onClick={() => onCyclePriority(task)}
          title="点击切换优先级"
          className={`rounded-sm border px-1.5 py-0.5 font-mono text-[10px] tracking-[0.06em] ${PRIORITY_STYLE[task.priority]}`}
        >
          {PRIORITY_LABEL[task.priority]}
        </button>

        {onMoveToWeek && !done ? (
          <button
            type="button"
            onClick={() => onMoveToWeek(task)}
            title="移到本周"
            className="hidden rounded-sm border border-rule px-1.5 py-0.5 font-mono text-[10px] text-muted hover:border-accent hover:text-accent group-hover:block"
          >
            本 周
          </button>
        ) : null}

        {onMoveToToday && !done ? (
          <button
            type="button"
            onClick={() => onMoveToToday(task)}
            disabled={todayFull}
            title={todayFull ? '今日三件已满：先完成或移出一件' : '移到今日'}
            className={`hidden rounded-sm border px-1.5 py-0.5 font-mono text-[10px] group-hover:block ${
              todayFull
                ? 'cursor-not-allowed border-rule text-[#c9c4b8]'
                : 'border-rule text-muted hover:border-accent hover:text-accent'
            }`}
          >
            今 日
          </button>
        ) : null}

        {confirming ? (
          <span className="flex flex-none items-center gap-1.5">
            <button
              type="button"
              onClick={() => onRemove(task)}
              className="rounded-sm border border-warn px-1.5 py-0.5 font-mono text-[10px] text-warn"
            >
              确认删除
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="rounded-sm border border-rule px-1.5 py-0.5 font-mono text-[10px] text-muted hover:text-ink"
            >
              取消
            </button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            title="删除任务"
            className="hidden h-5 w-5 items-center justify-center text-muted hover:text-warn group-hover:flex"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
              <path d="M1 1 L9 9 M9 1 L1 9" stroke="currentColor" strokeWidth="1.3" fill="none" />
            </svg>
          </button>
        )}
      </div>
    </div>
  )
}
