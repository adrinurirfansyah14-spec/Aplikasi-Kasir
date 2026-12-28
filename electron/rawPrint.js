const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const PS_RAW_PRINT_SCRIPT = `
$ErrorActionPreference = 'Stop'
$printerName = $env:RAW_PRINTER_NAME
$filePath = $env:RAW_PRINT_FILE

if ([string]::IsNullOrWhiteSpace($printerName)) {
  throw 'Nama printer tidak boleh kosong.'
}
if ([string]::IsNullOrWhiteSpace($filePath) -or -not (Test-Path -LiteralPath $filePath)) {
  throw 'File data RAW ESC/POS tidak ditemukan.'
}

$code = @"
using System;
using System.IO;
using System.Runtime.InteropServices;

public class RawPrinterHelper {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public class DOCINFOW {
        [MarshalAs(UnmanagedType.LPWStr)] public string pDocName;
        [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile;
        [MarshalAs(UnmanagedType.LPWStr)] public string pDataType;
    }

    [DllImport("winspool.drv", EntryPoint = "OpenPrinterW", SetLastError = true, CharSet = CharSet.Unicode, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool OpenPrinter(string szPrinter, out IntPtr hPrinter, IntPtr pd);

    [DllImport("winspool.drv", EntryPoint = "ClosePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool ClosePrinter(IntPtr hPrinter);

    [DllImport("winspool.drv", EntryPoint = "StartDocPrinterW", SetLastError = true, CharSet = CharSet.Unicode, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool StartDocPrinter(IntPtr hPrinter, int level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFOW di);

    [DllImport("winspool.drv", EntryPoint = "EndDocPrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool EndDocPrinter(IntPtr hPrinter);

    [DllImport("winspool.drv", EntryPoint = "StartPagePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool StartPagePrinter(IntPtr hPrinter);

    [DllImport("winspool.drv", EntryPoint = "EndPagePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool EndPagePrinter(IntPtr hPrinter);

    [DllImport("winspool.drv", EntryPoint = "WritePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, int dwCount, out int dwWritten);

    public static string SendBytesToPrinter(string szPrinterName, byte[] bytes) {
        IntPtr hPrinter = IntPtr.Zero;
        IntPtr pUnmanagedBytes = IntPtr.Zero;
        DOCINFOW di = new DOCINFOW();
        di.pDocName = "Aplikasi Kasir Receipt";
        di.pDataType = "RAW";

        bool docStarted = false;
        bool pageStarted = false;

        try {
            if (!OpenPrinter(szPrinterName, out hPrinter, IntPtr.Zero)) {
                int err = Marshal.GetLastWin32Error();
                return "OpenPrinter failed (Win32 error " + err + ")";
            }
            if (!StartDocPrinter(hPrinter, 1, di)) {
                int err = Marshal.GetLastWin32Error();
                return "StartDocPrinter failed (Win32 error " + err + ")";
            }
            docStarted = true;

            if (!StartPagePrinter(hPrinter)) {
                int err = Marshal.GetLastWin32Error();
                return "StartPagePrinter failed (Win32 error " + err + ")";
            }
            pageStarted = true;

            pUnmanagedBytes = Marshal.AllocCoTaskMem(bytes.Length);
            Marshal.Copy(bytes, 0, pUnmanagedBytes, bytes.Length);

            int dwWritten = 0;
            bool ok = WritePrinter(hPrinter, pUnmanagedBytes, bytes.Length, out dwWritten);
            if (!ok) {
                int err = Marshal.GetLastWin32Error();
                return "WritePrinter failed (Win32 error " + err + ")";
            }
            if (dwWritten != bytes.Length) {
                return "Incomplete write (" + dwWritten + "/" + bytes.Length + " bytes)";
            }

            return "OK";
        } finally {
            if (pUnmanagedBytes != IntPtr.Zero) {
                Marshal.FreeCoTaskMem(pUnmanagedBytes);
            }
            if (pageStarted && hPrinter != IntPtr.Zero) {
                EndPagePrinter(hPrinter);
            }
            if (docStarted && hPrinter != IntPtr.Zero) {
                EndDocPrinter(hPrinter);
            }
            if (hPrinter != IntPtr.Zero) {
                ClosePrinter(hPrinter);
            }
        }
    }
}
"@

if (-not ("RawPrinterHelper" -as [type])) {
  Add-Type -TypeDefinition $code -Language CSharp
}

[byte[]]$rawBytes = [System.IO.File]::ReadAllBytes($filePath)
$result = [RawPrinterHelper]::SendBytesToPrinter($printerName, $rawBytes)
if ($result -ne 'OK') {
  throw $result
}
Write-Output 'OK'
`;

/**
 * Send raw ESC/POS bytes directly to a Windows printer via PowerShell + winspool.drv.
 * Uses a temporary .bin file in os.tmpdir() and deletes it inside finally.
 * @param {string} printerName
 * @param {Buffer|Uint8Array} buffer
 * @returns {Promise<{ success: boolean, failureReason: string, printerName: string }>}
 */
async function sendRawToPrinter(printerName, buffer) {
  if (!printerName) {
    return {
      success: false,
      failureReason: 'Nama printer tidak tersedia',
      printerName: null,
    };
  }

  if (process.platform !== 'win32') {
    return {
      success: false,
      failureReason: 'Cetak RAW ESC/POS via winspool.drv hanya didukung di Windows',
      printerName,
    };
  }

  const data = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  if (data.length === 0) {
    return {
      success: false,
      failureReason: 'Data ESC/POS kosong',
      printerName,
    };
  }

  const uniqueName = `kasir-raw-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.bin`;
  const tempBinPath = path.join(os.tmpdir(), uniqueName);

  try {
    fs.writeFileSync(tempBinPath, data);

    const execResult = await new Promise((resolve) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS_RAW_PRINT_SCRIPT],
        {
          windowsHide: true,
          timeout: 20000,
          maxBuffer: 1024 * 1024,
          env: {
            ...process.env,
            RAW_PRINTER_NAME: printerName,
            RAW_PRINT_FILE: tempBinPath,
          },
        },
        (error, stdout, stderr) => {
          if (error) {
            const rawDetail = (stderr || stdout || error.message || 'Gagal menjalankan PowerShell').toString().trim();
            const firstLine = rawDetail.split(/\r?\n/)[0].trim() || rawDetail;
            resolve({ success: false, failureReason: firstLine });
            return;
          }
          const out = (stdout || '').toString().trim();
          if (out.includes('OK')) {
            resolve({ success: true, failureReason: '' });
          } else {
            const detail = (stderr || out || 'Respon spooler tidak valid').toString().trim();
            resolve({ success: false, failureReason: detail });
          }
        }
      );
    });

    return {
      success: execResult.success,
      failureReason: execResult.failureReason,
      printerName,
    };
  } catch (err) {
    return {
      success: false,
      failureReason: err?.message || 'Gagal menulis file sementara cetak RAW',
      printerName,
    };
  } finally {
    try {
      if (fs.existsSync(tempBinPath)) {
        fs.unlinkSync(tempBinPath);
      }
    } catch {
      // Ignore cleanup errors
    }
  }
}

module.exports = { sendRawToPrinter };
