import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CancelInput, ChargeInput, CollectInput, OrderDraftInput } from '@pos/contracts';
import { operators, orders, payments } from '../db/schema';
import { layout } from '../devices/escpos';
import type { KitchenState, PrintJob } from '../devices/printer';
import { toCurrentOperator } from './auth';
import { OrderService } from './orders';
import { SaleService } from './sale';
import { openTestDb, seedBranch, seedCategory, seedOperator, seedProduct, seedZone, type TestDb } from './test-db';

let t: TestDb;
let sale: SaleService;
let service: OrderService;
let pizza: string;
let centro: string;
let jobs: PrintJob[];
const printer = { configured: true, print: vi.fn(), kitchenState: vi.fn<(orderId: string) => KitchenState>() };
const log = { error: vi.fn() };

const draft = (patch: Partial<OrderDraftInput> = {}): OrderDraftInput =>
  ({ id: crypto.randomUUID(), serviceType: 'pickup', items: [{ productId: pizza, quantity: 1, modifierIds: [] }], ...patch });
const text = (lines: PrintJob['ticket']) => layout(lines ?? []).map((row) => row.text).join('\n');

beforeEach(async () => {
  t = openTestDb();
  const { branchId } = seedBranch(t.db);
  const rosa = await seedOperator(t.db, { name: 'Rosa' });
  service = new OrderService(t.db, { current: () => toCurrentOperator(rosa) }, () => Date.parse('2026-12-14T23:40:00.000Z'));
  pizza = seedProduct(t.db, { categoryId: seedCategory(t.db, { name: 'Pizzas' }).id, name: 'Pizza grande', priceCents: 18000 }).id;
  centro = seedZone(t.db, { branchId, name: 'Centro', costCents: 4000 }).id;
  jobs = [];
  log.error.mockReset();
  printer.configured = true;
  printer.kitchenState.mockReset().mockReturnValue('never');
  printer.print.mockReset().mockImplementation((job: PrintJob) => { jobs.push(job); return Promise.resolve({ result: 'printed', message: '' }); });
  sale = new SaleService({ orders: service, printer, session: { current: () => ({ id: rosa.id }) }, audit: t.audit, log });
});
afterEach(() => t.cleanup());

describe('qué sale al guardar sin cobrar', () => {
  it.each<[string, Partial<OrderDraftInput>]>([['una mesa', { serviceType: 'dine_in', customerName: 'Mesa 3' }], ['uno que pasa a recoger', {}]])('%s: solo cocina', (_name, patch) => {
    expect(sale.save(draft(patch))).toEqual({ folio: 1, papers: 'queued', missingDepositCents: null });
    expect(jobs).toEqual([{ label: 'Pedido 1', ticket: null, kitchen: expect.any(Array), drawer: false, order: { id: expect.any(String), isReprint: false } }]);
  });

  it('un domicilio: cocina y ticket «POR COBRAR», sin cajón', () => {
    sale.save(draft({ serviceType: 'delivery', zoneId: centro }));
    expect(jobs).toMatchObject([{ kitchen: expect.any(Array), drawer: false }]);
    expect(text(jobs[0]!.ticket)).toMatch(/POR COBRAR\s+\$220\.00/);
  });

  it('un encargo no saca nada, tampoco a domicilio, y avisa que falta el anticipo', () => {
    const scheduledFor = '2026-12-19T20:30:00.000Z';
    expect(sale.save(draft({ scheduledFor }))).toEqual({ folio: 1, papers: 'none', missingDepositCents: 10000 });
    expect(sale.save(draft({ scheduledFor, serviceType: 'delivery', zoneId: centro }))).toMatchObject({ papers: 'none' });
    expect(printer.print).not.toHaveBeenCalled();
  });
});

