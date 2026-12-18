import { useEffect, useState } from 'react'
import type { UpdaterState } from '@shared/types'
import { ipc } from '../lib/ipc'

/**
 * 标题栏的更新提示。
 * 只在需要用户注意时出现：发现新版本、下载中、下载完成待重启、失败可重试；
 * 平时（空闲/便携版/开发态）不占位置。
 */
export function UpdateChip(): JSX.Element | null {
  const [state, setState] = useState<UpdaterState | null>(null)

  useEffect(() => {
    let alive = true
    void ipc.updater.state().then((next) => {
      if (alive) setState(next)
    })
    const off = ipc.updater.onState(setState)
    return () => {
      alive = false
      off()
    }
  }, [])

  if (!state) return null

  const { phase, version, percent, message } = state

  if (phase === 'downloaded') {
    return (
      <button
        type="button"
        onClick={() => ipc.updater.install()}
        className="flex h-10 items-center px-3 font-mono text-[10.5px] tracking-[0.08em] text-accent hover:underline"
      >
        重启更新{version ? ` ${version}` : ''}
      </button>
    )
  }

  if (phase === 'downloading') {
    return (
      <span className="flex h-10 items-center px-3 font-mono text-[10.5px] tracking-[0.08em] text-muted">
        下载更新 {percent ?? 0}%
      </span>
    )
  }

  if (phase === 'available' || phase === 'checking') {
    return (
      <span className="flex h-10 items-center px-3 font-mono text-[10.5px] tracking-[0.08em] text-muted">
        {phase === 'checking' ? '检查更新…' : `发现新版本 ${version}`}
      </span>
    )
  }

  if (phase === 'error') {
    return (
      <button
        type="button"
        title={message ?? '检查更新失败'}
        onClick={() => void ipc.updater.check()}
        className="flex h-10 items-center px-3 font-mono text-[10.5px] tracking-[0.08em] text-warn hover:underline"
      >
        更新失败，重试
      </button>
    )
  }

  return null
}
