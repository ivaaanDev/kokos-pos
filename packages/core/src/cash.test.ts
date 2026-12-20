import { describe, expect, it } from 'vitest';
import { buildCashCut, redactCashCut, withdrawalCheck, type CashCutView, type CashMovementView } from './cash';

const move = (type: 'entrada' | 'salida', amountCents: number): CashMovementView => ({
  id: `${type}-${amountCents}`, type, kind: type === 'salida' ? 'gasto' : null, amountCents, reason: 'prueba', operatorName: 'Rosa', createdAt: '2026-12-14T18:00:00.000Z',
});
const pay = (method: 'cash' | 'card' | 'transfer', amountCents: number) => ({ kind: 'payment' as const, method, amountCents });
const refund = (method: 'cash' | 'card' | 'transfer', amountCents: number) => ({ kind: 'refund' as const, method, amountCents });

describe('buildCashCut', () => {
  it('el ejemplo de DISENO: cobrado por método y efectivo esperado', () => {
    const movements = [move('entrada', 20_000), move('salida', 35_000), move('salida', 50_000)];
    expect(buildCashCut({
      openingCents: 50_000, movements, payments: [pay('cash', 400_000), pay('cash', 35_000), pay('card', 218_000), pay('transfer', 96_000), refund('cash', 12_000)],
    })).toEqual({
      openingCents: 50_000,
      collected: { cash: 435_000, card: 218_000, transfer: 96_000 },
      refunded: { cash: 12_000, card: 0, transfer: 0 },
      netCents: 737_000,
      inflowsCents: 20_000,
      outflowsCents: 85_000,
      expectedCents: 408_000,
      movements,
    });
  });

  it('tarjeta y transferencia no mueven el cajón, ni al cobrar ni al devolver', () => {
    const cut = buildCashCut({ openingCents: 10_000, movements: [], payments: [pay('card', 5_000), pay('transfer', 3_000), refund('card', 2_000), refund('transfer', 1_000)] });
    expect(cut.expectedCents).toBe(10_000);
    expect(cut.netCents).toBe(5_000);
  });

  it('el reembolso de un pago de otra caja resta aquí: lo cobrado puede quedar en negativo', () => {
    const cut = buildCashCut({ openingCents: 10_000, movements: [], payments: [refund('cash', 1_500)] });
    expect(cut).toMatchObject({ netCents: -1_500, expectedCents: 8_500 });
  });

  it('sin nada, lo esperado es el fondo inicial, que puede ser $0.00', () => {
    expect(buildCashCut({ openingCents: 50_000, movements: [], payments: [] }).expectedCents).toBe(50_000);
    expect(buildCashCut({ openingCents: 0, movements: [], payments: [] }).expectedCents).toBe(0);
  });
});

describe('redactCashCut', () => {
  const full: CashCutView = { cut: buildCashCut({ openingCents: 100, movements: [move('salida', 50)], payments: [pay('cash', 1_000)] }), receivables: { count: 6, amountCents: 182_500 } };

  it('sin permiso no queda ningún importe, solo cuántos pedidos faltan por cobrar', () => {
    expect(redactCashCut(full, false)).toEqual({ cut: null, receivables: { count: 6, amountCents: null } });
  });

  it('con permiso queda completo', () => {
    expect(redactCashCut(full, true)).toBe(full);
  });
});

describe('withdrawalCheck', () => {
  it('se puede sacar hasta lo esperado, ni un centavo más', () => {
    expect(withdrawalCheck(10_000, 10_000, true)).toBeNull();
    expect(withdrawalCheck(10_000, 10_001, true)).toBe('No hay tanto efectivo registrado en la caja: debe haber $100.00. Si alguien puso dinero, registra primero una entrada.');
  });

  it('sin permiso no dice cuánto hay', () => {
    expect(withdrawalCheck(10_000, 10_001, false)).not.toMatch(/\d/);
  });
});
