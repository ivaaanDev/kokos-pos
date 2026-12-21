// Ventas (con `venta.verDelDia`): los pedidos y el dinero de un día, abiertos, cerrados y cancelados; o una búsqueda en todos los días.

import { useCallback, useRef, useState } from 'react';
import { businessDate, dayRange, formatDate, isCorrectable, refundable } from '@pos/core';
import type { CurrentOperator, HistoryDay, HistoryEntry, HistoryOrder } from '@pos/contracts';
import { Bike, Button, ChevronLeft, ChevronRight, History, Icon, IconButton, InlineMessage, OrderRow, paymentMethodOption, SearchField, ShoppingBag, TextField, Utensils, type NoticeInput } from '@pos/ui';
import { CancelarDialog } from '../comandas/CancelarDialog';
import { rowDetail, theOrder } from '../comandas/lista';
import { cancelledNotice } from '../comandas/textos';
import type { WhenOpen } from '../corte/useCaja';
import { call, errorMessage } from '../lib/ipc';
import { useNow } from '../lib/useNow';
import { CorregirPagoDialog } from './CorregirPagoDialog';
import { correctedText, dayGroups, entryAmount, entryStatus, moneyRows, shiftDate } from './resumen';
import { useHistorial } from './useHistorial';
import { VentaDetalle } from './VentaDetalle';

const ICONS = { dine_in: Utensils, pickup: ShoppingBag, delivery: Bike } as const;

