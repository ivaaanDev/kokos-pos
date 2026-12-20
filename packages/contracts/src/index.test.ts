import { describe, expect, it } from 'vitest';
import { BranchName, CHANNELS, CatalogName, Cents, Emoji, EVENTS, LoginPassword, Password, PermissionList, UserName, contract, isChannel, isEventName } from './index';

describe('contrato IPC', () => {
  it('la lista blanca del preload tiene exactamente los canales del contrato', () => {
    expect([...CHANNELS].sort()).toEqual(Object.keys(contract).sort());
  });

  it('isChannel solo acepta canales del contrato', () => {
    for (const c of CHANNELS) expect(isChannel(c)).toBe(true);
    for (const c of ['fs.readFile', '', 'APP.INFO', null, undefined, 42]) expect(isChannel(c)).toBe(false);
  });

  it('isEventName solo acepta eventos declarados', () => {
    for (const e of EVENTS) expect(isEventName(e)).toBe(true);
    for (const e of ['app.info', 'reload', null]) expect(isEventName(e)).toBe(false);
  });

  it('los canales sin entrada rechazan cualquier dato', () => {
    const empty = CHANNELS.filter((c) => contract[c].input.safeParse(undefined).success);
    // Si un canal nuevo no recibe entrada, debe aparecer aquí: así ninguno queda fuera de la prueba sin querer.
    expect(empty.sort()).toEqual([
      'app.info', 'auth.current', 'auth.logout', 'auth.operators', 'backup.now', 'backup.pickFolder', 'backup.status', 'backup.useDefaultFolder', 'cash.cut', 'cash.history', 'cash.status', 'catalog.get', 'diag.crashRenderer', 'diag.nativeDialog', 'diag.printSample', 'diag.printerFlags',
      'orders.list', 'printer.cancelPending', 'printer.dismissNotice', 'printer.list', 'printer.status', 'sale.get', 'sale.minDeposit', 'setup.status', 'users.list',
    ]);
    for (const c of empty) {
      expect(contract[c].input.safeParse({}).success, c).toBe(false);
      expect(contract[c].input.safeParse('x').success, c).toBe(false);
    }
  });

  it('los canales con entrada piden sus campos', () => {
    const withInput = CHANNELS.filter((c) => !contract[c].input.safeParse(undefined).success);
    expect(withInput.length).toBeGreaterThan(0);
    for (const c of withInput) expect(contract[c].input.safeParse({}).success, c).toBe(false);
  });
});

