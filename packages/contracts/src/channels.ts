// Lista blanca de canales. El preload solo deja pasar estos nombres.
// Este archivo no importa zod para que el preload pese poco.

export const CHANNELS = [
  'app.info',
  'diag.nativeDialog',
  'diag.crashRenderer',
] as const;

export type Channel = (typeof CHANNELS)[number];

export const EVENTS = ['shortcut'] as const;

export type EventName = (typeof EVENTS)[number];

export const isChannel = (value: unknown): value is Channel => (CHANNELS as readonly unknown[]).includes(value);
export const isEventName = (value: unknown): value is EventName => (EVENTS as readonly unknown[]).includes(value);
