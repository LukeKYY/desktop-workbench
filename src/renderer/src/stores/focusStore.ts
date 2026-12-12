import { create } from 'zustand'
import type { FocusPreset, FocusSession, InterruptReason } from '@shared/types'
import { FOCUS_PRESETS } from '@shared/types'

export interface FocusTaskRef {
  id: string
  title: string
}

/** 交给 FocusKeeper 落库的结算结果。 */
export interface FocusOutcome {
  sessionId: string
  durationMin: number
  interruptions: number
  interruptReason: InterruptReason | null
  completed: boolean
}

export type FocusPending =
  | { kind: 'finish'; payload: FocusOutcome }
  | { kind: 'discard'; sessionId: string }

type FocusPhase = 'idle' | 'running' | 'paused'

interface FocusState {
  /** 下一轮（或当前轮）的预设时长。 */
  presetMin: FocusPreset
  task: FocusTaskRef | null
  sessionId: string | null
  phase: FocusPhase
  /** 已结算的专注毫秒数，不含当前正在跑的片段。 */
  elapsedMs: number
  /** 当前片段的起点；暂停或空闲时为 null。 */
  runStartedAt: number | null
  interruptions: number
  lastReason: InterruptReason | null
  /** 已冻结计时、正在等待用户选择中断原因。 */
  awaitingReason: boolean
  /** 心跳时间戳，驱动剩余时间重算。 */
  now: number
  /** 待 FocusKeeper 落库的请求；为 null 表示没有待办。 */
  pending: FocusPending | null
  /** 上一轮已入账的结果，用于给用户一个「记下了」的反馈。 */
  lastFinished: FocusOutcome | null
  error: string | null

  setPreset: (preset: FocusPreset) => void
  setTask: (task: FocusTaskRef | null) => void
  /** 采纳一条服务端会话（新开或崩溃后恢复）。 */
  adopt: (session: FocusSession) => void
  syncFromServer: (running: FocusSession | null) => void
  /** 冻结计时并等待归因；此时还没有计入中断。 */
  beginPause: () => void
  /** 归因完成后才真正记一次中断。 */
  attributeReason: (reason: InterruptReason) => void
  resume: () => void
  finishEarly: () => void
  discard: () => void
  tick: () => void
  settle: (outcome: FocusOutcome | null) => void
  fail: (message: string) => void
}

function limitMs(presetMin: FocusPreset): number {
  return presetMin * 60_000
}

function toPreset(min: number): FocusPreset {
  return (FOCUS_PRESETS as readonly number[]).includes(min) ? (min as FocusPreset) : 25
}

function liveElapsed(state: FocusState): number {
  if (state.phase === 'running' && state.runStartedAt !== null) {
    return state.elapsedMs + Math.max(0, Date.now() - state.runStartedAt)
  }
  return state.elapsedMs
}

/**
 * 计时器的表盘必须活在 React 组件之外：用户切到「今日」列表时，
 * 组件卸载了，但番茄还在走。这个 store 就是那块表盘。
 */
