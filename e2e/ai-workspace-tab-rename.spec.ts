import { expect, test } from '@playwright/test';
import { setupTauriMock } from './tauri-mock';

test('AI workspace renames from the instance tab menu without a second title bar', async ({ page }) => {
  await setupTauriMock(page, {});
  await page.goto('/');
  await page.getByTestId('workspace-area-ai').click();
  await page.getByTestId('ai-new-conversation').click();
  const strip = page.getByTestId('workspace-instance-bar');
  const tab = strip.getByRole('tab', { name: '新对话', exact: true });
  await expect(tab).toBeVisible();
  await expect(page.getByTestId('ai-surface-main').locator('.chat-conversation-heading')).toHaveCount(0);
  await tab.click({ button: 'right' });
  const input = page.getByRole('menu', { name: '标签页操作' }).getByRole('textbox', { name: '标签页标题' });
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('新对话');
  await input.fill('Build investigation');
  await input.press('Enter');
  await expect(strip.getByRole('tab', { name: 'Build investigation', exact: true })).toBeVisible();
  await expect(page.getByTestId('ai-surface-main').locator('.chat-conversation-heading')).toHaveCount(0);
});
