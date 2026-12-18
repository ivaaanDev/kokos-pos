// De Mostrador (services/catalog.test.ts): nombres repetidos, renombrar, padre desactivado, precio negativo, padre que no
// existe, desactivar sin borrar, alta fallida sin rastro y la migración sobre una base anterior. Lo demás es de Koko's.

import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { normalizeText, WARN_ZERO_PRICE } from '@pos/core';
import { openDatabase } from '../db';
import { auditLog, branches, categories, deliveryZones, modifierGroups, modifiers, products } from '../db/schema';
import { toCurrentOperator } from './auth';
import { CatalogService, type ProductInput } from './catalog';
import {
  MIGRATIONS, migrationsUpTo, openTestDb, removeDir, seedBranch, seedCategory, seedGroup, seedModifier, seedOperator, seedProduct, type TestDb,
} from './test-db';
import type { Station } from './station';

let t: TestDb;
let catalog: CatalogService;
let station: Station;
let adminId: string;
let clock: number;
let pizzas: string;

const product = (patch: Partial<ProductInput> = {}): ProductInput => ({
  categoryId: pizzas,
  name: 'Pizza grande',
  priceCents: 18000,
  chargesDelivery: false,
  freeSpecialties: 3,
  extraSpecialtyPriceCents: 3000,
  ...patch,
});

const audits = () => t.db.select().from(auditLog).all().filter((a) => a.action !== 'sucursal.creada');
const lastAudit = () => audits().at(-1)!;

beforeEach(async () => {
  t = openTestDb();
  station = seedBranch(t.db);
  const admin = await seedOperator(t.db, { role: 'admin' });
  adminId = admin.id;
  clock = Date.parse('2026-12-17T18:00:00.000Z');
  catalog = new CatalogService(t.db, { current: () => toCurrentOperator(admin) }, () => clock);
  pizzas = catalog.saveCategory({ name: 'Pizzas', emoji: '🍕' }).id;
});
afterEach(() => t.cleanup());

describe('nombres', () => {
  it('no repite nombres sin importar acentos ni mayúsculas', () => {
    expect(() => catalog.saveCategory({ name: 'PIZZAS', emoji: '🍕' })).toThrow(/Ya existe una categoría «Pizzas»/);
    expect(() => catalog.saveCategory({ name: '  pízzas ', emoji: '🍕' })).toThrow(/Ya existe/);
    expect(catalog.saveCategory({ name: 'Refrescos', emoji: '🥤' })).toMatchObject({ name: 'Refrescos', emoji: '🥤', active: true });
  });

  it('cada cosa en su alcance: el mismo nombre se repite en otra categoría, otro grupo u otra sucursal', () => {
    const alitas = catalog.saveCategory({ name: 'Alitas', emoji: '🍗' }).id;
    catalog.saveProduct(product({ name: 'Orden chica' }));
    expect(() => catalog.saveProduct(product({ name: 'ORDEN CHICA' }))).toThrow('Ya existe un producto «Orden chica» en «Pizzas».');
    expect(catalog.saveProduct(product({ categoryId: alitas, name: 'Orden chica' })).product.categoryId).toBe(alitas);

    catalog.saveGroup({ categoryId: pizzas, name: 'Extras', isSpecialty: false });
    expect(() => catalog.saveGroup({ categoryId: pizzas, name: 'extras', isSpecialty: false })).toThrow(/Ya existe un grupo «Extras» en «Pizzas»/);
    const extrasAlitas = catalog.saveGroup({ categoryId: alitas, name: 'Extras', isSpecialty: false });
    expect(extrasAlitas.categoryId).toBe(alitas);

    const salsas = catalog.saveGroup({ categoryId: alitas, name: 'Salsas', isSpecialty: false });
    catalog.saveModifier({ groupId: salsas.id, name: 'Búfalo', priceCents: 0 });
    expect(() => catalog.saveModifier({ groupId: salsas.id, name: 'bufalo', priceCents: 0 })).toThrow(/Ya existe un extra «Búfalo» en «Salsas»/);
    expect(catalog.saveModifier({ groupId: extrasAlitas.id, name: 'Búfalo', priceCents: 1000 }).groupId).toBe(extrasAlitas.id);

    catalog.saveZone({ name: 'Centro', costCents: 3000, chargeMode: 'per_trip' });
    expect(() => catalog.saveZone({ name: 'CENTRO', costCents: 3000, chargeMode: 'per_trip' })).toThrow(/Ya existe una zona «Centro»/);
    // Otra sucursal puede tener su «Centro».
    const otra = crypto.randomUUID();
    t.db.insert(branches).values({ id: otra, name: 'Norte', nameKey: 'norte', createdAt: 'x', updatedAt: 'x' }).run();
    expect(() => t.db.insert(deliveryZones).values({
      id: crypto.randomUUID(), branchId: otra, name: 'Centro', nameKey: 'centro', costCents: 0, chargeMode: 'per_trip', createdAt: 'x', updatedAt: 'x',
    }).run()).not.toThrow();
  });

  it('el nombre repetido de algo desactivado dice que lo actives', () => {
    const papas = catalog.saveCategory({ name: 'Papas', emoji: '🍟' });
    catalog.setActive('category', papas.id, false);
    expect(() => catalog.saveCategory({ name: 'papas', emoji: '🍟' }))
      .toThrow('Ya existe una categoría «Papas», desactivada. Actívala desde «Ver desactivados».');
    const p = catalog.saveProduct(product()).product;
    catalog.setActive('product', p.id, false);
    expect(() => catalog.saveProduct(product())).toThrow(/desactivado\. Actívalo desde «Ver desactivados»/);
  });

  it('renombrar a un nombre ajeno falla; a uno propio con otras mayúsculas, no', () => {
    const refrescos = catalog.saveCategory({ name: 'Refrescos', emoji: '🥤' });
    expect(() => catalog.saveCategory({ id: refrescos.id, name: 'pizzas', emoji: '🥤' })).toThrow(/Ya existe/);
    expect(catalog.saveCategory({ id: refrescos.id, name: 'REFRESCOS', emoji: '🥤' }).name).toBe('REFRESCOS');
    const row = t.db.select().from(categories).where(eq(categories.id, refrescos.id)).get()!;
    expect(row.nameKey).toBe(normalizeText('REFRESCOS'));
  });

  it('el índice único es la red de seguridad, también con desactivados', () => {
    seedCategory(t.db, { name: 'Postres', active: false });
    expect(() => seedCategory(t.db, { name: 'Postres' })).toThrow(/UNIQUE/);
  });
});

