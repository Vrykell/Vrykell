import { expect, test } from '@playwright/test';
import { setupTauriMock } from './tauri-mock';

test.beforeEach(async ({ page }) => {
  await setupTauriMock(page);
  await page.goto('/');
  await expect(page.getByTestId('workspace-history-back')).toBeVisible();
});

test('back and forward step through visited workspaces and restore their content', async ({ page }) => {
  const back = page.getByTestId('workspace-history-back');
  const forward = page.getByTestId('workspace-history-forward');
  const selected = (area: string) => page.getByTestId(`workspace-area-${area}`);
  await expect(back).toBeDisabled();

  await page.getByTestId('workspace-area-code').click();
  await page.getByTestId('workspace-area-ai').click();
  await expect(selected('ai')).toHaveAttribute('aria-current', 'page');
  await expect(back).toBeEnabled();
  await expect(forward).toBeDisabled();

  await back.click();
  await expect(selected('code')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('code-start-page')).toBeVisible();
  await expect(forward).toBeEnabled();

  await back.click();
  await expect(selected('terminal')).toHaveAttribute('aria-current', 'page');
  await expect(back).toBeDisabled();

  await forward.click();
  await expect(selected('code')).toHaveAttribute('aria-current', 'page');
  await forward.click();
  await expect(selected('ai')).toHaveAttribute('aria-current', 'page');
  await expect(forward).toBeDisabled();

  // A direct visit after stepping back replaces the abandoned forward branch.
  await back.click();
  await page.getByTestId('workspace-area-ssh').click();
  await expect(forward).toBeDisabled();
  await back.click();
  await expect(selected('code')).toHaveAttribute('aria-current', 'page');
});

test('back and forward sit directly after global search at normal and narrow widths', async ({ page }) => {
  for (const width of [1240, 720]) {
    await page.setViewportSize({ width, height: 800 });
    const search = page.getByTestId('global-search-trigger');
    const back = page.getByTestId('workspace-history-back');
    const forward = page.getByTestId('workspace-history-forward');
    await expect(search).toHaveText('');
    await expect(search).toHaveAccessibleName('全局搜索');
    for (const button of [search, back, forward]) await expect(button).toBeInViewport({ ratio: 1 });
    const boxes = (await Promise.all([search, back, forward].map((button) => button.boundingBox()))).map((box) => box!);
    expect(boxes[0].x + boxes[0].width).toBeLessThanOrEqual(boxes[1].x);
    expect(boxes[1].x + boxes[1].width).toBeLessThanOrEqual(boxes[2].x);
  }
});
