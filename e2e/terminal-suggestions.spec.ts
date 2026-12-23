import { expect, test, type Page } from '@playwright/test';
import { emitPtyOutput, expectAnyTermContains, ptyWrites, setupTauriMock, useWindowsPlatform } from './tauri-mock';

async function seedHistory(page: Page) {
  await page.evaluate(async () => {
    const path = '/src/features/terminal/stores/history.ts';
    const { useHistoryStore } = (await import(path)) as typeof import('../src/features/terminal/stores/history');
    useHistoryStore.setState({
      entries: [
        { command: 'git status', cwd: '/home/e2e/project', timestamp: 2, exitCode: 0 },
        { command: 'git log', cwd: '/home/e2e/project', timestamp: 1, exitCode: 0 },
      ],
    });
  });
}

test('block suggestions preview the selected command and insert only on acceptance', async ({ page }, info) => {
  await setupTauriMock(page);
  await page.goto('/');
  const input = page.getByPlaceholder(/输入命令/);
  await expect(input).toBeEditable();
  await seedHistory(page);
  await input.fill('git');

  const list = page.getByRole('listbox', { name: '命令补全候选' });
  await expect(list.getByRole('option', { name: 'git status' })).toHaveAttribute('aria-selected', 'true');
  await expect(list.getByRole('option')).toHaveCount(2);
  const icon = list.getByRole('option', { name: 'git status' }).locator('svg');
  await expect(icon).toHaveCSS('width', '16px');
  await expect(icon).toHaveCSS('height', '16px');
  const selected = list.getByRole('option', { name: 'git status' });
  const offsets = await selected.evaluate((row) => {
    const center = (element: Element) => {
      const bounds = element.getBoundingClientRect();
      return bounds.top + bounds.height / 2;
    };
    return Array.from(row.children, (child) => Math.abs(center(row) - center(child)));
  });
  expect(Math.max(...offsets)).toBeLessThanOrEqual(0.5);
  expect((await list.boundingBox())!.width).toBeLessThan(220);
  await list.screenshot({ path: info.outputPath('two-options.png') });
  await input.fill('git s');
  await expect(list.getByRole('option')).toHaveCount(1);
  expect((await list.boundingBox())!.height).toBeLessThan(42);
  await list.screenshot({ path: info.outputPath('one-option.png') });
  await input.fill('git');
  await expect(list.getByRole('option')).toHaveCount(2);
  for (const width of [1240, 760]) {
    await page.setViewportSize({ width, height: 640 });
    await expect
      .poll(async () => {
        const box = await list.boundingBox();
        const field = await input.boundingBox();
        if (box && field && box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= field.y) return '';
        return JSON.stringify({ width, list: box, field });
      })
      .toBe('');
  }
  await input.press('ArrowDown');
  await expect(list.getByRole('option', { name: 'git log' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.command-completion-suffix')).toHaveText('log');
  await expect(input).toHaveValue('git');
  await input.press('ArrowUp');
  await expect(page.locator('.command-completion-suffix')).toHaveText('status');
  await input.press('Tab');
  await expect(input).toHaveValue('git status');
  await expect(list).toHaveCount(0);
  expect(await ptyWrites(page)).not.toContain('git status\n');
});

test('long suggestions scroll after five rows and keep the full insertion text', async ({ page }) => {
  await setupTauriMock(page);
  await page.goto('/');
  const input = page.getByPlaceholder(/输入命令/);
  await expect(input).toBeEditable();
  const commands = Array.from({ length: 8 }, (_, i) => 'echo ' + i + ' lengthy argument'.repeat(6));
  await page.evaluate(async (items) => {
    const path = '/src/features/terminal/stores/history.ts';
    const { useHistoryStore } = (await import(path)) as typeof import('../src/features/terminal/stores/history');
    useHistoryStore.setState({ entries: items.map((command, i) => ({ command, timestamp: 10 - i, cwd: '/', exitCode: 0 })) });
  }, commands);
  await input.fill('echo');
  const list = page.getByRole('listbox', { name: '命令补全候选' });
  await expect(list.getByRole('option')).toHaveCount(8);
  expect((await list.boundingBox())!.height).toBeLessThanOrEqual(148);
  expect((await list.boundingBox())!.width).toBeLessThanOrEqual(420);
  await input.press('ArrowUp');
  await expect(list.getByRole('option').last()).toBeInViewport();
  await input.press('Tab');
  await expect(input).toHaveValue(commands[7]!);
});

async function classicSession(page: Page, windows = false) {
  await setupTauriMock(windows ? page.context() : page, { workspaceWindows: windows });
  await page.addInitScript(() => {
    localStorage.setItem(
      'vrykell-agent-settings',
      JSON.stringify({ version: 8, state: { global: { openModeByShell: { zsh: 'classic', bash: 'classic' } }, overrides: {} } }),
    );
  });
  await page.goto('/');
  await expectAnyTermContains(page, '~/project');
  await seedHistory(page);
}

test('classic completion survives moving an unfinished prompt out and dragging it back', async ({ page }) => {
  await classicSession(page, true);
  await page.locator('.terminal-pane:visible .xterm-helper-textarea').first().press('g');
  await expectAnyTermContains(page, '$ g');
  const popup = page.waitForEvent('popup');
  await page.getByTestId('workspace-instance-bar').getByRole('tab', { selected: true }).press('Shift+F10');
  await page.getByText('将标签页移到新窗口', { exact: true }).click();
  const child = await popup;
  await expectAnyTermContains(child, '$ g', 15000);
  await seedHistory(child);
  const input = child.locator('.terminal-pane:visible .xterm-helper-textarea').first();
  await input.press('i');
  await expect(child.getByRole('option', { name: 'git status' })).toBeVisible();
  const bar = (target: Page) => target.getByTestId('workspace-instance-bar');
  await expect(bar(page).locator('[data-tab-kind="session"]')).toHaveCount(0);
  const to = (await bar(page).boundingBox())!;
  const from = (await bar(child).getByRole('tab', { selected: true }).boundingBox())!;
  await child.evaluate(() => {
    (window as unknown as { __HOLD_WINDOW_DRAG__: boolean }).__HOLD_WINDOW_DRAG__ = true;
  });
  await child.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await child.mouse.down();
  await child.mouse.move(from.x + from.width / 2, 120);
  await child.waitForFunction(() => '__WORKSPACE_DRAG__' in window);
  const client = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
  const move = (action: 'sample' | 'release') =>
    child.evaluate(
      ({ action, point }) => {
        (window as unknown as { __WORKSPACE_DRAG__: Record<'sample' | 'release', (point: unknown) => void> }).__WORKSPACE_DRAG__[action](
          point,
        );
      },
      { action, point: { x: 1920 + client.x, y: 220 + client.y, over: 'main', client } },
    );
  await move('sample');
  await expect(page.locator('[data-reorder-preview="item"] .folder-tab[data-active="true"]')).toBeVisible();
  await child.mouse.up();
  await move('release');
  await expect(bar(page).locator('[data-tab-kind="session"]')).toHaveCount(1);
  await expectAnyTermContains(page, '$ gi');
  const returned = page.locator('.terminal-pane:visible .xterm-helper-textarea').first();
  await returned.press('t');
  await expect(page.getByRole('option', { name: 'git status' })).toBeVisible();
  await returned.press('Tab');
  await expect.poll(() => ptyWrites(page)).toContain(' status');
});

test('classic prompt keeps native keyboard releases and focus reports from dismissing suggestions', async ({ page }, info) => {
  await useWindowsPlatform(page);
  await classicSession(page);
  const input = page.locator('.terminal-pane:visible .xterm-helper-textarea').first();
  await input.focus();
  await emitPtyOutput(page, '\x1b[?9001h\x1b[?1004h');
  await page.waitForFunction(async () => {
    const path = '/src/features/terminal/stores/terminal.ts';
    const { termInstances } = (await import(path)) as typeof import('../src/features/terminal/stores/terminal');
    return [...termInstances.values()].some((term) => term.modes.win32InputMode);
  });
  await input.press('g');
  await expect.poll(async () => (await ptyWrites(page)).some((data) => data.startsWith('\x1b[71;'))).toBe(true);
  await emitPtyOutput(page, 'g');
  await expectAnyTermContains(page, '$ g');
  const list = page.getByRole('listbox', { name: '命令补全候选' });
  await expect(list.getByRole('option', { name: 'git status' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('classic.png') });
  await input.press('Tab');
  await expect.poll(() => ptyWrites(page)).toContain('it status');
});

test('disabling command completion hides classic suggestions', async ({ page }) => {
  await classicSession(page);
  await page.evaluate(async () => {
    const path = '/src/features/agent/stores/agentSettings.ts';
    const { useAgentSettings } = (await import(path)) as typeof import('../src/features/agent/stores/agentSettings');
    useAgentSettings.getState().update({ completeEnabled: false });
  });
  const input = page.locator('.terminal-pane:visible .xterm-helper-textarea').first();
  await input.pressSequentially('git');
  await expectAnyTermContains(page, '$ git');
  await page.waitForTimeout(350);
  await expect(page.getByRole('listbox', { name: '命令补全候选' })).toHaveCount(0);
});

test('classic suggestions edit the shell prompt and yield keys to the foreground program', async ({ page }) => {
  await classicSession(page);
  const input = page.locator('.terminal-pane:visible .xterm-helper-textarea').first();
  const list = page.getByRole('listbox', { name: '命令补全候选' });

  await input.pressSequentially('git');
  await expect(list.getByRole('option', { name: 'git status' })).toHaveAttribute('aria-selected', 'true');
  await input.press('ArrowDown');
  await expect(list.getByRole('option', { name: 'git log' })).toHaveAttribute('aria-selected', 'true');
  await input.press('Tab');
  await expect.poll(() => ptyWrites(page)).toContain(' log');
  await expectAnyTermContains(page, 'git log');
  await expect(list).toHaveCount(0);
  expect(await ptyWrites(page)).not.toContain('\t');

  await emitPtyOutput(page, '\x1b]133;C\x07\x1b[?1049h');
  await input.pressSequentially('git');
  await input.press('Tab');
  await expect.poll(() => ptyWrites(page)).toContain('\t');
  await expect(list).toHaveCount(0);
});