describe('padre desactivado y padre que no existe', () => {
  it('una categoría desactivada no acepta productos ni grupos nuevos, pero los que ya tiene se conservan y se editan', () => {
    const { product: p } = catalog.saveProduct(product());
    catalog.setActive('category', pizzas, false);
    expect(() => catalog.saveProduct(product({ name: 'Otra' }))).toThrow('La categoría «Pizzas» está desactivada.');
    expect(() => catalog.saveGroup({ categoryId: pizzas, name: 'Extras', isSpecialty: false })).toThrow(/desactivada/);
    expect(catalog.saveProduct(product({ id: p.id, name: 'Pizza familiar' })).product).toMatchObject({ categoryId: pizzas, name: 'Pizza familiar' });
  });

  it('un producto no se mueve a una categoría desactivada; a una activa, sí', () => {
    const { product: p } = catalog.saveProduct(product());
    const postres = catalog.saveCategory({ name: 'Postres', emoji: '🍰' }).id;
    const bebidas = catalog.saveCategory({ name: 'Bebidas', emoji: '🥤' }).id;
    catalog.setActive('category', postres, false);
    expect(() => catalog.saveProduct(product({ id: p.id, categoryId: postres }))).toThrow(/«Postres» está desactivada/);
    expect(catalog.saveProduct(product({ id: p.id, categoryId: bebidas })).product.categoryId).toBe(bebidas);
  });

  it('un grupo desactivado no acepta opciones nuevas; las que tiene se conservan', () => {
    const extras = catalog.saveGroup({ categoryId: pizzas, name: 'Extras', isSpecialty: false });
    const queso = catalog.saveModifier({ groupId: extras.id, name: 'Queso extra', priceCents: 2500 });
    catalog.setActive('group', extras.id, false);
    expect(() => catalog.saveModifier({ groupId: extras.id, name: 'Orilla', priceCents: 3000 })).toThrow('El grupo «Extras» está desactivado.');
    expect(catalog.saveModifier({ id: queso.id, groupId: extras.id, name: 'Queso extra', priceCents: 2800 }).priceCents).toBe(2800);
  });

  it('reactivar pide primero la categoría o el grupo activo', () => {
    const { product: p } = catalog.saveProduct(product());
    const extras = catalog.saveGroup({ categoryId: pizzas, name: 'Extras', isSpecialty: false });
    const queso = catalog.saveModifier({ groupId: extras.id, name: 'Queso extra', priceCents: 2500 });
    catalog.setActive('product', p.id, false);
    catalog.setActive('modifier', queso.id, false);
    catalog.setActive('group', extras.id, false);
    catalog.setActive('category', pizzas, false);

    expect(() => catalog.setActive('product', p.id, true)).toThrow('Activa primero la categoría «Pizzas».');
    expect(() => catalog.setActive('group', extras.id, true)).toThrow('Activa primero la categoría «Pizzas».');
    expect(() => catalog.setActive('modifier', queso.id, true)).toThrow('Activa primero el grupo «Extras».');

    catalog.setActive('category', pizzas, true);
    catalog.setActive('product', p.id, true);
    catalog.setActive('group', extras.id, true);
    catalog.setActive('modifier', queso.id, true);
    expect(catalog.get().modifiers.find((m) => m.id === queso.id)?.active).toBe(true);
  });

  it('una categoría o un grupo que no existe falla', () => {
    expect(() => catalog.saveProduct(product({ categoryId: crypto.randomUUID() }))).toThrow('Esa categoría no existe.');
    expect(() => catalog.saveGroup({ categoryId: crypto.randomUUID(), name: 'Extras', isSpecialty: false })).toThrow(/no existe/);
    expect(() => catalog.saveModifier({ groupId: crypto.randomUUID(), name: 'Queso', priceCents: 0 })).toThrow('Ese grupo no existe.');
    expect(() => catalog.setActive('product', crypto.randomUUID(), false)).toThrow('Ese producto no existe.');
  });

  it('desactivar nunca borra, y sigue en la base', () => {
    const { product: p } = catalog.saveProduct(product());
    catalog.setActive('product', p.id, false);
    catalog.setActive('category', pizzas, false);
    expect(t.db.select().from(products).all()).toHaveLength(1);
    expect(catalog.get().products).toEqual([expect.objectContaining({ id: p.id, active: false })]);
    expect(catalog.get().categories).toEqual([expect.objectContaining({ id: pizzas, active: false })]);
  });
});

