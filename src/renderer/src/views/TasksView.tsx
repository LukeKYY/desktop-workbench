import type { Task, TaskViewKey } from '@shared/types'
import { TODAY_CAPACITY } from '@shared/types'
import { TaskComposer } from '../components/TaskComposer'
import { TaskRow } from '../components/TaskRow'
import { errorMessage } from '../lib/ipc'
import { useTaskCounts, useTaskMutations, useTasks, useTodayCompleted } from '../lib/queries'

const VIEW_META: Record<TaskViewKey, { title: string; hint: string; empty: string }> = {
  today: {
    title: '今日',
    hint: '最多三件事。满了先完成或移出一件，其他的留在本周或收件箱。',
    empty: '今天还没有安排任务。从本周或收件箱里挑三件最重要的事。'
  },
  inbox: {
    title: '收件箱',
    hint: '先记下来，不用立刻决定。定下来的挪到本周，今天要做的挪到今日。',
    empty: '收件箱是空的。想到什么就按 Ctrl+Shift+Space 记一笔。'
  },
  week: {
    title: '本周',
    hint: '本周承诺要做、但还没排进今天的事。当天要做的，再挑一件进今日。',
    empty: '本周还没有任务。把收件箱里已经答应下来的事挪进来。'
  }
}

function todayLabel(): string {
  const now = new Date()
  const week = ['日', '一', '二', '三', '四', '五', '六'][now.getDay()]
  return `${now.getMonth() + 1} 月 ${now.getDate()} 日 · 周${week}`
}

export function TasksView({ view }: { view: TaskViewKey }): JSX.Element {
  const meta = VIEW_META[view]
  const tasksQuery = useTasks(view)
  const { data: counts } = useTaskCounts()
  const { data: completedToday = [] } = useTodayCompleted(view === 'today')
  const { update, setStatus, remove } = useTaskMutations()

  const tasks = tasksQuery.data ?? []
  const todayCount = counts?.today ?? 0
  // 名额是全局状态：收件箱和本周行上的「今日」按钮也要跟着置灰
  const todayFull = todayCount >= TODAY_CAPACITY

  const handleToggle = (task: Task): void => {
    setStatus.mutate({ id: task.id, status: task.status === 'done' ? 'today' : 'done' })
  }

  const handleCyclePriority = (task: Task): void => {
    const next = ((task.priority + 1) % 3) as 0 | 1 | 2
    update.mutate({ id: task.id, patch: { priority: next } })
  }

  const handleMoveToToday = (task: Task): void => {
    setStatus.mutate({ id: task.id, status: 'today' })
  }

  const handleMoveToWeek = (task: Task): void => {
    setStatus.mutate({ id: task.id, status: 'week' })
  }

  const handleRemove = (task: Task): void => {
    // 二次确认放在行内（TaskRow），不弹原生 confirm：
    // 原生模态框关闭后会丢输入法上下文，删除后输入框打不进字
    remove.mutate(task.id)
  }

  const mutationError = update.error ?? setStatus.error ?? remove.error

  return (
    <div>
      <header className="mb-9 flex items-start justify-between gap-6">
        <div>
          <p className="font-mono text-[10.5px] tracking-[0.16em] text-muted">
            {view === 'today' ? todayLabel() : 'WORKBENCH'}
          </p>
          <h1 className="mt-1.5 text-[27px] font-extrabold leading-tight tracking-[-0.01em]">
            {meta.title}
          </h1>
          <p className="mt-1.5 text-[12.5px] text-muted">{meta.hint}</p>
        </div>

        <div className="flex flex-none items-start gap-6 pt-1">
          {view === 'today' ? (
            <div className="text-right">
              <div className="flex items-center justify-end gap-1">
                {Array.from({ length: TODAY_CAPACITY }).map((_, index) => (
                  <span
                    key={index}
                    className={`h-1.5 w-1.5 rounded-full ${
                      index < todayCount ? 'bg-accent' : 'bg-rule'
                    }`}
                  />
                ))}
              </div>
              <p className="mt-1.5 font-mono text-[10px] tracking-[0.12em] text-muted">
                {todayCount}/{TODAY_CAPACITY} 名额
              </p>
            </div>
          ) : null}

          <div className="text-right">
            <span className="font-mono text-[24px] tabular-nums leading-none text-ink">
              {tasks.length}
            </span>
            <p className="mt-1.5 font-mono text-[10px] tracking-[0.12em] text-muted">OPEN</p>
          </div>
        </div>
      </header>

      <TaskComposer
        status={view}
        full={view === 'today' && todayFull}
        fullHint="今日三件已满。先完成或移出一件，再加新的。"
      />

      {tasksQuery.isLoading ? (
        <div className="space-y-4 pt-6">
          {[0, 1, 2].map((index) => (
            <div key={index} className="h-4 w-2/3 animate-pulse rounded-sm bg-panel" />
          ))}
        </div>
      ) : null}

      {tasksQuery.error ? (
        <p className="py-6 text-[13px] text-warn">{errorMessage(tasksQuery.error)}</p>
      ) : null}

      {!tasksQuery.isLoading && !tasksQuery.error && tasks.length === 0 ? (
        <p className="border-b border-rule py-10 text-[13.5px] leading-relaxed text-muted">
          {meta.empty}
        </p>
      ) : null}

      <div>
        {tasks.map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            onToggle={handleToggle}
            onCyclePriority={handleCyclePriority}
            onMoveToToday={view === 'today' ? undefined : handleMoveToToday}
            onMoveToWeek={view === 'inbox' ? handleMoveToWeek : undefined}
            todayFull={todayFull}
            onRemove={handleRemove}
          />
        ))}
      </div>

      {view === 'today' && completedToday.length > 0 ? (
        <section className="mt-10">
          <div className="flex items-baseline justify-between border-b border-ink pb-2">
            <h2 className="font-mono text-[10.5px] tracking-[0.16em] text-muted">今日已完成</h2>
            <span className="font-mono text-[11px] tabular-nums text-accent">
              {completedToday.length}
            </span>
          </div>
          {completedToday.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              onToggle={handleToggle}
              onCyclePriority={handleCyclePriority}
              onRemove={handleRemove}
            />
          ))}
        </section>
      ) : null}

      {mutationError ? (
        <p className="mt-4 text-[12px] text-warn">{errorMessage(mutationError)}</p>
      ) : null}
    </div>
  )
}
