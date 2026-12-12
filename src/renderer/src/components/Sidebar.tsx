import type { NavTarget, TaskViewKey } from '@shared/types'
import { useTaskCounts } from '../lib/queries'
import { formatClock } from '../lib/time'
import { useFocusClock, useFocusStore } from '../stores/focusStore'
import { useUiStore } from '../stores/uiStore'

const TASK_NAV: Array<{ key: TaskViewKey; label: string }> = [
  { key: 'today', label: '今日' },
  { key: 'inbox', label: '收件箱' },
  { key: 'week', label: '本周' }
]

const RHYTHM_NAV: Array<{ key: NavTarget; label: string }> = [
  { key: 'focus', label: '专注' },
  { key: 'review', label: '复盘' }
]

const ASSET_NAV: Array<{ key: NavTarget; label: string }> = [
  { key: 'notes', label: '笔记' },
  { key: 'report', label: '周报' }
]

interface NavButtonProps {
  label: string
  active: boolean
  count?: number
  onClick: () => void
}

function NavButton({ label, active, count, onClick }: NavButtonProps): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center justify-between rounded-sm px-3 py-2 text-left text-[13.5px] transition-colors ${
        active ? 'bg-panel font-semibold text-ink' : 'text-[#3a3b36] hover:bg-panel hover:text-ink'
      }`}
    >
      <span className="flex items-center gap-2">
        <span className={`h-1 w-1 rounded-full ${active ? 'bg-accent' : 'bg-transparent'}`} />
        {label}
      </span>
      {count !== undefined && count > 0 ? (
        <span className="font-mono text-[11px] tabular-nums text-muted">{count}</span>
      ) : null}
    </button>
  )
}

export function Sidebar(): JSX.Element {
  const view = useUiStore((state) => state.view)
  const setView = useUiStore((state) => state.setView)
  const { data: counts } = useTaskCounts()

  const phase = useFocusStore((state) => state.phase)
  const clock = useFocusClock()
  const focusing = phase !== 'idle'

  const badge = (key: TaskViewKey): number | undefined => {
    if (!counts) return undefined
    if (key === 'today') return counts.today
    if (key === 'inbox') return counts.inbox
    return counts.week
  }

  return (
    <nav className="flex w-52 flex-none flex-col border-r border-rule bg-bg px-3 py-4">
      {/* 三个分组在小窗口下会超出可视高度，导航区单独滚动，底部统计常驻 */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <p className="px-3 pb-2 font-mono text-[10px] tracking-[0.16em] text-muted">VIEWS</p>

        <div className="space-y-0.5">
          {TASK_NAV.map((item) => (
            <NavButton
              key={item.key}
              label={item.label}
              active={view === item.key}
              count={badge(item.key)}
              onClick={() => setView(item.key)}
            />
          ))}
        </div>

        <p className="px-3 pb-2 pt-5 font-mono text-[10px] tracking-[0.16em] text-muted">
          RHYTHM
        </p>

        <div className="space-y-0.5">
          {RHYTHM_NAV.map((item) => (
            <NavButton
              key={item.key}
              label={item.label}
              active={view === item.key}
              onClick={() => setView(item.key)}
            />
          ))}
        </div>

        <p className="px-3 pb-2 pt-5 font-mono text-[10px] tracking-[0.16em] text-muted">
          ASSETS
        </p>

        <div className="space-y-0.5">
          {ASSET_NAV.map((item) => (
            <NavButton
              key={item.key}
              label={item.label}
              active={view === item.key}
              onClick={() => setView(item.key)}
            />
          ))}
        </div>
      </div>

      <div className="mt-2 border-t border-rule pt-3">
        {focusing ? (
          <button
            type="button"
            onClick={() => setView('focus')}
            className="mb-2 flex w-full items-center justify-between rounded-sm bg-panel px-3 py-2"
          >
            <span className="font-mono text-[9.5px] tracking-[0.12em] text-muted">
              {phase === 'paused' ? '已暂停' : '专注中'}
            </span>
            <span className="font-mono text-[12px] tabular-nums text-accent">
              {formatClock(clock.remainingMs)}
            </span>
          </button>
        ) : null}

        <div className="flex items-baseline justify-between px-3">
          <span className="font-mono text-[10px] tracking-[0.14em] text-muted">今日完成</span>
          <span className="font-mono text-[13px] tabular-nums text-accent">
            {counts?.doneToday ?? 0}
          </span>
        </div>
        <p className="mt-2 px-3 font-mono text-[10px] leading-relaxed tracking-[0.08em] text-muted">
          阶段 3 · 资产化
        </p>
      </div>
    </nav>
  )
}
