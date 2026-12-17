// Catálogo del negocio: categorías, productos, grupos de modificadores, modificadores y zonas de envío de esta sucursal.
// De Mostrador (services/catalog.ts), solo lo que aplica: sin búsqueda, códigos, granel, existencia, costo ni outbox.
// El permiso `catalogo.editar` lo exige el canal IPC; aquí se revisan las reglas (REGLAS-NEGOCIO, «Catálogo»):
//   - Nunca se borra nada: se desactiva. Algo desactivado no acepta hijos nuevos; los que tiene se conservan.
//   - Para reactivar un producto, grupo o modificador, su categoría o grupo debe estar activo.
//   - Los nombres no se repiten en su alcance, sin distinguir acentos ni mayúsculas, y cuentan los desactivados.
//   - Un grupo no cambia de categoría ni de bandera; un modificador no cambia de grupo. Un producto sí cambia de categoría.
//   - Un solo grupo de especialidades por categoría. Sus modificadores valen 0: se cobra el precio extra del producto.
//   - En una categoría sin grupo de especialidades, el producto guarda 0 gratis y 0 de extra.
//   - Las zonas son de la sucursal de esta caja; la ventana nunca dice de cuál.
//   - Cada cambio escribe la bitácora en la misma transacción (`writeAudit`), con lo que había antes.

import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import { normalizeText, WARN_ZERO_PRICE, type DeliveryMode } from '@pos/core';
import type {
  Catalog,
  CatalogEntity,
  CategoryView,
  CurrentOperator,
  DeliveryZoneView,
  ModifierGroupView,
  ModifierView,
  ProductSaveResult,
  ProductView,
} from '@pos/contracts';
import type { Db } from '../db';
import { categories, deliveryZones, modifierGroups, modifiers, products } from '../db/schema';
import { PosError } from '../errors';
import { writeAudit } from './audit';
import type { Clock, Tx } from './auth';
import { requireStation } from './station';

type CategoryRow = typeof categories.$inferSelect;
type ProductRow = typeof products.$inferSelect;
type GroupRow = typeof modifierGroups.$inferSelect;
type ModifierRow = typeof modifiers.$inferSelect;
type ZoneRow = typeof deliveryZones.$inferSelect;
type Reader = Pick<Db, 'select'> | Tx;

export interface CategoryInput { id?: string | undefined; name: string; emoji: string }
export interface ProductInput {
  id?: string | undefined;
  categoryId: string;
  name: string;
  priceCents: number;
  chargesDelivery: boolean;
  freeSpecialties: number;
  extraSpecialtyPriceCents: number;
}
export interface GroupInput { id?: string | undefined; categoryId: string; name: string; isSpecialty: boolean }
export interface ModifierInput { id?: string | undefined; groupId: string; name: string; priceCents?: number | undefined }
export interface ZoneInput { id?: string | undefined; name: string; costCents: number; chargeMode: DeliveryMode }

/** Cómo se nombra cada cosa en los mensajes: «una categoría», «desactivada», «Actívala». */
interface Noun { readonly word: string; readonly feminine: boolean }
const CATEGORY: Noun = { word: 'categoría', feminine: true };
const PRODUCT: Noun = { word: 'producto', feminine: false };
const GROUP: Noun = { word: 'grupo', feminine: false };
const SPECIALTY: Noun = { word: 'especialidad', feminine: true };
const EXTRA: Noun = { word: 'extra', feminine: false };
const ZONE: Noun = { word: 'zona', feminine: true };

/** Falla si el nombre ya es de otro en el mismo alcance. Si ese otro está desactivado, dice que lo actives. */
function assertNameFree(found: { id: string; name: string; active: boolean } | undefined, exceptId: string | undefined, noun: Noun, where = ''): void {
  if (!found || found.id === exceptId) return;
  const article = noun.feminine ? 'una' : 'un';
  if (found.active) throw new PosError('CONFLICTO', `Ya existe ${article} ${noun.word} «${found.name}»${where}.`);
  const ending = noun.feminine ? 'a' : 'o';
  throw new PosError('CONFLICTO', `Ya existe ${article} ${noun.word} «${found.name}»${where}, desactivad${ending}. Actíval${ending} desde «Ver desactivados».`);
}

