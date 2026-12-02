import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
// Read-only browser smoke. Does not load cloud credentials or create DB fixtures.
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const checks = [];
try {
  for (const mode of ['normal', 'malformed', 'blocked']) {
    const context = await browser.newContext();
    await context.addInitScript(mode => {
      if (mode === 'malformed') {
        localStorage.setItem('novely:v2:guest:library-history', '{');
        localStorage.setItem('novely:v2:guest:library-books', JSON.stringify([null, {}, 'invalid']));
      }
      if (mode === 'blocked') Object.defineProperty(window, 'localStorage', { get() { throw Error('Synthetic blocked Storage'); } });
    }, mode);
    const page = await context.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (/hydration|did not match/i.test(message.text())) errors.push(message.text()); });
    await page.goto('http://localhost:3000/library');
    await expect(page.locator('.library-subtitle')).toHaveText('Dữ liệu local trên thiết bị này');
    await expect(page.locator('.history-card')).toHaveCount(0);
    await page.getByRole('button', { name: /^Tủ sách đã lưu/ }).click();
    await expect(page.locator('.history-card')).toHaveCount(0);
    await page.getByRole('button', { name: 'Menu tài khoản', exact: true }).click();
    await page.getByRole('switch', { name: 'Chế độ tối' }).click();
    await expect(page.locator('.library-container')).toHaveClass(/dark-mode/);
    assert.deepEqual(errors, []);
    checks.push(mode); await context.close();
  }
  mkdirSync('backend/.local/library-browser', { recursive: true });
  writeFileSync('backend/.local/library-browser/storage.json', JSON.stringify({ passed: true, checks }, null, 2));
  console.log('PASS guest Library hydration, theme, empty/malformed/blocked Storage: 3/3');
} finally { await browser.close(); }
