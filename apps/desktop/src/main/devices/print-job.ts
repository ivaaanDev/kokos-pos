// Un `PrintJob` convertido en los bytes de un solo envío (ADR-014): ticket, cajón, corte, cocina y corte.

import { CUT, INIT, OPEN_DRAWER, PAGE_CP850, codePage, encodeRows, layout, type TicketLine } from './escpos';
import type { PrintJob } from './printer';

const paper = (lines: readonly TicketLine[]): Buffer => encodeRows(layout(lines));

/**
 * El cajón va después del ticket y antes de su corte. Sin ticket va primero, para no esperar a que salga la cocina.
 * Sin papeles no se corta: solo el pulso.
 */
export function jobBytes({ ticket, kitchen, drawer }: PrintJob): Buffer {
  const pulse = drawer ? [OPEN_DRAWER] : [];
  return Buffer.concat([
    INIT,
    codePage(PAGE_CP850),
    ...(ticket ? [paper(ticket), ...pulse, CUT] : pulse),
    ...(kitchen ? [paper(kitchen), CUT] : []),
  ]);
}

/** «Pedido 27 (ticket y cocina)», para los avisos y el log. */
export const describeJob = ({ label, ticket, kitchen, drawer }: PrintJob): string =>
  describePapers(label, { ticket: ticket !== null, kitchen: kitchen !== null, drawer });

export function describePapers(label: string, { ticket, kitchen, drawer }: { readonly ticket: boolean; readonly kitchen: boolean; readonly drawer: boolean }): string {
  const papers = [...(ticket ? ['ticket'] : []), ...(kitchen ? ['cocina'] : [])];
  if (papers.length === 0 && drawer) papers.push('cajón');
  return `${label} (${papers.join(' y ')})`;
}