const toCategory = (r: CategoryRow): CategoryView => ({ id: r.id, name: r.name, emoji: r.emoji, active: r.active });
const toProduct = (r: ProductRow): ProductView => ({
  id: r.id,
  categoryId: r.categoryId,
  name: r.name,
  priceCents: r.priceCents,
  chargesDelivery: r.chargesDelivery,
  freeSpecialties: r.freeSpecialties,
  extraSpecialtyPriceCents: r.extraSpecialtyPriceCents,
  active: r.active,
});
const toGroup = (r: GroupRow): ModifierGroupView => ({ id: r.id, categoryId: r.categoryId, name: r.name, isSpecialty: r.isSpecialty, active: r.active });
const toModifier = (r: ModifierRow): ModifierView => ({ id: r.id, groupId: r.groupId, name: r.name, priceCents: r.priceCents, active: r.active });
const toZone = (r: ZoneRow): DeliveryZoneView => ({ id: r.id, name: r.name, costCents: r.costCents, chargeMode: r.chargeMode, active: r.active });

/** Lo que la bitácora guarda de un producto. Los importes van en centavos. */
const productAudit = (r: ProductRow, categoryName: string) => ({
  nombre: r.name,
  categoria: categoryName,
  precio: r.priceCents,
  cobraEnvio: r.chargesDelivery,
  especialidadesGratis: r.freeSpecialties,
  precioEspecialidadExtra: r.extraSpecialtyPriceCents,
});

export class CatalogService {
  constructor(
    private readonly db: Db,
    private readonly session: { current(): CurrentOperator | null },
    private readonly now: Clock = Date.now,
  ) {}

  // ---------------------------------------------------------------- lectura

  /** Todo el catálogo, con los desactivados, por nombre. Las zonas, solo las de la sucursal de esta caja. */
  get(): Catalog {
    const { branchId } = requireStation(this.db);
    return {
      categories: this.db.select().from(categories).orderBy(asc(categories.nameKey)).all().map(toCategory),
      products: this.db.select().from(products).orderBy(asc(products.nameKey), asc(products.id)).all().map(toProduct),
      groups: this.db.select().from(modifierGroups).orderBy(asc(modifierGroups.nameKey), asc(modifierGroups.id)).all().map(toGroup),
      modifiers: this.db.select().from(modifiers).orderBy(asc(modifiers.nameKey), asc(modifiers.id)).all().map(toModifier),
      zones: this.db.select().from(deliveryZones).where(eq(deliveryZones.branchId, branchId)).orderBy(asc(deliveryZones.nameKey)).all().map(toZone),
    };
  }

  // ---------------------------------------------------------------- categorías

  saveCategory(input: CategoryInput): CategoryView {
    const actor = this.#actor();
    const at = this.#at();
    const name = input.name.trim();
    const nameKey = normalizeText(name);
    return this.db.transaction((tx) => {
      const found = tx.select().from(categories).where(eq(categories.nameKey, nameKey)).get();
      assertNameFree(found, input.id, CATEGORY);

      if (!input.id) {
        const row = tx.insert(categories).values({ id: randomUUID(), name, nameKey, emoji: input.emoji, createdAt: at, updatedAt: at }).returning().get();
        writeAudit(tx, { action: 'categoria.creada', operatorId: actor.id, entity: 'categories', entityId: row.id, data: { nombre: row.name, emoji: row.emoji } }, at);
        return toCategory(row);
      }

      const before = this.#category(tx, input.id);
      const row = tx.update(categories).set({ name, nameKey, emoji: input.emoji, updatedAt: at }).where(eq(categories.id, before.id)).returning().get();
      writeAudit(tx, {
        action: 'categoria.editada', operatorId: actor.id, entity: 'categories', entityId: row.id,
        data: { nombre: row.name, emoji: row.emoji, antes: { nombre: before.name, emoji: before.emoji } },
      }, at);
      return toCategory(row);
    });
  }

  // ---------------------------------------------------------------- productos

