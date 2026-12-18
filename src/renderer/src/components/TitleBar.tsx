import type { ReactNode } from 'react'
import { ipc } from '../lib/ipc'
import { UpdateChip } from './UpdateChip'

function WindowButton({
  onClick,
  label,
  danger,
  children
}: {
  onClick: () => void
  label: string
  danger?: boolean
  children: ReactNode
}): JSX.Element {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`flex h-10 w-11 items-center justify-center text-muted transition-colors ${
        danger ? 'hover:bg-[#c42b1c] hover:text-white' : 'hover:bg-panel hover:text-ink'
      }`}
    >
      {children}
    </button>
  )
}

export function TitleBar(): JSX.Element {
  return (
    <header className="drag flex h-10 flex-none items-center justify-between border-b border-rule bg-bg pl-5">
      <div className="flex items-center gap-2.5">
        <span className="h-2 w-2 rounded-full bg-accent" />
        <span className="text-[12px] font-semibold tracking-[0.02em]">个人复利工作台</span>
        <span className="font-mono text-[10px] tracking-[0.14em] text-muted">STAGE 3</span>
      </div>

      <div className="no-drag flex h-full items-stretch">
        <UpdateChip />
        <WindowButton onClick={() => ipc.window.minimize()} label="最小化">
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
            <rect x="0" y="4.5" width="10" height="1" fill="currentColor" />
          </svg>
        </WindowButton>
        <WindowButton onClick={() => ipc.window.toggleMaximize()} label="最大化">
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
            <rect x="0.5" y="0.5" width="9" height="9" fill="none" stroke="currentColor" />
          </svg>
        </WindowButton>
        <WindowButton onClick={() => ipc.window.close()} label="关闭" danger>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
            <path d="M0.5 0.5 L9.5 9.5 M9.5 0.5 L0.5 9.5" stroke="currentColor" fill="none" />
          </svg>
        </WindowButton>
      </div>
    </header>
  )
}