describe('especialidades', () => {
  it('un solo grupo de especialidades por categoría, aunque el que hay esté desactivado', () => {
    const esp = catalog.saveGroup({ categoryId: pizzas, name: 'Especialidades', isSpecialty: true });
    expect(() => catalog.saveGroup({ categoryId: pizzas, name: 'Más especialidades', isSpecialty: true })).toThrow('Pizzas ya tiene un grupo de especialidades.');
    catalog.setActive('group', esp.id, false);
    expect(() => catalog.saveGroup({ categoryId: pizzas, name: 'Más especialidades', isSpecialty: true })).toThrow(/ya tiene un grupo de especialidades/);
    // Uno que no es de especialidades sí entra.
    expect(catalog.saveGroup({ categoryId: pizzas, name: 'Extras', isSpecialty: false }).isSpecialty).toBe(false);
  });

  it('el índice parcial es la red de seguridad', () => {
    seedGroup(t.db, { categoryId: pizzas, name: 'Especialidades', isSpecialty: true });
    expect(() => seedGroup(t.db, { categoryId: pizzas, name: 'Otras', isSpecialty: true })).toThrow(/UNIQUE/);
    expect(() => seedGroup(t.db, { categoryId: pizzas, name: 'Salsas', isSpecialty: false })).not.toThrow();
  });

  it('un grupo no cambia de categoría ni de bandera; un modificador no cambia de grupo', () => {
    const alitas = catalog.saveCategory({ name: 'Alitas', emoji: '🍗' }).id;
    const extras = catalog.saveGroup({ categoryId: pizzas, name: 'Extras', isSpecialty: false });
    expect(() => catalog.saveGroup({ id: extras.id, categoryId: alitas, name: 'Extras', isSpecialty: false })).toThrow('Un grupo no cambia de categoría.');
    expect(() => catalog.saveGroup({ id: extras.id, categoryId: pizzas, name: 'Extras', isSpecialty: true })).toThrow(/no cambia después de crear el grupo/);
    expect(catalog.saveGroup({ id: extras.id, categoryId: pizzas, name: 'Ingredientes extra', isSpecialty: false }).name).toBe('Ingredientes extra');

    const salsas = catalog.saveGroup({ categoryId: pizzas, name: 'Salsas', isSpecialty: false });
    const queso = catalog.saveModifier({ groupId: extras.id, name: 'Queso extra', priceCents: 2500 });
    expect(() => catalog.saveModifier({ id: queso.id, groupId: salsas.id, name: 'Queso extra', priceCents: 2500 })).toThrow('Un modificador no cambia de grupo.');
  });

  it('una especialidad se guarda con 0; con precio se rechaza. Un extra necesita precio, y 0 vale', () => {
    const esp = catalog.saveGroup({ categoryId: pizzas, name: 'Especialidades', isSpecialty: true });
    expect(catalog.saveModifier({ groupId: esp.id, name: 'Hawaiana' }).priceCents).toBe(0);
    expect(catalog.saveModifier({ groupId: esp.id, name: 'Mexicana', priceCents: 0 }).priceCents).toBe(0);
    expect(() => catalog.saveModifier({ groupId: esp.id, name: 'Pepperoni', priceCents: 2000 })).toThrow(/Una especialidad no lleva precio/);

    const extras = catalog.saveGroup({ categoryId: pizzas, name: 'Extras', isSpecialty: false });
    expect(() => catalog.saveModifier({ groupId: extras.id, name: 'Queso extra' })).toThrow(/Escribe el precio del extra/);
    expect(catalog.saveModifier({ groupId: extras.id, name: 'Jalapeños', priceCents: 0 }).priceCents).toBe(0);
  });

  it('en una categoría sin grupo de especialidades, el producto guarda 0 gratis y 0 de extra', () => {
    const refrescos = catalog.saveCategory({ name: 'Refrescos', emoji: '🥤' }).id;
    expect(catalog.saveProduct(product({ categoryId: refrescos, name: 'Coca 600' })).product)
      .toMatchObject({ freeSpecialties: 0, extraSpecialtyPriceCents: 0 });

    catalog.saveGroup({ categoryId: pizzas, name: 'Especialidades', isSpecialty: true });
    const { product: p } = catalog.saveProduct(product());
    expect(p).toMatchObject({ freeSpecialties: 3, extraSpecialtyPriceCents: 3000 });
    // Al pasar a una categoría sin especialidades se limpian.
    expect(catalog.saveProduct(product({ id: p.id, categoryId: refrescos })).product).toMatchObject({ freeSpecialties: 0, extraSpecialtyPriceCents: 0 });
    const row = t.db.select().from(products).where(eq(products.id, p.id)).get()!;
    expect(row).toMatchObject({ freeSpecialties: 0, extraSpecialtyPriceCents: 0 });
  });
});