  saveProduct(input: ProductInput): ProductSaveResult {
    const actor = this.#actor();
    const at = this.#at();
    const name = input.name.trim();
    const nameKey = normalizeText(name);
    const product = this.db.transaction((tx) => {
      const before = input.id ? this.#product(tx, input.id) : null;
      const category = this.#category(tx, input.categoryId);
      // Un producto nuevo, o uno que se mueve, solo entra a una categoría activa. El que ya estaba ahí se conserva.
      if (!category.active && before?.categoryId !== category.id) {
        throw new PosError('CONFLICTO', `La categoría «${category.name}» está desactivada.`);
      }
      const found = tx.select().from(products).where(and(eq(products.categoryId, category.id), eq(products.nameKey, nameKey))).get();
      assertNameFree(found, before?.id, PRODUCT, ` en «${category.name}»`);

      // Sin grupo de especialidades no hay especialidades que cobrar: se guarda 0 para no dejar datos que no aplican.
      const hasSpecialties = this.#specialtyGroup(tx, category.id) !== undefined;
      const values = {
        categoryId: category.id,
        name,
        nameKey,
        priceCents: input.priceCents,
        chargesDelivery: input.chargesDelivery,
        freeSpecialties: hasSpecialties ? input.freeSpecialties : 0,
        extraSpecialtyPriceCents: hasSpecialties ? input.extraSpecialtyPriceCents : 0,
        updatedAt: at,
      };

      if (!before) {
        const row = tx.insert(products).values({ id: randomUUID(), ...values, createdAt: at }).returning().get();
        writeAudit(tx, { action: 'producto.creado', operatorId: actor.id, entity: 'products', entityId: row.id, data: productAudit(row, category.name) }, at);
        return toProduct(row);
      }

      const row = tx.update(products).set(values).where(eq(products.id, before.id)).returning().get();
      const beforeCategory = before.categoryId === category.id ? category : this.#category(tx, before.categoryId);
      writeAudit(tx, {
        action: 'producto.editado', operatorId: actor.id, entity: 'products', entityId: row.id,
        data: { ...productAudit(row, category.name), antes: productAudit(before, beforeCategory.name) },
      }, at);
      return toProduct(row);
    });
    return { product, warnings: product.priceCents === 0 ? [WARN_ZERO_PRICE] : [] };
  }

  // ---------------------------------------------------------------- grupos

  saveGroup(input: GroupInput): ModifierGroupView {
    const actor = this.#actor();
    const at = this.#at();
    const name = input.name.trim();
    const nameKey = normalizeText(name);
    return this.db.transaction((tx) => {
      if (input.id) {
        const before = this.#group(tx, input.id);
        if (input.categoryId !== before.categoryId) throw new PosError('VALIDACION', 'Un grupo no cambia de categoría.');
        if (input.isSpecialty !== before.isSpecialty) throw new PosError('VALIDACION', '«Es de especialidades» no cambia después de crear el grupo.');
        const category = this.#category(tx, before.categoryId);
        const found = tx.select().from(modifierGroups).where(and(eq(modifierGroups.categoryId, category.id), eq(modifierGroups.nameKey, nameKey))).get();
        assertNameFree(found, before.id, GROUP, ` en «${category.name}»`);
        const row = tx.update(modifierGroups).set({ name, nameKey, updatedAt: at }).where(eq(modifierGroups.id, before.id)).returning().get();
        writeAudit(tx, {
          action: 'grupo.editado', operatorId: actor.id, entity: 'modifier_groups', entityId: row.id,
          data: { nombre: row.name, categoria: category.name, especialidades: row.isSpecialty, antes: { nombre: before.name } },
        }, at);
        return toGroup(row);
      }

      const category = this.#category(tx, input.categoryId);
      if (!category.active) throw new PosError('CONFLICTO', `La categoría «${category.name}» está desactivada.`);
      const found = tx.select().from(modifierGroups).where(and(eq(modifierGroups.categoryId, category.id), eq(modifierGroups.nameKey, nameKey))).get();
      assertNameFree(found, undefined, GROUP, ` en «${category.name}»`);
      if (input.isSpecialty && this.#specialtyGroup(tx, category.id)) {
        throw new PosError('CONFLICTO', `${category.name} ya tiene un grupo de especialidades.`);
      }
      const row = tx.insert(modifierGroups).values({
        id: randomUUID(), categoryId: category.id, name, nameKey, isSpecialty: input.isSpecialty, createdAt: at, updatedAt: at,
      }).returning().get();
      writeAudit(tx, {
        action: 'grupo.creado', operatorId: actor.id, entity: 'modifier_groups', entityId: row.id,
        data: { nombre: row.name, categoria: category.name, especialidades: row.isSpecialty },
      }, at);
      return toGroup(row);
    });
  }

