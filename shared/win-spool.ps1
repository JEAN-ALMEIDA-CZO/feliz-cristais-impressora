# Fala com a fila de impressão do Windows em modo direto (RAW).
# Cada linha que entra e que sai é um JSON em base64: {id, op, ...} -> {id, r} ou {id, error}.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class AcendiaSpool {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFO { [MarshalAs(UnmanagedType.LPWStr)] public string pDocName; [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile; [MarshalAs(UnmanagedType.LPWStr)] public string pDataType; }
  [DllImport("winspool.drv", EntryPoint = "OpenPrinterW", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool OpenPrinter(string name, out IntPtr h, IntPtr def);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", EntryPoint = "StartDocPrinterW", CharSet = CharSet.Unicode, SetLastError = true)] static extern int StartDocPrinter(IntPtr h, int level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFO d);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool WritePrinter(IntPtr h, byte[] data, int count, out int written);
  [DllImport("winspool.drv", EntryPoint = "GetJobW", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool GetJob(IntPtr h, int job, int level, IntPtr buf, int size, out int needed);
  [DllImport("winspool.drv", EntryPoint = "SetJobW", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool SetJob(IntPtr h, int job, int level, IntPtr buf, int command);
  static IntPtr Open(string name) { IntPtr h; if (!OpenPrinter(name, out h, IntPtr.Zero)) throw new Win32Exception(Marshal.GetLastWin32Error()); return h; }
  public static int Send(string printer, string title, byte[] data) {
    IntPtr h = Open(printer);
    try {
      var d = new DOCINFO(); d.pDocName = title; d.pDataType = "RAW";
      int job = StartDocPrinter(h, 1, d);
      if (job == 0) throw new Win32Exception(Marshal.GetLastWin32Error());
      try {
        if (!StartPagePrinter(h)) throw new Win32Exception(Marshal.GetLastWin32Error());
        int at = 0;
        while (at < data.Length) {
          int n = Math.Min(16384, data.Length - at), w; var part = new byte[n]; Buffer.BlockCopy(data, at, part, 0, n);
          if (!WritePrinter(h, part, n, out w) || w <= 0) throw new Win32Exception(Marshal.GetLastWin32Error());
          at += w;
        }
        EndPagePrinter(h);
      } finally { EndDocPrinter(h); }
      return job;
    } finally { ClosePrinter(h); }
  }
  public static int Status(string printer, int job) {
    IntPtr h = Open(printer);
    try {
      int need; GetJob(h, job, 1, IntPtr.Zero, 0, out need);
      if (need <= 0) return -1;
      IntPtr b = Marshal.AllocHGlobal(need);
      try { return GetJob(h, job, 1, b, need, out need) ? Marshal.ReadInt32(b, IntPtr.Size == 8 ? 56 : 28) : -1; } finally { Marshal.FreeHGlobal(b); }
    } finally { ClosePrinter(h); }
  }
  public static void Cancel(string printer, int job) { IntPtr h = Open(printer); try { SetJob(h, job, 0, IntPtr.Zero, 5); } finally { ClosePrinter(h); } }
}
'@
$utf8 = New-Object System.Text.UTF8Encoding($false)
while ($null -ne ($line = [Console]::In.ReadLine())) {
  if ($line.Trim() -eq '') { continue }
  $out = @{}
  try {
    $m = $utf8.GetString([Convert]::FromBase64String($line)) | ConvertFrom-Json
    $out.id = $m.id
    switch ($m.op) {
      'list' {
        $out.r = @(Get-WmiObject Win32_Printer | ForEach-Object { @{ name = $_.Name; driver = $_.DriverName; port = $_.PortName; offline = [bool]$_.WorkOffline; err = [int]$_.DetectedErrorState; status = [int]$_.PrinterStatus; main = [bool]$_.Default } })
      }
      'raw' { $out.r = [AcendiaSpool]::Send($m.printer, $m.title, [Convert]::FromBase64String($m.data)) }
      'job' { $out.r = [AcendiaSpool]::Status($m.printer, [int]$m.job) }
      'cancel' { [AcendiaSpool]::Cancel($m.printer, [int]$m.job); $out.r = $true }
      default { throw 'Pedido desconhecido.' }
    }
  } catch { $out.error = $_.Exception.Message }
  $json = ConvertTo-Json -InputObject $out -Compress -Depth 5
  [Console]::Out.WriteLine([Convert]::ToBase64String($utf8.GetBytes($json)))
  [Console]::Out.Flush()
}