describe('caja', () => {
  const id = '11111111-1111-4111-8111-111111111111';

  it('el fondo puede ser $0.00; una entrada o salida, no', () => {
    const open = contract['cash.open'].input;
    expect(open.safeParse({ id, openingCents: 0 }).success).toBe(true);
    for (const openingCents of [-1, 10.5, 10_000_000]) expect(open.safeParse({ id, openingCents }).success, String(openingCents)).toBe(false);
    for (const amountCents of [0, -1, 10.5, 10_000_000]) {
      expect(contract['cash.moveIn'].input.safeParse({ id, amountCents, reason: 'Cambio' }).success, String(amountCents)).toBe(false);
    }
  });

  it('el motivo es obligatorio y la salida dice su tipo', () => {
    const out = contract['cash.moveOut'].input;
    const base = { id, amountCents: 35_000, kind: 'gasto', reason: 'Gas' };
    expect(out.safeParse(base).success).toBe(true);
    for (const bad of [{ reason: '  ' }, { reason: 'x'.repeat(121) }, { kind: 'otro' }, { kind: undefined }]) expect(out.safeParse({ ...base, ...bad }).success, JSON.stringify(bad)).toBe(false);
    expect(contract['cash.moveIn'].input.safeParse(base).success, 'una entrada no lleva tipo').toBe(false);
  });

  it('al cerrar viaja solo lo contado, que puede ser $0.00; lo esperado nunca', () => {
    const close = contract['cash.close'].input;
    expect(close.safeParse({ id, countedCents: 0 }).success).toBe(true);
    for (const bad of [{ countedCents: -1 }, { countedCents: 10.5 }, { countedCents: undefined }, { expectedCents: 100 }]) {
      expect(close.safeParse({ id, countedCents: 100, ...bad }).success, JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('impresora', () => {
  it('se elige por su nombre, que no puede ir vacío', () => {
    const { input } = contract['printer.select'];
    expect(input.safeParse({ printer: 'POS80' }).success).toBe(true);
    expect(input.safeParse({ printer: '' }).success).toBe(false);
    expect(input.safeParse({ printer: 'x'.repeat(261) }).success).toBe(false);
  });
});

describe('esquemas de usuarios', () => {
  const message = (result: { success: boolean; error?: { issues: Array<{ message: string }> } }) => result.error?.issues[0]?.message;

  it('contraseña nueva: de 8 a 64 caracteres y no solo espacios', () => {
    expect(message(Password.safeParse('1234567'))).toBe('Mínimo 8 caracteres.');
    expect(Password.safeParse('12345678').success).toBe(true);
    expect(Password.safeParse('a'.repeat(64)).success).toBe(true);
    expect(message(Password.safeParse('a'.repeat(65)))).toBe('Máximo 64 caracteres.');
    expect(message(Password.safeParse('         '))).toBe('La contraseña no puede ser solo espacios.');
    expect(Password.parse('  con espacios  ')).toBe('  con espacios  '); // no se recorta
  });

  it('para entrar basta con no estar vacía', () => {
    expect(message(LoginPassword.safeParse(''))).toBe('Escribe tu contraseña.');
    expect(LoginPassword.safeParse('x').success).toBe(true);
  });

  it('el nombre se recorta y va de 2 a 40 letras', () => {
    expect(UserName.parse('  Ana  ')).toBe('Ana');
    expect(UserName.safeParse(' A ').success).toBe(false);
    expect(UserName.safeParse('a'.repeat(41)).success).toBe(false);
  });

  it('el nombre de la sucursal se recorta y va de 2 a 40 caracteres', () => {
    expect(BranchName.parse('  Centro  ')).toBe('Centro');
    expect(BranchName.safeParse('a'.repeat(40)).success).toBe(true);
    for (const bad of ['', ' A ', 'a'.repeat(41)]) {
      expect(message(BranchName.safeParse(bad))).toBe('El nombre de la sucursal es de 2 a 40 caracteres.');
    }
  });

  it('la lista de permisos tiene tope', () => {
    expect(PermissionList.safeParse(['venta.cobrar']).success).toBe(true);
    expect(PermissionList.safeParse(Array.from({ length: 65 }, () => 'x')).success).toBe(false);
    expect(PermissionList.safeParse(['x'.repeat(65)]).success).toBe(false);
  });

  it('el rol solo es admin o personal', () => {
    const create = contract['users.create'].input;
    const base = { name: 'Ana', password: '12345678' };
    expect(create.safeParse({ ...base, role: 'personal' }).success).toBe(true);
    expect(create.safeParse({ ...base, role: 'admin' }).success).toBe(true);
    expect(create.safeParse({ ...base, role: 'cajero' }).success).toBe(false);
  });
});

describe('catálogo', () => {
  it('Cents solo acepta centavos enteros de 0 a $99,999.99', () => {
    for (const ok of [0, 1, 2550, 9_999_999]) expect(Cents.safeParse(ok).success, String(ok)).toBe(true);
    for (const bad of [-1, 12.5, 10_000_000, Number.NaN, '100', null]) expect(Cents.safeParse(bad).success, String(bad)).toBe(false);
  });

  it('Emoji solo acepta los de la lista', () => {
    expect(Emoji.safeParse('🍕').success).toBe(true);
    for (const bad of ['🚗', '🍕🍕', 'pizza', '']) expect(Emoji.safeParse(bad).success, bad).toBe(false);
  });

  it('CatalogName recorta y pide de 2 a 60', () => {
    expect(CatalogName.parse('  Pizzas ')).toBe('Pizzas');
    expect(CatalogName.safeParse(' P ').success).toBe(false);
    expect(CatalogName.safeParse('x'.repeat(61)).success).toBe(false);
  });

  it('setActive solo acepta las cinco entidades', () => {
    const { input } = contract['catalog.setActive'];
    const id = '6f9619ff-8b86-4d01-b42d-00cf4fc964ff';
    for (const entity of ['category', 'product', 'group', 'modifier', 'zone']) expect(input.safeParse({ entity, id, active: false }).success).toBe(true);
    expect(input.safeParse({ entity: 'operators', id, active: false }).success).toBe(false);
  });
});

describe('pedido', () => {
  const id = '6f9619ff-8b86-4d01-b42d-00cf4fc964ff';
  const item = { productId: id, quantity: 1, modifierIds: [] as string[] };
  const order = { id, serviceType: 'pickup' as const, items: [item] };
  const save = (patch: Record<string, unknown>) => contract['orders.save'].input.safeParse({ ...order, ...patch });

  it('guarda con al menos un renglón; el pedido en curso puede ir vacío', () => {
    expect(save({}).success).toBe(true);
    expect(save({ items: [] }).error?.issues[0]?.message).toBe('El pedido está vacío.');
    expect(contract['sale.keep'].input.safeParse({ ...order, items: [] }).success).toBe(true);
  });

  it.each([
    ['cantidad 0', { items: [{ ...item, quantity: 0 }] }, { items: [{ ...item, quantity: 1 }] }],
    ['cantidad 100', { items: [{ ...item, quantity: 100 }] }, { items: [{ ...item, quantity: 99 }] }],
    ['media pizza', { items: [{ ...item, quantity: 1.5 }] }, { items: [{ ...item, quantity: 2 }] }],
    ['61 renglones', { items: Array.from({ length: 61 }, () => item) }, { items: Array.from({ length: 60 }, () => item) }],
    ['31 opciones', { items: [{ ...item, modifierIds: Array.from({ length: 31 }, () => id) }] }, { items: [{ ...item, modifierIds: Array.from({ length: 30 }, () => id) }] }],
    ['nota de cocina', { items: [{ ...item, note: 'x'.repeat(121) }] }, { items: [{ ...item, note: 'x'.repeat(120) }] }],
    ['nombre', { customerName: 'x'.repeat(61) }, { customerName: 'x'.repeat(60) }],
    ['dirección', { deliveryAddress: 'x'.repeat(201) }, { deliveryAddress: 'x'.repeat(200) }],
    ['nota', { note: 'x'.repeat(201) }, { note: 'x'.repeat(200) }],
    ['fecha', { scheduledFor: '2026-12-19 14:30' }, { scheduledFor: '2026-12-19T20:30:00.000Z' }],
    ['entrega', { serviceType: 'drone' }, { serviceType: 'delivery' }],
  ])('tiene tope: %s', (_name, bad, ok) => {
    expect(save(bad).success).toBe(false);
    expect(save(ok).success).toBe(true);
  });

  it('no acepta importes ni ningún otro campo de más', () => {
    for (const extra of [{ totalCents: 100 }, { payments: [] }, { items: [{ ...item, unitPriceCents: 1 }] }]) expect(save(extra).success).toBe(false);
  });
});

describe('cobro', () => {
  const id = '6f9619ff-8b86-4d01-b42d-00cf4fc964ff';
  const order = { id, serviceType: 'pickup', items: [{ productId: id, quantity: 1, modifierIds: [] }] };
  const payment = { id, method: 'cash', amountCents: 41000, receivedCents: 50000 };
  const request = { order, payments: [payment], paysInFull: true, printTicket: true };
  const charge = (patch: Record<string, unknown> = {}) => contract['orders.charge'].input.safeParse({ ...request, ...patch });

  it('lleva lo que capturó el cajero, y nada que calcule main', () => {
    expect(charge().success).toBe(true);
    for (const extra of [{ totalCents: 1 }, { changeCents: 1 }, { payments: [{ ...payment, changeCents: 9000 }] }, { order: { ...order, totalCents: 1 } }]) {
      expect(charge(extra).success, JSON.stringify(extra)).toBe(false);
    }
  });

  it.each([
    ['sin pagos', { payments: [] }],
    ['11 pagos', { payments: Array.from({ length: 11 }, () => payment) }],
    ['pago de $0.00', { payments: [{ ...payment, amountCents: 0 }] }],
    ['medio centavo', { payments: [{ ...payment, amountCents: 1.5 }] }],
    ['más del tope', { payments: [{ ...payment, receivedCents: 100_000_000 }] }],
    ['otro método', { payments: [{ ...payment, method: 'vales' }] }],
    ['sin decir si es completo', { paysInFull: undefined }],
    ['pedido vacío', { order: { ...order, items: [] } }],
  ])('rechaza %s', (_name, bad) => {
    expect(charge(bad).success).toBe(false);
  });

  it('acepta 10 pagos', () => {
    expect(charge({ payments: Array.from({ length: 10 }, () => payment) }).success).toBe(true);
  });
});

describe('un pedido guardado', () => {
  const id = '6f9619ff-8b86-4d01-b42d-00cf4fc964ff';
  const collect = { id, payments: [{ id, method: 'card', amountCents: 100 }], paysInFull: true, markDelivered: false, printTicket: true };
  const cancel = { id, reason: 'Lo pidió el cliente', refunds: [{ id, paymentId: id, method: 'cash' }] };
  const accepts = (channel: 'orders.collect' | 'orders.cancel' | 'orders.update' | 'sale.keepEdit', input: unknown) => contract[channel].input.safeParse(input).success;

  it('cobrar y cancelar no llevan ningún importe que calcule main', () => {
    expect(accepts('orders.collect', collect)).toBe(true);
    expect(accepts('orders.cancel', cancel)).toBe(true);
    expect(accepts('orders.cancel', { ...cancel, refunds: [] })).toBe(true); // sin pagos que devolver
    expect(accepts('orders.collect', { ...collect, balanceCents: 1 })).toBe(false);
    expect(accepts('orders.cancel', { ...cancel, refunds: [{ ...cancel.refunds[0], amountCents: 1 }] })).toBe(false);
  });

  it('editarlo lleva la versión y el id de cada renglón, nunca un importe; a medias puede estar vacío, al guardar no', () => {
    const edited = { id, serviceType: 'pickup', items: [{ id, productId: id, quantity: 1, modifierIds: [] }] };
    const update = { version: 'v1', order: edited, payment: null, refund: null };
    const { id: _id, ...payment } = collect;
    const { id: _other, ...refund } = cancel;
    expect(accepts('orders.update', update)).toBe(true);
    expect(accepts('orders.update', { ...update, payment })).toBe(true);
    expect(accepts('orders.update', { ...update, refund })).toBe(true);
    for (const bad of [
      { version: undefined }, { payment: undefined }, { order: { ...edited, items: [] } }, { order: { ...edited, totalCents: 1 } },
      { order: { ...edited, items: [{ ...edited.items[0], id: undefined }] } }, { order: { ...edited, items: [{ ...edited.items[0], unitPriceCents: 1 }] } },
      { refund: { ...refund, reason: ' ' } }, { refund: { ...refund, cents: 1 } },
    ]) expect(accepts('orders.update', { ...update, ...bad }), JSON.stringify(bad)).toBe(false);
    expect(accepts('sale.keepEdit', { version: 'v1', order: { ...edited, items: [] } })).toBe(true);
    expect(accepts('sale.keepEdit', null)).toBe(true);
    expect(accepts('sale.keepEdit', { version: 'v1', order: { ...edited, items: [{ ...edited.items[0], priceCents: 1 }] } })).toBe(false);
  });

  it('rechaza lo incompleto', () => {
    for (const bad of [{ payments: [] }, { paysInFull: undefined }, { markDelivered: undefined }]) expect(accepts('orders.collect', { ...collect, ...bad })).toBe(false);
    for (const bad of [{ reason: '' }, { reason: 'x'.repeat(121) }, { refunds: [{ ...cancel.refunds[0], id: 'x' }] }, { refunds: undefined }]) expect(accepts('orders.cancel', { ...cancel, ...bad })).toBe(false);
  });
});
