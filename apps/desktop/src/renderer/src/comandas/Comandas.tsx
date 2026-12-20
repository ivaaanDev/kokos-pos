// Comandas: una sola lista con las mesas, las comandas y los encargos abiertos; a la derecha, el detalle del elegido.

import { useCallback, useEffect, useRef, useState } from 'react';
import { can, formatMXN, refundable, sumCents } from '@pos/core';
import type { CurrentOperator, OrderDetail, OrderSummary } from '@pos/contracts';
import { Bike, Chip, ChipGroup, ClipboardList, Icon, OrderRow, SearchField, ShoppingBag, Utensils, type NoticeInput } from '@pos/ui';
import type { WhenOpen } from '../corte/useCaja';
import { call, errorMessage } from '../lib/ipc';
import { CobroDialog } from '../venta/CobroDialog';
import { CancelarDialog } from './CancelarDialog';
import { cancelledNotice, collectedNotice } from './textos';
import { Detalle } from './Detalle';
import { countByFilter, groupOrders, isDue, needsKitchen, orderName, rowDetail, theOrder, type Filter } from './lista';
import { useComandas } from './useComandas';

const ICONS = { dine_in: Utensils, pickup: ShoppingBag, delivery: Bike } as const;
const FILTERS: ReadonlyArray<{ readonly id: Filter; readonly name: string }> = [
  { id: 'todas', name: 'Todas' }, { id: 'mesas', name: 'Mesas' }, { id: 'comandas', name: 'Comandas' }, { id: 'encargos', name: 'Encargos' },
];

