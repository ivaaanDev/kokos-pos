import { describe, expect, it } from 'vitest';
import { CUT, INIT, OPEN_DRAWER, codePage, encodeRows, layout, type TicketLine } from './escpos';
import { describeJob, jobBytes } from './print-job';
import type { PrintJob } from './printer';

const TICKET: TicketLine[] = [{ text: 'TICKET' }];
const KITCHEN: TicketLine[] = [{ text: 'COCINA' }];
const job = (patch: Partial<PrintJob> = {}): PrintJob => ({ label: 'Pedido 27', ticket: TICKET, kitchen: KITCHEN, drawer: true, order: null, ...patch });

const head = Buffer.concat([INIT, codePage(2)]);
const ticket = encodeRows(layout(TICKET));
const kitchen = encodeRows(layout(KITCHEN));

describe('los bytes de un solo envío', () => {
  it.each<[string, Partial<PrintJob>, Buffer[]]>([
    ['ticket, cajón, corte, cocina y corte', {}, [ticket, OPEN_DRAWER, CUT, kitchen, CUT]],
    ['sin efectivo no abre el cajón', { drawer: false }, [ticket, CUT, kitchen, CUT]],
    ['sin ticket: el cajón va primero y hay un solo corte', { ticket: null }, [OPEN_DRAWER, kitchen, CUT]],
    ['encargo con ticket: sin cocina', { kitchen: null }, [ticket, OPEN_DRAWER, CUT]],
    ['solo el cajón: ni papel ni corte', { ticket: null, kitchen: null }, [OPEN_DRAWER]],
  ])('%s', (_name, patch, parts) => {
    expect(jobBytes(job(patch))).toEqual(Buffer.concat([head, ...parts]));
  });
});

it('se describe por sus papeles', () => {
  expect(describeJob(job())).toBe('Pedido 27 (ticket y cocina)');
  expect(describeJob(job({ ticket: null }))).toBe('Pedido 27 (cocina)');
  expect(describeJob(job({ ticket: null, kitchen: null }))).toBe('Pedido 27 (cajón)');
});