describe('guardar nunca depende de la impresora', () => {
  const saved = () => t.db.select().from(orders).all().length;

  it('no la espera: un trabajo que no termina no detiene nada', () => {
    printer.print.mockReturnValue(new Promise(() => undefined));
    expect(sale.save(draft())).toMatchObject({ folio: 1, papers: 'queued' });
  });

  it('un pedido de $0.00 se guarda y cocina sale como siempre', () => {
    const gratis = seedProduct(t.db, { categoryId: seedCategory(t.db, { name: 'Cortesías' }).id, name: 'Cortesía', priceCents: 0 }).id;
    expect(sale.save(draft({ items: [{ productId: gratis, quantity: 1, modifierIds: [] }] }))).toMatchObject({ folio: 1, papers: 'queued' });
    expect(jobs).toMatchObject([{ kitchen: expect.any(Array), drawer: false }]);
  });

  it('sin impresora elegida lo dice', () => {
    printer.configured = false;
    expect(sale.save(draft())).toMatchObject({ papers: 'unconfigured' });
    expect(printer.print).not.toHaveBeenCalled();
    expect(saved()).toBe(1);
  });

  it('si preparar el papel truena, el pedido queda guardado y va al log', () => {
    printer.print.mockImplementation(() => { throw new Error('roto'); });
    expect(sale.save(draft())).toMatchObject({ folio: 1, papers: 'failed' });
    expect(log.error).toHaveBeenCalledOnce();
    expect(saved()).toBe(1);
  });

  it('si la impresión se rechaza después, no queda suelta', async () => {
    printer.print.mockRejectedValue(new Error('roto'));
    sale.save(draft());
    await vi.waitFor(() => expect(log.error).toHaveBeenCalledOnce());
  });
});

it('un reintento devuelve el mismo folio y no imprime otra vez', () => {
  const request = draft();
  sale.save(request);
  expect(sale.save(request)).toEqual({ folio: 1, papers: 'none', missingDepositCents: null });
  expect(jobs).toHaveLength(1);
});

it('una mesa sin nombre no se guarda', () => {
  for (const customerName of [undefined, '   ']) {
    expect(() => sale.save(draft({ serviceType: 'dine_in', customerName }))).toThrow('Escribe la mesa o el nombre.');
  }
  expect(t.db.select().from(orders).all()).toEqual([]);
});

describe('cobrar un pedido nuevo', () => {
  const scheduledFor = '2026-12-19T20:30:00.000Z';
  const cash = (amountCents: number, receivedCents = amountCents) => ({ id: crypto.randomUUID(), method: 'cash' as const, amountCents, receivedCents });
  const card = (amountCents: number) => ({ id: crypto.randomUUID(), method: 'card' as const, amountCents });
  const charge = (patch: Partial<ChargeInput> = {}) =>
    sale.charge({ order: draft(), payments: [cash(18000, 20000)], paysInFull: true, printTicket: true, ...patch });
  const saved = () => ({ orders: t.db.select().from(orders).all().length, payments: t.db.select().from(payments).all().length });

  it('efectivo: main calcula el cambio; ticket y cocina en un trabajo que abre el cajón', () => {
    expect(charge()).toEqual({ folio: 1, papers: 'queued', missingDepositCents: null, balanceCents: 0, changeCents: 2000 });
    expect(jobs).toMatchObject([{ ticket: expect.any(Array), kitchen: expect.any(Array), drawer: true }]);
    expect(saved()).toEqual({ orders: 1, payments: 1 });
  });

  it('mixto: los dos pagos juntos, y el cajón abre aunque no se quiera ticket', () => {
    expect(charge({ payments: [cash(8000, 10000), card(10000)], printTicket: false })).toMatchObject({ balanceCents: 0, changeCents: 2000 });
    expect(jobs).toMatchObject([{ ticket: null, drawer: true }]);
    expect(saved()).toEqual({ orders: 1, payments: 2 });
  });

  it('solo tarjeta: sin cambio y sin cajón', () => {
    expect(charge({ payments: [card(18000)] })).toMatchObject({ changeCents: null });
    expect(jobs).toMatchObject([{ drawer: false }]);
  });

  it('si el total cambió, no guarda ni imprime, el pedido en curso sigue, y se puede cobrar el nuevo', () => {
    const order = draft();
    sale.keep(order);
    expect(() => charge({ order, payments: [card(17000)] })).toThrow('El total cambió: ahora es $180.00. Revisa el pago.');
    expect(() => charge({ order, payments: [card(19000)] })).toThrow('El total cambió: ahora es $180.00. Revisa el pago.');
    expect(saved()).toEqual({ orders: 0, payments: 0 });
    expect(jobs).toEqual([]);
    expect(sale.state().draft).toEqual(order);
    expect(charge({ order, payments: [card(18000)] })).toMatchObject({ folio: 1 });
    expect(sale.state()).toEqual({ draft: null, lastFolio: 1 });
  });

  it('un reintento responde lo mismo, sin otro pago ni otro papel; con otros pagos, CONFLICTO', () => {
    const request = { order: draft(), payments: [cash(18000, 20000)] };
    const first = charge(request);
    expect(charge(request)).toEqual({ ...first, papers: 'none' });
    expect(jobs).toHaveLength(1);
    expect(() => charge({ ...request, payments: [card(18000)] })).toThrow(expect.objectContaining({ code: 'CONFLICTO' }));
    expect(saved()).toEqual({ orders: 1, payments: 1 });
  });

  it('comer aquí sin nombre se cobra completo; con saldo pide la mesa', () => {
    const order = draft({ serviceType: 'dine_in' });
    expect(() => charge({ order, payments: [card(5000)], paysInFull: false })).toThrow('Escribe la mesa o el nombre.');
    expect(saved()).toEqual({ orders: 0, payments: 0 });
    expect(charge({ order })).toMatchObject({ folio: 1 });
  });

  it('encargo con $100.00 en efectivo, sin ticket: no sale papel y el cajón abre', () => {
    const request = { order: draft({ scheduledFor }), payments: [cash(10000)], paysInFull: false, printTicket: false };
    expect(charge(request)).toEqual({ folio: 1, papers: 'queued', missingDepositCents: null, balanceCents: 8000, changeCents: 0 });
    expect(jobs).toEqual([expect.objectContaining({ ticket: null, kitchen: null, drawer: true })]);
  });

  it('el mismo, con tarjeta: no se manda nada', () => {
    expect(charge({ order: draft({ scheduledFor }), payments: [card(10000)], paysInFull: false, printTicket: false })).toMatchObject({ papers: 'none', changeCents: null });
    expect(printer.print).not.toHaveBeenCalled();
  });

  it('un encargo por debajo del mínimo se cobra y avisa', () => {
    expect(charge({ order: draft({ scheduledFor }), payments: [card(5000)], paysInFull: false })).toMatchObject({ missingDepositCents: 10000, balanceCents: 13000 });
  });

  it('la impresora no detiene el cobro', () => {
    printer.configured = false;
    expect(charge()).toMatchObject({ folio: 1, papers: 'unconfigured', changeCents: 2000 });
  });
});

