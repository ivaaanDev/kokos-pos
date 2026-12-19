// Pedidos: guardar uno con sus renglones, su envío y sus pagos, leerlo y sacar sus papeles (ADR-005).
// Las cuentas están en @pos/core (order.ts); aquí se revisa contra el catálogo y se escribe. REGLAS-NEGOCIO, «Pedido» y «Pagos»:
//   - Quien llama manda ids, cantidades, notas y lo que capturó el cajero en cada pago. Nunca precios, total ni cambio.
//   - Producto, modificadores y zona quedan congelados: cambiar el catálogo no cambia un pedido guardado.
//   - El folio se asigna dentro de la transacción, por caja y por día de la pizzería.
//   - El UUID del pedido y de cada pago vienen de quien llama: repetir la misma petición no duplica nada, y el mismo
//     UUID con otro contenido es CONFLICTO.
//   - Pedido, pagos y bitácora van en una sola transacción: queda todo o nada.
// Los permisos (`comanda.crear`, `venta.cobrar`) los exige el canal IPC (handlers.ts).

import { randomUUID } from 'node:crypto';
import { and, asc, eq, max, sql } from 'drizzle-orm';
import {
  businessDate,
  checkPayment,
  DEFAULT_CUSTOMER,
  deliveryCharge,
  formatMXN,
  isBelowMinDeposit,
  isSellable,
  orderBalance,
  orderTotal,
  priceItem,
  sumCents,
  type Order,
  type OrderLine,
  type Payment,
  type PaymentMethod,
  type ServiceType,
} from '@pos/core';
import type { CurrentOperator } from '@pos/contracts';
import type { Db } from '../db';
import { categories, deliveryZones, modifierGroups, modifiers, orderItemModifiers, orderItems, orders, payments, products } from '../db/schema';
import type { TicketLine } from '../devices/escpos';
import { PosError } from '../errors';
import { writeAudit } from './audit';
import type { Clock, Tx } from './auth';
import { getMinDeposit } from './deposit';
import { buildReceipt, type ReceiptOptions } from './receipt';
import { requireStation, type Station } from './station';

type Reader = Pick<Db, 'select'> | Tx;

export interface OrderItemInput {
  productId: string;
  quantity: number;
  /** En el orden en que se eligieron, sin repetir. */
  modifierIds: readonly string[];
  note?: string | undefined;
}

export interface PaymentInput {
  /** UUID que nace al abrir el cobro. */
  id: string;
  method: PaymentMethod;
  /** Lo que se abona al pedido, sin el cambio. */
  amountCents: number;
  /** Con cuánto pagó, solo en efectivo. */
  receivedCents?: number | undefined;
}

export interface OrderInput {
  id: string;
  serviceType: ServiceType;
  /** Cliente o «Mesa o nombre». Vacío = «Mostrador». */
  customerName?: string | undefined;
  /** Solo en domicilio, y ahí es obligatoria. */
  zoneId?: string | undefined;
  deliveryAddress?: string | undefined;
  note?: string | undefined;
  /** ISO. Con fecha y hora de entrega, el pedido es un encargo. */
  scheduledFor?: string | undefined;
  items: readonly OrderItemInput[];
  payments: readonly PaymentInput[];
  /** Quien cobra quiere dejarlo pagado: si los pagos no suman el total, CONFLICTO. */
  paysInFull?: boolean | undefined;
}

export interface CreatedOrder {
  readonly order: Order;
  /** false: ya estaba guardado y esta petición es un reintento. No se imprime otra vez. */
  readonly isNew: boolean;
  /** Un encargo con menos del anticipo mínimo: cuánto era (o el total, si es menor). Si no, null. */
  readonly missingDepositCents: number | null;
}

const clean = (text: string | undefined): string | null => text?.trim() || null;

