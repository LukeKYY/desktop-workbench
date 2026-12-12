import { useEffect, useRef, useState } from 'react'
import dayjs from 'dayjs'
import { ExportPanel } from '../components/ExportPanel'
import { errorMessage } from '../lib/ipc'
import { useGenerateReport, useReport, useSaveReport } from '../lib/queries'

export function ReportView(): JSX.Element {
  const { data, isLoading, error } = useReport()
  const generate = useGenerateReport()
  const save = useSaveReport()

  const [body, setBody] = useState('')
  const [dirty, setDirty] = useState(false)
  /** 覆盖未保存内容的二次确认，避免依赖无边框窗口里不可靠的原生弹窗。 */
  const [confirmRegenerate, setConfirmRegenerate] = useState(false)
  const syncedKey = useRef('')

  useEffect(() => {
    if (!data) return
    const key = `${data.period}|${data.updatedAt ?? 'draft'}`
    if (syncedKey.current === key) return
    syncedKey.current = key
    setBody(data.bodyMd)
    setDirty(false)
  }, [data])

  const handleSave = (): void => {
    if (!data) return
    save.mutate(
      { period: data.period, bodyMd: body },
      {
        onSuccess: (report) => {
          syncedKey.current = `${report.period}|${report.updatedAt}`
          setDirty(false)
        }
      }
    )
  }

  const handleRegenerate = (): void => {
    if (!data) return
    if (dirty && !confirmRegenerate) {
      setConfirmRegenerate(true)
      setTimeout(() => setConfirmRegenerate(false), 4000)
      return
    }
    setConfirmRegenerate(false)
    generate.mutate(data.period, {
      onSuccess: (draft) => {
        setBody(draft.bodyMd)
        setDirty(true)
      }
    })
  }

  if (error) {
    return <p className="py-6 text-[13px] text-warn">{errorMessage(error)}</p>
  }

  if (isLoading || !data) {
    return (
      <div className="space-y-4 pt-4">
        <div className="h-16 animate-pulse rounded-sm bg-panel" />
        <div className="h-[420px] animate-pulse rounded-sm bg-panel" />
      </div>
    )
  }

  return (
    <div>
      <header className="mb-6 flex items-end justify-between gap-6">
        <div>
          <p className="font-mono text-[10.5px] tracking-[0.16em] text-muted">
            WEEKLY REPORT · {data.period}
          </p>
          <h1 className="mt-1.5 text-[27px] font-extrabold leading-tight tracking-[-0.01em]">
            周报
          </h1>
          <p className="mt-1.5 text-[12.5px] text-muted">
            {data.startDate} — {data.endDate} · 全部内容来自本周记录，改完再导出
          </p>
        </div>

        <div className="flex flex-none items-center gap-2 pb-1">
          <button
            type="button"
            onClick={handleRegenerate}
            disabled={generate.isPending}
            className={`rounded-sm border px-3 py-2 text-[12px] transition-colors disabled:opacity-40 ${
              confirmRegenerate
                ? 'border-[#c42b1c] bg-[#c42b1c] text-white'
                : 'border-rule text-[#3a3b36] hover:border-[#c9c4b8]'
            }`}
          >
            {generate.isPending ? '生成中…' : confirmRegenerate ? '确认覆盖' : '重新生成'}
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!dirty || save.isPending}
            className="rounded-sm bg-accent px-4 py-2 text-[12.5px] font-semibold text-white transition-colors hover:bg-[#0a5a4a] disabled:opacity-40"
          >
            保存周报
          </button>
        </div>
      </header>

      <div className="grid grid-cols-[minmax(0,1fr)_210px] items-start gap-6">
        <section>
          <textarea
            value={body}
            onChange={(event) => {
              setBody(event.target.value)
              setDirty(true)
            }}
            spellCheck={false}
            aria-label="周报正文"
            className="h-[540px] w-full resize-none rounded-sm border border-rule bg-panel px-4 py-3.5 font-mono text-[12.5px] leading-[1.85] text-ink focus:border-accent"
          />

          <div className="mt-3 flex items-center justify-between">
            <p className="font-mono text-[10.5px] tracking-[0.06em] text-muted">
              {save.isPending
                ? '保存中…'
                : dirty
                  ? '有未保存的修改'
                  : data.saved && data.updatedAt
                    ? `已于 ${dayjs(data.updatedAt).format('MM-DD HH:mm')} 保存`
                    : '自动生成的草稿，保存后会写入 vault'}
            </p>
            <p className="font-mono text-[10px] text-muted">Markdown 模板</p>
          </div>

          {save.error || generate.error ? (
            <p className="mt-2 text-[12px] text-warn">
              {errorMessage(save.error ?? generate.error)}
            </p>
          ) : null}
        </section>

        <ExportPanel defaultRange="week" period={data.period} />
      </div>
    </div>
  )
}