export const useFocusStore = create<FocusState>()((set, get) => ({
  presetMin: 25,
  task: null,
  sessionId: null,
  phase: 'idle',
  elapsedMs: 0,
  runStartedAt: null,
  interruptions: 0,
  lastReason: null,
  awaitingReason: false,
  now: Date.now(),
  pending: null,
  lastFinished: null,
  error: null,

  setPreset: (preset) => {
    if (get().sessionId) return
    set({ presetMin: preset })
  },

  setTask: (task) => {
    if (get().sessionId) return
    set({ task })
  },

  adopt: (session) => {
    if (get().phase !== 'idle') return

    const presetMin = toPreset(session.plannedMin)
    // 服务端 startedAt 是真实起点：崩溃后重开也能接着算，而不是从零开始
    const elapsedMs = Math.min(
      Math.max(0, Date.now() - new Date(session.startedAt).getTime()),
      limitMs(presetMin)
    )

    set({
      sessionId: session.id,
      task: session.taskId
        ? { id: session.taskId, title: session.taskTitle ?? '已删除的任务' }
        : null,
      presetMin,
      phase: 'running',
      elapsedMs,
      runStartedAt: Date.now(),
      interruptions: session.interruptions,
      lastReason: session.interruptReason,
      awaitingReason: false,
      now: Date.now(),
      pending: null,
      error: null,
      lastFinished: null
    })

    ensureTicker()
  },

  /**
   * 服务端仍是权威：页面刷新、切回窗口时用它校准本地表盘。
   * 三条跳过规则分别对应：正在计时、等待落库、以及刚落库完但查询结果还没刷新。
   */
  syncFromServer: (running) => {
    const state = get()
    if (!running) return
    if (state.phase !== 'idle' || state.pending) return
    if (state.lastFinished?.sessionId === running.id) return
    state.adopt(running)
  },

  /**
   * 先停表，再问原因。
   * 如果等用户选完原因才停表，纠结的那十几秒会被算进专注时长。
   */
  beginPause: () => {
    const state = get()
    if (state.phase !== 'running' || !state.sessionId) return

    stopTicker()
    set({
      phase: 'paused',
      elapsedMs: Math.min(liveElapsed(state), limitMs(state.presetMin)),
      runStartedAt: null,
      awaitingReason: true,
      now: Date.now()
    })
  },

  attributeReason: (reason) => {
    const state = get()
    if (!state.awaitingReason) return
    set({
      awaitingReason: false,
      interruptions: state.interruptions + 1,
      lastReason: reason
    })
  },

  resume: () => {
    const state = get()
    if (state.phase !== 'paused') return
    // 取消归因等同于「什么都没发生」：不计中断，直接接着走
    set({
      phase: 'running',
      runStartedAt: Date.now(),
      awaitingReason: false,
      now: Date.now()
    })
    ensureTicker()
  },

  finishEarly: () => {
    const state = get()
    if (!state.sessionId) return

    const elapsed = Math.min(liveElapsed(state), limitMs(state.presetMin))
    stopTicker()

    // 不足一分钟不算一轮：直接丢弃，避免统计里堆满 0 分钟的记录
    if (elapsed < 60_000) {
      set({
        pending: { kind: 'discard', sessionId: state.sessionId },
        sessionId: null,
        phase: 'idle',
        elapsedMs: 0,
        runStartedAt: null,
        interruptions: 0,
        lastReason: null,
        awaitingReason: false,
        now: Date.now()
      })
      return
    }

    const outcome: FocusOutcome = {
      sessionId: state.sessionId,
      durationMin: Math.round(elapsed / 60_000),
      interruptions: state.interruptions,
      interruptReason: state.lastReason,
      completed: false
    }

    set({
      pending: { kind: 'finish', payload: outcome },
      sessionId: null,
      phase: 'idle',
      elapsedMs: 0,
      runStartedAt: null,
      interruptions: 0,
      lastReason: null,
      awaitingReason: false,
      now: Date.now()
    })
  },

  discard: () => {
    const state = get()
    if (!state.sessionId) return

    stopTicker()
    set({
      pending: { kind: 'discard', sessionId: state.sessionId },
      sessionId: null,
      phase: 'idle',
      elapsedMs: 0,
      runStartedAt: null,
      interruptions: 0,
      lastReason: null,
      awaitingReason: false,
      now: Date.now()
    })
  },

  tick: () => {
    const state = get()
    if (state.phase !== 'running' || !state.sessionId) {
      stopTicker()
      return
    }

    if (liveElapsed(state) >= limitMs(state.presetMin)) {
      stopTicker()
      const outcome: FocusOutcome = {
        sessionId: state.sessionId,
        durationMin: state.presetMin,
        interruptions: state.interruptions,
        interruptReason: state.lastReason,
        completed: true
      }
      set({
        pending: { kind: 'finish', payload: outcome },
        sessionId: null,
        phase: 'idle',
        elapsedMs: 0,
        runStartedAt: null,
        interruptions: 0,
        lastReason: null,
        awaitingReason: false,
        now: Date.now()
      })
      return
    }

    set({ now: Date.now() })
  },

  settle: (outcome) => {
    set((state) => ({
      pending: null,
      error: null,
      // 放弃不该抹掉上一轮的成功反馈
      lastFinished: outcome ?? state.lastFinished
    }))
  },

  fail: (message) => {
    set({ pending: null, error: message })
  }
}))

/* ------------------------------------------------------------------ *
 * 心跳：只在有运行中的片段时存在，避免空转
 * ------------------------------------------------------------------ */

let ticker: ReturnType<typeof setInterval> | null = null

function ensureTicker(): void {
  if (ticker !== null) return
  ticker = setInterval(() => useFocusStore.getState().tick(), 500)
}

function stopTicker(): void {
  if (ticker === null) return
  clearInterval(ticker)
  ticker = null
}

/** 供组件读取的实时读数：剩余时间、已用时间与进度。 */
export function useFocusClock(): {
  remainingMs: number
  elapsedMs: number
  progress: number
} {
  const presetMin = useFocusStore((state) => state.presetMin)
  const elapsedMs = useFocusStore((state) => state.elapsedMs)
  const runStartedAt = useFocusStore((state) => state.runStartedAt)
  const phase = useFocusStore((state) => state.phase)
  const now = useFocusStore((state) => state.now)

  const limit = limitMs(presetMin)
  const live =
    phase === 'running' && runStartedAt !== null
      ? elapsedMs + Math.max(0, now - runStartedAt)
      : elapsedMs
  const clamped = Math.min(live, limit)

  return {
    remainingMs: Math.max(0, limit - clamped),
    elapsedMs: clamped,
    progress: clamped / limit
  }
}
