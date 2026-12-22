import { test, expect } from '@playwright/test';

test.describe('ATSify E2E & Security Smoke', () => {
  test('landing page loads with root element and no console errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    await expect(page.locator('#root')).not.toBeEmpty();
    expect(errors).toEqual([]);
  });

  test('navigating to unknown /admin route does not expose admin UI', async ({ page }) => {
    await page.goto('/admin');
    const bodyText = await page.locator('body').innerText();
    expect(bodyText.toLowerCase()).not.toContain('admin dashboard');
  });
});
