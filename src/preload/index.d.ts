import type { TerminalApi } from '../shared/terminal-api'

declare global {
  interface Window {
    api: TerminalApi
  }
}

export {}
