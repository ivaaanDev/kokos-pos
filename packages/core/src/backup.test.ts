import { describe, expect, it } from 'vitest';
import { backupDue } from './index';

describe('backupDue', () => {
  it('sin respaldo previo toca', () => expect(backupDue(null, '2026-12-01T16:00:00Z')).toBe(true));
  it('con una fecha que no es fecha toca', () => expect(backupDue('no es fecha', '2026-12-01T16:00:00Z')).toBe(true));
  it('del mismo día de negocio no toca', () => {
    expect(backupDue('2026-12-01T16:00:00Z', '2026-12-02T05:00:00Z')).toBe(false);
  });
  it('usa el día de México, no el de UTC', () => {
    // 2026-12-02 03:00Z = 1 dic 21:00 en México; 2026-12-02 07:00Z = 2 dic 01:00 en México.
    expect(backupDue('2026-12-02T03:00:00Z', '2026-12-02T07:00:00Z')).toBe(true);
    expect(backupDue('2026-12-01T23:00:00Z', '2026-12-02T03:00:00Z')).toBe(false);
  });
});
