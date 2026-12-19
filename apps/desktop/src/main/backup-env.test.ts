// Las variables de las pruebas no mandan en la app instalada: ahí el respaldo va a Documentos o a la carpeta elegida.

import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { forcedFolder } from './dialogs';
import { externalBackupsDir } from './paths';

vi.mock('electron', () => ({ app: {}, dialog: {} }));

const documents = () => 'Documentos';

describe('POS_BACKUP_DIR', () => {
  it('en la app instalada se ignora: siempre Documentos/KokosPOS/Respaldos', () => {
    const env = { POS_BACKUP_DIR: '/otra', POS_DATA_DIR: '/datos' };
    expect(externalBackupsDir(true, env, '/datos', documents)).toBe(join('Documentos', 'KokosPOS', 'Respaldos'));
  });

  it('en desarrollo manda; sin ella, una carpeta hermana de los datos y nunca Documentos', () => {
    expect(externalBackupsDir(false, { POS_BACKUP_DIR: '/otra' }, '/datos', documents)).toBe('/otra');
    expect(externalBackupsDir(false, {}, '/datos', documents)).toBe('/datos (respaldos externos)');
  });
});

describe('POS_BACKUP_PICK', () => {
  it('en la app instalada se ignora; en desarrollo pide también POS_DATA_DIR', () => {
    const env = { POS_BACKUP_PICK: '/usb', POS_DATA_DIR: '/datos' };
    expect(forcedFolder(true, env)).toBeNull();
    expect(forcedFolder(false, env)).toBe('/usb');
    expect(forcedFolder(false, { POS_BACKUP_PICK: '/usb' })).toBeNull();
    expect(forcedFolder(false, { POS_DATA_DIR: '/datos' })).toBeNull();
  });
});
