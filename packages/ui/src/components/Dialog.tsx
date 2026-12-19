import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Dialog as AriaDialog, Heading, Modal, ModalOverlay } from 'react-aria-components';
import { IconButton } from './Button';

export interface DialogProps {
  readonly title: string;
  readonly isOpen: boolean;
  /** Con la «×» o con Escape. Tocar afuera no cierra, para no perder lo capturado. */
  readonly onClose: () => void;
  readonly children: ReactNode;
  /** 880 px, para elegir entre varios mosaicos. Lo normal son 560. */
  readonly wide?: boolean;
  /** Los botones del pie: volver y la acción primaria. */
  readonly actions?: ReactNode;
  /** A la izquierda del pie: el total, o la cantidad. */
  readonly footerStart?: ReactNode;
}

/** Se abre por un toque de la persona, nunca solo. Encabezado y pie fijos: solo se desplaza el contenido. */
export function Dialog({ title, isOpen, onClose, children, wide = false, actions, footerStart }: DialogProps) {
  return (
    <ModalOverlay className="k-scrim" isOpen={isOpen} isDismissable={false} onOpenChange={(open) => { if (!open) onClose(); }}>
      <Modal className={wide ? 'k-modal k-modal--wide' : 'k-modal'}>
        <AriaDialog className="k-dialog">
          <header className="k-dialog__header">
            <Heading slot="title" className="k-section">{title}</Heading>
            <IconButton icon={X} label="Cerrar" onPress={onClose} />
          </header>
          <div className="k-dialog__content">{children}</div>
          {(actions !== undefined || footerStart !== undefined) && (
            <footer className="k-dialog__footer">
              <div className="k-dialog__start">{footerStart}</div>
              {actions}
            </footer>
          )}
        </AriaDialog>
      </Modal>
    </ModalOverlay>
  );
}