describe('importes', () => {
  it('el precio 0 se guarda, con aviso', () => {
    const result = catalog.saveProduct(product({ priceCents: 0 }));
    expect(result.warnings).toEqual([WARN_ZERO_PRICE]);
    expect(result.product.priceCents).toBe(0);
    expect(catalog.saveProduct(product({ name: 'Otra' })).warnings).toEqual([]);
  });

  it('un precio negativo no entra, ni por el servicio ni por la base', () => {
    expect(() => catalog.saveProduct(product({ priceCents: -1 }))).toThrow(/CHECK/);
    expect(t.db.select().from(products).all()).toHaveLength(0);
  });

  it('la base rechaza importes negativos o con decimales en cada tabla', () => {
    const extras = seedGroup(t.db, { categoryId: pizzas });
    for (const bad of [-1, 12.5]) {
      expect(() => seedProduct(t.db, { categoryId: pizzas, priceCents: bad }), `precio ${bad}`).toThrow(/products_price_ck/);
      expect(() => seedProduct(t.db, { categoryId: pizzas, extraSpecialtyPriceCents: bad }), `extra ${bad}`).toThrow(/products_extra_specialty_price_ck/);
      expect(() => seedProduct(t.db, { categoryId: pizzas, freeSpecialties: bad }), `gratis ${bad}`).toThrow(/products_free_specialties_ck/);
      expect(() => seedModifier(t.db, { groupId: extras.id, priceCents: bad }), `modificador ${bad}`).toThrow(/modifiers_price_ck/);
      expect(() => t.db.insert(deliveryZones).values({
        id: crypto.randomUUID(), branchId: station.branchId, name: `Z ${bad}`, nameKey: `z ${bad}`, costCents: bad, chargeMode: 'per_trip', createdAt: 'x', updatedAt: 'x',
      }).run(), `zona ${bad}`).toThrow(/delivery_zones_cost_ck/);
    }
    // Con afinidad INTEGER, un 12.0 escrito en SQL se guarda como el entero 12 y pasa el CHECK.
    t.sqlite.prepare(`INSERT INTO products (id, category_id, name, name_key, price_cents, created_at, updated_at)
      VALUES (?, ?, 'Doce', 'doce', 12.0, 'x', 'x')`).run(crypto.randomUUID(), pizzas);
    expect(t.sqlite.prepare(`SELECT price_cents AS p, typeof(price_cents) AS t FROM products WHERE name = 'Doce'`).get()).toEqual({ p: 12, t: 'integer' });
  });

  it('una zona solo cobra por viaje o por artículo', () => {
    expect(() => t.sqlite.prepare(`INSERT INTO delivery_zones (id, branch_id, name, name_key, cost_cents, charge_mode, created_at, updated_at)
      VALUES (?, ?, 'X', 'x', 0, 'gratis', 'x', 'x')`).run(crypto.randomUUID(), station.branchId)).toThrow(/delivery_zones_charge_mode_ck/);
  });
});

