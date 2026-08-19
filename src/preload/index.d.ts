import type { TerminalApi } from './index'

declare global {
  interface Window {
    api: TerminalApi
  }
}

export {}
