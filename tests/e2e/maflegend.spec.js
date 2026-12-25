// Автоматизированный браузерный E2E и визуальный тест-сьют Playwright (Desktop / Tablet / Mobile)
// Запуск при установленном @playwright/test: npx playwright test tests/e2e/maflegend.spec.js
const { test, expect } = require('@playwright/test');

const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3100';

for (const vp of [
  { name: 'Desktop-1440p', width: 1440, height: 900 },
  { name: 'Tablet-768p', width: 768, height: 1024 },
  { name: 'Mobile-390p', width: 390, height: 844 }
]) {
  test(`Viewport ${vp.name}: Login page, overlay & stinger preview render cleanly without JS errors`, async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    await page.setViewportSize({ width: vp.width, height: vp.height });

    await page.goto(`${BASE}/admin/login.html`);
    await expect(page.locator('input[type="password"]')).toBeVisible();

    await page.goto(`${BASE}/overlay/stinger.html?preview=1`);
    await expect(page.locator('body')).toBeVisible();

    expect(pageErrors).toEqual([]);
  });
}
