import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** 跑測試不出聲：Chromium 系直接靜音整個瀏覽器；所有瀏覽器都預設關掉遊戲音效（音樂、馬達聲本來就預設關） */
const MUTE_ARGS = ['--mute-audio'];
const MUTED_STORAGE = {
  cookies: [],
  origins: [
    {
      origin: 'http://localhost:5173',
      localStorage: [{ name: 'creafly_sfx_muted', value: '1' }],
    },
  ],
};

/** L-04 Chrome / Edge / Safari + L-02 iPad Safari 展場最低規格 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  use: { storageState: MUTED_STORAGE },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:5173', launchOptions: { args: MUTE_ARGS } },
    },
    {
      name: 'webkit-desktop',
      use: { ...devices['Desktop Safari'], baseURL: 'http://localhost:5173' },
    },
    {
      name: 'webkit-ipad',
      use: { ...devices['iPad Pro 11'], baseURL: 'http://localhost:5173' },
    },
    {
      name: 'edge',
      use: { ...devices['Desktop Edge'], baseURL: 'http://localhost:5173', launchOptions: { args: MUTE_ARGS } },
    },
  ],
  webServer: [
    {
      command:
        'ENTITLEMENT_MODE=enforce DATABASE_URL=postgresql+asyncpg://unused pnpm --filter @creafly/api dev',
      cwd: rootDir,
      url: 'http://localhost:3000/api/health',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: 'pnpm --filter @creafly/simulator dev',
      cwd: rootDir,
      url: 'http://localhost:5173',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    // V2：FPV 動作教練（apps/fpv，base /v2/；模擬器的開發伺服器把 /v2/ 轉過來，選關選單在同一頁打開）
    {
      command: 'pnpm --filter @creafly/fpv dev',
      cwd: rootDir,
      url: 'http://localhost:5176/v2/',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
