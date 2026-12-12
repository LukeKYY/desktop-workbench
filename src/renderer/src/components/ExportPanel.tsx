import { useState } from 'react'
import dayjs from 'dayjs'
import type { ExportFormat, ExportRange, ExportResult } from '@shared/types'
import { errorMessage, ipc } from '../lib/ipc'
import {
  useChooseExportDir,
  useExport,
  useExportDir,
  useResetExportDir
} from '../lib/queries'

const FORMAT_LABEL: Record<ExportFormat, string> = {
  png: 'PNG 长图',
  pdf: 'PDF',
  md: 'Markdown'
}

const RANGE_LABEL: Record<ExportRange, string> = {
  day: '日报',
  week: '周报'
}

interface ExportPanelProps {
  /** 周报视图固定导出本周，任务视图不需要嵌入这个面板。 */
  defaultRange: ExportRange
  period?: string
}

/**
 * 三种格式共用同一份内容：先组装 Markdown，再渲染成 HTML 模板。
 * 面板只负责选择范围、日期与格式，具体排版与落盘路径全部在主进程完成。
 */
export function ExportPanel({ defaultRange, period }: ExportPanelProps): JSX.Element {
  const today = dayjs().format('YYYY-MM-DD')
  const [range, setRange] = useState<ExportRange>(defaultRange)
  /** 日报默认今天，可以往回选：按日期分段能看清月度、年度的变化。 */
  const [date, setDate] = useState(today)
  const [formats, setFormats] = useState<ExportFormat[]>(['png', 'pdf'])
  const [result, setResult] = useState<ExportResult | null>(null)
  const run = useExport()
  const dirInfo = useExportDir()
  const chooseDir = useChooseExportDir()
  const resetDir = useResetExportDir()

  const toggleFormat = (format: ExportFormat): void => {
    setFormats((prev) =>
      prev.includes(format) ? prev.filter((item) => item !== format) : [...prev, format]
    )
  }

  const handleExport = (): void => {
    run.mutate(
      {
        range,
        formats,
        date: range === 'day' ? date || today : undefined,
        period: range === 'week' ? period : undefined
      },
      { onSuccess: (data) => setResult(data) }
    )
  }

  const busy = run.isPending || chooseDir.isPending

  return (
    <aside className="rounded-sm border border-rule bg-panel px-4 py-4">
      <p className="font-mono text-[10px] tracking-[0.14em] text-muted">EXPORT</p>
      <h3 className="mt-1.5 text-[13.5px] font-semibold text-ink">导出</h3>

      <div className="mt-3 grid grid-cols-2 gap-1">
        {(Object.keys(RANGE_LABEL) as ExportRange[]).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setRange(key)}
            className={`rounded-sm border px-2 py-1.5 text-[11px] transition-colors ${
              range === key
                ? 'border-accent bg-[#fdfcf9] text-ink'
                : 'border-rule text-muted hover:border-[#c9c4b8]'
            }`}
          >
            {RANGE_LABEL[key]}
          </button>
        ))}
      </div>

      {range === 'day' ? (
        <label className="mt-3 block">
          <span className="font-mono text-[9.5px] tracking-[0.12em] text-muted">日期</span>
          <input
            type="date"
            value={date}
            max={today}
            onChange={(event) => setDate(event.target.value)}
            className="mt-1 block w-full rounded-sm border border-rule bg-[#fdfcf9] px-2 py-1.5 font-mono text-[11px] text-ink focus:border-accent"
          />
        </label>
      ) : (
        <p className="mt-3 font-mono text-[10px] tracking-[0.04em] text-muted">
          {period ?? '本周'}
        </p>
      )}

      <div className="mt-3 space-y-1.5">
        {(Object.keys(FORMAT_LABEL) as ExportFormat[]).map((format) => (
          <label
            key={format}
            className="flex cursor-pointer items-center gap-2 text-[11.5px] text-[#3a3b36]"
          >
            <input
              type="checkbox"
              checked={formats.includes(format)}
              onChange={() => toggleFormat(format)}
              className="h-3 w-3 accent-[#0b6b57]"
            />
            {FORMAT_LABEL[format]}
          </label>
        ))}
      </div>

      <button
        type="button"
        onClick={handleExport}
        disabled={formats.length === 0 || busy || (range === 'day' && !date)}
        className="mt-4 w-full rounded-sm bg-accent px-3 py-2 text-[12px] font-semibold text-white transition-colors hover:bg-[#0a5a4a] disabled:opacity-40"
      >
        {run.isPending ? '生成中…' : '导出'}
      </button>

      {run.error ? (
        <p className="mt-2 text-[11px] leading-relaxed text-warn">{errorMessage(run.error)}</p>
      ) : null}

      {result ? (
        <div className="mt-3 border-t border-rule pt-2.5">
          <p className="text-[10.5px] leading-relaxed text-muted">
            已生成 {result.files.length} 个文件
          </p>
          <ul className="mt-1 space-y-0.5">
            {result.files.map((file) => (
              <li key={file} className="truncate font-mono text-[9.5px] text-[#3a3b36]" title={file}>
                {file.split(/[\\/]/).pop()}
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => ipc.export.openFolder(result.folder)}
            className="mt-2 text-[11px] text-accent hover:underline"
          >
            打开所在文件夹
          </button>
        </div>
      ) : null}

      <div className="mt-4 border-t border-rule pt-2.5">
        <p className="font-mono text-[9.5px] tracking-[0.12em] text-muted">
          {dirInfo.data?.custom ? '导出目录 · 自定义' : '导出目录 · 默认'}
        </p>
        <p
          className="mt-1 break-all font-mono text-[9.5px] leading-relaxed text-[#3a3b36]"
          title={dirInfo.data?.dir}
        >
          {dirInfo.data ? dirInfo.data.dir : '读取中…'}
        </p>
        <div className="mt-1.5 flex items-center gap-3">
          <button
            type="button"
            onClick={() => chooseDir.mutate()}
            disabled={chooseDir.isPending}
            className="text-[11px] text-accent hover:underline disabled:opacity-40"
          >
            {chooseDir.isPending ? '选择中…' : '更改目录'}
          </button>
          {dirInfo.data?.custom ? (
            <button
              type="button"
              onClick={() => resetDir.mutate()}
              disabled={resetDir.isPending}
              className="text-[11px] text-muted hover:underline disabled:opacity-40"
            >
              恢复默认
            </button>
          ) : null}
        </div>
        {chooseDir.error || resetDir.error ? (
          <p className="mt-1.5 text-[11px] leading-relaxed text-warn">
            {errorMessage(chooseDir.error ?? resetDir.error)}
          </p>
        ) : null}
      </div>
    </aside>
  )
}
