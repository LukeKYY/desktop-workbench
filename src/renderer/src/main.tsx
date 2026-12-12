import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { App } from './App'
import { CaptureApp } from './capture/CaptureApp'
import './styles.css'

const isCaptureWindow = window.location.hash.replace('#', '') === 'capture'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // 数据来自本地 SQLite，不存在网络抖动，重试只会掩盖真实错误
      retry: false,
      refetchOnWindowFocus: true,
      staleTime: 0
    }
  }
})

const root = createRoot(document.getElementById('root') as HTMLElement)

root.render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      {isCaptureWindow ? <CaptureApp /> : <App />}
    </QueryClientProvider>
  </StrictMode>
)