describe('la orden de cocina de un pedido guardado', () => {
  let id: string;
  beforeEach(() => {
    id = crypto.randomUUID();
    sale.save(draft({ id, scheduledFor: '2026-12-19T20:30:00.000Z' })); // un encargo: no saca nada
  });

  it('nunca salió: «Mandar a cocina», sin «REIMPRESIÓN»', () => {
    expect(() => sale.reprintKitchen(id)).toThrow('La orden de cocina del pedido 1 no ha salido. Usa «Mandar a cocina».');
    sale.sendKitchen(id);
    expect(jobs).toMatchObject([{ ticket: null, drawer: false, order: { id, isReprint: false } }]);
    expect(text(jobs[0]!.kitchen)).not.toContain('REIMPRESIÓN');
    expect(t.audited).toEqual([expect.objectContaining({ action: 'cocina.mandada', entityId: id, data: { folio: 1 } })]);
  });

  it('ya salió: «Reimprimir cocina», con «REIMPRESIÓN»', () => {
    printer.kitchenState.mockReturnValue('out');
    expect(() => sale.sendKitchen(id)).toThrow('La orden de cocina del pedido 1 ya salió. Usa «Reimprimir cocina».');
    sale.reprintKitchen(id);
    expect(text(jobs[0]!.kitchen)).toContain('REIMPRESIÓN');
    expect(t.audited).toEqual([expect.objectContaining({ action: 'cocina.reimpresa', entityId: id })]);
  });

  it('en espera o atorada, sin impresora, o de un pedido cancelado: no', () => {
    const conflict = expect.objectContaining({ code: 'CONFLICTO' });
    printer.kitchenState.mockReturnValue('pending');
    expect(() => sale.sendKitchen(id)).toThrow(conflict);
    expect(() => sale.reprintKitchen(id)).toThrow(conflict);
    printer.kitchenState.mockReturnValue('never');
    printer.configured = false;
    expect(() => sale.sendKitchen(id)).toThrow(conflict);
    printer.configured = true;
    t.db.update(orders).set({ cancelledAt: '2026-12-15T00:00:00.000Z', cancelReason: 'ya no lo quiso' }).run();
    expect(() => sale.sendKitchen(id)).toThrow('El pedido 1 está cancelado.');
    expect(() => sale.sendKitchen(crypto.randomUUID())).toThrow(expect.objectContaining({ code: 'NO_ENCONTRADO' }));
    expect(printer.print).not.toHaveBeenCalled();
    expect(t.audited).toEqual([]);
  });
});

