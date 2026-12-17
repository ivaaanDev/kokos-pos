# Manda un archivo de bytes ESC/POS a una impresora de Windows por winspool, con datatype RAW.
# Lo llama main (src/main/devices/raw-print.ts) con stdio 'ignore': el resultado es SOLO el codigo de salida.
# Este archivo va en ASCII puro: PowerShell 5.1 lee mal los acentos de un .ps1 sin BOM.
#
#   0      enviado
#   1      error inesperado del script
#   2      no se pudo leer el archivo de datos
#   3      no se pudo compilar el puente a winspool (Add-Type)
#   N*100000 + E   fallo el paso N con el error E de Windows. E = 99999: otro error (no cabe en cinco cifras).
#          1 OpenPrinter  2 StartDocPrinter  3 StartPagePrinter  4 WritePrinter
#          5 se escribieron menos bytes  6 EndPagePrinter  7 EndDocPrinter
param(
  [Parameter(Mandatory = $true)][string]$PrinterName,
  [Parameter(Mandatory = $true)][string]$DataFile
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

try {
  $bytes = [System.IO.File]::ReadAllBytes($DataFile)
} catch {
  exit 2
}

try {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class KokosRawPrinter {
  [StructLayout(LayoutKind.Sequential)]
  public class DOCINFO {
    [MarshalAs(UnmanagedType.LPWStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPWStr)] public string pDatatype;
  }

  [DllImport("winspool.drv", EntryPoint = "OpenPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern bool OpenPrinter(string name, out IntPtr printer, IntPtr defaults);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool ClosePrinter(IntPtr printer);
  [DllImport("winspool.drv", EntryPoint = "StartDocPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern int StartDocPrinter(IntPtr printer, int level, [In] DOCINFO info);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool EndDocPrinter(IntPtr printer);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool StartPagePrinter(IntPtr printer);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool EndPagePrinter(IntPtr printer);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool WritePrinter(IntPtr printer, byte[] data, int count, out int written);

  static int Fail(int step) {
    int error = Marshal.GetLastWin32Error();
    if (error < 0 || error > 99999) error = 99999;
    return step * 100000 + error;
  }

  public static int Send(string name, byte[] data) {
    IntPtr printer;
    if (!OpenPrinter(name, out printer, IntPtr.Zero)) return Fail(1);
    try {
      DOCINFO info = new DOCINFO();
      info.pDocName = "Koko's POS";
      info.pOutputFile = null;
      info.pDatatype = "RAW";
      if (StartDocPrinter(printer, 1, info) == 0) return Fail(2);
      int result = WritePage(printer, data);
      if (!EndDocPrinter(printer) && result == 0) result = Fail(7);
      return result;
    } finally {
      ClosePrinter(printer);
    }
  }

  static int WritePage(IntPtr printer, byte[] data) {
    if (!StartPagePrinter(printer)) return Fail(3);
    int written;
    if (!WritePrinter(printer, data, data.Length, out written)) return Fail(4);
    if (written != data.Length) return 5 * 100000;
    if (!EndPagePrinter(printer)) return Fail(6);
    return 0;
  }
}
'@
} catch {
  exit 3
}

try {
  $code = [KokosRawPrinter]::Send($PrinterName, $bytes)
} catch {
  exit 1
}
exit $code