/** La hora, para que a medianoche los encargos cambien de grupo solos. */
function useNow(): string {
  const [now, setNow] = useState(() => new Date().toISOString());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date().toISOString()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** El pedido que se acaba de editar, con el cambio si se cobró. */
export interface Landing { readonly id: string; readonly changeCents: number | null }

export function Comandas({ operator, landing, whenOpen, onEdit, show, dismiss }: {
  readonly operator: CurrentOperator;
  readonly landing: Landing | null;
  /** Cobrar y devolver piden la caja abierta: si no lo está, ofrece abrirla y luego sigue. */
  readonly whenOpen: WhenOpen;
  readonly onEdit: (detail: OrderDetail) => void;
  readonly show: (notice: NoticeInput) => number;
  readonly dismiss: (id: number) => void;
}) {
  const nowIso = useNow();
  /** El aviso de lo último que se hizo: uno nuevo lo reemplaza. */
  const last = useRef<number | null>(null);
  const tell = useCallback((notice: NoticeInput): void => {
    if (last.current !== null) dismiss(last.current);
    last.current = show(notice);
  }, [dismiss, show]);
  const fail = useCallback((err: unknown): void => tell({ kind: 'error', text: errorMessage(err) }), [tell]);

  const { orders, selectedId, detail, select, reload } = useComandas(fail, landing?.id ?? null);
  const [minDeposit, setMinDeposit] = useState<number | null>(null);
  const [filter, setFilter] = useState<Filter>('todas');
  const [search, setSearch] = useState('');
  /** El diálogo abierto y de qué pedido es: nunca pasa a otro. */
  const [open, setOpen] = useState<{ readonly dialog: 'cobro' | 'cancelar'; readonly id: string } | null>(null);
  const [isBusy, setBusy] = useState(false);
  /** El cambio del último cobro, hasta elegir otro pedido. */
  const [change, setChange] = useState<{ readonly id: string; readonly cents: number } | null>(
    () => (landing === null || landing.changeCents === null ? null : { id: landing.id, cents: landing.changeCents }),
  );

  useEffect(() => { call('sale.minDeposit').then(({ cents }) => setMinDeposit(cents), fail); }, [fail]);

  if (orders === null || minDeposit === null) return <p className="marco__message">Cargando…</p>;

  const counts = countByFilter(orders);
  const groups = groupOrders(orders, filter, search, nowIso);
  const isSearching = search.trim() !== '';
  const pick = (id: string): void => { setChange(null); select(id); };
  const close = (): void => setOpen(null);

  const act = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    try {
      await work();
    } catch (err) {
      fail(err);
      await reload().catch(() => undefined); // algo cambió: se enseña como está ahora
    } finally {
      setBusy(false);
    }
  };
  /** El diálogo dice por qué no se pudo. Si el pedido ya no está abierto, el diálogo se va con él y lo dice el aviso. */
  const rejected = async (err: unknown): Promise<unknown> => {
    const isOpen = await reload().catch(() => true);
    if (!isOpen) {
      close();
      fail(err);
    }
    return err;
  };
  const undoDelivery = (id: string) => ({
    label: 'Deshacer', onPress: () => { last.current = null; call('orders.setDelivered', { id, delivered: false }).then(() => pick(id), fail); },
  });

  const row = (order: OrderSummary) => (
    <OrderRow
      key={order.id} icon={ICONS[order.serviceType]} name={order.customerName} detail={rowDetail(order, nowIso)} status={order.paymentStatus}
      amount={formatMXN(order.balanceCents > 0 ? order.balanceCents : order.totalCents)} amountLabel={order.balanceCents > 0 ? 'Resta' : 'Total'}
      needsKitchen={needsKitchen(order, nowIso)} isSelected={order.id === selectedId} onPress={() => pick(order.id)}
    />
  );

  return (
    <div className={orders.length === 0 && change === null ? 'venta comandas--empty' : 'venta'}>
      <section className="comandas-list" aria-label="Pedidos abiertos">
        <div className="comandas-list__tools">
          <ChipGroup label="Ver" value={isSearching ? 'todas' : filter} onChange={(id) => { setFilter(id as Filter); setSearch(''); }}>
            {FILTERS.map(({ id, name }) => <Chip key={id} id={id}>{`${name} ${counts[id]}`}</Chip>)}
          </ChipGroup>
          <SearchField label="Buscar nombre o pedido" value={search} onChange={setSearch} />
        </div>
        {orders.length === 0 ? (
          <div className="venta-order__empty">
            <Icon icon={ClipboardList} />
            <strong>No hay pedidos abiertos</strong>
            <span>Las mesas, comandas y encargos salen aquí al guardarlos</span>
          </div>
        ) : (
          <div className="comandas-list__groups">
            {groups.map((group) => (
              <section key={group.title} className="comandas-list__group" aria-label={group.title}>
                <h3 className="k-field__label">{group.title}</h3>
                {group.orders.map(row)}
              </section>
            ))}
            {groups.length === 0 && <p className="venta-catalog__empty">{isSearching ? `No hay pedidos abiertos con «${search.trim()}».` : 'No hay pedidos aquí.'}</p>}
          </div>
        )}
      </section>

      {detail ? (
        <Detalle
          detail={detail} operator={operator} nowIso={nowIso} changeCents={change?.id === detail.order.id ? change.cents : null} isBusy={isBusy}
          actions={{
            onEdit: () => onEdit(detail),
            onCollect: () => whenOpen(() => setOpen({ dialog: 'cobro', id: detail.order.id })),
            onCancel: () => {
              const ask = (): void => setOpen({ dialog: 'cancelar', id: detail.order.id });
              if (refundable(detail.order.payments).length > 0) whenOpen(ask);
              else ask(); // sin nada que devolver, no toca la caja
            },
            onDeliver: () => void act(async () => {
              const { order } = detail;
              await call('orders.setDelivered', { id: order.id, delivered: true });
              setChange(null);
              tell({ kind: 'success', text: `Se entregó ${theOrder(order)}.`, action: undoDelivery(order.id) });
            }),
            onSendKitchen: () => void act(async () => {
              await call('orders.sendKitchen', { id: detail.order.id });
              tell({ kind: 'success', text: `Se mandó a cocina ${theOrder(detail.order)}.` });
            }),
            onReprintKitchen: () => void act(async () => {
              await call('orders.reprintKitchen', { id: detail.order.id });
              tell({ kind: 'success', text: `Se mandó otra vez a cocina ${theOrder(detail.order)}.` });
            }),
            onPrintBill: () => void act(async () => {
              await call('orders.printBill', { id: detail.order.id });
              tell({ kind: 'success', text: 'Se mandó a imprimir la cuenta. El pedido sigue por cobrar.' });
            }),
          }}
        />
      ) : (orders.length > 0 || change !== null) && (
        <section className="venta-order" aria-label="Detalle">
          {change !== null ? (
            <div className="venta-order__empty" role="status">
              <span>Cambio</span>
              <span className="k-total">{formatMXN(change.cents)}</span>
            </div>
          ) : (
            <div className="venta-order__empty">
              <Icon icon={ClipboardList} />
              <strong>Ningún pedido elegido</strong>
              <span>Toca un pedido para ver su detalle</span>
            </div>
          )}
        </section>
      )}

      {detail && open?.dialog === 'cobro' && open.id === detail.order.id && (
        <CobroDialog
          title={`Cobrar ${orderName(detail.order)}`} totalCents={detail.balanceCents} scheduledFor={detail.order.scheduledFor} minDepositCents={minDeposit}
          saved={{
            paidCents: detail.paidCents,
            delivery: detail.order.scheduledFor === null ? null : { isDue: isDue(detail.order.scheduledFor, nowIso), inKitchen: detail.kitchen !== 'never' },
          }}
          onClose={close}
          onCharge={async ({ payments, paysInFull, printTicket }, { markDelivered }) => {
            const { order } = detail;
            try {
              const collected = await call('orders.collect', { id: order.id, payments: [...payments], paysInFull, markDelivered, printTicket });
              setChange(collected.changeCents === null ? null : { id: order.id, cents: collected.changeCents });
              tell({
                ...collectedNotice(order, collected, sumCents(payments.map((p) => p.amountCents))),
                ...(collected.isDelivered && can(operator, 'comanda.crear') ? { action: undoDelivery(order.id) } : {}),
              });
            } catch (err) {
              throw await rejected(err);
            }
          }}
        />
      )}
      {detail && open?.dialog === 'cancelar' && open.id === detail.order.id && (
        <CancelarDialog
          detail={detail} onClose={close}
          onCancel={async (input) => {
            try {
              const cancelled = await call('orders.cancel', input);
              setChange(null);
              tell(cancelledNotice(detail.order, cancelled));
            } catch (err) {
              throw await rejected(err);
            }
          }}
        />
      )}
    </div>
  );
}