describe('zonas de esta sucursal', () => {
  it('catalog.get solo trae las de esta caja; las de otra no existen para ella', () => {
    const centro = catalog.saveZone({ name: 'Centro', costCents: 3000, chargeMode: 'per_trip' });
    const otra = crypto.randomUUID();
    t.db.insert(branches).values({ id: otra, name: 'Norte', nameKey: 'norte', createdAt: 'x', updatedAt: 'x' }).run();
    const ajena = crypto.randomUUID();
    t.db.insert(deliveryZones).values({
      id: ajena, branchId: otra, name: 'Lomas', nameKey: 'lomas', costCents: 5000, chargeMode: 'per_item', createdAt: 'x', updatedAt: 'x',
    }).run();

    expect(catalog.get().zones).toEqual([{ id: centro.id, name: 'Centro', costCents: 3000, chargeMode: 'per_trip', active: true }]);
    expect(() => catalog.saveZone({ id: ajena, name: 'Lomas', costCents: 1, chargeMode: 'per_item' })).toThrow('Esa zona no existe.');
    expect(() => catalog.setActive('zone', ajena, false)).toThrow('Esa zona no existe.');
    expect(t.db.select().from(deliveryZones).where(eq(deliveryZones.id, ajena)).get()).toMatchObject({ costCents: 5000, active: true });
  });

  it('se guarda en la sucursal de la caja', () => {
    const z = catalog.saveZone({ name: 'Centro', costCents: 3000, chargeMode: 'per_item' });
    expect(t.db.select().from(deliveryZones).where(eq(deliveryZones.id, z.id)).get()?.branchId).toBe(station.branchId);
  });
});

