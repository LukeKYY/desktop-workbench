import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { errorMessage, ipc } from '../lib/ipc'
import { FOCUS_QUERY_KEY } from '../lib/queries'
import { useFocusStore } from '../stores/focusStore'

/**
 * 计时结束的落库者，挂在应用根部而不是专注页里。
 * 这样用户切到别的视图、甚至番茄在后台到点，也能正常入账并刷新统计。
 */
export function FocusKeeper(): null {
  const pending = useFocusStore((state) => state.pending)
  const settle = useFocusStore((state) => state.settle)
  const fail = useFocusStore((state) => state.fail)
  const queryClient = useQueryClient()

  useEffect(() => {
    if (!pending) return

    let cancelled = false

    const run = async (): Promise<void> => {
      try {
        if (pending.kind === 'finish') {
          await ipc.focus.finish(pending.payload)
        } else {
          await ipc.focus.discard(pending.sessionId)
        }
        if (cancelled) return
        settle(pending.kind === 'finish' ? pending.payload : null)
      } catch (error) {
        if (cancelled) return
        fail(errorMessage(error))
      } finally {
        // 成功与否都重取一次：失败时若服务端会话仍在，syncFromServer 会把它接回来
        await queryClient.invalidateQueries({ queryKey: FOCUS_QUERY_KEY })
      }
    }

    void run()

    return () => {
      cancelled = true
    }
  }, [pending, settle, fail, queryClient])

  return null
}
