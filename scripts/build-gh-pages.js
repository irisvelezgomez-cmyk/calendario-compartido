const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const rootDir = path.resolve(__dirname, '..');
const appJsonPath = path.join(rootDir, 'app.json');
const distDir = path.join(rootDir, 'dist');

function normalizeBasePath(raw) {
  const trimmed = (raw ?? '/calendario-compartido').trim();
  if (!trimmed || trimmed === '/') return '';
  const withLeadingSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

const basePath = normalizeBasePath(process.env.EXPO_PUBLIC_BASE_URL);
const originalAppJson = fs.readFileSync(appJsonPath, 'utf8');
let restored = false;

function restoreAppJson() {
  if (!restored) {
    fs.writeFileSync(appJsonPath, originalAppJson, 'utf8');
    restored = true;
  }
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    restoreAppJson();
    process.exit(130);
  });
}

let exportStatus = 0;

try {
  if (basePath) {
    const parsed = JSON.parse(originalAppJson);
    parsed.expo = parsed.expo || {};
    parsed.expo.experiments = parsed.expo.experiments || {};
    parsed.expo.experiments.baseUrl = basePath;
    fs.writeFileSync(appJsonPath, `${JSON.stringify(parsed, null, 2)}\n`, 'utf8');
    console.log(`[build-gh-pages] Exportando con baseUrl: ${basePath}`);
  } else {
    console.log('[build-gh-pages] Exportando en ruta raíz (/).');
  }

  const result = spawnSync('npx expo export --platform web --clear', {
    cwd: rootDir,
    stdio: 'inherit',
    shell: true,
    env: {
      ...process.env,
      EXPO_PUBLIC_BASE_URL: basePath,
    },
  });

  exportStatus = result.status ?? 1;
} finally {
  restoreAppJson();
}

if (exportStatus !== 0) {
  console.error(`[build-gh-pages] Error al exportar web (código ${exportStatus}).`);
  process.exit(exportStatus);
}

// Post-procesado de dist/ para GitHub Pages
const indexHtmlPath = path.join(distDir, 'index.html');
const manifestPath = path.join(distDir, 'manifest.json');
const noJekyllPath = path.join(distDir, '.nojekyll');
const notFoundHtmlPath = path.join(distDir, '404.html');

if (!fs.existsSync(indexHtmlPath)) {
  console.error('[build-gh-pages] No se encontró dist/index.html.');
  process.exit(1);
}

if (basePath) {
  let indexHtml = fs.readFileSync(indexHtmlPath, 'utf8');
  indexHtml = indexHtml
    .replaceAll('href="/manifest.json"', `href="${basePath}/manifest.json"`)
    .replaceAll('href="/apple-touch-icon.png"', `href="${basePath}/apple-touch-icon.png"`)
    .replaceAll('href="/favicon.ico"', `href="${basePath}/favicon.ico"`);
  fs.writeFileSync(indexHtmlPath, indexHtml, 'utf8');

  if (fs.existsSync(manifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    manifest.start_url = `${basePath}/`;
    manifest.scope = `${basePath}/`;
    if (Array.isArray(manifest.icons)) {
      manifest.icons = manifest.icons.map((icon) => {
        if (typeof icon.src === 'string' && icon.src.startsWith('/') && !icon.src.startsWith(`${basePath}/`)) {
          return { ...icon, src: `${basePath}${icon.src}` };
        }
        return icon;
      });
    }
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  }
}

// Imprescindible en GitHub Pages para que no ignore la carpeta _expo/
fs.writeFileSync(noJekyllPath, '', 'utf8');

// Fallback SPA para refrescar rutas de Expo Router (/calendar, /pairing)
fs.copyFileSync(indexHtmlPath, notFoundHtmlPath);

console.log('[build-gh-pages] Listo:');
console.log(`  - baseUrl: ${basePath || '/'}`);
console.log('  - dist/.nojekyll creado');
console.log('  - dist/404.html creado (fallback SPA)');
console.log('  - dist/index.html y dist/manifest.json actualizados');
