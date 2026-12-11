import { describe, expect, it } from 'vitest';
import { CHANNELS, EVENTS, contract, isChannel, isEventName } from './index';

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
    for (const c of CHANNELS) {
      expect(contract[c].input.safeParse(undefined).success).toBe(true);
      expect(contract[c].input.safeParse({}).success).toBe(false);
    }
  });
});