  // ---------------------------------------------------------------- modificadores

  saveModifier(input: ModifierInput): ModifierView {
    const actor = this.#actor();
    const at = this.#at();
    const name = input.name.trim();
    const nameKey = normalizeText(name);
    return this.db.transaction((tx) => {
      const before = input.id ? this.#modifier(tx, input.id) : null;
      if (before && input.groupId !== before.groupId) throw new PosError('VALIDACION', 'Un modificador no cambia de grupo.');
      const group = this.#group(tx, input.groupId);
      if (!before && !group.active) throw new PosError('CONFLICTO', `El grupo «${group.name}» está desactivado.`);

      let priceCents: number;
      if (group.isSpecialty) {
        if (input.priceCents !== undefined && input.priceCents !== 0) {
          throw new PosError('VALIDACION', 'Una especialidad no lleva precio: se cobra el precio extra de cada producto.');
        }
        priceCents = 0;
      } else {
        if (input.priceCents === undefined) throw new PosError('VALIDACION', 'Escribe el precio del extra (puede ser $0.00).');
        priceCents = input.priceCents;
      }

      const found = tx.select().from(modifiers).where(and(eq(modifiers.groupId, group.id), eq(modifiers.nameKey, nameKey))).get();
      assertNameFree(found, before?.id, group.isSpecialty ? SPECIALTY : EXTRA, ` en «${group.name}»`);

      if (!before) {
        const row = tx.insert(modifiers).values({ id: randomUUID(), groupId: group.id, name, nameKey, priceCents, createdAt: at, updatedAt: at }).returning().get();
        writeAudit(tx, {
          action: 'modificador.creado', operatorId: actor.id, entity: 'modifiers', entityId: row.id,
          data: { nombre: row.name, grupo: group.name, precio: row.priceCents },
        }, at);
        return toModifier(row);
      }

      const row = tx.update(modifiers).set({ name, nameKey, priceCents, updatedAt: at }).where(eq(modifiers.id, before.id)).returning().get();
      writeAudit(tx, {
        action: 'modificador.editado', operatorId: actor.id, entity: 'modifiers', entityId: row.id,
        data: { nombre: row.name, grupo: group.name, precio: row.priceCents, antes: { nombre: before.name, precio: before.priceCents } },
      }, at);
      return toModifier(row);
    });
  }

  // ---------------------------------------------------------------- zonas

  saveZone(input: ZoneInput): DeliveryZoneView {
    const actor = this.#actor();
    const at = this.#at();
    const name = input.name.trim();
    const nameKey = normalizeText(name);
    return this.db.transaction((tx) => {
      const { branchId } = requireStation(tx);
      const before = input.id ? this.#zone(tx, input.id, branchId) : null;
      const found = tx.select().from(deliveryZones).where(and(eq(deliveryZones.branchId, branchId), eq(deliveryZones.nameKey, nameKey))).get();
      assertNameFree(found, before?.id, ZONE);
      const values = { name, nameKey, costCents: input.costCents, chargeMode: input.chargeMode, updatedAt: at };

      if (!before) {
        const row = tx.insert(deliveryZones).values({ id: randomUUID(), branchId, ...values, createdAt: at }).returning().get();
        writeAudit(tx, {
          action: 'zona.creada', operatorId: actor.id, entity: 'delivery_zones', entityId: row.id,
          data: { nombre: row.name, costo: row.costCents, cobro: row.chargeMode },
        }, at);
        return toZone(row);
      }

      const row = tx.update(deliveryZones).set(values).where(eq(deliveryZones.id, before.id)).returning().get();
      writeAudit(tx, {
        action: 'zona.editada', operatorId: actor.id, entity: 'delivery_zones', entityId: row.id,
        data: { nombre: row.name, costo: row.costCents, cobro: row.chargeMode, antes: { nombre: before.name, costo: before.costCents, cobro: before.chargeMode } },
      }, at);
      return toZone(row);
    });
  }

  // ---------------------------------------------------------------- activar y desactivar

