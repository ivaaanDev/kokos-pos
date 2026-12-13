// TEMPORAL: diagnóstico del runner de Windows. Se borra en el siguiente commit.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { it } from 'vitest';
import { powershellPath, rawPrintArgs } from './raw-print';

it.runIf(process.platform === 'win32' && process.env['CI'])('diagnóstico', () => {
  const ps = (c: string) => {
    const r = spawnSync(powershellPath(), ['-NoProfile', '-NonInteractive', '-Command', c], { encoding: 'utf8', timeout: 100_000 });
    return `[${r.status}] ${r.stdout}${r.stderr}`.trim();
  };
  const out: string[] = [];
  const dir = mkdtempSync(join(process.env['RUNNER_TEMP'] ?? tmpdir(), 'diag-'));
  const data = join(dir, 'datos.bin');
  writeFileSync(data, 'HOLA IMPRESORA\n');
  out.push(ps('wevtutil sl Microsoft-Windows-PrintService/Operational /e:true; Get-Service Spooler | Format-List Status; Get-Printer | Format-Table Name, DriverName, PortName, PrinterStatus -AutoSize | Out-String -Width 200'));
  out.push(ps("Add-PrinterDriver -Name 'Generic / Text Only'"));
  const file = join(dir, 'salida.prn');
  for (const [i, [port, pause]] of ([['LPT1:', true], ['FILE:', true], [file, false], ['NUL:', true]] as const).entries()) {
    const name = `Diag ${i}`;
    out.push(`######## ${name} ${port} pausada=${pause}`);
    out.push(ps(`if (-not (Get-PrinterPort -Name '${port}' -ErrorAction SilentlyContinue)) { Add-PrinterPort -Name '${port}' }; Add-Printer -Name '${name}' -DriverName 'Generic / Text Only' -PortName '${port}'`));
    if (pause) out.push(ps(`(Get-CimInstance Win32_Printer | Where-Object Name -eq '${name}' | Invoke-CimMethod -MethodName Pause).ReturnValue`));
    const r = spawnSync(powershellPath(), rawPrintArgs(resolve(__dirname, '../../../resources/raw-print.ps1'), name, data), { encoding: 'utf8', timeout: 60_000 });
    out.push(`script: ${r.status} ${r.stdout}${r.stderr}`);
    out.push(ps(`Get-PrintJob -PrinterName '${name}' | Format-List * | Out-String -Width 200; Get-CimInstance Win32_PrintJob | Format-List Name, DataType, Size, JobStatus; Get-Printer -Name '${name}' | Format-List Name, PrinterStatus, JobCount, KeepPrintedJobs; Start-Sleep 3; Get-ChildItem "$env:SystemRoot\\System32\\spool\\PRINTERS", '${dir}' | Format-Table FullName, Length -AutoSize | Out-String -Width 200`));
  }
  out.push(ps('Get-WinEvent -LogName Microsoft-Windows-PrintService/Operational, Microsoft-Windows-PrintService/Admin -ErrorAction SilentlyContinue | Sort-Object TimeCreated | ForEach-Object { "$($_.TimeCreated.ToString("HH:mm:ss.fff")) $($_.Id) $($_.Message)" }'));
  console.log(`DIAG-INICIO\n${out.join('\n')}\nDIAG-FIN`);
  void execFileSync;
}, 600_000);
