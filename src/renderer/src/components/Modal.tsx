import type { JSX, ReactNode } from 'react'

export function Modal({
  title,
  children,
  onClose,
  wide
}: {
  title: string
  children: ReactNode
  onClose: () => void
  wide?: boolean
}): JSX.Element {
  return (
    <div className="overlay" onClick={onClose}>
      <div className={`modal ${wide ? 'wide' : ''}`} onClick={(event) => event.stopPropagation()}>
        <h3>{title}</h3>
        {children}
      </div>
    </div>
  )
}