describe('un pedido guardado', () => {
  const ENTREGA = '2026-12-19T20:30:00.000Z';
  const changed = vi.fn();
  const pay = (method: 'cash' | 'card', amountCents: number) => ({ id: crypto.randomUUID(), method, amountCents });
  const saved = (patch: Partial<OrderDraftInput> = {}) => {
    const order = draft(patch);
    sale.save(order);
    jobs = [];
    changed.mockReset();
    return order.id;
  };
  const collect = (id: string, patch: Partial<CollectInput> = {}) =>
    sale.collect({ id, payments: [{ ...pay('cash', 18000), receivedCents: 20000 }], paysInFull: true, markDelivered: false, printTicket: true, ...patch });
  const cancelling = (id: string, method: 'cash' | 'card' = 'cash'): CancelInput => ({
    id, reason: 'Lo pidió el cliente', refunds: service.get(id).payments.map((p) => ({ id: crypto.randomUUID(), paymentId: p.id, method })),
  });

  beforeEach(() => {
    t.db.update(operators).set({ role: 'admin' }).run();
    service = new OrderService(t.db, { current: () => toCurrentOperator(t.db.select().from(operators).get()!) }, () => Date.parse('2026-12-14T23:45:00.000Z'));
    sale = new SaleService({ orders: service, printer, session: { current: () => ({ id: 'rosa' }) }, audit: t.audit, log, onOrdersChanged: changed });
  });

  it('cobrar el saldo saca el ticket y abre el cajón, sin repetir cocina', () => {
    const id = saved({ serviceType: 'dine_in', customerName: 'Mesa 3' });
    expect(collect(id)).toEqual({ folio: 1, papers: 'queued', balanceCents: 0, changeCents: 2000, isDelivered: false });
    expect(jobs).toEqual([expect.objectContaining({ ticket: expect.any(Array), kitchen: null, drawer: true })]);
    expect(changed).toHaveBeenCalledOnce();
  });

  it('un reintento responde lo mismo, sin papel ni cajón; con tarjeta y sin ticket no sale nada', () => {
    const id = saved();
    const payments = [pay('card', 18000)];
    const first = collect(id, { payments, printTicket: false });
    expect(first).toMatchObject({ papers: 'none', changeCents: null });
    expect(collect(id, { payments, printTicket: true })).toEqual(first);
    expect(jobs).toEqual([]);
    expect(changed).toHaveBeenCalledOnce();
  });

  it('cancelar con la orden en cocina: «CANCELADO» y cajón en un trabajo. Repetirlo responde lo mismo y no saca nada', () => {
    const id = saved();
    collect(id, { payments: [pay('card', 10000)], paysInFull: false });
    jobs = [];
    printer.kitchenState.mockReturnValue('out');
    const request = cancelling(id);
    const first = sale.cancel(request);
    expect(first).toEqual({ folio: 1, papers: 'queued', refunds: [{ method: 'cash', amountCents: 10000 }], cashCents: 10000 });
    expect(jobs).toEqual([expect.objectContaining({ ticket: null, drawer: true })]);
    expect(text(jobs[0]!.kitchen)).toContain('CANCELADO');
    changed.mockReset();

    expect(sale.cancel(request)).toEqual({ ...first, papers: 'none' });
    expect(() => sale.cancel({ ...request, refunds: [{ ...request.refunds[0]!, id: crypto.randomUUID() }] })).toThrow(expect.objectContaining({ code: 'CONFLICTO' }));
    expect(jobs).toHaveLength(1);
    expect(changed).not.toHaveBeenCalled();
  });

  it('en espera o atorada, «CANCELADO» se forma detrás; si nunca salió, no hay nada que avisar', () => {
    printer.kitchenState.mockReturnValue('pending');
    const enEspera = saved();
    expect(sale.cancel(cancelling(enEspera))).toMatchObject({ papers: 'queued', cashCents: 0 });
    expect(jobs).toMatchObject([{ kitchen: expect.any(Array), drawer: false }]);
    printer.kitchenState.mockReturnValue('never');
    const nunca = saved();
    expect(sale.cancel(cancelling(nunca))).toMatchObject({ papers: 'none' });
    expect(jobs).toEqual([]);
  });

  it('uno ya entregado no se avisa a cocina, pero el cajón sí abre', () => {
    printer.kitchenState.mockReturnValue('out');
    const id = saved({ scheduledFor: ENTREGA });
    collect(id, { markDelivered: true });
    jobs = [];
    expect(sale.cancel(cancelling(id))).toMatchObject({ papers: 'queued', cashCents: 18000 });
    expect(jobs).toEqual([expect.objectContaining({ ticket: null, kitchen: null, drawer: true })]);
  });

  it('un reembolso con tarjeta no abre el cajón, y la impresora no detiene la cancelación', () => {
    const id = saved();
    collect(id, { payments: [pay('card', 18000)] });
    printer.configured = false;
    printer.kitchenState.mockReturnValue('out');
    expect(sale.cancel(cancelling(id, 'card'))).toEqual({ folio: 1, papers: 'unconfigured', refunds: [{ method: 'card', amountCents: 18000 }], cashCents: 0 });
  });

  it('sin permiso no cancela y el intento queda en la bitácora', () => {
    const id = saved();
    t.db.update(operators).set({ role: 'personal', permissions: [] }).run();
    expect(() => sale.cancel(cancelling(id))).toThrow(expect.objectContaining({ code: 'SIN_PERMISO' }));
    expect(t.audited).toEqual([expect.objectContaining({ action: 'acceso.negado', entityId: id })]);
    expect(jobs).toEqual([]);
  });

  it('la cuenta no cobra, no abre el cajón y no cuenta como ticket', () => {
    const id = saved();
    sale.printBill(id);
    expect(jobs).toEqual([expect.objectContaining({ label: 'Cuenta del pedido 1', kitchen: null, drawer: false, order: null })]);
    expect(text(jobs[0]!.ticket)).toContain('CUENTA, no es comprobante de pago');
    expect(service.get(id).payments).toEqual([]);
    printer.configured = false;
    expect(() => sale.printBill(id)).toThrow('No hay impresora elegida en esta caja.');
  });

  it('«Mandar a cocina» en un encargo a domicilio saca también el ticket «POR COBRAR»; «Reimprimir», solo cocina', () => {
    const id = saved({ scheduledFor: ENTREGA, serviceType: 'delivery', zoneId: centro });
    sale.sendKitchen(id);
    expect(jobs).toMatchObject([{ kitchen: expect.any(Array), drawer: false }]);
    expect(text(jobs[0]!.ticket)).toMatch(/POR COBRAR\s+\$220\.00/);
    printer.kitchenState.mockReturnValue('out');
    sale.reprintKitchen(id);
    expect(jobs[1]).toMatchObject({ ticket: null });
  });

  it('la lista y el detalle llevan el estado de cocina y los importes de main', () => {
    const id = saved({ serviceType: 'dine_in', customerName: 'Mesa 3' });
    printer.kitchenState.mockReturnValue('out');
    expect(sale.list()).toMatchObject([{ id, customerName: 'Mesa 3', balanceCents: 18000, kitchen: 'out' }]);
    expect(sale.detail(id)).toMatchObject({ totalCents: 18000, paidCents: 0, balanceCents: 18000, paymentStatus: 'unpaid', kitchen: 'out', operators: { [service.get(id).operatorId]: 'Rosa' } });
  });
});

describe('pedido en curso', () => {
  it('se queda en main hasta guardarlo; después queda el folio', () => {
    expect(sale.state()).toEqual({ draft: null, lastFolio: null });
    const current = draft();
    sale.keep(current);
    expect(sale.state()).toEqual({ draft: current, lastFolio: null });
    sale.save(current);
    expect(sale.state()).toEqual({ draft: null, lastFolio: 1 });
  });

  it('si no se pudo guardar, sigue', () => {
    const current = draft({ serviceType: 'dine_in' });
    sale.keep(current);
    expect(() => sale.save(current)).toThrow();
    expect(sale.state().draft).toEqual(current);
  });
});