  /** Nunca borra. Reactivar pide que su categoría o grupo esté activo. */
  setActive(entity: CatalogEntity, id: string, active: boolean): void {
    const actor = this.#actor();
    const at = this.#at();
    this.db.transaction((tx) => {
      let name: string;
      let table: string;
      let action: string;
      switch (entity) {
        case 'category': {
          name = this.#category(tx, id).name;
          tx.update(categories).set({ active, updatedAt: at }).where(eq(categories.id, id)).run();
          table = 'categories';
          action = active ? 'categoria.activada' : 'categoria.desactivada';
          break;
        }
        case 'product': {
          const row = this.#product(tx, id);
          if (active) this.#assertCategoryActive(tx, row.categoryId);
          name = row.name;
          tx.update(products).set({ active, updatedAt: at }).where(eq(products.id, id)).run();
          table = 'products';
          action = active ? 'producto.activado' : 'producto.desactivado';
          break;
        }
        case 'group': {
          const row = this.#group(tx, id);
          if (active) this.#assertCategoryActive(tx, row.categoryId);
          name = row.name;
          tx.update(modifierGroups).set({ active, updatedAt: at }).where(eq(modifierGroups.id, id)).run();
          table = 'modifier_groups';
          action = active ? 'grupo.activado' : 'grupo.desactivado';
          break;
        }
        case 'modifier': {
          const row = this.#modifier(tx, id);
          if (active) {
            const group = this.#group(tx, row.groupId);
            if (!group.active) throw new PosError('CONFLICTO', `Activa primero el grupo «${group.name}».`);
          }
          name = row.name;
          tx.update(modifiers).set({ active, updatedAt: at }).where(eq(modifiers.id, id)).run();
          table = 'modifiers';
          action = active ? 'modificador.activado' : 'modificador.desactivado';
          break;
        }
        case 'zone': {
          name = this.#zone(tx, id, requireStation(tx).branchId).name;
          tx.update(deliveryZones).set({ active, updatedAt: at }).where(eq(deliveryZones.id, id)).run();
          table = 'delivery_zones';
          action = active ? 'zona.activada' : 'zona.desactivada';
          break;
        }
      }
      writeAudit(tx, { action, operatorId: actor.id, entity: table, entityId: id, data: { nombre: name } }, at);
    });
  }

  // ---------------------------------------------------------------- privados

  #actor(): CurrentOperator {
    const operator = this.session.current();
    if (!operator) throw new PosError('SIN_SESION', 'Inicia sesión para continuar.');
    return operator;
  }

  #at(): string {
    return new Date(this.now()).toISOString();
  }

  #category(tx: Reader, id: string): CategoryRow {
    const row = tx.select().from(categories).where(eq(categories.id, id)).get();
    if (!row) throw new PosError('NO_ENCONTRADO', 'Esa categoría no existe.');
    return row;
  }

  #product(tx: Reader, id: string): ProductRow {
    const row = tx.select().from(products).where(eq(products.id, id)).get();
    if (!row) throw new PosError('NO_ENCONTRADO', 'Ese producto no existe.');
    return row;
  }

  #group(tx: Reader, id: string): GroupRow {
    const row = tx.select().from(modifierGroups).where(eq(modifierGroups.id, id)).get();
    if (!row) throw new PosError('NO_ENCONTRADO', 'Ese grupo no existe.');
    return row;
  }

  #modifier(tx: Reader, id: string): ModifierRow {
    const row = tx.select().from(modifiers).where(eq(modifiers.id, id)).get();
    if (!row) throw new PosError('NO_ENCONTRADO', 'Esa opción no existe.');
    return row;
  }

  /** Solo las zonas de esta sucursal: la de otra, para esta caja, no existe. */
  #zone(tx: Reader, id: string, branchId: string): ZoneRow {
    const row = tx.select().from(deliveryZones).where(and(eq(deliveryZones.id, id), eq(deliveryZones.branchId, branchId))).get();
    if (!row) throw new PosError('NO_ENCONTRADO', 'Esa zona no existe.');
    return row;
  }

  /** El grupo de especialidades de la categoría, activo o no. Hay uno como máximo. */
  #specialtyGroup(tx: Reader, categoryId: string): GroupRow | undefined {
    return tx.select().from(modifierGroups).where(and(eq(modifierGroups.categoryId, categoryId), eq(modifierGroups.isSpecialty, true))).get();
  }

  #assertCategoryActive(tx: Reader, categoryId: string): void {
    const category = this.#category(tx, categoryId);
    if (!category.active) throw new PosError('CONFLICTO', `Activa primero la categoría «${category.name}».`);
  }
}
