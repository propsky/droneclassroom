import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/** This project's MIT licence, the licence of the bundled Babylon.js (Apache-2.0) and the textures' sources (CC0). */
const licenseText = (): string =>
  [
    'FPV Trick Trainer',
    readFileSync('LICENSE', 'utf8'),
    '-'.repeat(72),
    'Babylon.js (bundled in this site; CREAFLY 把畫面從 three.js 改寫成 Babylon.js)',
    readFileSync('node_modules/@babylonjs/core/license.md', 'utf8'),
    '-'.repeat(72),
    readFileSync('public/textures/LICENSE.txt', 'utf8'),
  ].join('\n\n');

function licenses(): Plugin {
  return {
    name: 'licenses-txt',
    configureServer(server) {
      server.middlewares.use('/LICENSES.txt', (_req, res) => {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end(licenseText());
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'LICENSES.txt', source: licenseText() });
    },
  };
}

/** The site version for problem reports: the git commit it was built from. */
function appVersion(): string {
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  } catch (e) {
    console.warn('No git commit for the version (not a git checkout?); using "dev".', e);
    return 'dev';
  }
}

// base './': the site works from any sub-path, e.g. https://<user>.github.io/<repo>/
// Two pages: the app, and the radio USB test page (also served at the same path by the dev server).
// CREAFLY：開發時也放在 /v2/（模擬器的開發伺服器把 /v2/ 轉到這裡），和正式站一樣與模擬器同網域，
// 模擬器才能把 V2 內嵌在同一頁、讀得到 V2 的進度。
export default defineConfig(({ command }) => ({
  base: command === 'serve' ? '/v2/' : './',
  // CREAFLY：開發時和模擬器（5173）、老師端（5174）、管理端（5175）並行
  server: {
    port: 5176,
    strictPort: true,
    host: true,
    // HDR 天空與模擬器共用（apps/simulator/public/assets）；正式站同網域，開發時轉給模擬器的開發伺服器
    proxy: { '/assets': 'http://localhost:5173' },
  },
  plugins: [licenses()],
  define: { __APP_VERSION__: JSON.stringify(appVersion()) },
  build: {
    rolldownOptions: { input: { main: 'index.html', 'usb-test': 'tools/usb-test.html' } },
    chunkSizeWarningLimit: 8192, // Babylon.js 整包約 6.5 MB（模擬器也是同樣做法）
  },
}));
