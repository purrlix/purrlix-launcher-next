import { create } from 'zustand'

export const usePurrlixServerPanel = create<{ open: boolean }>(() => ({ open: true }))
