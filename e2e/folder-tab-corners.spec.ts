import { expect, test, type Locator, type Page } from '@playwright/test';
import { setupTauriMock } from './tauri-mock';

test('a mouse click on the start tab does not inherit a text field focus ring', async ({ page }) => {
  await setupTauriMock(page.context());
  await page.goto('/');
  await page.getByTestId('workspace-area-code').click();
  const tab = page.getByTestId('workspace-instance-bar').getByRole('tab', { name: '开始', exact: true });
  await expect(tab).toBeVisible();
  await page.evaluate(() => {
    const field = document.createElement('input');
    field.dataset.testid = 'focus-probe';
    document.body.append(field);
    field.focus();
  });
  await expect(page.getByTestId('focus-probe')).toBeFocused();
  await tab.click();
  await expect(tab).toBeFocused();
  await expect(tab).toHaveCSS('outline-style', 'none');
  await expect(page.locator('[data-reorder-preview="item"], [data-incoming-tab-preview]')).toHaveCount(0);
  await tab.press('ArrowRight');
  await expect(tab).toHaveCSS('outline-style', 'solid');
});

async function expectJoinedCorners(page: Page, pane: Locator, path: string) {
  await expect(pane).toBeVisible();
  const header = page.getByTestId('workspace-instance-bar').locator('.folder-header');
  const active = header.locator('.folder-tab[data-active="true"]');
  await expect(active).toBeVisible();
  await page.mouse.move(0, 0);
  const toolbar = page.getByTestId('workspace-context-bar');
  const content = await pane.evaluate((element) => getComputedStyle(element).backgroundColor);
  await expect(toolbar).toHaveCSS('background-color', content);
  await expect(active).toHaveCSS('background-color', content);
  await expect(toolbar).toHaveCSS('box-shadow', 'none');
  const bounds = (await active.boundingBox())!;
  const toolbarBounds = (await toolbar.boundingBox())!;
  const colors = await header.evaluate((element) => ({
    surface: getComputedStyle(element.closest('.workspace-titlebar')!).backgroundColor,
    canvas: getComputedStyle(element.querySelector('.folder-tab[data-active="true"]')!).backgroundColor,
  }));
  const screenshot = await page.screenshot({ path, animations: 'disabled' });
  const pixels = await page.evaluate(
    async ({ png, bounds, colors, toolbarTop }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const colorAt = (x: number, y: number) =>
        Array.from(context.getImageData(Math.floor(x * devicePixelRatio), Math.floor(y * devicePixelRatio), 1, 1).data);
      const bottom = toolbarTop;
      const joins = [bounds.x - 1, bounds.x + bounds.width].map((x) => colorAt(x, bottom - 1));
      const cutouts = [bounds.x - 4, bounds.x + bounds.width + 3].map((x) => colorAt(x, bottom - 8));
      const beneath = colorAt(bounds.x + bounds.width / 2, bottom + 1);
      const normalize = (color: string) => {
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        return Array.from(context.getImageData(0, 0, 1, 1).data);
      };
      return { joins, cutouts, beneath, canvas: normalize(colors.canvas), surface: normalize(colors.surface) };
    },
    { png: screenshot.toString('base64'), bounds, colors, toolbarTop: toolbarBounds.y },
  );
  expect(pixels.canvas).not.toEqual(pixels.surface);
  expect(pixels.joins).toEqual([pixels.canvas, pixels.canvas]);
  expect(pixels.cutouts).toEqual([pixels.surface, pixels.surface]);
  expect(pixels.beneath).toEqual(pixels.canvas);
}

