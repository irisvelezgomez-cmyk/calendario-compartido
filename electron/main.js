const { app, BrowserWindow, Menu, protocol, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const APP_ID = 'com.pareja.calendariocompartido';
const APP_SCHEME = 'app';
const APP_HOST = 'calendario';
const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;
const DIST_DIR = path.resolve(__dirname, '..', 'dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

// Debe llamarse ANTES de app.whenReady() para habilitar localStorage,
// rutas relativas/absolutas del SPA y fetch() bajo app://calendario.
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] || 'application/octet-stream';
}

function resolveAppIcon() {
  const unpackedIcon = path.join(
    process.resourcesPath || '',
    'app.asar.unpacked',
    'assets',
    'images',
    'icon.png'
  );
  if (app.isPackaged && fs.existsSync(unpackedIcon)) {
    return unpackedIcon;
  }
  const localIcon = path.resolve(__dirname, '..', 'assets', 'images', 'icon.png');
  return fs.existsSync(localIcon) ? localIcon : undefined;
}

function isSafePathInsideDist(candidatePath) {
  const normalizedDist = path.resolve(DIST_DIR) + path.sep;
  const normalizedCandidate = path.resolve(candidatePath);
  return (
    normalizedCandidate === path.resolve(DIST_DIR) ||
    normalizedCandidate.startsWith(normalizedDist)
  );
}

async function serveFile(filePath) {
  const data = await fs.promises.readFile(filePath);
  return new Response(data, {
    status: 200,
    headers: {
      'content-type': getMimeType(filePath),
    },
  });
}

function registerAppProtocol() {
  protocol.handle(APP_SCHEME, async (request) => {
    try {
      const parsedUrl = new URL(request.url);
      let pathname = decodeURIComponent(parsedUrl.pathname || '/');
      if (pathname === '/' || pathname === '') {
        pathname = '/index.html';
      }

      // Quitar barra inicial para resolver correctamente dentro de DIST_DIR
      const relativePath = pathname.replace(/^\/+/, '');
      const candidatePath = path.resolve(DIST_DIR, relativePath);

      if (!isSafePathInsideDist(candidatePath)) {
        return new Response('Forbidden', { status: 403 });
      }

      if (fs.existsSync(candidatePath)) {
        const stat = await fs.promises.stat(candidatePath);
        if (stat.isFile()) {
          return await serveFile(candidatePath);
        }
        const nestedIndex = path.join(candidatePath, 'index.html');
        if (isSafePathInsideDist(nestedIndex) && fs.existsSync(nestedIndex)) {
          return await serveFile(nestedIndex);
        }
      }

      // SPA fallback: las rutas de Expo Router (/calendar, /pairing, etc.)
      // no tienen extensión y deben devolver index.html.
      const ext = path.extname(pathname);
      if (!ext) {
        const indexPath = path.join(DIST_DIR, 'index.html');
        if (fs.existsSync(indexPath)) {
          return await serveFile(indexPath);
        }
      }

      return new Response('Not Found', { status: 404 });
    } catch (error) {
      console.error('[Electron] Error al servir recurso:', request.url, error);
      return new Response('Internal Server Error', { status: 500 });
    }
  });
}

let mainWindow = null;

function createWindow() {
  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 420,
    minHeight: 600,
    title: 'Calendario Compartido',
    backgroundColor: '#FAF8F5',
    autoHideMenuBar: true,
    show: false,
    icon: resolveAppIcon(),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (targetUrl.startsWith(APP_ORIGIN)) return;
    if (
      process.env.ELECTRON_START_URL &&
      targetUrl.startsWith(process.env.ELECTRON_START_URL)
    ) {
      return;
    }
    if (targetUrl.startsWith('http://') || targetUrl.startsWith('https://')) {
      event.preventDefault();
      void shell.openExternal(targetUrl);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  const startUrl = process.env.ELECTRON_START_URL || `${APP_ORIGIN}/`;
  void mainWindow.loadURL(startUrl);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    if (process.platform === 'win32') {
      app.setAppUserModelId(APP_ID);
    }

    const isTrustedOrigin = (origin) => {
      if (!origin) return false;
      if (origin.startsWith(APP_ORIGIN)) return true;
      if (
        process.env.ELECTRON_START_URL &&
        origin.startsWith(process.env.ELECTRON_START_URL)
      ) {
        return true;
      }
      return false;
    };

    session.defaultSession.setPermissionCheckHandler(
      (_webContents, permission, requestingOrigin) => {
        if (permission === 'notifications') {
          return isTrustedOrigin(requestingOrigin);
        }
        return false;
      }
    );

    session.defaultSession.setPermissionRequestHandler(
      (webContents, permission, callback) => {
        if (permission === 'notifications') {
          callback(isTrustedOrigin(webContents?.getURL?.() || ''));
          return;
        }
        callback(false);
      }
    );

    registerAppProtocol();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
