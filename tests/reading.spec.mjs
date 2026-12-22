// The Reading Tracker's tests
import { test, expect, trackerTests, stored } from '../.site/tests/kit/common.mjs';

async function add(page, title) {
	await page.click('label:has(input[value="next"])');
	await page.click('#add');
	await page.click('#manual');
	await page.fill('#title', title);
	await page.fill('#authors', 'A. Writer');
	await page.click('#book-go');
	await expect(page.locator('#book-dialog')).not.toBeVisible();
}
const titles = async page => Object.values((await stored(page, 'reading-tracker'))?.books || {}).map(b => b.title);

trackerTests({ name: 'Reading Tracker', store: 'reading-tracker', backup: 'safety', add, labels: titles });
