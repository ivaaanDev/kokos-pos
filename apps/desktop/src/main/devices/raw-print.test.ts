import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { describeExit, powershellPath, printRaw, rawPrintArgs, type RawPrintDeps, type Spawn } from './raw-print';
import { testTicketBytes } from './test-ticket';

const SCRIPT = resolve(__dirname, '../../../resources/raw-print.ps1');
const ODD_NAMES = [`Koko's "80 mm"`, 'POS 80; calc', '$(calc)', '`calc`', '\\\\PC-CAJA\\POS 80', 'Ticket & Cocina | 1'];

let root: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'pos-print-')); });
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

describe('argumentos del script', () => {
  it.each(ODD_NAMES)('el nombre %s va completo, en un solo argumento', (name) => {
    const args = rawPrintArgs('C:\\app\\raw-print.ps1', name, 'C:\\datos\\a b.bin');
    expect(args.slice(args.indexOf('-File'))).toEqual(['-File', 'C:\\app\\raw-print.ps1', '-PrinterName', name, '-DataFile', 'C:\\datos\\a b.bin']);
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
});

describe('código de salida', () => {
  it('separa el paso y el error de Windows', () => {
    expect(describeExit(101_801)).toBe('No se pudo abrir la impresora (error de Windows 1801).');
    expect(describeExit(400_005)).toBe('No se pudieron mandar los datos (error de Windows 5).');
    expect(describeExit(500_000)).toBe('Los datos se mandaron incompletos.');
  });

  it('un error que no cabe en cinco cifras es «otro error» y conserva su paso', () => {
    expect(describeExit(299_999)).toBe('Windows no aceptó el trabajo (otro error de Windows).');
  });

  it('los fallos del script y los desconocidos dicen su código', () => {
    expect(describeExit(3)).toContain('antivirus');
    expect(describeExit(77)).toBe('PowerShell terminó con un error (código 77).');
    expect(describeExit(0xc0000005)).toContain(String(0xc0000005));
  });
});

describe('printRaw', () => {
  const BYTES = Buffer.from([0x1b, 0x40, 0xa4]);
  const spawned: Array<{ command: string; args: readonly string[]; options: SpawnOptions; data: Buffer }> = [];
  const kill = vi.fn();

  /** Un proceso de mentira que, al «arrancar», ya puede leer el archivo de datos. */
  const fakeSpawn = (finish: (child: EventEmitter) => void): Spawn => (command, args, options) => {
    const child = Object.assign(new EventEmitter(), { kill });
    spawned.push({ command, args, options, data: readFileSync(args.at(-1)!) });
    setImmediate(() => finish(child));
    return child as unknown as ChildProcess;
  };
  const deps = (finish: (child: EventEmitter) => void, extra: Partial<RawPrintDeps> = {}): RawPrintDeps => ({
    script: SCRIPT,
    tempDir: join(root, 'impresion'),
    onCleanupError: (err) => { throw err; },
    platform: 'win32',
    spawn: fakeSpawn(finish),
    ...extra,
  });
  beforeEach(() => { spawned.length = 0; kill.mockReset(); });
  afterEach(() => expect(existsSync(join(root, 'impresion'))).toBe(false)); // en todos los casos se borra

  it('código 0: manda los bytes exactos, sin pipes ni shell', async () => {
    await printRaw('POS80', BYTES, deps((child) => child.emit('exit', 0, null)));
    expect(spawned).toHaveLength(1);
    expect(spawned[0]).toMatchObject({ command: powershellPath(), options: { stdio: 'ignore', shell: false, windowsHide: true } });
    expect(spawned[0]?.data).toEqual(BYTES);
  });

  it('código con error: lo explica', async () => {
    await expect(printRaw('POS80', BYTES, deps((child) => child.emit('exit', 101_801, null))))
      .rejects.toMatchObject({ reason: 'salida 101801', message: 'No se pudo abrir la impresora (error de Windows 1801).' });
  });

  it('PowerShell no arranca', async () => {
    const err = Object.assign(new Error('spawn'), { code: 'ENOENT' });
    await expect(printRaw('POS80', BYTES, deps((child) => child.emit('error', err)))).rejects.toMatchObject({ reason: 'arranque ENOENT' });
  });

  it('si se pasa del tiempo, lo mata y no espera más', async () => {
    await expect(printRaw('POS80', BYTES, deps(() => undefined, { timeoutMs: 30 }))).rejects.toMatchObject({ reason: 'tiempo' });
    expect(kill).toHaveBeenCalledTimes(1);
  });

  it('limpia también lo que dejó un apagón', async () => {
    mkdirSync(join(root, 'impresion'));
    writeFileSync(join(root, 'impresion', 'prueba-vieja.bin'), 'x');
    await printRaw('POS80', BYTES, deps((child) => child.emit('exit', 0, null)));
  });

  it('fuera de Windows no arranca nada', async () => {
    await expect(printRaw('POS80', BYTES, deps(() => undefined, { platform: 'linux' }))).rejects.toMatchObject({ reason: 'plataforma' });
    expect(spawned).toHaveLength(0);
  });
});

// Lo único que corre el script de verdad. En Fedora no hay PowerShell: esto lo prueba el CI.
describe.runIf(process.platform === 'win32')('raw-print.ps1 en Windows', () => {
  const real = (): RawPrintDeps => ({ script: SCRIPT, tempDir: join(root, 'impresion'), onCleanupError: (err) => { throw err; }, timeoutMs: 60_000 });

  it.each(ODD_NAMES)('una impresora que no existe (%s): compila, recibe el nombre y falla al abrirla', async (name) => {
    await expect(printRaw(name, Buffer.from('x'), real())).rejects.toMatchObject({ reason: expect.stringMatching(/^salida 1\d{5}$/) });
  }, 90_000);

  // Crea una impresora en la PC: solo en el CI, nunca en la de alguien. Está pausada: el trabajo se queda en la cola de
  // Windows y ahí se lee tal como llegó. Puerto NUL: y no FILE:, que imprime de inmediato aunque esté pausada.
  describe.runIf(process.env['CI'])('con una impresora pausada', () => {
    const name = "Koko's 80 mm (CI)";
    const spool = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'spool', 'PRINTERS');
    const powershell = (command: string) =>
      execFileSync(powershellPath(), ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'; $name = 'Koko''s 80 mm (CI)'; ${command}`], { encoding: 'utf8', timeout: 120_000 });

    beforeAll(() => {
      powershell(`Add-PrinterDriver -Name 'Generic / Text Only'
        if (-not (Get-PrinterPort -Name 'NUL:' -ErrorAction SilentlyContinue)) { Add-PrinterPort -Name 'NUL:' }
        Add-Printer -Name $name -DriverName 'Generic / Text Only' -PortName 'NUL:'
        $paused = Get-CimInstance Win32_Printer | Where-Object Name -eq $name | Invoke-CimMethod -MethodName Pause
        if ($paused.ReturnValue -ne 0) { throw "Pause: $($paused.ReturnValue)" }`);
    }, 150_000);
    afterAll(() => {
      powershell('Get-PrintJob -PrinterName $name | Remove-PrintJob; Remove-Printer -Name $name');
    }, 150_000);

    it('llega un solo trabajo, RAW y con los mismos bytes', async () => {
      const bytes = testTicketBytes(new Date());
      await printRaw(name, bytes, real());
      const jobs = JSON.parse(powershell('ConvertTo-Json -InputObject @(Get-PrintJob -PrinterName $name | Select-Object Id, Datatype, Size, DocumentName)')) as Array<{ Id: number }>;
      expect(jobs).toEqual([{ Id: expect.any(Number), Datatype: 'RAW', Size: bytes.length, DocumentName: "Koko's POS" }]);
      const spooled = readFileSync(join(spool, `${String(jobs[0]!.Id).padStart(5, '0')}.SPL`));
      expect(spooled.equals(bytes)).toBe(true);
    }, 120_000);
  });
});
