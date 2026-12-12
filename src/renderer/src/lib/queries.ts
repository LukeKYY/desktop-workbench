import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ExportRequest, NotePatch, ReportSaveInput, ReviewInput, TaskStatus } from '@shared/types'
import { ipc } from './ipc'

const KEY_TASKS = 'tasks'
const KEY_COUNTS = 'counts'
const KEY_NOTES = 'notes'
const KEY_REPORT = 'report'

/** 专注与复盘的缓存键对外导出：计时结束后由 FocusKeeper 精准失效这两组数据。 */
export const FOCUS_QUERY_KEY = ['focus'] as const
export const REVIEW_QUERY_KEY = ['review'] as const

export function useTasks(status: TaskStatus) {
  return useQuery({
    queryKey: [KEY_TASKS, status],
    queryFn: () => ipc.task.list({ statuses: [status] })
  })
}

export function useTaskCounts() {
  return useQuery({
    queryKey: [KEY_COUNTS],
    queryFn: () => ipc.task.counts()
  })
}

/**
 * 今日已完成单独查询：完成的任务要从当前视图消失，
 * 但不能真的消失——它需要折叠进「今日已完成」形成正反馈。
 */
export function useTodayCompleted(enabled: boolean) {
  return useQuery({
    queryKey: [KEY_TASKS, 'completed-today'],
    queryFn: async () => {
      const tasks = await ipc.task.list({ statuses: ['done'], limit: 100 })
      const today = new Date().toDateString()
      return tasks.filter(
        (task) => task.completedAt && new Date(task.completedAt).toDateString() === today
      )
    },
    enabled
  })
}

/**
 * 所有写操作共用同一套失效策略：任务列表与计数一并刷新。
 * 个人级数据量下全量重查比精细的乐观更新更可靠，也更少出错。
 */
export function useTaskMutations() {
  const queryClient = useQueryClient()

  const invalidate = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: [KEY_TASKS] }),
      queryClient.invalidateQueries({ queryKey: [KEY_COUNTS] })
    ])
  }

  const create = useMutation({
    mutationFn: (input: Parameters<typeof ipc.task.create>[0]) => ipc.task.create(input),
    onSuccess: invalidate
  })

  const update = useMutation({
    mutationFn: (args: {
      id: string
      patch: Parameters<typeof ipc.task.update>[1]
    }) => ipc.task.update(args.id, args.patch),
    onSuccess: invalidate
  })

  const setStatus = useMutation({
    mutationFn: (args: { id: string; status: TaskStatus }) =>
      ipc.task.setStatus(args.id, args.status),
    onSuccess: invalidate
  })

  const remove = useMutation({
    mutationFn: (id: string) => ipc.task.remove(id),
    onSuccess: invalidate
  })

  return { create, update, setStatus, remove }
}

export function useFocusOverview() {
  return useQuery({
    queryKey: [...FOCUS_QUERY_KEY, 'overview'],
    queryFn: () => ipc.focus.overview()
  })
}

/**
 * 番茄只能绑定「今天 / 本周」的任务。
 * 收件箱里的东西还没想清楚要不要做，把专注挂上去只是自欺欺人。
 */
export function useFocusTasks() {
  return useQuery({
    queryKey: [KEY_TASKS, 'focus-bindable'],
    queryFn: () => ipc.task.list({ statuses: ['today', 'week'] })
  })
}

export function useReviewToday() {
  return useQuery({
    queryKey: [...REVIEW_QUERY_KEY, 'today'],
    queryFn: () => ipc.review.today()
  })
}

export function useSaveReview() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: ReviewInput) => ipc.review.save(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: REVIEW_QUERY_KEY })
  })
}

/* ------------------------------------------------------------------ *
 * 笔记
 * ------------------------------------------------------------------ */

/** 关键词为空走列表，非空走 FTS：两个缓存键分开，避免互相冲掉。 */
export function useNotes(keyword: string) {
  return useQuery({
    queryKey: [KEY_NOTES, 'list', keyword],
    queryFn: () => (keyword.trim() ? ipc.note.search(keyword) : ipc.note.list())
  })
}

export function useNote(id: string | null) {
  return useQuery({
    queryKey: [KEY_NOTES, 'detail', id],
    queryFn: () => ipc.note.get(id as string),
    enabled: Boolean(id)
  })
}

export function useNoteMutations() {
  const queryClient = useQueryClient()

  const invalidate = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: [KEY_NOTES] })
  }

  const create = useMutation({
    mutationFn: (title: string) => ipc.note.create({ title }),
    onSuccess: invalidate
  })

  const save = useMutation({
    mutationFn: (args: { id: string; patch: NotePatch }) => ipc.note.save(args.id, args.patch),
    onSuccess: invalidate
  })

  const remove = useMutation({
    mutationFn: (id: string) => ipc.note.remove(id),
    onSuccess: invalidate
  })

  return { create, save, remove }
}

/* ------------------------------------------------------------------ *
 * 周报与导出
 * ------------------------------------------------------------------ */

export function useReport(period?: string) {
  return useQuery({
    queryKey: [KEY_REPORT, period ?? 'current'],
    queryFn: () => ipc.report.get(period),
    // 周报是编辑态页面，切走再回来不该把未保存的改动冲掉，交给组件自己同步
    refetchOnWindowFocus: false
  })
}

export function useGenerateReport() {
  return useMutation({
    mutationFn: (period?: string) => ipc.report.generate(period)
  })
}

export function useSaveReport() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: ReportSaveInput) => ipc.report.save(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [KEY_REPORT] })
  })
}

export function useExport() {
  return useMutation({
    mutationFn: (input: ExportRequest) => ipc.export.run(input)
  })
}

const KEY_EXPORT_DIR = 'export-dir'

/** 导出目录存在主进程，单独缓存一份，切视图回来不用重复查询。 */
export function useExportDir() {
  return useQuery({
    queryKey: [KEY_EXPORT_DIR],
    queryFn: () => ipc.export.dirInfo()
  })
}

export function useChooseExportDir() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: () => ipc.export.chooseDir(),
    onSuccess: (info) => queryClient.setQueryData([KEY_EXPORT_DIR], info)
  })
}

export function useResetExportDir() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: () => ipc.export.resetDir(),
    onSuccess: (info) => queryClient.setQueryData([KEY_EXPORT_DIR], info)
  })
}
