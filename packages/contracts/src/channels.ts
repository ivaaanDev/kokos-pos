// Lista blanca de canales. El preload solo deja pasar estos nombres.
// Este archivo no importa zod para que el preload pese poco.

export const CHANNELS = [
  'app.info',
  'setup.status',
  'setup.createBranch',
  'setup.createFirstAdmin',
  'auth.operators',
  'auth.login',
  'auth.current',
  'auth.logout',
  'auth.changePassword',
  'users.list',
  'users.create',
  'users.update',
  'users.setPassword',
  'users.setActive',
  'users.unlock',
  'catalog.get',
  'catalog.saveCategory',
  'catalog.saveProduct',
  'catalog.saveGroup',
  'catalog.saveModifier',
  'catalog.saveZone',
  'catalog.setActive',
  'orders.save',
  'orders.charge',
  'orders.list',
  'orders.get',
  'orders.collect',
  'orders.update',
  'orders.setDelivered',
  'orders.cancel',
  'orders.printBill',
  'orders.sendKitchen',
  'orders.reprintKitchen',
  'sale.get',
  'sale.keep',
  'sale.keepEdit',
  'sale.minDeposit',
  'sale.setMinDeposit',
  'cash.status',
  'cash.cut',
  'cash.open',
  'cash.moveIn',
  'cash.moveOut',
  'printer.status',
  'printer.cancelPending',
  'printer.dismissNotice',
  'printer.list',
  'printer.select',
  'backup.status',
  'backup.now',
  'backup.pickFolder',
  'backup.useDefaultFolder',
  'diag.nativeDialog',
  'diag.crashRenderer',
  'diag.printSample',
  'diag.printerFlags',
] as const;

export type Channel = (typeof CHANNELS)[number];

export const EVENTS = ['shortcut', 'session.changed', 'printer.changed', 'orders.changed', 'cash.changed', 'backup.changed'] as const;

export type EventName = (typeof EVENTS)[number];

export const isChannel = (value: unknown): value is Channel => (CHANNELS as readonly unknown[]).includes(value);
export const isEventName = (value: unknown): value is EventName => (EVENTS as readonly unknown[]).includes(value);
