import { describe, expect, it } from 'vitest';
import { buildCashCut, type CashMovementView } from '@pos/core';
import { closedNotice, closedRow, collectedRows, collectedTitle, countNotice, differenceText, drawerRows, movedNotice, movementRows, openedNotice, openedText, receivablesText, signed } from './cuentas';

const HOY = '2026-12-14T23:40:00.000Z'; // lun 14 dic, 5:40 p. m. en México
const salida: CashMovementView = { id: 'b', type: 'salida', kind: 'gasto', amountCents: 35_000, reason: 'Gas', operatorName: 'Ana', createdAt: '2026-12-14T20:05:00.000Z' };
const entrada: CashMovementView = { id: 'a', type: 'entrada', kind: null, amountCents: 20_000, reason: 'Cambio', operatorName: 'Rosa', createdAt: '2026-12-14T04:30:00.000Z' };

describe('cuentas de la caja', () => {
  const cut = buildCashCut({
    openingCents: 50_000, movements: [entrada, salida],
    payments: [{ kind: 'payment', method: 'cash', amountCents: 435_000 }, { kind: 'payment', method: 'card', amountCents: 218_000 }, { kind: 'refund', method: 'card', amountCents: 2_000 }, { kind: 'refund', method: 'cash', amountCents: 10_000 }],
  });

  it('lo cobrado va por método, con todos los reembolsos juntos', () => {
    expect(collectedRows(cut).map((r) => `${r.label} ${r.amount}`)).toEqual(['Efectivo $4,350.00', 'Tarjeta $2,180.00', 'Transferencia $0.00', 'Reembolsos −$120.00']);
  });

  it('en el cajón, solo los reembolsos en efectivo', () => {
    expect(drawerRows(cut).map((r) => `${r.label} ${r.amount}`)).toEqual([
      'Fondo inicial $500.00', 'Cobrado en efectivo $4,350.00', 'Reembolsos en efectivo −$100.00', 'Entradas $200.00', 'Salidas −$350.00',
    ]);
  });

  it('sin importe no lleva signo', () => {
    expect(signed(-0)).toBe('$0.00');
  });

  it('dice desde cuándo si la caja sigue abierta de otro día', () => {
    expect(collectedTitle('2026-12-14T15:00:00.000Z', HOY)).toBe('Cobrado hoy');
    expect(collectedTitle('2026-12-14T04:00:00.000Z', HOY)).toBe('Cobrado desde el dom 13 dic'); // 10 p. m. del domingo
    expect(openedText({ openedByName: 'Ana', openedAt: '2026-12-14T15:00:00.000Z' }, HOY)).toBe('La abrió Ana a las 9:00 a. m.');
    expect(openedText({ openedByName: 'Ana', openedAt: '2026-12-13T19:05:00.000Z' }, HOY)).toBe('La abrió Ana el dom 13 dic a la 1:05 p. m.');
  });

  it('por cobrar, en singular y en plural', () => {
    expect(receivablesText(0)).toBe('No hay pedidos con saldo.');
    expect(receivablesText(1)).toBe('1 pedido con saldo. No es ingreso: pasa a la siguiente caja.');
    expect(receivablesText(6)).toBe('6 pedidos con saldo. No son ingreso: pasan a la siguiente caja.');
  });

  it('los movimientos, del más nuevo al más viejo, con su día si no es de hoy', () => {
    expect(movementRows([entrada, salida], HOY)).toEqual([
      { id: 'b', name: 'Gas', detail: 'Gasto · 2:05 p. m. · Ana', amount: '−$350.00' },
      { id: 'a', name: 'Cambio', detail: 'Entrada · dom 13 dic · 10:30 p. m. · Rosa', amount: '$200.00' },
    ]);
  });
});

describe('avisos', () => {
  it('si el cajón no se pudo abrir, lo dice y se queda', () => {
    expect(openedNotice(50_000, 'queued')).toEqual({ kind: 'success', text: 'Caja abierta con $500.00.' });
    expect(openedNotice(0, 'none')).toEqual({ kind: 'success', text: 'Caja abierta con $0.00.' });
    expect(movedNotice('salida', 35_000, 'unconfigured')).toEqual({ kind: 'warning', text: 'Salida de $350.00 registrada. No hay impresora elegida: abre el cajón con la llave.' });
  });
});

describe('cierre', () => {
  it('dice si faltan, sobran o cuadra', () => {
    expect([-2_000, 2_000, 0].map(differenceText)).toEqual(['Faltan $20.00', 'Sobran $20.00', 'Cuadra']);
  });

  it('un corte anterior se nombra por el día en que se abrió, y dice cuándo se cerró', () => {
    const corte = { id: 'x', openedAt: '2026-12-13T20:00:00.000Z', closedAt: '2026-12-14T04:30:00.000Z', closedByName: 'Ana', expectedCents: 408_000, countedCents: 406_000, differenceCents: -2_000 };
    expect(closedRow(corte)).toEqual({ name: 'dom 13 dic 2026', detail: 'Cerró Ana a las 10:30 p. m. · Contado $4,060.00', value: 'Faltan $20.00' });
    expect(closedRow({ ...corte, closedAt: '2026-12-14T07:05:00.000Z' }).detail).toBe('Cerró Ana el lun 14 dic a la 1:05 a. m. · Contado $4,060.00');
  });

  it('al cerrar, una diferencia o un papel que no salió se quedan a la vista; en corte ciego no dice si falta', () => {
    const done = { countedCents: 406_000, differenceCents: 0, papers: 'queued' as const };
    expect(closedNotice(done)).toEqual({ kind: 'success', text: 'Corte cerrado. Cuadra.' });
    expect(closedNotice({ ...done, differenceCents: -2_000 })).toEqual({ kind: 'warning', text: 'Corte cerrado. Faltan $20.00.' });
    expect(closedNotice({ ...done, differenceCents: null })).toEqual({ kind: 'success', text: 'Corte cerrado con $4,060.00 contados.' });
    expect(closedNotice({ ...done, papers: 'unconfigured' })).toMatchObject({ kind: 'warning', text: expect.stringContaining('El papel no salió') });
  });

  it('empezar a contar solo avisa si el cajón no abrió', () => {
    expect([countNotice('queued'), countNotice('none')]).toEqual([null, null]);
    expect(countNotice('unconfigured')).toEqual({ kind: 'warning', text: 'No hay impresora elegida: abre el cajón con la llave.' });
  });
});