/** ¿El pedido guardado es el que pide esta petición? Compara solo lo que manda quien llama, no los precios congelados. */
function isSameRequest(saved: Order, input: OrderInput): boolean {
  const asked = {
    serviceType: input.serviceType,
    customerName: clean(input.customerName) ?? DEFAULT_CUSTOMER,
    zoneId: input.zoneId ?? null,
    deliveryAddress: clean(input.deliveryAddress),
    note: clean(input.note),
    scheduledFor: input.scheduledFor === undefined ? null : Date.parse(input.scheduledFor),
    items: input.items.map((item) => [item.productId, item.quantity, clean(item.note), ...item.modifierIds]),
    payments: input.payments.map((p) => [p.id, p.method, p.amountCents, p.receivedCents ?? null]),
  };
  const delivery = saved.lines.find((line) => line.kind === 'delivery');
  const kept: typeof asked = {
    serviceType: saved.serviceType,
    customerName: saved.customerName,
    zoneId: delivery?.zoneId ?? null,
    deliveryAddress: saved.deliveryAddress,
    note: saved.note,
    scheduledFor: saved.scheduledFor === null ? null : Date.parse(saved.scheduledFor),
    items: saved.lines.filter((line) => line.kind === 'product').map((line) => [line.productId, line.quantity, line.note, ...line.modifiers.map((m) => m.modifierId)]),
    // Solo los pagos con los que nació: uno cobrado después no es parte de esta petición.
    payments: saved.payments.filter((p) => p.createdAt === saved.createdAt).map((p) => [p.id, p.method, p.amountCents, p.receivedCents]),
  };
  return JSON.stringify(asked) === JSON.stringify(kept);
}

function missingDeposit(order: Order, minCents: number): number | null {
  const totalCents = orderTotal(order.lines);
  const { paidCents } = orderBalance(totalCents, order.payments);
  return isBelowMinDeposit({ scheduledFor: order.scheduledFor, totalCents, paidCents }, minCents) ? Math.min(minCents, totalCents) : null;
}

export class OrderService {
  constructor(
    private readonly db: Db,
    private readonly session: { current(): CurrentOperator | null },
    private readonly now: Clock = Date.now,
  ) {}

