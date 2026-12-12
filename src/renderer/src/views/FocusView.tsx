import { useEffect, useState } from 'react'
import dayjs from 'dayjs'
import type { FocusPreset, InterruptReason } from '@shared/types'
import {
  FOCUS_PRESETS,
  INTERRUPT_REASON_HINT,
  INTERRUPT_REASON_LABEL
} from '@shared/types'
import { errorMessage, ipc } from '../lib/ipc'
import { useFocusOverview, useFocusTasks } from '../lib/queries'
import { formatClock, formatMinutes } from '../lib/time'
import { useFocusClock, useFocusStore } from '../stores/focusStore'

const RADIUS = 92
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

const PRESET_HINT: Record<FocusPreset, string> = {
  25: '标准一轮',
  45: '深度一段',
  90: '整块时间'
}

const REASONS: readonly InterruptReason[] = ['person', 'task', 'distraction']

interface PausePromptProps {
  onPick: (reason: InterruptReason) => void
  onCancel: () => void
}

/** 暂停必须归因：这是把「总是被打断」变成可分析数据的唯一机会。 */
function PausePrompt({ onPick, onCancel }: PausePromptProps): JSX.Element {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[rgba(23,24,26,0.32)]">
      <div className="w-[400px] rounded-sm border border-rule bg-bg p-6">
        <p className="font-mono text-[10px] tracking-[0.16em] text-muted">中断归因</p>
        <h2 className="mt-1 text-[17px] font-bold">刚才是什么打断了你？</h2>
        <p className="mt-1 text-[12px] leading-relaxed text-muted">
          记下来才有价值——一周后你会看到自己的注意力漏在哪。
        </p>

        <div className="mt-4 space-y-2">
          {REASONS.map((reason) => (
            <button
              key={reason}
              type="button"
              onClick={() => onPick(reason)}
              className="w-full rounded-sm border border-rule px-3.5 py-2.5 text-left transition-colors hover:border-accent"
            >
              <span className="text-[13.5px] font-semibold text-ink">
                {INTERRUPT_REASON_LABEL[reason]}
              </span>
              <span className="mt-0.5 block text-[11.5px] text-muted">
                {INTERRUPT_REASON_HINT[reason]}
              </span>
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onCancel}
          className="mt-4 w-full rounded-sm border border-rule py-2 text-[12px] text-muted hover:text-ink"
        >
          什么都没发生，继续计时
        </button>
      </div>
    </div>
  )
}

export function FocusView(): JSX.Element {
  const { data: overview } = useFocusOverview()
  const { data: bindableTasks = [] } = useFocusTasks()

  const phase = useFocusStore((state) => state.phase)
  const presetMin = useFocusStore((state) => state.presetMin)
  const boundTask = useFocusStore((state) => state.task)
  const interruptions = useFocusStore((state) => state.interruptions)
  const lastReason = useFocusStore((state) => state.lastReason)
  const lastFinished = useFocusStore((state) => state.lastFinished)
  const storeError = useFocusStore((state) => state.error)

  const setPreset = useFocusStore((state) => state.setPreset)
  const setTask = useFocusStore((state) => state.setTask)
  const adopt = useFocusStore((state) => state.adopt)
  const syncFromServer = useFocusStore((state) => state.syncFromServer)
  const beginPause = useFocusStore((state) => state.beginPause)
  const attributeReason = useFocusStore((state) => state.attributeReason)
  const resume = useFocusStore((state) => state.resume)
  const finishEarly = useFocusStore((state) => state.finishEarly)
  const discard = useFocusStore((state) => state.discard)

  const clock = useFocusClock()
  const [askReason, setAskReason] = useState(false)
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState<string | null>(null)

  const runningFromServer = overview?.running ?? null

  // 服务端会话是权威来源：刷新、恢复、重开都靠这一步把表盘接回来
  useEffect(() => {
    syncFromServer(runningFromServer)
  }, [runningFromServer, syncFromServer])

  const handleStart = async (): Promise<void> => {
    setStarting(true)
    setStartError(null)
    try {
      const session = await ipc.focus.start({
        taskId: boundTask?.id ?? null,
        plannedMin: presetMin
      })
      adopt(session)
    } catch (error) {
      setStartError(errorMessage(error))
    } finally {
      setStarting(false)
    }
  }

  const handlePickReason = (reason: InterruptReason): void => {
    attributeReason(reason)
    setAskReason(false)
  }

  const handleCancelPause = (): void => {
    // 取消归因等于「什么都没发生」：不计中断，接着计时
    resume()
    setAskReason(false)
  }

  const sessions = overview?.todaySessions ?? []
  const phaseLabel = phase === 'running' ? '专注中' : phase === 'paused' ? '已暂停' : '准备开始'
  const ringStroke = phase === 'paused' ? 'var(--accent2)' : 'var(--accent)'
  const boundMissing =
    boundTask !== null && !bindableTasks.some((task) => task.id === boundTask.id)

  return (
    <div>
      <header className="mb-8 flex items-start justify-between gap-6">
        <div>
          <p className="font-mono text-[10.5px] tracking-[0.16em] text-muted">FOCUS · 番茄</p>
          <h1 className="mt-1.5 text-[27px] font-extrabold leading-tight tracking-[-0.01em]">
            专注
          </h1>
          <p className="mt-1.5 text-[12.5px] text-muted">选一件今天的事，绑上去，然后只做它。</p>
        </div>

        <div className="flex flex-none gap-8 pt-1 text-right">
          <div>
            <span className="font-mono text-[24px] tabular-nums leading-none text-ink">
              {overview?.todayMinutes ?? 0}
            </span>
            <p className="mt-1.5 font-mono text-[10px] tracking-[0.12em] text-muted">今日分钟</p>
          </div>
          <div>
            <span className="font-mono text-[24px] tabular-nums leading-none text-ink">
              {overview?.weekMinutes ?? 0}
            </span>
            <p className="mt-1.5 font-mono text-[10px] tracking-[0.12em] text-muted">本周分钟</p>
          </div>
        </div>
      </header>

      <section className="flex items-center gap-10 border-y border-rule py-8">
        <div className="relative h-[208px] w-[208px] flex-none">
          <svg viewBox="0 0 200 200" className="h-full w-full -rotate-90" aria-hidden>
            <circle cx="100" cy="100" r={RADIUS} fill="none" stroke="var(--rule)" strokeWidth="3" />
            <circle
              cx="100"
              cy="100"
              r={RADIUS}
              fill="none"
              stroke={ringStroke}
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={CIRCUMFERENCE}
              strokeDashoffset={CIRCUMFERENCE * (1 - clock.progress)}
              className="transition-[stroke-dashoffset] duration-500 ease-linear"
            />
          </svg>

          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-mono text-[40px] tabular-nums leading-none tracking-[-0.02em] text-ink">
              {formatClock(clock.remainingMs)}
            </span>
            <span className="mt-2.5 font-mono text-[10px] tracking-[0.16em] text-muted">
              {phaseLabel}
            </span>
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <p className="font-mono text-[10px] tracking-[0.14em] text-muted">时长</p>
          <div className="mt-2 flex gap-2">
            {FOCUS_PRESETS.map((preset) => {
              const active = presetMin === preset
              return (
                <button
                  key={preset}
                  type="button"
                  disabled={phase !== 'idle'}
                  onClick={() => setPreset(preset)}
                  className={`flex-1 rounded-sm border px-3 py-2 text-left transition-colors disabled:opacity-45 ${
                    active ? 'border-accent bg-panel' : 'border-rule hover:border-[#c9c4b8]'
                  }`}
                >
                  <span className="font-mono text-[14px] tabular-nums text-ink">{preset}</span>
                  <span className="ml-1 font-mono text-[9.5px] tracking-[0.08em] text-muted">
                    MIN
                  </span>
                  <span className="mt-0.5 block text-[10.5px] text-muted">
                    {PRESET_HINT[preset]}
                  </span>
                </button>
              )
            })}
          </div>

          <p className="mt-5 font-mono text-[10px] tracking-[0.14em] text-muted">绑定任务</p>
          <select
            value={boundTask?.id ?? ''}
            disabled={phase !== 'idle'}
            onChange={(event) => {
              const picked = bindableTasks.find((task) => task.id === event.target.value)
              setTask(picked ? { id: picked.id, title: picked.title } : null)
            }}
            className="mt-2 w-full appearance-none rounded-sm border border-rule bg-transparent px-3 py-2 text-[13px] text-ink disabled:text-muted"
          >
            <option value="">不绑定任务</option>
            {boundMissing && boundTask ? (
              <option value={boundTask.id}>{boundTask.title}</option>
            ) : null}
            {bindableTasks.map((task) => (
              <option key={task.id} value={task.id}>
                {task.title}
              </option>
            ))}
          </select>

          <div className="mt-6 flex items-center gap-2.5">
            {phase === 'idle' ? (
              <button
                type="button"
                onClick={() => void handleStart()}
                disabled={starting}
                className="rounded-sm bg-accent px-5 py-2.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#0a5a4a] disabled:opacity-60"
              >
                {starting ? '准备中…' : `开始 ${presetMin} 分钟`}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (phase === 'running') {
                      beginPause()
                      setAskReason(true)
                    } else {
                      resume()
                    }
                  }}
                  className="rounded-sm bg-accent px-5 py-2.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#0a5a4a]"
                >
                  {phase === 'running' ? '暂停' : '继续'}
                </button>
                <button
                  type="button"
                  onClick={finishEarly}
                  className="rounded-sm border border-rule px-3.5 py-2.5 text-[12.5px] text-[#3a3b36] hover:border-[#c9c4b8]"
                >
                  结束并计入
                </button>
                <button
                  type="button"
                  onClick={discard}
                  className="px-2 py-2.5 text-[12.5px] text-muted hover:text-warn"
                >
                  放弃
                </button>
              </>
            )}
          </div>

          {phase !== 'idle' ? (
            <p className="mt-3 font-mono text-[10.5px] tracking-[0.06em] text-muted">
              中断 {interruptions} 次
              {lastReason ? ` · 最近：${INTERRUPT_REASON_LABEL[lastReason]}` : ''}
            </p>
          ) : lastFinished ? (
            <p className="mt-3 text-[11.5px] text-muted">
              上一轮已记入 {lastFinished.durationMin} 分钟
              {lastFinished.interruptions > 0 ? ` · 中断 ${lastFinished.interruptions} 次` : ''}
              {lastFinished.completed ? ' · 完整完成' : ' · 提前结束'}
            </p>
          ) : null}

          {(startError ?? storeError) ? (
            <p className="mt-3 text-[12px] text-warn">{startError ?? storeError}</p>
          ) : null}
        </div>
      </section>

      <section className="mt-10">
        <div className="flex items-baseline justify-between border-b border-ink pb-2">
          <h2 className="font-mono text-[10.5px] tracking-[0.16em] text-muted">今日记录</h2>
          <span className="font-mono text-[11px] tabular-nums text-accent">
            {sessions.length} 轮 · {formatMinutes(overview?.todayMinutes ?? 0)}
            {(overview?.interruptionsToday ?? 0) > 0
              ? ` · 中断 ${overview?.interruptionsToday}`
              : ''}
          </span>
        </div>

        {sessions.length === 0 ? (
          <p className="border-b border-rule py-8 text-[13px] text-muted">
            今天还没有完成的番茄。选好时长，开始第一轮。
          </p>
        ) : (
          sessions.map((session) => (
            <div
              key={session.id}
              className="flex items-baseline gap-3 border-b border-rule py-3"
            >
              <span className="font-mono text-[11px] tabular-nums text-muted">
                {dayjs(session.startedAt).format('HH:mm')}
              </span>
              <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink">
                {session.taskTitle ?? '未绑定任务'}
              </span>
              <span className="font-mono text-[12px] tabular-nums text-ink">
                {session.durationMin} 分钟
              </span>
              {session.interruptions > 0 ? (
                <span className="font-mono text-[10.5px] text-warn">
                  中断 {session.interruptions}
                </span>
              ) : null}
              <span
                className={`w-[42px] flex-none text-right font-mono text-[10px] tracking-[0.06em] ${
                  session.completed ? 'text-accent' : 'text-muted'
                }`}
              >
                {session.completed ? '完整' : '提前'}
              </span>
            </div>
          ))
        )}
      </section>

      {askReason ? (
        <PausePrompt onPick={handlePickReason} onCancel={handleCancelPause} />
      ) : null}
    </div>
  )
}
