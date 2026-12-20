import { describe, expect, it } from 'vitest';
import { buildCashCut, redactSnapshot, type CashSnapshot } from '@pos/core';
import { COLUMNS, COLUMNS_DOUBLE, layout } from '../devices/escpos';
import { buildCutReceipt } from './cut-receipt';

const photo: CashSnapshot = {
  openedAt: '2026-12-13T20:00:00.000Z', openedByName: 'Ana', closedAt: '2026-12-14T06:30:00.000Z', closedByName: 'Rosa',
  cut: buildCashCut({
    openingCents: 50_000,
    payments: [{ kind: 'payment', method: 'cash', amountCents: 435_000 }, { kind: 'payment', method: 'card', amountCents: 218_000 }, { kind: 'refund', method: 'cash', amountCents: 12_000 }],
    movements: [
      { id: 'a', type: 'entrada', kind: null, amountCents: 20_000, reason: 'Cambio', operatorName: 'Ana', createdAt: '2026-12-13T22:05:00.000Z' },
      { id: 'b', type: 'salida', kind: 'sueldo', amountCents: 85_000, reason: 'Beto', operatorName: 'Rosa', createdAt: '2026-12-14T06:10:00.000Z' },
    ],
  }),
  countedCents: 406_000, differenceCents: -2_000,
  receivables: [{ folio: 12, createdAt: '2026-12-12T21:00:00.000Z', customerName: 'Laura', balanceCents: 15_000 }, { folio: 3, createdAt: '2026-12-13T21:00:00.000Z', customerName: 'Mesa 3', balanceCents: 18_000 }],
};
const print = (snapshot: CashSnapshot, canSee = true, isReprint = false) =>
  layout(buildCutReceipt(redactSnapshot(snapshot, canSee), { isReprint })).map((row) => row.text.trim().replace(/ {2,}/g, ' … '));
const SIGNATURES = ['', '', '', '_'.repeat(32), 'Entrega', '', '', '', '_'.repeat(32), 'Recibe'];

describe('papel del corte', () => {
  it('completo, renglón por renglón', () => {
    const rule = '-'.repeat(COLUMNS);
    expect(print(photo)).toEqual([
      "KOKO'S PIZZA", 'CORTE DE CAJA', rule,
      'Abrió Ana: dom 13 dic 2026, 2:00 p. m.', 'Cerró Rosa: lun 14 dic 2026, 12:30 a. m.', rule,
      'COBRADO', 'Efectivo … $4,350.00', 'Tarjeta … $2,180.00', 'Transferencia … $0.00', 'Reembolsos en efectivo … -$120.00', 'Total … $6,410.00', rule,
      'EFECTIVO EN EL CAJÓN', 'Fondo inicial … $500.00', 'Cobrado en efectivo … $4,350.00', 'Reembolsos en efectivo … -$120.00', 'Entradas … $200.00', 'Salidas … -$850.00', 'Esperado … $4,080.00',
      'CONTADO … $4,060.00', 'FALTAN … $20.00', rule,
      'ENTRADAS Y SALIDAS', 'Entrada: Cambio … $200.00', 'dom 13 dic · 4:05 p. m. · Ana', 'Sueldo: Beto … -$850.00', 'lun 14 dic · 12:10 a. m. · Rosa', rule,
      'POR COBRAR (no es ingreso)', 'Folio 12 · sáb 12 dic · Laura … $150.00', 'Folio 3 · dom 13 dic · Mesa 3 … $180.00', '2 pedidos … $330.00',
      ...SIGNATURES,
    ]);
  });

  it('corte ciego: solo lo contado, cuántos pedidos faltan y las firmas', () => {
    expect(print(photo, false).slice(5)).toEqual([
      '-'.repeat(COLUMNS), 'CONTADO … $4,060.00', 'La diferencia la revisa quien tenga permiso.', '-'.repeat(COLUMNS), 'Por cobrar: 2 pedidos', ...SIGNATURES,
    ]);
  });

  it('dice si sobran o si cuadra, y la reimpresión lo dice', () => {
    expect(print({ ...photo, differenceCents: 500 })).toContain('SOBRAN … $5.00');
    const exact = print({ ...photo, differenceCents: 0, receivables: [], cut: buildCashCut({ openingCents: 0, movements: [], payments: [] }) }, true, true);
    expect(exact).toEqual(expect.arrayContaining(['REIMPRESIÓN', 'CUADRA', 'Por cobrar: nada', 'Salidas … $0.00']));
    expect(exact).not.toContain('ENTRADAS Y SALIDAS');
  });

  it('cabe en el papel con importes grandes y nombres largos', () => {
    const big = { ...photo, countedCents: 999_999_999, differenceCents: -999_999_999, receivables: [{ ...photo.receivables[0]!, customerName: 'x'.repeat(80), balanceCents: 999_999_999 }] };
    for (const row of layout(buildCutReceipt(redactSnapshot(big, true), { isReprint: true }))) expect(row.text.length, row.text).toBeLessThanOrEqual(row.double ? COLUMNS_DOUBLE : COLUMNS);
  });
});