  /** Guarda un pedido nuevo con sus pagos (de 0 a n). Si esa misma petición ya está guardada, devuelve lo que hay. */
  create(input: OrderInput): CreatedOrder {
    const actor = this.session.current();
    if (!actor) throw new PosError('SIN_SESION', 'Inicia sesión para continuar.');
    const at = new Date(this.now()).toISOString();
    return this.db.transaction((tx) => {
      const saved = this.#find(tx, input.id);
      if (saved) {
        if (!isSameRequest(saved, input)) {
          throw new PosError('CONFLICTO', `Este pedido ya está guardado con el folio ${saved.folio}. Vacíalo para empezar otro.`);
        }
        return { order: saved, isNew: false, missingDepositCents: missingDeposit(saved, getMinDeposit(tx)) };
      }

      const station = requireStation(tx);
      const scheduledFor = this.#scheduledFor(input.scheduledFor);
      if (input.items.length === 0) throw new PosError('VALIDACION', 'El pedido está vacío.');
      const lines: OrderLine[] = input.items.map((item) => this.#productLine(tx, item));
      const delivery = this.#deliveryLine(tx, input, lines, station);
      if (delivery) lines.push(delivery);

      const day = businessDate(at);
      const last = tx.select({ folio: max(orders.folio) }).from(orders)
        .where(and(eq(orders.deviceId, station.deviceId), eq(orders.businessDate, day))).get()?.folio ?? 0;
      const order = tx.insert(orders).values({
        id: input.id,
        ...station,
        businessDate: day,
        folio: last + 1,
        serviceType: input.serviceType,
        customerName: clean(input.customerName) ?? DEFAULT_CUSTOMER,
        deliveryAddress: clean(input.deliveryAddress),
        note: clean(input.note),
        scheduledFor,
        operatorId: actor.id,
        createdAt: at,
        updatedAt: at,
      }).returning().get();
      lines.forEach((line, position) => this.#insertLine(tx, order.id, line, position, station));

      const totalCents = orderTotal(lines);
      // Antes de revisar cada pago: si el precio cambió, el mensaje trae el total nuevo y no «el pago no puede pasar de…».
      if (input.paysInFull && sumCents(input.payments.map((p) => p.amountCents)) !== totalCents) {
        throw new PosError('CONFLICTO', `El total cambió: ahora es ${formatMXN(totalCents)}. Revisa el pago.`);
      }
      // Sin dirección ni nota: la bitácora no guarda datos del cliente que no hacen falta.
      writeAudit(tx, {
        action: 'pedido.creado', operatorId: actor.id, entity: 'orders', entityId: order.id,
        data: {
          folio: order.folio, servicio: order.serviceType, renglones: input.items.length, total: totalCents,
          envio: delivery?.amountCents ?? null, encargoPara: scheduledFor,
        },
      }, at);
      this.#insertPayments(tx, order.id, totalCents, input.payments, actor, station, at);
      const created = this.#find(tx, order.id)!;
      const missingDepositCents = missingDeposit(created, getMinDeposit(tx));
      if (missingDepositCents !== null) {
        writeAudit(tx, {
          action: 'anticipo.menosDelMinimo', operatorId: actor.id, entity: 'orders', entityId: order.id,
          data: { folio: order.folio, minimo: missingDepositCents, pagado: orderBalance(totalCents, created.payments).paidCents },
        }, at);
      }
      return { order: created, isNew: true, missingDepositCents };
    });
  }

  get(id: string): Order {
    // En una transacción: renglones y pagos son del mismo momento.
    const order = this.db.transaction((tx) => this.#find(tx, id));
    if (!order) throw new PosError('NO_ENCONTRADO', 'Ese pedido no existe.');
    return order;
  }

  /** El papel de un pedido, siempre desde la base. La venta original y cualquier reimpresión pasan por aquí. */
  receipt(id: string, options: ReceiptOptions): TicketLine[] {
    return buildReceipt(this.get(id), options);
  }

  // ---------------------------------------------------------------- privados: escribir

  #scheduledFor(value: string | undefined): string | null {
    if (value === undefined) return null;
    const time = Date.parse(value);
    if (Number.isNaN(time)) throw new PosError('VALIDACION', 'La fecha de entrega no es válida.');
    if (time <= this.now()) throw new PosError('VALIDACION', 'La fecha de entrega ya pasó.');
    return new Date(time).toISOString();
  }

  #productLine(tx: Reader, item: OrderItemInput): OrderLine {
    if (!Number.isSafeInteger(item.quantity) || item.quantity < 1) throw new PosError('VALIDACION', 'La cantidad debe ser de 1 o más.');
    const found = tx.select({ product: products, category: categories }).from(products)
      .innerJoin(categories, eq(products.categoryId, categories.id)).where(eq(products.id, item.productId)).get();
    if (!found) throw new PosError('NO_ENCONTRADO', 'Ese producto no existe.');
    const { product, category } = found;
    if (!isSellable(product, category)) throw new PosError('CONFLICTO', `«${product.name}» está desactivado.`);

    if (new Set(item.modifierIds).size !== item.modifierIds.length) {
      throw new PosError('VALIDACION', `«${product.name}» tiene una opción repetida.`);
    }
    const chosen = item.modifierIds.map((id) => {
      const row = tx.select({ modifier: modifiers, group: modifierGroups }).from(modifiers)
        .innerJoin(modifierGroups, eq(modifiers.groupId, modifierGroups.id)).where(eq(modifiers.id, id)).get();
      if (!row) throw new PosError('NO_ENCONTRADO', 'Esa opción no existe.');
      const { modifier, group } = row;
      if (group.categoryId !== product.categoryId) throw new PosError('VALIDACION', `«${modifier.name}» no aplica a «${product.name}».`);
      if (!modifier.active || !group.active) throw new PosError('CONFLICTO', `«${modifier.name}» está desactivado.`);
      return { modifierId: modifier.id, name: modifier.name, isSpecialty: group.isSpecialty, priceCents: modifier.priceCents };
    });
    const priced = priceItem(product, chosen, item.quantity);
    return {
      kind: 'product',
      id: randomUUID(),
      productId: product.id,
      name: product.name,
      quantity: item.quantity,
      unitPriceCents: product.priceCents,
      chargesDelivery: product.chargesDelivery,
      freeSpecialties: product.freeSpecialties,
      extraSpecialtyPriceCents: product.extraSpecialtyPriceCents,
      modifiers: priced.modifiers,
      amountCents: priced.amountCents,
      note: clean(item.note),
    };
  }

  /** El renglón de envío, solo en domicilio. La zona es de esta sucursal: la de otra, para esta caja, no existe. */
  #deliveryLine(tx: Reader, input: OrderInput, lines: readonly OrderLine[], { branchId }: Station): OrderLine | null {
    if (input.serviceType !== 'delivery') {
      if (input.zoneId !== undefined || clean(input.deliveryAddress)) throw new PosError('VALIDACION', 'Solo un pedido a domicilio lleva zona y dirección.');
      return null;
    }
    if (input.zoneId === undefined) throw new PosError('VALIDACION', 'Elige la zona de envío.');
    const zone = tx.select().from(deliveryZones).where(and(eq(deliveryZones.id, input.zoneId), eq(deliveryZones.branchId, branchId))).get();
    if (!zone) throw new PosError('NO_ENCONTRADO', 'Esa zona no existe.');
    if (!zone.active) throw new PosError('CONFLICTO', `La zona «${zone.name}» está desactivada.`);
    return {
      kind: 'delivery',
      id: randomUUID(),
      zoneId: zone.id,
      name: zone.name,
      chargeMode: zone.chargeMode,
      unitPriceCents: zone.costCents,
      ...deliveryCharge(zone, lines.filter((line) => line.kind === 'product')),
    };
  }

