import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { newOrderJob, sampleOrder } from '../services/order-job';
import { jobBytes } from './print-job';
import { CANCEL_WAIT_MS, DOC_PREFIX, RAW_TIMEOUT_MS, WATCH_MS, createWindowsDriver, describeExit, parseReading, powershellPath, scriptArgs, type Spawn, type WindowsDriverDeps } from './raw-print';

const SCRIPT = resolve(__dirname, '../../../resources/raw-print.ps1');
const ODD_NAMES = [`Koko's "80 mm"`, 'POS 80; calc', '$(calc)', '`calc`', '\\\\PC-CAJA\\POS 80', 'Ticket & Cocina | 1'];

let root: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'pos-print-')); });
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

describe('argumentos del script', () => {
  it.each(ODD_NAMES)('el nombre %s va completo, en un solo argumento', (name) => {
    const args = scriptArgs('C:\\app\\raw-print.ps1', {
      action: 'send', printer: name, docName: 'Doc 1', resultFile: 'C:\\datos\\r.txt', dataFile: 'C:\\datos\\a b.bin', waitMs: 8000,
    });
    expect(args.slice(args.indexOf('-File'))).toEqual([
      '-File', 'C:\\app\\raw-print.ps1', '-Action', 'send', '-PrinterName', name, '-DocName', 'Doc 1',
      '-ResultFile', 'C:\\datos\\r.txt', '-DataFile', 'C:\\datos\\a b.bin', '-WaitMs', '8000',
    ]);
    expect(args.filter((arg) => arg.includes(name))).toEqual([name]);
    expect(args.some((arg) => /^-(c|command|e|encodedcommand)$/i.test(arg))).toBe(false);
  });

  it('PowerShell se llama por su ruta absoluta', () => {
    expect(powershellPath({ SystemRoot: 'D:\\Win' })).toBe('D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    expect(powershellPath({})).toMatch(/^C:\\Windows\\/);
  });
});

describe('raw-print.ps1', () => {
  const source = readFileSync(SCRIPT, 'utf8');

  it('es ASCII puro: PowerShell 5.1 lee mal los acentos sin BOM', () => {
    // eslint-disable-next-line no-control-regex -- justo se buscan los caracteres fuera de ASCII
    expect(source.match(/[^\x00-\x7f]/g)).toBeNull();
  });

  it('abre el trabajo como RAW y no escribe en la salida', () => {
    expect(source).toContain('info.pDatatype = "RAW";');
    expect(source).not.toMatch(/Write-(Output|Host|Error)|Console/);
  });

  it('busca los trabajos por su nombre, nunca por el número que da Windows', () => {
    expect(source).toContain('document.StartsWith(doc, StringComparison.Ordinal)');
  });
});

describe('código de salida', () => {
  it('separa el paso y el error de Windows', () => {
    expect(describeExit(101_722)).toBe('No se pudo abrir la impresora (error de Windows 1722).');
    expect(describeExit(1_000_005)).toBe('Windows no dejó borrar el trabajo (error de Windows 5).');
    expect(describeExit(400_005)).toBe('No se pudieron mandar los datos (error de Windows 5).');
    expect(describeExit(500_000)).toBe('Los datos se mandaron incompletos.');
  });

  it('un error que no cabe en cinco cifras es «otro error» y conserva su paso', () => {
    expect(describeExit(299_999)).toBe('Windows no aceptó el trabajo (otro error de Windows).');
  });

  it('una impresora que ya no existe se dice claro', () => {
    expect(describeExit(101_801)).toBe('La impresora ya no está instalada en Windows.');
  });

  it('los fallos del script y los desconocidos dicen su código', () => {
    expect(describeExit(3)).toContain('antivirus');
    expect(describeExit(77)).toBe('PowerShell terminó con un error (código 77).');
    expect(describeExit(0xc0000005)).toContain(String(0xc0000005));
  });
});

describe('archivo de resultado', () => {
  it('lee las banderas, también las de 32 bits', () => {
    expect(parseReading('jobs=1\r\njobStatus=64\r\nprinterStatus=4294967295\r\nattributes=1024\r\nms=8011\r\n'))
      .toEqual({ jobs: 1, jobStatus: 64, printerStatus: 4294967295, attributes: 1024, ms: 8011 });
  });

  it('sin el estado de la impresora va null; incompleto o vacío no cuenta', () => {
    expect(parseReading('jobs=0\njobStatus=0\nms=3\n')).toEqual({ jobs: 0, jobStatus: 0, printerStatus: null, attributes: null, ms: 3 });
    for (const text of ['', 'jobs=', 'jobs=1\njobStatus=x\nms=1']) expect(parseReading(text)).toBeNull();
  });
});

describe('cola de Windows', () => {
  const BYTES = Buffer.from([0x1b, 0x40, 0xa4]);
  const READING = 'jobs=1\njobStatus=64\nprinterStatus=16\nattributes=0\nms=8000\n';
  const spawned: Array<{ command: string; args: readonly string[]; options: SpawnOptions; data: Buffer | null }> = [];
  const kill = vi.fn();
  const value = (args: readonly string[], name: string) => args[args.indexOf(name) + 1]!;

  /** Un proceso de mentira: ya puede leer los datos y deja su archivo de resultado antes de terminar. */
  const fakeSpawn = (finish: (child: EventEmitter) => void, result: string | null): Spawn => (command, args, options) => {
    const child = Object.assign(new EventEmitter(), { kill });
    spawned.push({ command, args, options, data: args.includes('-DataFile') ? readFileSync(value(args, '-DataFile')) : null });
    if (result !== null) writeFileSync(value(args, '-ResultFile'), result);
    setImmediate(() => finish(child));
    return child as unknown as ChildProcess;
  };
  const driver = (finish: (child: EventEmitter) => void, { result = READING, ...extra }: Partial<WindowsDriverDeps> & { result?: string | null } = {}) =>
    createWindowsDriver({
      script: SCRIPT,
      tempDir: join(root, 'impresion'),
      onCleanupError: (err) => { throw err; },
      platform: 'win32',
      spawn: fakeSpawn(finish, result),
      ...extra,
    });
  const exits = (code: number) => (child: EventEmitter) => child.emit('exit', code, null);
  const leftovers = () => (existsSync(join(root, 'impresion')) ? readdirSync(join(root, 'impresion')) : []);
  beforeEach(() => { spawned.length = 0; kill.mockReset(); });
  afterEach(() => expect(leftovers()).toEqual([])); // en todos los casos se borra

  it('manda los bytes exactos, sin pipes ni shell, y cada trabajo lleva su propio nombre', async () => {
    const d = driver(exits(0));
    expect(await d.send('POS80', BYTES)).toMatchObject({ result: 'printed', reading: { ms: 8000 } });
    await d.send('POS80', BYTES);
    expect(spawned[0]).toMatchObject({ command: powershellPath(), options: { stdio: 'ignore', shell: false, windowsHide: true } });
    expect(spawned[0]?.data).toEqual(BYTES);
    const names = spawned.map(({ args }) => value(args, '-DocName'));
    for (const name of names) expect(name).toMatch(/^Koko's POS [0-9a-f-]{36}$/);
    expect(new Set(names).size).toBe(2);
    expect(value(spawned[0]!.args, '-WaitMs')).toBe(String(WATCH_MS));
  });

  it('la vigilancia aguanta el primer pedido tras prender la impresora, y cabe en el tiempo del proceso', () => {
    const slowestMeasuredMs = 6_800; // en la caja (docs/C2-VISITA.md)
    expect(WATCH_MS).toBeGreaterThanOrEqual(slowestMeasuredMs * 1.5);
    expect(RAW_TIMEOUT_MS - WATCH_MS).toBeGreaterThanOrEqual(10_000); // lo que puede tardar PowerShell en abrir
  });

  it.each([[10, 'stuck'], [11, 'stuck'], [12, 'cancelled']] as const)('código %i: %s, sin lanzar', async (code, result) => {
    expect(await driver(exits(code)).send('POS80', BYTES)).toMatchObject({ result });
  });

  it('sigue en la cola aunque el script no haya podido escribir el resultado', async () => {
    expect(await driver(exits(10), { result: null }).send('POS80', BYTES)).toEqual({ result: 'stuck', reading: null });
  });

  it('código con error: lo explica, y es seguro que no quedó nada en la cola', async () => {
    await expect(driver(exits(101_722)).send('POS80', BYTES))
      .rejects.toMatchObject({ reason: 'salida 101722', message: 'No se pudo abrir la impresora (error de Windows 1722).', uncertain: false });
  });

  it('PowerShell no arranca: tampoco quedó nada', async () => {
    const err = Object.assign(new Error('spawn'), { code: 'ENOENT' });
    await expect(driver((child) => child.emit('error', err)).send('POS80', BYTES)).rejects.toMatchObject({ reason: 'arranque ENOENT', uncertain: false });
  });

  it('si se pasa del tiempo lo mata, y no se sabe si el trabajo llegó a la cola', async () => {
    await expect(driver(() => undefined, { timeoutMs: 30 }).send('POS80', BYTES)).rejects.toMatchObject({ reason: 'tiempo', uncertain: true });
    expect(kill).toHaveBeenCalledTimes(1);
  });

  it('si otro programa cierra PowerShell, tampoco se sabe', async () => {
    await expect(driver((child) => child.emit('exit', null, 'SIGKILL')).send('POS80', BYTES)).rejects.toMatchObject({ uncertain: true });
    await expect(driver(exits(0xc0000005)).send('POS80', BYTES)).rejects.toMatchObject({ uncertain: true });
  });

  it('el estado se lee sin mandar datos y solo cuenta los trabajos de la caja', async () => {
    expect(await driver(exits(0)).status('POS80')).toMatchObject({ jobs: 1, printerStatus: 16 });
    expect(value(spawned[0]!.args, '-Action')).toBe('status');
    expect(value(spawned[0]!.args, '-DocName')).toBe(DOC_PREFIX);
    expect(spawned[0]!.data).toBeNull();
    await expect(driver(exits(0), { result: null }).status('POS80')).rejects.toMatchObject({ reason: 'sin resultado' });
  });

  it('cancelar dice cuántos había y si Windows ya los quitó', async () => {
    expect(await driver(exits(0)).cancel('POS80')).toEqual({ found: 1, gone: true });
    expect(value(spawned[0]!.args, '-WaitMs')).toBe(String(CANCEL_WAIT_MS));
    expect(await driver(exits(13)).cancel('POS80')).toEqual({ found: 1, gone: false });
    await expect(driver(exits(1_000_005)).cancel('POS80')).rejects.toMatchObject({ reason: 'salida 1000005' });
  });

  it('al abrir la app limpia lo que dejó un apagón', () => {
    mkdirSync(join(root, 'impresion', 'vieja'), { recursive: true });
    writeFileSync(join(root, 'impresion', 'vieja', 'datos.bin'), 'x');
    driver(exits(0));
    expect(existsSync(join(root, 'impresion'))).toBe(false);
  });

  it('fuera de Windows no arranca nada', async () => {
    await expect(driver(exits(0), { platform: 'linux' }).send('POS80', BYTES)).rejects.toMatchObject({ reason: 'plataforma' });
    expect(spawned).toHaveLength(0);
  });
});

// Lo único que corre el script de verdad. En Fedora no hay PowerShell: esto lo prueba el CI.
describe.runIf(process.platform === 'win32')('raw-print.ps1 en Windows', () => {
  const real = (watchMs = 1_500) =>
    createWindowsDriver({ script: SCRIPT, tempDir: join(root, 'impresion'), onCleanupError: (err) => { throw err; }, timeoutMs: 60_000, watchMs });

  it.each(ODD_NAMES)('una impresora que no existe (%s): compila, recibe el nombre y falla al abrirla', async (name) => {
    await expect(real().send(name, Buffer.from('x'))).rejects.toMatchObject({ reason: expect.stringMatching(/^salida 1\d{5}$/) });
  }, 90_000);

  it('el estado y cancelar también fallan al abrirla', async () => {
    await expect(real().status('No existe')).rejects.toMatchObject({ reason: 'salida 101801' });
    await expect(real().cancel('No existe')).rejects.toMatchObject({ reason: 'salida 101801' });
  }, 90_000);

  // Crea una impresora en la PC: solo en el CI, nunca en la de alguien. Pausada, el trabajo se queda en la cola de
  // Windows y ahí se lee tal como llegó. Puerto NUL: y no FILE:, que imprime de inmediato aunque esté pausada.
  describe.runIf(process.env['CI'])('con una impresora de verdad en la cola', () => {
    const name = "Koko's 80 mm (CI)";
    const spool = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'spool', 'PRINTERS');
    const powershell = (command: string) =>
      execFileSync(powershellPath(), ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'; $name = 'Koko''s 80 mm (CI)'; ${command}`], { encoding: 'utf8', timeout: 120_000 });
    const invokePrinter = (method: 'Pause' | 'Resume') => powershell(`$r = Get-CimInstance Win32_Printer | Where-Object Name -eq $name | Invoke-CimMethod -MethodName ${method}
      if ($r.ReturnValue -ne 0) { throw "${method}: $($r.ReturnValue)" }`);
    const jobs = () => JSON.parse(powershell('ConvertTo-Json -InputObject @(Get-PrintJob -PrinterName $name | Select-Object Id, Datatype, Size, DocumentName)')) as
      Array<{ Id: number; Datatype: string; Size: number; DocumentName: string }>;

    beforeAll(() => {
      powershell(`Add-PrinterDriver -Name 'Generic / Text Only'
        if (-not (Get-PrinterPort -Name 'NUL:' -ErrorAction SilentlyContinue)) { Add-PrinterPort -Name 'NUL:' }
        Add-Printer -Name $name -DriverName 'Generic / Text Only' -PortName 'NUL:'`);
    }, 150_000);
    beforeEach(() => { invokePrinter('Pause'); }, 150_000);
    afterEach(() => { powershell('Get-PrintJob -PrinterName $name | Remove-PrintJob'); }, 150_000);
    afterAll(() => { powershell('Remove-Printer -Name $name'); }, 150_000);

    it('pausada: llega un solo trabajo, RAW y con los mismos bytes, y la caja dice que no respondió', async () => {
      const bytes = jobBytes(newOrderJob(sampleOrder(1, new Date()), { printTicket: true }));
      const { result, reading } = await real().send(name, bytes);
      expect(result).toBe('stuck');
      expect(reading).toMatchObject({ jobs: 1 });
      expect(reading!.printerStatus! & 1).toBe(1); // PRINTER_STATUS_PAUSED
      const queued = jobs();
      expect(queued).toEqual([{ Id: expect.any(Number), Datatype: 'RAW', Size: bytes.length, DocumentName: expect.stringMatching(/^Koko's POS [0-9a-f-]{36}$/) }]);
      const spooled = readFileSync(join(spool, `${String(queued[0]!.Id).padStart(5, '0')}.SPL`));
      expect(spooled.equals(bytes)).toBe(true);
    }, 150_000);

    it('cancelar borra lo de la caja y deja lo de otro programa', async () => {
      powershell("'ticket de la v2' | Out-Printer -Name $name");
      const other = jobs();
      expect(other).toHaveLength(1);
      await real().send(name, Buffer.from('uno'));
      await real().send(name, Buffer.from('dos'));
      expect(await real().status(name)).toMatchObject({ jobs: 2 });
      expect(await real().cancel(name)).toEqual({ found: 2, gone: true });
      expect(await real().status(name)).toMatchObject({ jobs: 0 });
      expect(jobs()).toEqual(other);
      expect(await real().cancel(name)).toEqual({ found: 0, gone: true });
    }, 240_000);

    it('sin pausa, el trabajo sale de la cola', async () => {
      invokePrinter('Resume');
      expect(await real(20_000).send(name, Buffer.from('hola'))).toMatchObject({ result: 'printed' });
      expect(await real().status(name)).toMatchObject({ jobs: 0 });
    }, 150_000);
  });
});
