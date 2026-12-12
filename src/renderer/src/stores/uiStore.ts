import { create } from 'zustand'
import type { NavTarget } from '@shared/types'

interface UiState {
  view: NavTarget
  setView: (view: NavTarget) => void
}

export const useUiStore = create<UiState>((set) => ({
  view: 'today',
  setView: (view) => set({ view })
}))
