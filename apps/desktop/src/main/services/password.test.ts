import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from './password';

describe('contraseñas', () => {
  it('acierta con la correcta y falla con otra', async () => {
    const hash = await hashPassword('Pizzeria 2026');
    expect(await verifyPassword('Pizzeria 2026', hash)).toBe(true);
    expect(await verifyPassword('pizzeria 2026', hash)).toBe(false);
    expect(await verifyPassword('', hash)).toBe(false);
  });

  it('cada hash lleva su propia sal y el formato es scrypt$N$r$p$sal$hash', async () => {
    const a = await hashPassword('misma-clave');
    const b = await hashPassword('misma-clave');
    expect(a).not.toBe(b);
    expect(a.split('$')).toHaveLength(6);
    expect(a.startsWith('scrypt$16384$8$1$')).toBe(true);
    expect(a).not.toContain('misma-clave');
  });

  it('un hash dañado o con parámetros absurdos da false, sin lanzar ni agotar la memoria', async () => {
    expect(await verifyPassword('x', '')).toBe(false);
    expect(await verifyPassword('x', 'bcrypt$1$2$3$4$5')).toBe(false);
    expect(await verifyPassword('x', 'scrypt$16384$8$1$AAAA')).toBe(false);
    expect(await verifyPassword('x', 'scrypt$1073741824$8$1$AAAA$AAAA')).toBe(false);
    expect(await verifyPassword('x', 'scrypt$abc$8$1$AAAA$AAAA')).toBe(false);
    expect(await verifyPassword('x', 'scrypt$16384$8$1$AAAA$')).toBe(false);
  });

  it('la misma contraseña con acento escrita de dos formas (é suelta o e + acento) entra igual', async () => {
    const composed = 'jalape\u00f1o-caf\u00e9';
    const decomposed = 'jalapen\u0303o-cafe\u0301';
    expect(composed).not.toBe(decomposed);
    const hash = await hashPassword(composed);
    expect(await verifyPassword(decomposed, hash)).toBe(true);
  });
});
