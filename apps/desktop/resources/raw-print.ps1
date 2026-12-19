# Todo lo que la caja le pide a la cola de impresion de Windows (winspool): mandar, vigilar, revisar y cancelar.
# Lo llama main (src/main/devices/raw-print.ts) con stdio 'ignore': el desenlace es el codigo de salida y los detalles
# van en -ResultFile, un renglon clave=valor por dato.
# Este archivo va en ASCII puro: PowerShell 5.1 lee mal los acentos de un .ps1 sin BOM.
# El C# se compila con el compilador de .NET Framework: solo sintaxis de C# 5.
#
#   send    Manda -DataFile como un trabajo RAW llamado -DocName y lo vigila hasta -WaitMs.
#   status  Lee el estado de la impresora y cuantos trabajos que empiezan con -DocName siguen en la cola.
#   cancel  Borra los trabajos que empiezan con -DocName y espera hasta -WaitMs a que desaparezcan.
# Los trabajos se buscan por nombre y nunca por numero: Windows reutiliza los numeros y la cola es tambien de la v2.
#
#   0      send: salio de la cola; status: leido; cancel: ya no queda ninguno
#   1      error inesperado del script
#   2      no se pudo leer el archivo de datos
#   3      no se pudo compilar el puente a winspool (Add-Type)
#   10     send: sigue en la cola (o ya no se pudo mirar)
#   11     send: Windows marca un error en el trabajo
#   12     send: alguien lo borro desde Windows
#   13     cancel: sigue en la cola
#   N*100000 + E   fallo el paso N con el error E de Windows. E = 99999: otro error (no cabe en cinco cifras).
#          1 OpenPrinter  2 StartDocPrinter  3 StartPagePrinter  4 WritePrinter
#          5 se escribieron menos bytes  6 EndPagePrinter  7 EndDocPrinter
#          8 EnumJobs  9 GetPrinter  10 SetJob
param(
  [Parameter(Mandatory = $true)][ValidateSet('send', 'status', 'cancel')][string]$Action,
  [Parameter(Mandatory = $true)][string]$PrinterName,
  [Parameter(Mandatory = $true)][string]$DocName,
  [Parameter(Mandatory = $true)][string]$ResultFile,
  [string]$DataFile,
  [int]$WaitMs = 0
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$bytes = $null
if ($Action -eq 'send') {
  try {
    $bytes = [System.IO.File]::ReadAllBytes($DataFile)
  } catch {
    exit 2
  }
}

try {
  Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class KokosRawPrinter {
  [StructLayout(LayoutKind.Sequential)]
  public class DOCINFO {
    [MarshalAs(UnmanagedType.LPWStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPWStr)] public string pDatatype;
  }

  // JOB_INFO_1W. Submitted (SYSTEMTIME) son 16 bytes.
  [StructLayout(LayoutKind.Sequential)]
  public struct JOBINFO {
    public int JobId;
    public IntPtr pPrinterName;
    public IntPtr pMachineName;
    public IntPtr pUserName;
    public IntPtr pDocument;
    public IntPtr pDatatype;
    public IntPtr pStatus;
    public int Status;
    public int Priority;
    public int Position;
    public int TotalPages;
    public int PagesPrinted;
    public int Submitted1;
    public int Submitted2;
    public int Submitted3;
    public int Submitted4;
  }

  const int ERROR_INVALID_PARAMETER = 87;
  const int ERROR_INSUFFICIENT_BUFFER = 122;
  const int JOB_CONTROL_DELETE = 5;
  const int JOB_DELETING = 0x4 | 0x100;
  const int JOB_PRINTING = 0x10;
  // PRINTED y COMPLETE: ya se entrego a la impresora, aunque Windows conserve el trabajo en la lista.
  const int JOB_DONE = 0x80 | 0x1000;
  // ERROR, OFFLINE, PAPEROUT, BLOCKED_DEVQ y USER_INTERVENTION.
  const int JOB_TROUBLE = 0x2 | 0x20 | 0x40 | 0x200 | 0x400;
  const int POLL_MS = 250;

  [DllImport("winspool.drv", EntryPoint = "OpenPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern bool OpenPrinter(string name, out IntPtr printer, IntPtr defaults);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool ClosePrinter(IntPtr printer);
  [DllImport("winspool.drv", EntryPoint = "StartDocPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern int StartDocPrinter(IntPtr printer, int level, [In] DOCINFO info);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool EndDocPrinter(IntPtr printer);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool AbortPrinter(IntPtr printer);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool StartPagePrinter(IntPtr printer);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool EndPagePrinter(IntPtr printer);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool WritePrinter(IntPtr printer, byte[] data, int count, out int written);
  [DllImport("winspool.drv", EntryPoint = "EnumJobsW", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern bool EnumJobs(IntPtr printer, int first, int max, int level, IntPtr buffer, int size, out int needed, out int count);
  [DllImport("winspool.drv", EntryPoint = "SetJobW", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern bool SetJob(IntPtr printer, int job, int level, IntPtr info, int command);
  [DllImport("winspool.drv", EntryPoint = "GetPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern bool GetPrinter(IntPtr printer, int level, IntPtr buffer, int size, out int needed);

  // Lo que se escribe en el archivo de resultado.
  static int jobs = 0;
  static int jobStatus = 0;
  static int printerStatus = 0;
  static int attributes = 0;
  static bool printerRead = false;
  static long elapsed = 0;

  static int Code(int step, int error) {
    if (error < 0 || error > 99999) error = 99999;
    return step * 100000 + error;
  }
  static int Fail(int step) {
    return Code(step, Marshal.GetLastWin32Error());
  }

  public static int Send(string name, string doc, byte[] data, int waitMs, string resultFile) {
    IntPtr printer;
    if (!OpenPrinter(name, out printer, IntPtr.Zero)) return Fail(1);
    try {
      int result = WriteJob(printer, doc, data);
      if (result != 0) return result;
      // Ya esta en la cola: de aqui en adelante ningun problema puede decir que no se mando.
      try {
        result = Watch(printer, doc, waitMs);
        ReadPrinter(printer);
        Save(resultFile);
        return result;
      } catch (Exception) {
        return 10;
      }
    } finally {
      ClosePrinter(printer);
    }
  }

  public static int Status(string name, string doc, string resultFile) {
    IntPtr printer;
    if (!OpenPrinter(name, out printer, IntPtr.Zero)) return Fail(1);
    try {
      int result = ReadPrinter(printer);
      if (result != 0) return result;
      List<int> ids = new List<int>();
      result = FindJobs(printer, doc, ids);
      if (result != 0) return result;
      Save(resultFile);
      return 0;
    } finally {
      ClosePrinter(printer);
    }
  }

  public static int Cancel(string name, string doc, int waitMs, string resultFile) {
    IntPtr printer;
    if (!OpenPrinter(name, out printer, IntPtr.Zero)) return Fail(1);
    try {
      List<int> ids = new List<int>();
      int result = FindJobs(printer, doc, ids);
      if (result != 0) return result;
      int found = ids.Count;
      int refused = 0;
      foreach (int id in ids) {
        if (SetJob(printer, id, 0, IntPtr.Zero, JOB_CONTROL_DELETE)) continue;
        int error = Marshal.GetLastWin32Error();
        if (error != ERROR_INVALID_PARAMETER) refused = Code(10, error); // 87: salio justo antes
      }
      Stopwatch clock = Stopwatch.StartNew();
      while (true) {
        result = FindJobs(printer, doc, ids);
        if (result != 0) return result;
        if (ids.Count == 0 || refused != 0 || clock.ElapsedMilliseconds >= waitMs) break;
        Thread.Sleep(POLL_MS);
      }
      int left = ids.Count;
      elapsed = clock.ElapsedMilliseconds;
      ReadPrinter(printer);
      jobs = found;
      Save(resultFile);
      if (left == 0) return 0;
      return refused != 0 ? refused : 13;
    } finally {
      ClosePrinter(printer);
    }
  }

  static int WriteJob(IntPtr printer, string doc, byte[] data) {
    DOCINFO info = new DOCINFO();
    info.pDocName = doc;
    info.pOutputFile = null;
    info.pDatatype = "RAW";
    if (StartDocPrinter(printer, 1, info) == 0) return Fail(2);
    int result = WritePage(printer, data);
    if (result == 0 && !EndDocPrinter(printer)) result = Fail(7);
    // Si algo fallo, que no quede medio ticket en la cola.
    if (result != 0) AbortPrinter(printer);
    return result;
  }

  static int WritePage(IntPtr printer, byte[] data) {
    if (!StartPagePrinter(printer)) return Fail(3);
    int written;
    if (!WritePrinter(printer, data, data.Length, out written)) return Fail(4);
    if (written != data.Length) return 5 * 100000;
    if (!EndPagePrinter(printer)) return Fail(6);
    return 0;
  }

  static int Watch(IntPtr printer, string doc, int waitMs) {
    Stopwatch clock = Stopwatch.StartNew();
    List<int> ids = new List<int>();
    int troubled = 0;
    bool removed = false;
    while (true) {
      int result = FindJobs(printer, doc, ids);
      elapsed = clock.ElapsedMilliseconds;
      if (result != 0) return 10;
      if (ids.Count == 0) return removed ? 12 : 0;
      // Un trabajo que termina bien tambien puede verse un momento como "eliminando": solo cuenta si nunca empezo.
      removed = (jobStatus & JOB_DELETING) != 0 && (jobStatus & JOB_PRINTING) == 0;
      troubled = (jobStatus & JOB_TROUBLE) != 0 ? troubled + 1 : 0;
      if (troubled >= 2) return 11;
      if (clock.ElapsedMilliseconds >= waitMs) return 10;
      Thread.Sleep(POLL_MS);
    }
  }

  // Los trabajos de la caja que aun no se entregan a la impresora. Deja su estado en jobs y jobStatus.
  static int FindJobs(IntPtr printer, string doc, List<int> ids) {
    ids.Clear();
    int status = 0;
    int size = 0;
    int needed;
    int count;
    IntPtr buffer = IntPtr.Zero;
    try {
      while (!EnumJobs(printer, 0, 10000, 1, buffer, size, out needed, out count)) {
        int error = Marshal.GetLastWin32Error();
        if (error != ERROR_INSUFFICIENT_BUFFER || needed <= size) return Code(8, error);
        if (buffer != IntPtr.Zero) Marshal.FreeHGlobal(buffer);
        buffer = IntPtr.Zero;
        size = needed + 4096; // por si entra otro trabajo entre las dos llamadas
        buffer = Marshal.AllocHGlobal(size);
      }
      int step = Marshal.SizeOf(typeof(JOBINFO));
      for (int i = 0; i < count; i++) {
        JOBINFO job = (JOBINFO)Marshal.PtrToStructure(new IntPtr(buffer.ToInt64() + (long)i * step), typeof(JOBINFO));
        string document = job.pDocument == IntPtr.Zero ? "" : Marshal.PtrToStringUni(job.pDocument);
        if (!document.StartsWith(doc, StringComparison.Ordinal)) continue;
        if ((job.Status & JOB_DONE) != 0) continue;
        ids.Add(job.JobId);
        status |= job.Status;
      }
    } finally {
      if (buffer != IntPtr.Zero) Marshal.FreeHGlobal(buffer);
    }
    jobs = ids.Count;
    if (ids.Count > 0) jobStatus = status; // si ya salio, queda lo ultimo que se vio
    return 0;
  }

  static int ReadPrinter(IntPtr printer) {
    int size = 65536;
    int needed;
    IntPtr buffer = Marshal.AllocHGlobal(size);
    try {
      if (!GetPrinter(printer, 6, buffer, size, out needed)) return Fail(9);
      printerStatus = Marshal.ReadInt32(buffer);
      if (!GetPrinter(printer, 5, buffer, size, out needed)) return Fail(9);
      attributes = Marshal.ReadInt32(buffer, 2 * IntPtr.Size); // PRINTER_INFO_5: dos textos y los atributos
      printerRead = true;
      return 0;
    } finally {
      Marshal.FreeHGlobal(buffer);
    }
  }

  static void Save(string file) {
    StringBuilder text = new StringBuilder();
    text.Append("jobs=").Append(jobs).Append('\n');
    text.Append("jobStatus=").Append((uint)jobStatus).Append('\n');
    if (printerRead) {
      text.Append("printerStatus=").Append((uint)printerStatus).Append('\n');
      text.Append("attributes=").Append((uint)attributes).Append('\n');
    }
    text.Append("ms=").Append(elapsed).Append('\n');
    File.WriteAllText(file, text.ToString(), Encoding.ASCII);
  }
}
'@
} catch {
  exit 3
}

try {
  switch ($Action) {
    'send' { $code = [KokosRawPrinter]::Send($PrinterName, $DocName, $bytes, $WaitMs, $ResultFile) }
    'status' { $code = [KokosRawPrinter]::Status($PrinterName, $DocName, $ResultFile) }
    'cancel' { $code = [KokosRawPrinter]::Cancel($PrinterName, $DocName, $WaitMs, $ResultFile) }
  }
} catch {
  exit 1
}
exit $code
