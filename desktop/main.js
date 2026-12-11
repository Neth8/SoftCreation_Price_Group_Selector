const { app, BrowserWindow, ipcMain, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const { spawn } = require('child_process');

let mainWindow = null;
let staticServer = null;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.pdf': 'application/pdf',
};

function getWwwDir() {
  const localWww = path.join(__dirname, 'www');
  if (fs.existsSync(path.join(localWww, 'index.html'))) return localWww;
  const parentWww = path.join(__dirname, '..', 'www');
  if (fs.existsSync(path.join(parentWww, 'index.html'))) return parentWww;
  return path.join(__dirname, '..');
}

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const rootDir = getWwwDir();
    const server = http.createServer((req, res) => {
      try {
        const cleanUrl = (req.url || '/').split('?')[0].split('#')[0];
        let rel = decodeURIComponent(cleanUrl === '/' ? '/index.html' : cleanUrl);
        rel = rel.replace(/^\/+/, '');
        const filePath = path.normalize(path.join(rootDir, rel));
        if (!filePath.startsWith(path.normalize(rootDir))) {
          res.writeHead(403);
          return res.end('Forbidden');
        }
        fs.stat(filePath, (err, stat) => {
          if (err || !stat.isFile()) {
            res.writeHead(404);
            return res.end('Not Found');
          }
          const ext = path.extname(filePath).toLowerCase();
          res.writeHead(200, {
            'Content-Type': MIME[ext] || 'application/octet-stream',
            'Cache-Control': 'no-cache',
          });
          fs.createReadStream(filePath).pipe(res);
        });
      } catch (e) {
        res.writeHead(500);
        res.end('Internal Error');
      }
    });

    server.on('error', (err) => {
      if (err && err.code === 'EADDRINUSE') {
        server.listen(0, '127.0.0.1', () => {
          staticServer = server;
          resolve(server.address().port);
        });
      } else {
        reject(err);
      }
    });

    // Preferred fixed port so localStorage / IndexedDB origin stays identical across updates
    server.listen(48721, '127.0.0.1', () => {
      staticServer = server;
      resolve(server.address().port);
    });
  });
}

function createWindow(port) {
  Menu.setApplicationMenu(null);
  const iconPath = path.join(__dirname, 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'SoftCreation SPGS',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: '#f4f7f8',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.maximize();
  mainWindow.loadURL(`http://127.0.0.1:${port}/index.html`);

  // Handle all PDF / Image / Blob / Data-URL downloads cleanly to Windows Downloads folder
  mainWindow.webContents.session.on('will-download', (_event, item) => {
    try {
      const downloadsDir = app.getPath('downloads');
      const rawName = String(item.getFilename() || 'SoftCreation_Download.pdf').replace(/[<>:"/\\|?*]/g, '_');
      const ext = path.extname(rawName);
      const base = path.basename(rawName, ext);
      let savePath = path.join(downloadsDir, rawName);
      let n = 1;
      while (fs.existsSync(savePath) && n < 200) {
        savePath = path.join(downloadsDir, `${base} (${n})${ext}`);
        n++;
      }
      item.setSavePath(savePath);
      item.once('done', (_e, state) => {
        if (state === 'completed') {
          try {
            mainWindow?.webContents?.executeJavaScript(
              `if(typeof toast==='function')toast('Saved to Downloads: ${path.basename(savePath).replace(/'/g, "\\'")}');`
            );
          } catch (_) {}
          try {
            shell.openPath(savePath);
          } catch (_) {}
        }
      });
    } catch (err) {
      console.error('Desktop download handler error:', err);
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url && /^https?:\/\//i.test(url) && !url.startsWith(`http://127.0.0.1:${port}`)) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function downloadFile(url, destPath, onProgress, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    if (redirectCount > 8) return reject(new Error('Too many redirects'));
    const client = url.startsWith('https:') ? https : http;
    const req = client.get(
      url,
      { headers: { 'User-Agent': 'SoftCreation-SPGS-Desktop-Updater' } },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          const nextUrl = new URL(res.headers.location, url).toString();
          return downloadFile(nextUrl, destPath, onProgress, redirectCount + 1).then(resolve, reject);
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`Download failed (HTTP ${res.statusCode})`));
        }
        const total = parseInt(res.headers['content-length'] || '0', 10) || 0;
        let received = 0;
        let lastEmit = 0;
        const file = fs.createWriteStream(destPath);
        res.on('data', (chunk) => {
          received += chunk.length;
          const now = Date.now();
          if (now - lastEmit > 120 || received === total) {
            lastEmit = now;
            const percent = total > 0 ? Math.min(99, Math.round((received / total) * 100)) : 0;
            onProgress({
              percent,
              mbDone: (received / (1024 * 1024)).toFixed(1),
              mbTotal: total > 0 ? (total / (1024 * 1024)).toFixed(1) : '?',
            });
          }
        });
        res.pipe(file);
        file.on('finish', () => {
          file.close(() => resolve(destPath));
        });
        file.on('error', (err) => {
          fs.unlink(destPath, () => reject(err));
        });
      }
    );
    req.on('error', (err) => reject(err));
  });
}

