// The Reading Tracker's tests
import { test, expect, trackerTests, stored, sheet, connect } from '../.site/tests/kit/common.mjs';

async function add(page, title) {
	await page.click('label:has(input[value="next"])');
	await page.click('#add-book');
	await page.click('#add-by-hand');
	await page.fill('#title', title);
	await page.fill('#authors', 'A. Writer');
	await page.click('#book-save');
	await expect(page.locator('#book-dialog')).not.toBeVisible();
}
const titles = async page => Object.values((await stored(page, 'reading-tracker'))?.books || {}).map(b => b.title);

trackerTests({ name: 'Reading Tracker', store: 'reading-tracker', backup: 'safety', add, labels: titles });

test('the covers folder is the same on every device', async ({ page, device }) => {
	await sheet.reset();
	const key = await sheet.key();
	await page.goto('./');
	await connect(page, key);
	await page.click('#open-settings');
	await expect(page.locator('#folder')).toHaveAttribute('readonly', '');  // locked until Edit
	await page.click('#folder-edit');
	await page.fill('#folder', 'apps/books/covers');
	await page.click('#folder-save');
	await expect(page.locator('#folder-status')).toContainText('on every device');
	await expect.poll(async () => JSON.stringify(await sheet.dump())).toContain('apps/books/covers');
	const other = await device();
	await other.goto('./');
	await connect(other, key);
	await expect.poll(async () => (await stored(other, 'reading-tracker')).settings.folder).toBe('apps/books/covers');
	await other.click('#open-settings');
	await expect(other.locator('#folder')).toHaveValue('apps/books/covers');
});
