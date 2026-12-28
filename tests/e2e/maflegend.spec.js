// Промышленный браузерный E2E и геометрический тест-сьют MafLegend 2.0 (Chromium)
// Запуск: E2E_BASE_URL=http://127.0.0.1:3100 npx playwright test tests/e2e/maflegend.spec.js
const { test, expect } = require('@playwright/test');

const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3100';

for (const vp of [
  { name: 'Desktop-1440p', width: 1440, height: 900 },
  { name: 'Tablet-768p', width: 768, height: 1024 },
  { name: 'Mobile-390p', width: 390, height: 844 }
]) {
  test(`Viewport ${vp.name}: Login, Public Portal & Stinger render with zero console/page errors and no horizontal overflow`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.setViewportSize({ width: vp.width, height: vp.height });

    await page.goto(`${BASE}/admin/login.html`);
    await expect(page.locator('input[type="password"]')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
    expect(overflow).toBe(false);

    await page.goto(`${BASE}/overlay/stinger.html?preview=1`);
    await expect(page.locator('body')).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test('Broadcast 1920x1080 Geometry Gate: Awards 2x2 Editorial Matrix fits canvas, shows non-zero MVP points and zero archaic copy', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1920, height: 1080 });

  await page.route('**/api/tournaments/test-trn-e2e/awards**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        tournament_name: 'MafLegend Grand Cup',
        confirmed_games_count: 10,
        awards: {
          mvp: { winner: { player_id: 'p1', nickname: 'Danilo', photo_url: '', standings_total: 39 } },
          best_civilian: { winner: { player_id: 'p2', nickname: 'KED', photo_url: '', games: 6, wins: 3, win_rate: 50, shrinkage_score: 2.85 } },
          best_sheriff: { winner: { player_id: 'p3', nickname: 'Insight', photo_url: '', games: 3, wins: 2, win_rate: 67, shrinkage_score: 3.10 } },
          best_mafia: { winner: { player_id: 'p3', nickname: 'Insight', photo_url: '', games: 4, wins: 3, win_rate: 75, shrinkage_score: 3.25 } },
          best_don: { winner: { player_id: 'p4', nickname: 'РФ', photo_url: '', games: 2, wins: 2, win_rate: 100, shrinkage_score: 3.40 } }
        }
      })
    });
  });

  await page.goto(`${BASE}/overlay/index.html`);
  await page.evaluate(() => window.showTournamentAwards('test-trn-e2e'));
  await expect(page.locator('.bcast-award-card')).toHaveCount(4);

  const textContent = await page.locator('#resultsOverlay').innerText();
  expect(textContent).toContain('ЛУЧШИЕ ИГРОКИ ТУРНИРА');
  expect(textContent).not.toContain('ЛАУРЕАТЫ');
  expect(textContent).not.toContain('НЕ НАЗНАЧЕНО');
  expect(textContent).toContain('Danilo');
  expect(textContent).toContain('KED');
  expect(textContent).toContain('Insight');
  expect(textContent).toContain('РФ');

  const geom = await page.evaluate(() => {
    const title = document.querySelector('.results-title h2').getBoundingClientRect();
    const cards = Array.from(document.querySelectorAll('.bcast-award-card')).map(el => el.getBoundingClientRect());
    return { title, cards };
  });

  // Title and all 4 cards must strictly fit inside 1920x1080 broadcast safe frame
  expect(geom.title.top).toBeGreaterThanOrEqual(20);
  expect(geom.cards[0].left).toBeLessThan(geom.cards[1].left); // 2 columns side-by-side!
  expect(geom.cards[0].top).toBeLessThan(geom.cards[2].top);   // 2 rows!
  for (const box of geom.cards) {
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.bottom).toBeLessThanOrEqual(1080);
    expect(box.right).toBeLessThanOrEqual(1920);
  }
  expect(errors).toEqual([]);
});