ipcMain.handle('spgs-updater:get-version', () => app.getVersion());

ipcMain.handle('spgs-printer:list', async () => {
  if (!mainWindow || mainWindow.isDestroyed()) return [];
  const list = await mainWindow.webContents.getPrintersAsync();
  return (Array.isArray(list) ? list : []).map((p) => ({
    name: p.name,
    displayName: p.displayName || p.name,
    description: p.description || '',
    status: p.status,
    isDefault: !!p.isDefault,
  }));
});

function sendRawToWindowsPrinter(printerName, buffer, docName = 'SoftCreation Label') {
  return new Promise((resolve, reject) => {
    if (!printerName) return reject(new Error('No printer selected'));
    const tmpBin = path.join(os.tmpdir(), `spgs_raw_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.bin`);
    const tmpPs = path.join(os.tmpdir(), `spgs_raw_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.ps1`);
    fs.writeFileSync(tmpBin, buffer);

    const safePrinter = String(printerName).replace(/'/g, "''");
    const safeDoc = String(docName || 'SoftCreation Raw Print').replace(/'/g, "''");
    const safeBin = tmpBin.replace(/'/g, "''");

    const psCode = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.IO;
using System.Runtime.InteropServices;

public class SpgsRawPrinter {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFOA {
    [MarshalAs(UnmanagedType.LPWStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPWStr)] public string pDataType;
  }

  [DllImport("winspool.Drv", EntryPoint = "OpenPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  public static extern bool OpenPrinter(string szPrinter, out IntPtr hPrinter, IntPtr pd);

  [DllImport("winspool.Drv", EntryPoint = "ClosePrinter", SetLastError = true)]
  public static extern bool ClosePrinter(IntPtr hPrinter);

  [DllImport("winspool.Drv", EntryPoint = "StartDocPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  public static extern bool StartDocPrinter(IntPtr hPrinter, int level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFOA di);

  [DllImport("winspool.Drv", EntryPoint = "EndDocPrinter", SetLastError = true)]
  public static extern bool EndDocPrinter(IntPtr hPrinter);

  [DllImport("winspool.Drv", EntryPoint = "StartPagePrinter", SetLastError = true)]
  public static extern bool StartPagePrinter(IntPtr hPrinter);

  [DllImport("winspool.Drv", EntryPoint = "EndPagePrinter", SetLastError = true)]
  public static extern bool EndPagePrinter(IntPtr hPrinter);

  [DllImport("winspool.Drv", EntryPoint = "WritePrinter", SetLastError = true)]
  public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, int dwCount, out int dwWritten);

  public static void SendFile(string printerName, string filePath, string docName) {
    byte[] bytes = File.ReadAllBytes(filePath);
    IntPtr hPrinter = IntPtr.Zero;
    if (!OpenPrinter(printerName, out hPrinter, IntPtr.Zero)) {
      throw new Exception("OpenPrinter failed for '" + printerName + "' (Win32 error " + Marshal.GetLastWin32Error() + ")");
    }
    try {
      DOCINFOA di = new DOCINFOA();
      di.pDocName = docName;
      di.pDataType = "RAW";
      if (!StartDocPrinter(hPrinter, 1, di)) {
        throw new Exception("StartDocPrinter failed (Win32 error " + Marshal.GetLastWin32Error() + ")");
      }
      try {
        if (!StartPagePrinter(hPrinter)) {
          throw new Exception("StartPagePrinter failed (Win32 error " + Marshal.GetLastWin32Error() + ")");
        }
        try {
          IntPtr ptr = Marshal.AllocCoTaskMem(bytes.Length);
          try {
            Marshal.Copy(bytes, 0, ptr, bytes.Length);
            int written = 0;
            if (!WritePrinter(hPrinter, ptr, bytes.Length, out written)) {
              throw new Exception("WritePrinter failed (Win32 error " + Marshal.GetLastWin32Error() + ")");
            }
          } finally {
            Marshal.FreeCoTaskMem(ptr);
          }
        } finally {
          EndPagePrinter(hPrinter);
        }
      } finally {
        EndDocPrinter(hPrinter);
      }
    } finally {
      ClosePrinter(hPrinter);
    }
  }
}
"@
[SpgsRawPrinter]::SendFile('${safePrinter}', '${safeBin}', '${safeDoc}')
Write-Output "RAW_PRINT_OK"
`;
    fs.writeFileSync(tmpPs, psCode, 'utf8');

    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', tmpPs],
      { windowsHide: true }
    );
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', (err) => {
      try { fs.unlinkSync(tmpBin); } catch (_) {}
      try { fs.unlinkSync(tmpPs); } catch (_) {}
      reject(err);
    });
    child.on('close', (code) => {
      try { fs.unlinkSync(tmpBin); } catch (_) {}
      try { fs.unlinkSync(tmpPs); } catch (_) {}
      if (code === 0 && stdout.includes('RAW_PRINT_OK')) {
        resolve({ ok: true, bytes: buffer.length });
      } else {
        reject(new Error((stderr || stdout || `Raw print failed (exit ${code})`).trim()));
      }
    });
  });
}

ipcMain.handle('spgs-printer:send-raw', async (_event, { printerName, base64Data, docName }) => {
  if (!printerName) throw new Error('Select a printer in the Printers tab first.');
  const buf = Buffer.from(String(base64Data || ''), 'base64');
  if (!buf.length) throw new Error('Empty print payload');
  return sendRawToWindowsPrinter(printerName, buf, docName || 'SoftCreation SPGS');
});

ipcMain.handle('spgs-updater:download-and-install', async (event, { url, fileName }) => {
  if (!url) throw new Error('Missing installer URL');
  const safeName = String(fileName || 'SoftCreation-SPGS-Update.exe').replace(/[^a-zA-Z0-9._-]/g, '_');
  const destPath = path.join(os.tmpdir(), safeName);
  try {
    if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
  } catch (_) {}

  await downloadFile(url, destPath, (prog) => {
    try {
      event.sender.send('spgs-updater:progress', prog);
    } catch (_) {}
  });

  event.sender.send('spgs-updater:progress', { percent: 100, mbDone: 'Done', mbTotal: 'Done' });

  // Launch oneClick NSIS installer so it upgrades in-place and automatically relaunches the app
  const child = spawn(destPath, ['--updated'], {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();

  setTimeout(() => {
    try { staticServer?.close(); } catch (_) {}
    app.exit(0);
  }, 400);

  return { status: 'INSTALLING', path: destPath };
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    const port = await startStaticServer();
    createWindow(port);
  });

  app.on('window-all-closed', () => {
    try { staticServer?.close(); } catch (_) {}
    app.quit();
  });
}
