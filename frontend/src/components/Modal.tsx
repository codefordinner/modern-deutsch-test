import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl';

interface ModalProps {
  title: React.ReactNode;
  onClose: () => void;
  size?: ModalSize;
  closeOnBackdrop?: boolean;
  initialFocus?: 'dialog' | 'first';
  className?: string;
  children: React.ReactNode;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function isOutsideDialog(event: React.PointerEvent<HTMLDialogElement>): boolean {
  if (event.target !== event.currentTarget) return false;
  const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
  return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
}

export const Modal: React.FC<ModalProps> = ({
  title, onClose, size = 'lg', closeOnBackdrop = true,
  initialFocus = 'first', className = '', children,
}) => {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressStartedOutside = useRef(false);
  const ignoredCloseEvents = useRef(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.setAttribute('closedby', closeOnBackdrop ? 'any' : 'closerequest');
    dialog.showModal();
    // The browser handles the focus trap and restores focus on close. Keep the
    // existing choice of initial field (or the dialog itself on mobile settings).
    if (initialFocus === 'dialog') {
      dialog.focus();
    } else {
      const body = dialog.querySelector<HTMLElement>('.modal-body');
      const firstField = Array.from(body?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? [])
        .find((element) => element.getClientRects().length > 0);
      const safeAction = dialog.querySelector<HTMLElement>('.modal-footer .btn-secondary');
      (firstField ?? safeAction ?? dialog)?.focus();
    }
    return () => {
      if (dialog.open) {
        ignoredCloseEvents.current += 1;
        dialog.close();
      }
    };
  }, [closeOnBackdrop, initialFocus]);

  return createPortal(
    <dialog
      ref={dialogRef}
      className={`modal-content modal-${size} ${className}`.trim()}
      aria-labelledby={titleId}
      tabIndex={-1}
      onClose={() => {
        if (ignoredCloseEvents.current > 0) {
          ignoredCloseEvents.current -= 1;
        } else {
          onClose();
        }
      }}
      onPointerDown={(event) => { pressStartedOutside.current = isOutsideDialog(event); }}
      onPointerUp={(event) => {
        // Safari does not support closedby yet. Keep light-dismiss there without
        // treating a text-selection drag out of the dialog as a backdrop click.
        if (closeOnBackdrop && !('closedBy' in HTMLDialogElement.prototype)
          && pressStartedOutside.current && isOutsideDialog(event)) {
          event.currentTarget.close();
        }
        pressStartedOutside.current = false;
      }}
    >
      <div className="modal-header">
        <h3 id={titleId} className="modal-title">{title}</h3>
        <button type="button" className="icon-btn" aria-label="Закрыть" title="Закрыть (Esc)" onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      {children}
      <div className="modal-bottom-close">
        <button type="button" className="btn-secondary" onClick={onClose}>Закрыть</button>
      </div>
    </dialog>,
    document.body,
  );
};
