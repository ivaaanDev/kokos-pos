import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrderDraftInput } from '@pos/contracts';
import { orders } from '../db/schema';
import { layout } from '../devices/escpos';
import type { PrintJob } from '../devices/printer';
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
const printer = { configured: true, print: vi.fn() };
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
  printer.print.mockReset().mockImplementation((job: PrintJob) => { jobs.push(job); return Promise.resolve({ result: 'printed', message: '' }); });
  sale = new SaleService({ orders: service, printer, log });
});
afterEach(() => t.cleanup());

describe('qué sale al guardar sin cobrar', () => {
  it.each<[string, Partial<OrderDraftInput>]>([['una mesa', { serviceType: 'dine_in', customerName: 'Mesa 3' }], ['uno que pasa a recoger', {}]])('%s: solo cocina', (_name, patch) => {
    expect(sale.save(draft(patch))).toEqual({ folio: 1, papers: 'queued', missingDepositCents: null });
    expect(jobs).toEqual([{ label: 'Pedido 1', ticket: null, kitchen: expect.any(Array), drawer: false }]);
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