for (const density of [1, 1.25, 2]) {
  for (const mode of ['dark', 'light']) {
    test.describe(`folder tab corners in ${mode} mode at ${density}x density`, () => {
      test.use({ deviceScaleFactor: density });

      test('file and comparison tabs meet the toolbar without gaps or square protrusions', async ({ page }, info) => {
        test.setTimeout(60_000);
        await setupTauriMock(page.context(), { launchDirectory: '/home/e2e/project', terminalDirectories: true });
        await page.addInitScript((mode) => localStorage.setItem('vrykell-theme-mode', mode), mode);
        await page.goto('/', { waitUntil: 'domcontentloaded' });
        await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
        await page.getByRole('button', { name: '版本控制', exact: true }).click();
        const row = page.getByTestId('git-unstaged-src/main.ts');
        await row.hover();
        await row.getByRole('button', { name: '打开工作文件' }).click();
        const editor = page.getByTestId('file-editor');
        const strip = page.getByTestId('workspace-instance-bar');
        await expect(editor.locator('.monaco-editor')).toBeVisible({ timeout: 15_000 });
        expect(
          await strip
            .locator('.folder-tab')
            .first()
            .evaluate((element) => getComputedStyle(element, '::before').content),
        ).toBe('""');
        await expectJoinedCorners(page, editor, info.outputPath('editor-first-tab-corners.png'));
        const more = strip.getByRole('button', { name: '全部工作区标签', exact: true });
        const selectedColor = await more.evaluate((element) => {
          const probe = document.createElement('span');
          probe.style.backgroundColor = 'var(--tab-menu-bg)';
          element.append(probe);
          const color = getComputedStyle(probe).backgroundColor;
          probe.remove();
          return color;
        });
        await expect(more).toHaveCSS('background-color', selectedColor);
        expect((await more.boundingBox())!.x + (await more.boundingBox())!.width).toBeLessThan(
          (await strip.locator('.folder-tab').first().boundingBox())!.x,
        );
        await more.hover();
        await expect(more).toHaveCSS('background-color', selectedColor);
        await more.click();
        await expect(more).toHaveCSS('background-color', selectedColor);
        await expect(more.locator('svg')).toHaveCSS('transform', 'matrix(-1, 0, 0, -1, 0, 0)');
        await more.click();
        await expect(more).toHaveAttribute('aria-expanded', 'false');
        await expect(more.locator('svg')).toHaveCSS('transform', 'none');
        await more.click();
        await page.keyboard.press('Escape');
        await expect(more.locator('svg')).toHaveCSS('transform', 'none');
        const secondFile = page.getByTestId('git-untracked-new file.ts');
        await secondFile.hover();
        await secondFile.getByRole('button', { name: '打开工作文件' }).click();
        const inactive = strip.locator('.folder-tab[data-active="false"]').first();
        const active = strip.locator('.folder-tab[data-active="true"]');
        await inactive.hover();
        const hover = await inactive.evaluate((element) => {
          const paint = getComputedStyle(element.querySelector('.folder-tab-content')!, '::before');
          const frame = getComputedStyle(element.closest('.workspace-titlebar')!);
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 1;
          const context = canvas.getContext('2d')!;
          const brightness = (color: string) => {
            context.clearRect(0, 0, 1, 1);
            context.fillStyle = color;
            context.fillRect(0, 0, 1, 1);
            const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
            return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
          };
          return {
            top: paint.borderTopRightRadius,
            bottom: paint.borderBottomRightRadius,
            layer: Number(getComputedStyle(element).zIndex),
            brightnessDifference: brightness(paint.backgroundColor) - brightness(frame.backgroundColor),
          };
        });
        expect(parseFloat(hover.bottom)).toBeGreaterThan(0);
        expect(hover.bottom).toBe(hover.top);
        expect(hover.layer).toBeGreaterThan(await active.evaluate((element) => Number(getComputedStyle(element).zIndex)));
        expect(mode === 'dark' ? hover.brightnessDifference : -hover.brightnessDifference).toBeGreaterThanOrEqual(16);
        await page.locator('.workspace-titlebar').screenshot({ path: info.outputPath('titlebar-hover.png'), animations: 'disabled' });
        for (const width of [1240, 760]) {
          await page.setViewportSize({ width, height: 800 });
          await expectJoinedCorners(page, editor, info.outputPath(`editor-corners-${width}.png`));
        }
        await page.setViewportSize({ width: 1240, height: 800 });
        await row.click();
        await page.getByTestId('git-staged-src/main.ts').click();
        const review = page.getByTestId('git-diff-review');
        await expect(review.locator('.monaco-diff-editor')).toBeVisible({ timeout: 15_000 });
        await expect(strip.getByRole('button', { name: '全部工作区标签', exact: true })).toHaveCSS('background-color', selectedColor);
        for (const width of [1240, 760]) {
          await page.setViewportSize({ width, height: 800 });
          await expectJoinedCorners(page, review, info.outputPath(`comparison-corners-${width}.png`));
        }
      });
    });
  }
}
