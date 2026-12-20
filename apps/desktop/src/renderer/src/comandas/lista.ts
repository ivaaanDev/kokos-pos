// La lista de Comandas, como funciones puras: qué grupo le toca a cada pedido, los filtros, la búsqueda y lo que dice su renglón.
// Los importes y el estado de cocina vienen de main. Aquí solo se decide dónde y cómo se ven.

import { businessDate, DEFAULT_CUSTOMER, formatShortDate, formatTime, normalizeText } from '@pos/core';
import type { OrderSummary } from '@pos/contracts';
import { SERVICE_LABEL } from '../venta/draft';

export type Filter = 'todas' | 'mesas' | 'comandas' | 'encargos';

export interface OrderGroup {
  readonly title: string;
  readonly orders: readonly OrderSummary[];
}

type Placed = Pick<OrderSummary, 'folio' | 'customerName' | 'serviceType' | 'scheduledFor'>;
type Dated = Pick<OrderSummary, 'folio' | 'businessDate' | 'createdAt'>;

const filterOf = (order: Pick<OrderSummary, 'serviceType' | 'scheduledFor'>): Filter =>
  order.scheduledFor !== null ? 'encargos' : order.serviceType === 'dine_in' ? 'mesas' : 'comandas';

/** Un encargo de hoy, o uno atrasado que nadie ha entregado. */
export const isDue = (scheduledFor: string, nowIso: string): boolean => businessDate(scheduledFor) <= businessDate(nowIso);

const isToday = (iso: string, nowIso: string): boolean => businessDate(iso) === businessDate(nowIso);

export function countByFilter(orders: readonly OrderSummary[]): Record<Filter, number> {
  const counts = { todas: orders.length, mesas: 0, comandas: 0, encargos: 0 };
  for (const order of orders) counts[filterOf(order)] += 1;
  return counts;
}

/** Por nombre o por número. El folio se repite cada día: salen todos los que lo tengan. */
export function matches(order: Pick<OrderSummary, 'folio' | 'customerName'>, search: string): boolean {
  const key = normalizeText(search);
  const folio = /^(?:pedido )?(\d+)$/.exec(key)?.[1];
  return normalizeText(order.customerName).includes(key) || (folio !== undefined && Number(folio) === order.folio);
}

const byTime = (timeOf: (order: OrderSummary) => string) => (a: OrderSummary, b: OrderSummary): number => Date.parse(timeOf(a)) - Date.parse(timeOf(b));

/** «Mañana, lun 14 dic» o «sáb 19 dic». */
function dayTitle(iso: string, nowIso: string): string {
  const day = formatShortDate(iso, nowIso);
  // Son fechas sin hora: su diferencia siempre da días exactos.
  const days = (Date.parse(businessDate(iso)) - Date.parse(businessDate(nowIso))) / 86_400_000;
  return days === 1 ? `Mañana, ${day}` : day;
}

/** Los grupos con algo, en orden. Con texto busca en todos, sin importar el filtro. */
export function groupOrders(orders: readonly OrderSummary[], filter: Filter, search: string, nowIso: string): OrderGroup[] {
  const isSearching = search.trim() !== '';
  const listed = orders.filter((order) => (isSearching ? matches(order, search) : filter === 'todas' || filter === filterOf(order)));
  const scheduled = listed.filter((o) => o.scheduledFor !== null).sort(byTime((o) => o.scheduledFor ?? ''));
  const due = scheduled.filter((o) => isDue(o.scheduledFor ?? '', nowIso));
  const later = scheduled.filter((o) => !due.includes(o));

  const upcoming: OrderGroup[] = [];
  if (filter === 'encargos' && !isSearching) {
    for (const title of new Set(later.map((o) => dayTitle(o.scheduledFor ?? '', nowIso)))) {
      upcoming.push({ title, orders: later.filter((o) => dayTitle(o.scheduledFor ?? '', nowIso) === title) });
    }
  } else upcoming.push({ title: 'Próximos encargos', orders: later });

  return [
    { title: 'Ahora', orders: listed.filter((o) => o.scheduledFor === null).sort(byTime((o) => o.createdAt)) },
    { title: 'Encargos de hoy', orders: due }, // los atrasados quedan primero, por su hora
    ...upcoming,
  ].filter((group) => group.orders.length > 0);
}

// ---------------------------------------------------------------- textos

/** «Pedido 12» o, si no es de hoy, «Pedido 12 · vie 18 dic»: ese número puede repetirse con uno de hoy. */
export const folioLabel = (order: Dated, nowIso: string): string =>
  `Pedido ${order.folio}${isToday(order.createdAt, nowIso) ? '' : ` · ${formatShortDate(order.createdAt, nowIso)}`}`;

/** «7:00 p. m.» si es hoy; si no, con su fecha. */
const whenLabel = (iso: string, nowIso: string): string => (isToday(iso, nowIso) ? formatTime(iso) : `${formatShortDate(iso, nowIso)}, ${formatTime(iso)}`);

export const serviceLabel = (order: Pick<OrderSummary, 'serviceType'>, zoneName: string | null): string =>
  (zoneName === null ? SERVICE_LABEL[order.serviceType] : `${SERVICE_LABEL[order.serviceType]}, ${zoneName}`);

export function rowDetail(order: OrderSummary, nowIso: string): string {
  const service = serviceLabel(order, order.zoneName);
  const folio = folioLabel(order, nowIso);
  return order.scheduledFor === null
    ? `${service} · ${folio} · ${formatTime(order.createdAt)}`
    : `${service} · ${whenLabel(order.scheduledFor, nowIso)} · ${folio}`;
}

/** Cuándo se entrega un encargo, en el detalle: «Hoy, 7:00 p. m.». */
export const deliveryLabel = (scheduledFor: string, nowIso: string): string =>
  `${isToday(scheduledFor, nowIso) ? 'Hoy' : formatShortDate(scheduledFor, nowIso)}, ${formatTime(scheduledFor)}`;

/** La orden nunca salió y ya toca: un encargo, desde el día de su entrega. */
export const needsKitchen = (order: Pick<OrderSummary, 'scheduledFor' | 'kitchen'>, nowIso: string): boolean =>
  order.kitchen === 'never' && (order.scheduledFor === null || isDue(order.scheduledFor, nowIso));

/** «encargo de Jorge», «Mesa 3» o «pedido 12». */
export function orderName({ folio, customerName, serviceType, scheduledFor }: Placed): string {
  if (scheduledFor !== null) return customerName === DEFAULT_CUSTOMER ? `encargo ${folio}` : `encargo de ${customerName}`;
  return serviceType === 'dine_in' ? customerName : `pedido ${folio}`;
}

/** Con su artículo: «el encargo de Jorge», «la orden de Mesa 3» o «el pedido 12». */
export const theOrder = (order: Placed): string =>
  `${order.scheduledFor === null && order.serviceType === 'dine_in' ? 'la orden de' : 'el'} ${orderName(order)}`;
