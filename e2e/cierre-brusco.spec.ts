// Persistencia ante un cierre brusco (apagón, administrador de tareas): se mata el proceso de Electron de golpe,
// sin cerrar la ventana ni la base, y se vuelve a abrir con la misma carpeta de datos.
// La base está en modo WAL con synchronous=FULL: lo confirmado puede estar solo en caja.db-wal. La prueba no lo
// borra ni lo toca: SQLite debe recuperarlo al abrir.

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearPrimerAdmin, entrar, intentarEntrar, invoke, launch, salir } from './helpers';

const ADMIN = { name: 'Ivan', password: 'clave-de-ivan' };
const ANA = { name: 'Ana', password: 'temporal-ana' };

let dataDir: string;
let app: ElectronApplication | null = null;
let page: Page;

test.beforeAll(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'pos-e2e-cierre-'));
});

test.afterAll(async () => {
  await app?.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('tras matar el proceso de golpe, el admin sigue y el personal sigue bloqueado', async () => {
  ({ app, page } = await launch(dataDir));
  await crearPrimerAdmin(page, ADMIN.name, ADMIN.password);
  await entrar(page, ADMIN.name, ADMIN.password);
  expect(await invoke(page, 'users.create', { name: ANA.name, role: 'personal', password: ANA.password }))
    .toMatchObject({ ok: true });
  await salir(page);

  for (let left = 4; left >= 1; left--) {
    await intentarEntrar(page, ANA.name, 'equivocada');
    await expect(page.getByRole('alert')).toHaveText(`Contraseña incorrecta. Te quedan ${left} ${left === 1 ? 'intento' : 'intentos'}.`);
  }
  await intentarEntrar(page, ANA.name, 'equivocada');
  await expect(page.getByRole('alert')).toHaveText('Usuario bloqueado por 5 minutos. Pide al administrador que lo desbloquee.');

  // SIGKILL al proceso principal: sin `close`, sin `will-quit`, sin cerrar SQLite.
  const proc = app.process();
  const exited = new Promise<void>((resolveExit) => {
    if (proc.exitCode !== null || proc.signalCode !== null) resolveExit();
    else proc.once('exit', () => resolveExit());
  });
  proc.kill('SIGKILL');
  await exited;
  app = null; // ya no existe: no se cierra en afterAll

  const db = join(dataDir, 'datos', 'caja.db');
  const wal = `${db}-wal`;
  test.info().annotations.push({
    type: 'wal',
    description: existsSync(wal) ? `caja.db-wal quedó con ${statSync(wal).size} bytes; se deja para que SQLite lo recupere` : 'no quedó caja.db-wal',
  });

  ({ app, page } = await launch(dataDir));

  // Pide inicio de sesión, no configuración: el admin y Ana siguen ahí.
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Crea el primer administrador' })).toHaveCount(0);
  expect(await invoke(page, 'setup.status')).toEqual({ ok: true, data: { needsFirstAdmin: false } });
  await expect(page.getByRole('button', { name: /^Ivan\b/ })).toBeVisible();

  // Ana sigue bloqueada: ni con la contraseña correcta entra.
  await intentarEntrar(page, ANA.name, ANA.password);
  await expect(page.getByRole('alert')).toContainText('Usuario bloqueado. Intenta en');

  // El admin entra y ve el bloqueo.
  await entrar(page, ADMIN.name, ADMIN.password);
  await page.getByRole('button', { name: 'Usuarios' }).click();
  await expect(page.getByRole('listitem', { name: ANA.name })).toContainText('Bloqueado hasta las');
});