  #insertLine(tx: Tx, orderId: string, line: OrderLine, position: number, station: Station): void {
    if (line.kind === 'delivery') {
      tx.insert(orderItems).values({ ...line, ...station, orderId, position }).run();
      return;
    }
    const { modifiers: chosen, ...values } = line;
    tx.insert(orderItems).values({ ...values, ...station, orderId, position }).run();
    chosen.forEach((modifier, index) => {
      tx.insert(orderItemModifiers).values({ id: randomUUID(), itemId: line.id, ...station, position: index, ...modifier }).run();
    });
  }

  #insertPayments(tx: Tx, orderId: string, totalCents: number, list: readonly PaymentInput[], actor: CurrentOperator, station: Station, at: string): void {
    let balanceCents = totalCents;
    for (const payment of list) {
      const check = checkPayment(balanceCents, payment);
      if (!check.ok) throw new PosError('VALIDACION', check.message);
      if (tx.select({ id: payments.id }).from(payments).where(eq(payments.id, payment.id)).get()) {
        throw new PosError('CONFLICTO', 'Ese pago ya está registrado.');
      }
      const { id, method, amountCents } = payment;
      tx.insert(payments).values({
        id, orderId, ...station, kind: 'payment', method, amountCents, receivedCents: payment.receivedCents ?? null, operatorId: actor.id, createdAt: at,
      }).run();
      writeAudit(tx, {
        action: 'pago.registrado', operatorId: actor.id, entity: 'payments', entityId: id,
        data: { pedido: orderId, metodo: method, monto: amountCents, cambio: check.changeCents },
      }, at);
      balanceCents -= amountCents;
    }
  }

  // ---------------------------------------------------------------- privados: leer

  #find(tx: Reader, id: string): Order | null {
    const row = tx.select().from(orders).where(eq(orders.id, id)).get();
    if (!row) return null;
    const { updatedAt: _updatedAt, ...order } = row;
    return {
      ...order,
      lines: tx.select().from(orderItems).where(eq(orderItems.orderId, id)).orderBy(asc(orderItems.position)).all()
        .map((item) => this.#toLine(tx, item)),
      // Los pagos de un mismo cobro tienen la misma hora: rowid conserva el orden en que se capturaron.
      payments: tx.select().from(payments).where(eq(payments.orderId, id)).orderBy(asc(payments.createdAt), asc(sql`rowid`)).all()
        .map((p): Payment => ({
          id: p.id, kind: p.kind, method: p.method, amountCents: p.amountCents, receivedCents: p.receivedCents, createdAt: p.createdAt, operatorId: p.operatorId,
        })),
    };
  }

  #toLine(tx: Reader, item: typeof orderItems.$inferSelect): OrderLine {
    const { id, name, quantity, unitPriceCents, amountCents } = item;
    if (item.kind === 'delivery') {
      // El CHECK de la tabla garantiza lo que cada tipo de renglón lleva.
      return { kind: 'delivery', id, zoneId: item.zoneId!, name, chargeMode: item.chargeMode!, quantity, unitPriceCents, amountCents };
    }
    return {
      kind: 'product',
      id,
      productId: item.productId!,
      name,
      quantity,
      unitPriceCents,
      chargesDelivery: item.chargesDelivery!,
      freeSpecialties: item.freeSpecialties!,
      extraSpecialtyPriceCents: item.extraSpecialtyPriceCents!,
      modifiers: tx.select({
        modifierId: orderItemModifiers.modifierId,
        name: orderItemModifiers.name,
        isSpecialty: orderItemModifiers.isSpecialty,
        priceCents: orderItemModifiers.priceCents,
      }).from(orderItemModifiers).where(eq(orderItemModifiers.itemId, id)).orderBy(asc(orderItemModifiers.position)).all(),
      amountCents,
      note: item.note,
    };
  }
}
