import { useEffect } from 'react'
import { FocusKeeper } from './components/FocusKeeper'
import { Sidebar } from './components/Sidebar'
import { TitleBar } from './components/TitleBar'
import { ipc } from './lib/ipc'
import { useUiStore } from './stores/uiStore'
import { FocusView } from './views/FocusView'
import { NotesView } from './views/NotesView'
import { ReportView } from './views/ReportView'
import { ReviewView } from './views/ReviewView'
import { TasksView } from './views/TasksView'

/** 笔记需要左右分栏，周报需要正文 + 导出面板，其余视图保持窄栏的阅读宽度。 */
const CONTENT_WIDTH: Record<string, string> = {
  notes: 'max-w-[1060px]',
  report: 'max-w-[980px]'
}

export function App(): JSX.Element {
  const view = useUiStore((state) => state.view)
  const setView = useUiStore((state) => state.setView)

  // 托盘菜单与快捷键可以让主进程指定视图，这里订阅并同步到本地状态
  useEffect(() => ipc.app.onNavigate((target) => setView(target)), [setView])

  return (
    <div className="flex h-full flex-col bg-bg text-ink">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main className="min-w-0 flex-1 overflow-y-auto">
          <div
            className={`mx-auto w-full ${
              CONTENT_WIDTH[view] ?? 'max-w-[780px]'
            } px-12 pb-24 pt-10`}
          >
            {view === 'focus' ? (
              <FocusView />
            ) : view === 'review' ? (
              <ReviewView />
            ) : view === 'notes' ? (
              <NotesView />
            ) : view === 'report' ? (
              <ReportView />
            ) : (
              <TasksView key={view} view={view} />
            )}
          </div>
        </main>
      </div>

      {/* 计时结束的落库者常驻根部：用户切到任何视图都不会漏记账 */}
      <FocusKeeper />
    </div>
  )
}
