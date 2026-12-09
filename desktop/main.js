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

  // Launch NSIS installer silently and quit so it updates in-place and relaunches
  const child = spawn(destPath, ['/S'], {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();

  setTimeout(() => {
    app.quit();
  }, 700);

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