describe('bitácora', () => {
  it('cada cambio deja su registro, con la sucursal, la caja, quién y el precio anterior', () => {
    const { product: p } = catalog.saveProduct(product());
    expect(lastAudit()).toMatchObject({
      action: 'producto.creado', entity: 'products', entityId: p.id, operatorId: adminId, branchId: station.branchId, deviceId: station.deviceId,
      data: { nombre: 'Pizza grande', categoria: 'Pizzas', precio: 18000 },
    });

    catalog.saveProduct(product({ id: p.id, priceCents: 19500 }));
    expect(lastAudit()).toMatchObject({ action: 'producto.editado', data: { precio: 19500, antes: { precio: 18000, nombre: 'Pizza grande' } } });

    const extras = catalog.saveGroup({ categoryId: pizzas, name: 'Extras', isSpecialty: false });
    const queso = catalog.saveModifier({ groupId: extras.id, name: 'Queso extra', priceCents: 2500 });
    catalog.saveModifier({ id: queso.id, groupId: extras.id, name: 'Queso extra', priceCents: 2800 });
    expect(lastAudit()).toMatchObject({ action: 'modificador.editado', data: { precio: 2800, antes: { precio: 2500 } } });

    const zona = catalog.saveZone({ name: 'Centro', costCents: 3000, chargeMode: 'per_trip' });
    catalog.saveZone({ id: zona.id, name: 'Centro', costCents: 3500, chargeMode: 'per_item' });
    expect(lastAudit()).toMatchObject({ action: 'zona.editada', data: { costo: 3500, cobro: 'per_item', antes: { costo: 3000, cobro: 'per_trip' } } });

    catalog.setActive('product', p.id, false);
    expect(lastAudit()).toMatchObject({ action: 'producto.desactivado', entityId: p.id, data: { nombre: 'Pizza grande' } });

    expect(audits().map((a) => a.action)).toEqual([
      'categoria.creada', 'producto.creado', 'producto.editado', 'grupo.creado', 'modificador.creado', 'modificador.editado',
      'zona.creada', 'zona.editada', 'producto.desactivado',
    ]);
  });

  it('si el cambio falla, no queda nada: ni la fila ni su registro', () => {
    const before = audits().length;
    expect(() => catalog.saveProduct(product({ priceCents: -5 }))).toThrow();
    expect(() => catalog.saveCategory({ name: 'pizzas', emoji: '🍕' })).toThrow();
    expect(t.db.select().from(products).all()).toHaveLength(0);
    expect(t.db.select().from(categories).all()).toHaveLength(1);
    expect(audits()).toHaveLength(before);
  });

  it('sin sesión no se cambia nada', () => {
    const anon = new CatalogService(t.db, { current: () => null });
    expect(() => anon.saveCategory({ name: 'Postres', emoji: '🍰' })).toThrow('Inicia sesión para continuar.');
  });
});

it('cada cambio mueve updated_at; created_at se queda', () => {
  const { product: p } = catalog.saveProduct(product());
  const row = () => t.db.select().from(products).where(eq(products.id, p.id)).get()!;
  expect(row().updatedAt).toBe('2026-12-17T18:00:00.000Z');
  clock += 60_000;
  catalog.saveProduct(product({ id: p.id, priceCents: 19000 }));
  expect(row()).toMatchObject({ createdAt: '2026-12-17T18:00:00.000Z', updatedAt: '2026-12-17T18:01:00.000Z' });
  clock += 60_000;
  catalog.setActive('product', p.id, false);
  expect(row().updatedAt).toBe('2026-12-17T18:02:00.000Z');
  for (const table of [categories, modifierGroups, modifiers]) expect(t.db.select().from(table).all().every((r) => r.updatedAt >= r.createdAt)).toBe(true);
});

describe('migración 0003', () => {
  it('se aplica sobre una base de la D1a con datos, sin violar llaves foráneas y sin tocar lo anterior', async () => {
    const folder = join(t.root, 'viejas');
    const old = openDatabase(join(folder, 'caja.db'), migrationsUpTo(3, t.root), join(folder, 'respaldos'));
    const oldStation = seedBranch(old.db, 'Centro');
    const rosa = await seedOperator(old.db, { name: 'Rosa' });
    old.sqlite.prepare(`INSERT INTO audit_log (id, at, branch_id, device_id, action) VALUES (?, 'x', ?, ?, 'sucursal.creada')`)
      .run(crypto.randomUUID(), oldStation.branchId, oldStation.deviceId);
    old.sqlite.close();

    const upgraded = openDatabase(join(folder, 'caja.db'), MIGRATIONS, join(folder, 'respaldos'));
    try {
      expect(upgraded.sqlite.pragma('foreign_key_check')).toEqual([]);
      expect(upgraded.sqlite.prepare('SELECT name FROM operators WHERE id = ?').get(rosa.id)).toEqual({ name: 'Rosa' });
      expect(upgraded.sqlite.prepare('SELECT name FROM branches').all()).toEqual([{ name: 'Centro' }]);
      expect(upgraded.sqlite.prepare('SELECT count(*) AS n FROM audit_log').get()).toEqual({ n: 1 });
      expect(upgraded.db.select().from(categories).all()).toEqual([]);
    } finally {
      upgraded.sqlite.close();
      removeDir(folder);
    }
  });
});
