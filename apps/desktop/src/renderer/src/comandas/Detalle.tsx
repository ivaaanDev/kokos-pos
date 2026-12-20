// El pedido elegido en Comandas: qué lleva, qué se ha pagado y lo que se puede hacer con él.

import { can, cancelPermission, formatMXN, formatTime } from '@pos/core';
import type { CurrentOperator, OrderDetail } from '@pos/contracts';
import { Button, Icon, MenuButton, OrderLine, Printer, ReceiptText, StatusLabel, TriangleAlert, type MenuAction } from '@pos/ui';
import { lineView, paymentView, type LineView } from './textos';
import { deliveryLabel, folioLabel, needsKitchen, serviceLabel } from './lista';

export interface DetailActions {
  readonly onEdit: () => void;
  readonly onCollect: () => void;
  readonly onDeliver: () => void;
  readonly onSendKitchen: () => void;
  readonly onReprintKitchen: () => void;
  readonly onPrintBill: () => void;
  readonly onCancel: () => void;
}

export function Detalle({ detail, operator, nowIso, changeCents, isBusy, actions }: {
  readonly detail: OrderDetail;
  readonly operator: CurrentOperator;
  readonly nowIso: string;
  /** El cambio del último cobro, si fue de este pedido. */
  readonly changeCents: number | null;
  readonly isBusy: boolean;
  readonly actions: DetailActions;
}) {
  const { order, totalCents, paidCents, balanceCents, kitchen, operators } = detail;
  const { scheduledFor } = order;
  const service = serviceLabel(order, order.lines.find((line) => line.kind === 'delivery')?.name ?? null);
  const takenBy = operators[order.operatorId];
  const place = [service, ...(order.deliveryAddress ? [order.deliveryAddress] : [])].join(' · ');
  const taken = [folioLabel(order, nowIso), formatTime(order.createdAt), ...(takenBy ? [`Tomó ${takenBy}`] : [])].join(' · ');

  // Qué botones salen es solo una pista: quien decide es main, en cada canal.
  const canTake = can(operator, 'comanda.crear');
  const canCancel = can(operator, cancelPermission(totalCents, order.payments));
  const canReprint = can(operator, 'venta.reimprimir');
  const prints: MenuAction[] = [
    ...(canTake ? [{ id: 'cuenta', label: 'Imprimir cuenta', icon: ReceiptText, onPress: actions.onPrintBill }] : []),
    ...((kitchen === 'out' || kitchen === 'outdated') && canReprint ? [{ id: 'cocina', label: 'Reimprimir cocina', icon: Printer, onPress: actions.onReprintKitchen }] : []),
  ];
  const row = ({ key, quantity, name, details, amount }: LineView) => (
    <OrderLine key={key} {...(quantity === undefined ? {} : { quantity })} name={name} details={details} amount={amount} />
  );

  return (
    <section className="venta-order" aria-labelledby="detalle-title">
      <header className="comandas-detail__header">
        <div className="comandas-detail__title">
          <h2 id="detalle-title" className="k-section">{order.customerName}</h2>
          <StatusLabel status={detail.paymentStatus} />
        </div>
        <span className="k-num">{scheduledFor === null ? service : deliveryLabel(scheduledFor, nowIso)}</span>
        {(scheduledFor !== null || order.deliveryAddress) && <span className="k-detail">{scheduledFor === null ? order.deliveryAddress : place}</span>}
        <span className="k-detail k-num">{taken}</span>
        {order.note && <span className="k-detail">{`Nota: ${order.note}`}</span>}
      </header>

      {needsKitchen({ scheduledFor, kitchen }, nowIso) && (
        <div className="comandas-detail__band comandas-detail__band--warning">
          <Icon icon={TriangleAlert} />
          <span>Falta en cocina</span>
          {canTake && <Button isDisabled={isBusy} onPress={actions.onSendKitchen}>Mandar a cocina</Button>}
        </div>
      )}
      {kitchen === 'outdated' && (
        <div className="comandas-detail__band comandas-detail__band--warning">
          <Icon icon={TriangleAlert} />
          <span>A cocina le falta el último cambio</span>
          {canReprint && <Button isDisabled={isBusy} onPress={actions.onReprintKitchen}>Reimprimir cocina</Button>}
        </div>
      )}
      {kitchen === 'pending' && <p className="comandas-detail__band" role="status">La orden de cocina está en espera de la impresora.</p>}

      <div className="venta-order__lines">
        {order.lines.map((line) => row(lineView(line)))}
        {order.payments.map((payment) => row(paymentView(order, payment, operators)))}
        {canCancel && (
          <div className="comandas-detail__cancel">
            <Button variant="danger" isDisabled={isBusy} onPress={actions.onCancel}>{scheduledFor === null ? 'Cancelar pedido' : 'Cancelar encargo'}</Button>
          </div>
        )}
      </div>

      <footer className="venta-order__footer">
        {changeCents !== null && (
          <div className="venta-order__total" role="status"><span>Cambio</span><output className="k-title">{formatMXN(changeCents)}</output></div>
        )}
        <div className="venta-order__total">
          <span className="k-stack">
            <span>Resta</span>
            {paidCents > 0 && <span className="k-detail k-num">{`Total ${formatMXN(totalCents)}`}</span>}
          </span>
          <output className="k-total">{formatMXN(balanceCents)}</output>
        </div>
        {balanceCents > 0
          ? can(operator, 'venta.cobrar') && <Button variant="primary" isDisabled={isBusy} onPress={actions.onCollect}>{`Cobrar ${formatMXN(balanceCents)}`}</Button>
          : scheduledFor !== null && canTake && <Button variant="primary" isDisabled={isBusy} onPress={actions.onDeliver}>Marcar entregado</Button>}
        {(canTake || prints.length > 0) && (
          <div className="comandas-detail__more">
            {canTake && <Button isDisabled={isBusy} onPress={actions.onEdit}>Editar</Button>}
            {prints.length > 0 && <MenuButton isDisabled={isBusy} items={prints}>Imprimir</MenuButton>}
          </div>
        )}
      </footer>
    </section>
  );
}