export function Ventas({ operator, whenOpen, onOrders, show, dismiss }: {
  readonly operator: CurrentOperator;
  /** Devolver pide la caja abierta: si no lo está, ofrece abrirla y luego sigue. */
  readonly whenOpen: WhenOpen;
  /** Abre ese pedido en Comandas. null: el usuario no entra ahí. */
  readonly onOrders: ((id: string) => void) | null;
  readonly show: (notice: NoticeInput) => number;
  readonly dismiss: (id: number) => void;
}) {
  const nowIso = useNow();
  const today = businessDate(nowIso);
  /** El aviso de lo último que se hizo: uno nuevo lo reemplaza. */
  const last = useRef<number | null>(null);
  const tell = useCallback((notice: NoticeInput): void => {
    if (last.current !== null) dismiss(last.current);
    last.current = show(notice);
  }, [dismiss, show]);
  const fail = useCallback((err: unknown): void => tell({ kind: 'error', text: errorMessage(err) }), [tell]);

  /** null: hoy, también después de medianoche. */
  const [picked, setPicked] = useState<string | null>(null);
  /** La fecha a medio escribir. null: se ve la del día. */
  const [typed, setTyped] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const date = picked ?? today;
  const { listed, selectedId, detail, select, reload } = useHistorial(date, search, fail);
  /** De qué pedido es el diálogo: nunca pasa a otro. */
  const [cancelling, setCancelling] = useState<string | null>(null);
  /** El pago que se está corrigiendo. */
  const [correcting, setCorrecting] = useState<string | null>(null);
  const [isBusy, setBusy] = useState(false);

  if (listed === null) return <p className="marco__message">Cargando…</p>;

  const go = (next: string): void => {
    setTyped(null);
    setSearch('');
    select(null);
    setPicked(next === today ? null : next);
  };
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
  /** El diálogo dice por qué no se pudo. Si el pedido ya está cancelado, no hay qué reintentar: lo dice el aviso. */
  const rejected = async (err: unknown): Promise<unknown> => {
    const current = await reload().catch(() => null);
    if (current !== null && current.order.cancelledAt !== null) {
      setCancelling(null);
      fail(err);
    }
    return err;
  };
  const askCancel = ({ order }: HistoryOrder): void => {
    const ask = (): void => setCancelling(order.id);
    if (refundable(order.payments).length > 0) whenOpen(ask);
    else ask(); // sin nada que devolver, no toca la caja
  };

  const row = (order: HistoryEntry) => (
    <OrderRow
      key={order.id} icon={ICONS[order.serviceType]} name={order.customerName} detail={rowDetail(order, nowIso)} status={entryStatus(order)}
      {...entryAmount(order)} isSelected={order.id === selectedId} onPress={() => select(order.id)}
    />
  );
  const { day, found } = listed;
  const toCorrect = detail?.order.payments.find((payment) => payment.id === correcting);
  const groups = day ? dayGroups(day) : found.orders.length > 0 ? [{ title: 'De todos los días', orders: found.orders }] : [];

  return (
    <div className="venta">
      <section className="comandas-list historial" aria-label="Ventas">
        <div className="comandas-list__tools historial-tools">
          <IconButton outlined icon={ChevronLeft} label="Día anterior" onPress={() => go(shiftDate(date, -1))} />
          <TextField
            label="Día" type="date" value={typed ?? date} onBlur={() => setTyped(null)}
            onChange={(value) => {
              // Al teclearla pasa por fechas a medias: solo cuenta cuando ya es un día.
              if (dayRange(value) !== null && value <= today) go(value);
              setTyped(value);
            }}
          />
          <IconButton outlined icon={ChevronRight} label="Día siguiente" isDisabled={date >= today} onPress={() => go(shiftDate(date, 1))} />
          <Button isDisabled={date === today && search === ''} onPress={() => go(today)}>Hoy</Button>
          <SearchField label="Buscar en todos los días" value={search} onChange={setSearch} />
        </div>
        <div className="comandas-list__groups">
          {day && <Dinero day={day} />}
          {groups.map((group) => (
            <section key={group.title} className="comandas-list__group" aria-label={group.title}>
              <h3 className="k-field__label">{group.title}</h3>
              {group.orders.map(row)}
            </section>
          ))}
          {groups.length === 0 && <p className="venta-catalog__empty">{found ? `No hay pedidos con «${found.text}».` : 'No hay pedidos de este día.'}</p>}
          {found?.hasMore && <p className="k-detail">{`Son los ${found.orders.length} más nuevos y hay más. Escribe el nombre completo para encontrar otros.`}</p>}
        </div>
      </section>

      {detail ? (
        <VentaDetalle
          detail={detail} operator={operator} nowIso={nowIso} isBusy={isBusy}
          actions={{
            onReprintTicket: () => void act(async () => {
              await call('orders.reprintTicket', { id: detail.order.id });
              tell({ kind: 'success', text: `Se mandó a imprimir otra vez el ticket del pedido ${detail.order.folio}.` });
            }),
            onSendKitchen: () => void act(async () => {
              await call('orders.sendKitchen', { id: detail.order.id });
              tell({ kind: 'success', text: `Se mandó a cocina ${theOrder(detail.order)}.` });
            }),
            onReprintKitchen: () => void act(async () => {
              await call('orders.reprintKitchen', { id: detail.order.id });
              tell({ kind: 'success', text: `Se mandó otra vez a cocina ${theOrder(detail.order)}.` });
            }),
            onCancel: () => askCancel(detail),
            onCorrect: (payment) => setCorrecting(payment.id),
            onOrders: onOrders && (() => onOrders(detail.order.id)),
          }}
        />
      ) : (
        <section className="venta-order" aria-label="Detalle">
          <div className="venta-order__empty">
            <Icon icon={History} />
            <strong>Ningún pedido elegido</strong>
            <span>Toca un pedido para ver su detalle</span>
          </div>
        </section>
      )}

      {detail && cancelling === detail.order.id && (
        <CancelarDialog
          detail={detail} onClose={() => setCancelling(null)}
          onCancel={async (input) => {
            try {
              tell(cancelledNotice(detail.order, await call('orders.cancel', input)));
            } catch (err) {
              throw await rejected(err);
            }
          }}
        />
      )}
      {detail && toCorrect && (
        <CorregirPagoDialog
          key={toCorrect.id} payment={toCorrect} cash={detail.cash[toCorrect.id] ?? null} nowIso={nowIso} onClose={() => setCorrecting(null)}
          onCorrect={async (input) => {
            try {
              await call('orders.correctMethod', input);
              tell({ kind: 'success', text: `Pago corregido: ahora es ${paymentMethodOption(input.method).label}.` });
            } catch (err) {
              // Si ese pago ya cambió, no hay qué reintentar: el diálogo se va y lo dice el aviso.
              const payments = (await reload().catch(() => null))?.order.payments;
              const current = payments?.find((p) => p.id === input.paymentId);
              if (payments && (!current || current.method !== input.from || !isCorrectable(current, payments))) {
                setCorrecting(null);
                fail(err);
              }
              throw err;
            }
          }}
        />
      )}
    </div>
  );
}

function Dinero({ day }: { readonly day: HistoryDay }) {
  const corrected = correctedText(day.correctedAfterCut);
  return (
    <section className="k-card" aria-label="Dinero del día">
      <table className="historial-money">
        <caption className="k-section">{formatDate(dayRange(day.date)!.from)}</caption>
        <thead><tr><td /><th scope="col">Cobrado</th><th scope="col">Reembolsos</th><th scope="col">Queda</th></tr></thead>
        <tbody>
          {moneyRows(day).map(({ label, collected, refunded, net }) => (
            <tr key={label}><th scope="row">{label}</th><td>{collected}</td><td>{refunded}</td><td>{net}</td></tr>
          ))}
        </tbody>
      </table>
      <p className="k-detail">Lo que se cobró y se devolvió este día, también de pedidos de otro día.</p>
      {corrected !== null && <InlineMessage kind="warning">{corrected}</InlineMessage>}
    </section>
  );
}
