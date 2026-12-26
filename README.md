# Reading Tracker

What you're reading, what's up next, and what you've read: title, authors, pages, start and finish dates, category, rating, description and your review or notes. Searching Open Library fills most of it in, with the cover, and Google Books fills in descriptions it doesn't have. Each author is listed separately, and tapping one shows only your books by them. Saves on the device first, then to your own Google Sheet. Covers you upload go full size to a folder in your Google Drive (set in Settings, reading-tracker/covers to start), saved there by the Sheet's script.

Live at **[raiwet.ca/reading-tracker](https://raiwet.ca/reading-tracker/)**, served by GitHub Pages from `docs/`.

## Before relying on it

- **Book details come from Open Library and Google Books,** and can be wrong or for another edition, most of all page counts, dates and covers. Check them as you add a book.
- **Covers you upload are shared by a long, random link,** so the page can show them. Anyone with that link could open one.
- **If either service changes or shuts down,** searching stops working. What's saved stays.
- **What's only on the device can be lost.** An iPhone's or iPad's browser can erase it after about a week without a visit, unless the tool's on the Home Screen, which keeps a separate copy of its own. Connect a Sheet, or save a backup.
- **Anyone with the Sheet's address and key, or its connection link, can read and change what's in it.** Treat them like a password.

## Files

| File | What it is |
| --- | --- |
| `docs/index.html` | The page |
| `docs/assets/css/style.css` | This tool's own styles |
| `docs/assets/js/apple.js` | Apple's search (iTunes Search API): large artwork for books, and later movies and TV shows |
| `docs/assets/js/books.js` | Books as data: Sheet rows, the book search, and descriptions |
| `docs/assets/js/app.js` | The page itself |
| `docs/assets/svg/icon.svg`, `docs/assets/png/icon.png` | Its icon (the PNG is for home screens) |

## Shared files

It also loads files shared by all the tools from the main site (raiwet.github.io), by
dated release. This one uses **2026-12-25-2**:

- `/projects/assets/css/2026-12-25-2/tool.css` and `scroll.css`: the base look and scroll bars
- `/projects/assets/js/2026-12-25-2/look.js`: the site's look when opened from raiwet.ca
- `/projects/assets/js/2026-12-25-2/sheet-script.gs`: the script its Google Sheet runs

To move it to a newer release, change `2026-12-25-2` in `docs/index.html` and check the
tool still looks and works right. Details are in the main site's
`docs/projects/assets/js/README.md`.

Your data is saved in the browser on raiwet.ca, so it isn't affected by which repo
serves the page.

## Updating

`docs/index.html` loads this tool's own files with a version tag, like
`app.js?v=2026-12-21b`. When you change `style.css` or a `.js` file, change the tag
too (any new text works), so browsers load the new file straight away instead of a
copy they kept for up to 10 minutes.

## Tests

The tests check that it opens without errors, saves on the device (in the browser's database), syncs to a Sheet and on to a second device, restores from a backup and an earlier copy, and works offline. They run on GitHub after every push.

To run them on your own computer (needs Node):

```
cd tests
git clone https://github.com/raiwet/raiwet.github.io .site
npm ci
npx playwright install chromium
npx playwright test
```
