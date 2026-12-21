// El pedido elegido en Ventas: qué llevó, sus pagos y reembolsos, y los papeles que salieron. Uno abierto se trabaja en Comandas.

import type { ReactNode } from 'react';
import { can, cancelPermission, formatMXN, formatTime, isCorrectable, orderStatus, type Payment } from '@pos/core';
import type { CurrentOperator, HistoryOrder } from '@pos/contracts';
import { Ban, Button, Icon, MenuButton, OrderLine, Printer, ReceiptText, StatusLabel, type MenuAction } from '@pos/ui';
import { deliveryLabel, folioLabel, needsKitchen, serviceLabel } from '../comandas/lista';
import { lineView, type LineView } from '../comandas/textos';
import { cancelledText, entryStatus, historyPayment, printRow } from './resumen';

export interface HistoryActions {
  readonly onReprintTicket: () => void;
  readonly onSendKitchen: () => void;
  readonly onReprintKitchen: () => void;
  readonly onCancel: () => void;
  readonly onCorrect: (payment: Payment) => void;
  /** null: el usuario no entra a Comandas. */
  readonly onOrders: (() => void) | null;
}

export function VentaDetalle({ detail, operator, nowIso, isBusy, actions }: {
  readonly detail: HistoryOrder;
  readonly operator: CurrentOperator;
  readonly nowIso: string;
  readonly isBusy: boolean;
  readonly actions: HistoryActions;
}) {
  const { order, totalCents, balanceCents, kitchen, operators, prints } = detail;
  const { scheduledFor } = order;
  const status = orderStatus(order);
  const takenBy = operators[order.operatorId];
  const service = serviceLabel(order, order.lines.find((line) => line.kind === 'delivery')?.name ?? null);
  const cancelled = cancelledText(order, nowIso);

  // Qué botones salen es solo una pista: quien decide es main, en cada canal.
  const canReprint = can(operator, 'venta.reimprimir');
  const canCancel = status === 'closed' && can(operator, cancelPermission(totalCents, order.payments));
  const missesKitchen = status !== 'cancelled' && order.deliveredAt === null && needsKitchen({ scheduledFor, kitchen }, nowIso);
  const papers: MenuAction[] = [
    ...(canReprint ? [{ id: 'ticket', label: 'Reimprimir ticket', icon: ReceiptText, onPress: actions.onReprintTicket }] : []),
    ...(missesKitchen && can(operator, 'comanda.crear') ? [{ id: 'mandar', label: 'Mandar a cocina', icon: Printer, onPress: actions.onSendKitchen }] : []),
    ...((kitchen === 'out' || kitchen === 'outdated') && canReprint ? [{ id: 'cocina', label: 'Reimprimir cocina', icon: Printer, onPress: actions.onReprintKitchen }] : []),
  ];
  const canCorrect = can(operator, 'venta.metodoPago') && !isBusy;
  const showOrders = status === 'open' && actions.onOrders !== null;
  const row = ({ key, quantity, name, details, amount }: LineView, onPress?: () => void): ReactNode => (
    <OrderLine key={key} {...(quantity === undefined ? {} : { quantity })} name={name} details={details} amount={amount} {...(onPress ? { onPress } : {})} />
  );

  return (
    <section className="venta-order" aria-labelledby="venta-detalle-title">
      <header className="comandas-detail__header">
        <div className="comandas-detail__title">
          <h2 id="venta-detalle-title" className="k-section">{order.customerName}</h2>
          <StatusLabel status={entryStatus({ ...order, balanceCents, paymentStatus: detail.paymentStatus })} />
        </div>
        <span className="k-num">{service}</span>
        {scheduledFor !== null && <span className="k-detail k-num">{`Entrega: ${deliveryLabel(scheduledFor, nowIso)}`}</span>}
        {order.deliveryAddress && <span className="k-detail">{order.deliveryAddress}</span>}
        <span className="k-detail k-num">{[folioLabel(order, nowIso), formatTime(order.createdAt), ...(takenBy ? [`Tomó ${takenBy}`] : [])].join(' · ')}</span>
        {order.note && <span className="k-detail">{`Nota: ${order.note}`}</span>}
      </header>
      {cancelled !== null && <p className="comandas-detail__band historial-reason"><Icon icon={Ban} /><span>{cancelled}</span></p>}
      {kitchen === 'pending' && <p className="comandas-detail__band" role="status">La orden de cocina está en espera de la impresora.</p>}

      <div className="venta-order__lines">
        {order.lines.map((line) => row(lineView(line)))}
        <section aria-label="Pagos">
          <h3 className="k-field__label historial-title">Pagos</h3>
          {order.payments.map((payment) => row(
            historyPayment(order, payment, detail, nowIso),
            canCorrect && isCorrectable(payment, order.payments) ? () => actions.onCorrect(payment) : undefined, // el lápiz dice que se toca
          ))}
          {order.payments.length === 0 && <p className="historial-none">Sin pagos.</p>}
        </section>
        <section aria-label="Papeles">
          <h3 className="k-field__label historial-title">Papeles</h3>
          <ul className="historial-prints">
            {prints.map((print) => printRow(print, nowIso)).map(({ key, name, detail: when }) => (
              <li key={key} className="k-stack"><span>{name}</span><span className="k-detail k-num">{when}</span></li>
            ))}
          </ul>
          {prints.length === 0 && <p className="historial-none">No se ha mandado ninguno.</p>}
        </section>
        {canCancel && (
          <div className="comandas-detail__cancel">
            <Button variant="danger" isDisabled={isBusy} onPress={actions.onCancel}>{scheduledFor === null ? 'Cancelar pedido' : 'Cancelar encargo'}</Button>
          </div>
        )}
      </div>

      <footer className="venta-order__footer">
        <div className="venta-order__total">
          <span className="k-stack">
            <span>Total</span>
            {status === 'open' && balanceCents > 0 && <span className="k-detail k-num">{`Resta ${formatMXN(balanceCents)}`}</span>}
          </span>
          <output className="k-total">{formatMXN(totalCents)}</output>
        </div>
        {(showOrders || papers.length > 0) && (
          <div className="comandas-detail__more">
            {showOrders && <Button isDisabled={isBusy} onPress={() => actions.onOrders?.()}>Ver en Comandas</Button>}
            {papers.length > 0 && <MenuButton isDisabled={isBusy} items={papers}>Imprimir</MenuButton>}
          </div>
        )}
      </footer>
    </section>
  );
}
