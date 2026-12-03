import { X } from 'lucide-react'
import { type ReactNode, useEffect, useId, useRef } from 'react'

export function Dialog({ title, children, onClose, pending = false, wide = false }: {
  title: string; children: ReactNode; onClose: () => void; pending?: boolean; wide?: boolean
}) {
  const element = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const dialog = element.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return <dialog
    ref={element} aria-labelledby={titleId} className={wide ? 'dialog wide' : 'dialog'}
    onCancel={event => { event.preventDefault(); if (!pending) onClose() }}
    onClick={event => { if (event.target === event.currentTarget && !pending) onClose() }}
  >
    <div className="dialog-inner">
      <header className="dialog-heading"><h2 id={titleId}>{title}</h2>
        <button type="button" className="icon-button" aria-label="关闭弹窗" onClick={onClose} disabled={pending}><X size={19} /></button>
      </header>
      {children}
    </div>
  </dialog>
}
