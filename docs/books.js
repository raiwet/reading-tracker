// ═════════════════════════════════════════════
// Books as data: Sheet rows, the open book database (Open Library, with Google Books
// for anything it's missing), and small helpers. Nothing here touches the page.
// ═════════════════════════════════════════════
const Books = (function () {
	const TABLE = 'Books';
	const STATUSES = ['To read', 'Reading', 'Read'];

	// The Sheet's columns, with their number formats ('@' is plain text)
	const COLUMNS = [
		['Book ID', '@'], ['Status', '@'], ['Title', '@'], ['Authors', '@'], ['Pages', '0'], ['Started', 'yyyy-mm-dd'], ['Finished', 'yyyy-mm-dd'],
		['Category', '@'], ['Rating', '0'], ['Description', '@'], ['Notes', '@'], ['Published', '@'], ['ISBN', '@'], ['Cover', '@'],
		['Open Library', '@'], ['Order', '0'], ['Added', '@'],
	];

	const today = () => new Date().toLocaleDateString('en-CA');
	const alpha = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' });
	const isDay = d => /^\d{4}-\d{2}-\d{2}$/.test(d);

	// Authors are kept as a list; in the Sheet they're one cell, split by semicolons
	const splitAuthors = v => [...new Set(String(v || '').split(/\s*[;\n]\s*/).map(a => a.trim().replace(/\s+/g, ' ')).filter(Boolean))];
	const row = b => [b.id, b.status, b.title, b.authors.join('; '), b.pages, b.started, b.finished, b.category, b.rating, b.description, b.notes, b.published, b.isbn, b.cover, b.olid, b.order, b.added];

	function fromTable(table) {
		const books = {};
		if (!table || !table.rows) return books;
		const at = {};
		table.headers.forEach((name, i) => { at[name] = i; });
		const get = (r, name) => at[name] === undefined || r[at[name]] === null ? '' : r[at[name]];
		const day = v => isDay(String(v).slice(0, 10)) ? String(v).slice(0, 10) : '';
		const int = v => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? n : ''; };
		for (const r of table.rows) {
			const id = String(get(r, 'Book ID')).trim(), title = String(get(r, 'Title')).trim();
			if (!id || !title) continue;
			const status = STATUSES.find(s => s.toLowerCase() === String(get(r, 'Status')).trim().toLowerCase()) || 'To read';
			books[id] = tidy({
				id, status, title, authors: splitAuthors(get(r, 'Authors')), pages: int(get(r, 'Pages')), started: day(get(r, 'Started')), finished: day(get(r, 'Finished')),
				category: String(get(r, 'Category')).trim(), rating: int(get(r, 'Rating')), description: String(get(r, 'Description')).trim(), notes: String(get(r, 'Notes')).trim(),
				published: String(get(r, 'Published')).trim(), isbn: String(get(r, 'ISBN')).trim(), cover: String(get(r, 'Cover')).trim(), olid: String(get(r, 'Open Library')).trim(),
				order: Number(get(r, 'Order')) || 0, added: String(get(r, 'Added')),
			});
		}
		return books;
	}
	// Fills in anything an older or hand-typed book is missing
	function tidy(b) {
		return Object.assign({ authors: [], pages: '', started: '', finished: '', category: '', rating: '', description: '', notes: '', published: '', isbn: '', cover: '', olid: '', order: 0, added: '' }, b, {
			authors: Array.isArray(b.authors) ? b.authors : splitAuthors(b.authors),
			rating: b.rating && b.rating >= 1 && b.rating <= 5 ? Math.round(b.rating) : '',
			cover: /^(https:\/\/|data:image\/)/.test(b.cover || '') ? b.cover : '',
		});
	}

	// Lists: up next (in your order, then oldest added first), and read (newest finished first)
	const upNext = books => books.filter(b => b.status === 'To read').sort((a, b) => (a.order || 0) - (b.order || 0) || a.added.localeCompare(b.added));
	const reading = books => books.filter(b => b.status === 'Reading').sort((a, b) => (b.started || '').localeCompare(a.started || ''));
	const done = books => books.filter(b => b.status === 'Read').sort((a, b) => (b.finished || '').localeCompare(a.finished || '') || b.added.localeCompare(a.added));
	const byAuthor = (books, name) => books.filter(b => b.authors.some(a => a.toLowerCase() === name.toLowerCase()));

	// Searching your books: every word has to be in the title, authors, category, notes or description
	function find(books, words) {
		const w = words.toLowerCase().split(/\s+/).filter(Boolean);
		if (!w.length) return books;
		return books.filter(b => {
			const hay = [b.title, b.authors.join(' '), b.category, b.notes, b.description, b.published].join(' ').toLowerCase();
			return w.every(x => hay.includes(x));
		});
	}

	// ── The open book database ───────────────────

	const OPEN_LIBRARY = 'https://openlibrary.org';
	const cover = (id, size = 'M') => id ? `https://covers.openlibrary.org/b/id/${id}-${size}.jpg?default=false` : '';
	const bigger = url => url.replace(/-[SM]\.jpg$/, '-L.jpg');
	// Google Books' cover for the same ISBN, for when Open Library's won't load
	const altCover = isbn => isbn ? `https://books.google.com/books/content?vid=ISBN${encodeURIComponent(isbn)}&printsec=frontcover&img=1&zoom=1` : '';

	// Search by title, author or ISBN: up to 12 matches, each a book you can add
	async function search(text, signal) {
		const isbn = text.replace(/[\s-]/g, '');
		const q = /^(97[89])?\d{9}[\dX]$/i.test(isbn) ? `isbn:${isbn}` : text;
		const fields = 'key,title,subtitle,author_name,cover_i,first_publish_year,number_of_pages_median,isbn,subject';
		const r = await fetch(`${OPEN_LIBRARY}/search.json?q=${encodeURIComponent(q)}&fields=${fields}&limit=12`, { signal });
		if (!r.ok) throw new Error('search');
		const data = await r.json();
		return (data.docs || []).filter(d => d.title).map(d => ({
			title: d.subtitle && d.title.length + d.subtitle.length < 70 ? `${d.title}: ${d.subtitle}` : d.title,
			authors: [...new Set(d.author_name || [])],
			pages: d.number_of_pages_median || '',
			published: d.first_publish_year ? String(d.first_publish_year) : '',
			isbn: (d.isbn || []).find(x => x.length === 13) || (d.isbn || [])[0] || '',
			cover: cover(d.cover_i, 'L') || altCover(((d.isbn || []).find(x => x.length === 13) || (d.isbn || [])[0] || '')),
			olid: d.key || '',
			subjects: (d.subject || []).slice(0, 12),
		}));
	}

	// The description, from Open Library's page for the book, or Google Books if it has none.
	// Google Books can also fill in pages or a cover that Open Library doesn't have.
	async function details(result) {
		const details = {};
		if (result.olid) {
			try {
				const w = await fetch(`${OPEN_LIBRARY}${result.olid}.json`).then(r => r.json());
				const d = typeof w.description === 'string' ? w.description : w.description && w.description.value;
				if (d) details.description = clean(d);
			} catch (e) {}
		}
		{
			try {
				const q = result.isbn ? `isbn:${result.isbn}` : `intitle:${result.title}${result.authors[0] ? ' inauthor:' + result.authors[0] : ''}`;
				const g = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=1`).then(r => r.json());
				const v = (g.items || [])[0] && g.items[0].volumeInfo;
				if (v) {
					if (!details.description && v.description) details.description = clean(v.description);
					if (!result.pages && v.pageCount) details.pages = v.pageCount;
					const img = v.imageLinks && (v.imageLinks.thumbnail || v.imageLinks.smallThumbnail);
					if (img) details.altCover = img.replace(/^http:/, 'https:').replace('&edge=curl', '');
					if (!result.cover && img) details.cover = img.replace(/^http:/, 'https:').replace('&edge=curl', '');
				}
			} catch (e) {}
		}
		// A sharper cover from Apple, if it's clearly the same book
		const apple = await appleCovers(result.title, result.authors[0]);
		if (apple[0] && apple[0].score >= 2) details.appleCover = apple[0].art;
		return details;
	}
	// Apple Books covers for a title (and author): large, sharp artwork. Best match first.
	const plain = s => String(s || '').toLowerCase().replace(/[:(].*$/, '').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
	async function appleCovers(title, author) {
		if (typeof Apple === 'undefined' || !title) return [];
		let found = [];
		try { found = await Apple.search([plain(title), author || ''].join(' ').trim(), 'ebook'); } catch (e) { return []; }
		const t = plain(title), last = String(author || '').split(' ').pop().toLowerCase();
		const score = r => (plain(r.title) === t ? 2 : plain(r.title).startsWith(t) ? 1 : 0) + (last && r.by.toLowerCase().includes(last) ? 1 : 0);
		return found.map(r => Object.assign(r, { score: score(r) })).sort((a, b) => b.score - a.score);
	}

	// Descriptions come with links, markup and "([source][1])" notes; keep just the words
	function clean(text) {
		return String(text).replace(/\(\s*\[[^\]]*\]\[\d+\]\s*\)/g, '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/\[([^\]]+)\]\[\d+\]/g, '$1').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
			.replace(/^\s*\[\d+\]:.*$/gm, '').replace(/-{3,}[\s\S]*$/, '').replace(/\*{1,2}([^*\n]+)\*{1,2}/g, '$1').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
	}

	return { TABLE, STATUSES, COLUMNS, today, alpha, isDay, splitAuthors, row, fromTable, tidy, upNext, reading, done, byAuthor, find, search, details, appleCovers, bigger, altCover, clean };
})();
