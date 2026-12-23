(function () {
	const $ = id => document.getElementById(id);
	const today = Books.today;
	const niceDate = d => new Date(d + 'T12:00').toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: d.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric' });
	const uuid = () => crypto.randomUUID ? crypto.randomUUID() : [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
	const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
	const PENCIL_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>';
	const plural = (n, one, many) => `${n.toLocaleString('en-CA')} ${n === 1 ? one : many || one + 's'}`;
	const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 864e5);

	// ── What's kept on this device ───────────────
	// books: everything, by ID. queue: changes the Sheet hasn't got yet.

	const STORAGE_KEY = 'reading-tracker';
	let data;
	try { data = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch (e) {}
	data = Object.assign({ books: {}, queue: [], lastSync: 0 }, data || {});
	// What's saved has a version. When its shape changes, raise DATA_VERSION and upgrade older
	// data here, one version at a time (if (data.v < 2) { …; data.v = 2; }), so nothing saved is lost.
	const DATA_VERSION = 1;
	if (!(data.v >= 1)) data.v = 1;  // saved before versions were added
	if (data.v > DATA_VERSION) console.warn('Saved by a newer version of this tool; it may not all show here.');
	data.settings = Object.assign({ url: '', key: '', folder: 'reading-tracker/covers' }, data.settings || {});
	for (const id in data.books) data.books[id] = Books.tidy(data.books[id]);
	const keep = () => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch (e) { say('This device is out of room, so this wasn\u2019t saved.'); } };
	const allBooks = () => Object.values(data.books);

	const queue = (op, later) => syncer.queue(op, later);  // waits for the next sync (sync.js)

	// ── Syncing with the Sheet ───────────────────

	const connected = () => syncer.connected();  // to a Sheet, or a file
	const headers = cols => cols.map(c => c[0]), formats = cols => cols.map(c => c[1]);

	const SETTINGS = 'Reading settings', DEFAULT_FOLDER = 'reading-tracker/covers';  // its own tab, so it can't clash with another tracker's
	function changeToRows(op) {
		if (op.type === 'save') return data.books[op.id] && { action: 'save', table: Books.TABLE, headers: headers(Books.COLUMNS), formats: formats(Books.COLUMNS), rows: [Books.row(data.books[op.id])] };
		if (op.type === 'delete') return { action: 'delete', table: Books.TABLE, id: 'Book ID', ids: [op.id] };
		// Settings every device shares: the covers folder
		if (op.type === 'settings') return { action: 'save', table: SETTINGS, headers: ['Setting', 'Value'], formats: ['@', '@'], rows: [['Covers folder', data.settings.folder || DEFAULT_FOLDER]] };
	}

	// Saving and syncing are the shared sync.js: the Sheet, or a file on this computer. This says
	// how changes become rows (changeToRows) and how what comes back is merged in (apply).
	const syncer = ToolSync({
		tool: 'reading-tracker', name: 'Reading Tracker',
		data: () => data, keep,
		conn: { get: () => data.settings },
		toOps: changeToRows,
		pull: () => [Books.TABLE, SETTINGS],
		apply(tables) {
			// The covers folder from the Sheet, unless it was just changed here and is still on its way
			const set = tables[SETTINGS], row = set && (set.rows || []).find(r => r[0] === 'Covers folder');
			if (row && String(row[1] || '').trim() && !data.queue.some(op => op.type === 'settings')) {
				data.settings.folder = String(row[1]).trim();
				if (!editingFolder) $('folder').value = data.settings.folder;
			}
			// What the Sheet has, with any changes made while this was happening on top
			const fresh = Books.fromTable(tables[Books.TABLE]);
			for (const op of data.queue) {
				if (op.type === 'save' && data.books[op.id]) fresh[op.id] = data.books[op.id];
				if (op.type === 'delete') delete fresh[op.id];
			}
			data.books = fresh;
		},
		everything: () => Object.keys(data.books).map(id => ({ type: 'save', id })).concat((data.settings.folder || DEFAULT_FOLDER) !== DEFAULT_FOLDER ? [{ type: 'settings' }] : []),
		render: () => { render(); },
		shown: () => { $('nudge').hidden = connected() || nudgeClosed; },
	});
	const sync = () => syncer.run();

	const showSync = () => syncer.show();

	// ── Messages ─────────────────────────────────

	// Messages pop up at the bottom for a few seconds, longer if there's more to read; a deletion offers Undo.
	let toastTimer;
	function say(text, undo) {
		if (!text) return;
		const toast = $('toast');
		clearTimeout(toastTimer);
		$('toast-text').textContent = text;
		$('toast-undo').hidden = !undo;
		$('toast-undo').onclick = () => { hide(); undo(); };
		// An open pop-up blocks taps outside it, so the toast goes inside the top one (or back under the page)
		const host = [...document.querySelectorAll('dialog[open]')].pop() || $('toast-home');
		if (toast.parentElement !== host) { toast.classList.remove('show'); host.append(toast); }
		requestAnimationFrame(() => requestAnimationFrame(() => toast.classList.add('show')));
		const hide = () => toast.classList.remove('show');
		toastTimer = setTimeout(hide, Math.min(8000, (undo ? 6000 : 3000) + text.length * 30));
	}

	// ── A bubble above Settings until a Sheet is connected ──

	let nudgeClosed = false;
	$('nudge-close').addEventListener('click', () => { nudgeClosed = true; $('nudge').hidden = true; });
	$('nudge-settings').addEventListener('click', () => $('open-settings').click());

	// ── Pop-ups ──────────────────────────────────

	// Opening a pop-up focuses the pop-up itself, so Done isn't highlighted
	const showModal = HTMLDialogElement.prototype.showModal;
	HTMLDialogElement.prototype.showModal = function () {
		showModal.call(this);
		this.tabIndex = -1;
		this.focus({ preventScroll: true });
	};

	// iPhone: keep pop-ups above the keyboard, and their header (with Done) in view
	(function () {
		const viewport = window.visualViewport;
		if (viewport) {
			const fitDialogs = () => {
				document.documentElement.style.setProperty('--vh', viewport.height + 'px');
				const keyboard = viewport.height < innerHeight - 80;
				document.querySelectorAll('dialog[open]').forEach(d => {
					if (keyboard) Object.assign(d.style, { top: viewport.offsetTop + 8 + 'px', bottom: 'auto', margin: '0 auto', maxHeight: viewport.height - 16 + 'px' });
					else Object.assign(d.style, { top: '', bottom: '', margin: '', maxHeight: '' });
					const f = d.querySelector(':focus');
					if (keyboard && f && f.matches('input, textarea, select')) { d.scrollTop = 0; f.scrollIntoView({ block: 'nearest' }); }
				});
			};
			viewport.addEventListener('resize', fitDialogs);
			viewport.addEventListener('scroll', fitDialogs);
			fitDialogs();
		}
		document.querySelectorAll('dialog').forEach(d => {
			d.addEventListener('scroll', () => { if (d.scrollTop) d.scrollTop = 0; });
			d.addEventListener('focusin', e => {
				const body = d.querySelector('.dialog-body');
				if (body && body.contains(e.target)) setTimeout(() => { d.scrollTop = 0; e.target.scrollIntoView({ block: 'nearest' }); }, 300);
			});
		});
	})();

	document.querySelectorAll('dialog').forEach(d => {
		d.querySelector('[data-close]').addEventListener('click', () => d.close());
		d.addEventListener('click', e => { if (e.target === d) d.close(); });  // tapping outside
	});
	$('open-guide').addEventListener('click', () => $('guide').showModal());
	$('open-settings').addEventListener('click', () => { fillConnection(); $('settings').showModal(); });

	// ── The Sheet connection ─────────────────────
	// Once connected, the address and key are locked until you tap Edit.

	let editingSheet = false;
	function showConnection(message) {
		const connected = syncer.sheetOn(), locked = connected && !editingSheet;  // the Sheet itself, whichever place is chosen
		for (const id of ['sheet-url', 'sheet-key']) { $(id).readOnly = locked; $(id).classList.toggle('locked', locked); }
		$('connect').disabled = locked;
		$('edit-sheet').disabled = !connected;
		$('edit-sheet').textContent = editingSheet ? 'Cancel' : 'Edit';
		$('disconnect').hidden = !(connected && editingSheet);
		$('sheet-state').className = 'sheet-state' + (connected ? ' on' : '') + (connected && syncer.problem && syncer.problem !== 'offline' ? ' trouble' : '');
		$('sheet-state-text').textContent = !connected ? 'Not connected' : syncer.problem === 'key' ? 'Key not accepted' : syncer.problem && syncer.problem !== 'offline' ? 'Connected, but not syncing' : syncer.problem === 'offline' ? 'Connected, offline for now' : 'Sync is on';
		$('connect-status').textContent = message !== undefined ? message : connected ? $('sync-status').textContent : 'Paste in the address and key from setting up sync, then tap Save. The Guide shows how.';
	}
	function fillConnection() {
		$('folder').value = data.settings.folder || DEFAULT_FOLDER;
		editingFolder = false;
		showFolder();
		$('sheet-url').value = data.settings.url;
		$('sheet-key').value = data.settings.key;
		editingSheet = false;
		showConnection();
	}
	document.querySelectorAll('[data-open-guide]').forEach(b => b.addEventListener('click', () => {
		$('settings').close();
		$('guide').showModal();
		const at = $(b.dataset.openGuide || 'guide-setup');
		if (at) at.scrollIntoView({ block: 'start' });
	}));
	// The covers folder: a path in Drive, like apps/reading-tracker/covers. Locked until you tap
	// Edit; Save sends it to the Sheet, so every device uses the same folder.
	let editingFolder = false;
	function showFolder(message) {
		$('folder').readOnly = !editingFolder;
		$('folder').classList.toggle('locked', !editingFolder);
		$('folder-save').disabled = !editingFolder;
		$('folder-edit').textContent = editingFolder ? 'Cancel' : 'Edit';
		$('folder-status').textContent = message !== undefined ? message : connected() ? 'Every device uses this folder.' : 'Connect a Google Sheet to use this folder on every device.';
	}
	$('folder-edit').addEventListener('click', () => {
		editingFolder = !editingFolder;
		if (!editingFolder) $('folder').value = data.settings.folder || DEFAULT_FOLDER;  // Cancel: back to what's saved
		showFolder(editingFolder ? 'Change the folder, then tap Save.' : undefined);
		if (editingFolder) $('folder').focus();
	});
	function saveFolder() {
		const path = $('folder').value.split('/').map(s => s.trim()).filter(Boolean).join('/') || DEFAULT_FOLDER;
		data.settings.folder = path;
		$('folder').value = path;
		editingFolder = false;
		queue({ type: 'settings' });  // to the Sheet, so every device uses the same folder
		sync();
		showFolder(connected() ? `Saved. Covers you upload will go in ${path}, on every device.` : `Saved on this device. Connect a Google Sheet to use it on every device.`);
	}
	$('folder-save').addEventListener('click', saveFolder);
	$('folder').addEventListener('keydown', e => { if (e.key === 'Enter' && editingFolder) { e.preventDefault(); saveFolder(); } });

	$('edit-sheet').addEventListener('click', () => {
		if (editingSheet) return fillConnection();
		editingSheet = true;
		showConnection('Change the address or key, then tap Save.');
		$('sheet-url').focus();
	});
	async function connect(url, key, done) {
		Object.assign(data.settings, { url, key });
		// Everything here goes up to the Sheet
		for (const id of Object.keys(data.books)) if (!data.queue.some(o => o.id === id)) data.queue.push({ type: 'save', id });
		keep();
		editingSheet = false;
		showConnection('Connecting…');
		await sync();
		showConnection(syncer.problem ? $('sync-status').textContent : done);
	}
	$('connect').addEventListener('click', async () => {
		const url = $('sheet-url').value.trim(), key = $('sheet-key').value.trim();
		if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) return showConnection('That address doesn\u2019t look right. It starts with https://script.google.com/macros/s/ and ends with /exec.');
		if (!key) return showConnection('Paste in the key too.');
		showConnection('Checking the Sheet…');
		if (!(await syncer.checkSheet(url, key))) return showConnection('Not connected. Nothing was changed in that Sheet.');  // another tracker's Sheet, and you said no
		connect(url, key, 'Connected. Your books are syncing.');
	});
	$('disconnect').addEventListener('click', () => {
		Object.assign(data.settings, { url: '', key: '' });
		keep();
		syncer.problem = '';
		fillConnection();
		showConnection('Sync is off on this device. Your books stay here, and in what was already synced.');
		showSync();
	});

	$('copy-script').addEventListener('click', async () => {
		const button = $('copy-script');
		try {
			const text = fetch('/assets/js/projects/2026-12b/sheet-script.gs').then(r => { if (!r.ok) throw new Error(); return r.text(); });
			// Safari needs the copy to start right at the tap, so it's given the download to wait for
			if (window.ClipboardItem) await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then(t => new Blob([t], { type: 'text/plain' })) })]);
			else await navigator.clipboard.writeText(await text);
			button.textContent = 'Copied';
		} catch (e) {
			button.textContent = 'Couldn\u2019t copy';
			open('/assets/js/projects/2026-12b/sheet-script.gs', '_blank', 'noopener');
		}
		setTimeout(() => { button.textContent = 'Copy the script'; }, 2000);
	});


	// ── Covers and authors ───────────────────────

	// The cover, a smaller copy for lists; the title on a tint if there isn't one
	function cover(book, big) {
		const box = el('span', { className: 'cover' + (big ? ' big' : '') });
		box.setAttribute('aria-hidden', 'true');
		const words = () => box.replaceChildren(el('span', { className: 'cover-title', textContent: book.title || '?' }));
		if (!book.cover) { words(); return box; }
		const src = Apple.isApple(book.cover) ? Apple.sized(book.cover, big ? 600 : 240) : isDrive(book.cover) ? book.cover.replace(/sz=w\d+/, big ? 'sz=w600' : 'sz=w240') : big || book.cover.startsWith('data:') ? book.cover : book.cover.replace('-L.jpg', '-M.jpg');
		const img = el('img', { src, alt: '', loading: 'lazy' });
		// If it won't load, Google Books' cover for the same ISBN, then the title
		const backup = !book.cover.includes('books.google.com') && !book.cover.startsWith('data:') && !isDrive(book.cover) && Books.altCover(book.isbn);
		let tried = false;
		img.addEventListener('error', () => { if (backup && !tried) { tried = true; img.src = backup; } else words(); });
		img.addEventListener('load', () => { if (img.naturalWidth < 5) words(); });  // a blank stand-in
		box.append(img);
		return box;
	}
	// Each author on their own, tappable to see your books by them
	function byLine(b) {
		const line = el('span', { className: 'book-authors' });
		b.authors.forEach((a, i) => {
			if (i) line.append(i === b.authors.length - 1 ? ' and ' : ', ');
			const btn = el('button', { type: 'button', className: 'author', textContent: a });
			btn.addEventListener('click', () => openAuthor(a));
			line.append(btn);
		});
		return line;
	}
	const isDrive = url => /^https:\/\/drive\.google\.com\/thumbnail\?/.test(url || '');
	const starsText = n => n ? '★'.repeat(n) + '☆'.repeat(5 - n) : '';

	// ── The lists ────────────────────────────────

	function bookRow(book, kind) {
		const pencil = el('button', { type: 'button', className: 'icon-btn', innerHTML: PENCIL_ICON });
		pencil.setAttribute('aria-label', `Edit ${book.title}`);
		pencil.addEventListener('click', () => openBook(book.id));
		const acts = el('div', { className: 'book-actions' });
		const info = [];
		if (book.status === 'Reading') {
			const days = book.started ? daysBetween(book.started, today()) : 0;
			info.push(book.started ? `Started ${niceDate(book.started)}${days > 0 ? ` · ${plural(days, 'day')}` : ''}` : 'Reading', book.pages ? plural(book.pages, 'page') : '');
			const fin = el('button', { type: 'button', textContent: 'Finished' });
			fin.addEventListener('click', () => finishReading(book.id));
			acts.append(fin);
		} else if (book.status === 'To read') {
			info.push(book.pages ? plural(book.pages, 'page') : '', book.category, book.published);
			const go = el('button', { type: 'button', textContent: 'Start' });
			go.setAttribute('aria-label', `Start reading ${book.title}`);
			go.addEventListener('click', () => startReading(book.id));
			acts.append(go);
		} else {
			info.push(book.finished ? `Finished ${niceDate(book.finished)}` : 'Read', book.pages ? plural(book.pages, 'page') : '', book.category);
		}
		acts.prepend(pencil);
		return el('div', { className: 'book' },
			cover(book),
			el('div', {}, el('b', { textContent: book.title }), ...(book.authors.length ? [byLine(book)] : []),
				...(book.status === 'Read' && book.rating ? [el('span', { className: 'book-rating', textContent: starsText(book.rating), title: `${book.rating} out of 5` })] : []),
				el('span', { className: 'muted', textContent: info.filter(Boolean).join(' · ') })),
			acts);
	}

	let readShown = 40;
	function render() {
		const books = allBooks();
		// Reading now, then up next
		const now = Books.reading(books), next = Books.upNext(books);
		$('reading-now').replaceChildren(...(now.length ? [el('div', { className: 'list-head' }, el('h2', { textContent: 'Reading now' })), el('div', { className: 'reading-now' }, ...now.map(b => bookRow(b)))] : []));
		$('up-next').replaceChildren(el('div', { className: 'list-head' }, el('h2', { textContent: 'Up next' }), el('span', { className: 'muted', textContent: next.length ? plural(next.length, 'book') : '' })),
			...(next.length ? next.map(b => bookRow(b)) : [el('p', { className: 'muted', textContent: books.length ? 'Nothing up next. Tap Add a book to find one.' : 'No books yet. Tap Add a book to search for one.' })]));

		// Read: newest first, a heading for each year
		const read = Books.done(books), found = Books.find(read, $('read-search').value);
		const year = today().slice(0, 4), thisYear = read.filter(b => (b.finished || '').startsWith(year));
		const pages = list => list.reduce((t, b) => t + (Number(b.pages) || 0), 0);
		const stat = (label, value, note) => el('div', {}, el('dt', { textContent: label }), el('dd', { textContent: value }), ...(note ? [el('span', { className: 'muted', textContent: note })] : []));
		$('read-stats').replaceChildren(stat(`In ${year}`, plural(thisYear.length, 'book'), plural(pages(thisYear), 'page')), stat('All time', plural(read.length, 'book'), plural(pages(read), 'page')));
		const out = [], groups = {};
		for (const b of found) (groups[(b.finished || '').slice(0, 4) || 'No date'] = groups[(b.finished || '').slice(0, 4) || 'No date'] || []).push(b);
		let n = 0;
		for (const [y, list] of Object.entries(groups)) {
			if (n >= readShown) break;
			out.push(el('div', { className: 'list-head' }, el('h2', { textContent: y }), el('span', { className: 'muted', textContent: `${plural(list.length, 'book')} · ${plural(pages(list), 'page')}` })));
			for (const b of list) { if (n++ >= readShown) break; out.push(bookRow(b)); }
		}
		$('read-list').replaceChildren(...(out.length ? out : [el('p', { className: 'muted', textContent: read.length ? 'Nothing matches.' : 'Nothing read yet. Books you finish show up here.' })]));
		$('read-more').hidden = found.length <= readShown;
		// By year and category, in the side column
		const bars = (target, rows, text) => {
			const top = Math.max(1, ...rows.map(r => r[1]));
			target.replaceChildren(...rows.map(([name, v]) => el('div', { className: 'bar-row' }, el('div', {},
				el('div', { className: 'bar-label' }, el('span', { textContent: name }), el('span', { className: 'amount', textContent: text(v) })),
				el('div', { className: 'meter' }, el('span', { style: `width: ${v / top * 100}%` }))))));
		};
		const count = key => { const c = {}; for (const b of read) { const k = key(b); if (k) c[k] = (c[k] || 0) + 1; } return Object.entries(c); };
		bars($('by-year'), count(b => (b.finished || '').slice(0, 4)).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 8), v => plural(v, 'book'));
		const cats = count(b => b.category).sort((a, b) => b[1] - a[1]).slice(0, 8);
		bars($('by-category'), cats, v => plural(v, 'book'));
		$('by-category-title').hidden = !cats.length;
		$('read-side').hidden = !read.length;

		renderAuthors();
		// Suggestions for the form
		const used = [...new Set(books.map(b => b.category).filter(Boolean))].sort(Books.alpha);
		$('categories').replaceChildren(...used.concat(pickedSubjects.filter(s => !used.includes(s))).map(c => el('option', { value: c })));
		$('author-names').replaceChildren(...authorNames().map(a => el('option', { value: a })));
	}
	$('read-search').addEventListener('input', () => { readShown = 40; render(); });
	$('read-more').addEventListener('click', () => { readShown += 40; render(); });

	// ── Authors ──────────────────────────────────

	function authorCounts() {
		const c = {};
		for (const b of allBooks()) for (const a of b.authors) {
			const k = Object.keys(c).find(x => x.toLowerCase() === a.toLowerCase()) || a;
			c[k] = c[k] || { all: 0, read: 0 };
			c[k].all++;
			if (b.status === 'Read') c[k].read++;
		}
		return c;
	}
	const authorNames = () => Object.keys(authorCounts()).sort(Books.alpha);
	// Sorted by last name, the way shelves are
	const lastName = a => a.split(' ').filter(w => !/^(jr\.?|sr\.?|ii|iii|iv)$/i.test(w)).pop() || a;
	function renderAuthors() {
		const c = authorCounts(), q = $('author-search').value.trim().toLowerCase();
		const names = Object.keys(c).filter(a => !q || a.toLowerCase().includes(q)).sort((a, b) => Books.alpha(lastName(a), lastName(b)) || Books.alpha(a, b));
		$('author-list').replaceChildren(...(names.length ? names.map(a => {
			const row = el('button', { type: 'button', className: 'author-row' }, el('span', { textContent: a }),
				el('span', { className: 'muted', textContent: plural(c[a].all, 'book') + (c[a].read && c[a].read !== c[a].all ? ` · ${c[a].read} read` : c[a].read ? ' · all read' : '') }));
			row.addEventListener('click', () => openAuthor(a));
			return row;
		}) : [el('p', { className: 'muted', textContent: Object.keys(c).length ? 'No author by that name.' : 'Authors of your books show up here.' })]));
	}
	$('author-search').addEventListener('input', renderAuthors);

	// Your books by one author, in all your lists
	let authorShown = '';
	function openAuthor(name) {
		authorShown = name;
		const books = Books.byAuthor(allBooks(), name);
		const parts = [['Reading now', Books.reading(books)], ['Up next', Books.upNext(books)], ['Read', Books.done(books)]].filter(p => p[1].length);
		$('author-title').textContent = name;
		$('author-books').replaceChildren(...(parts.length ? parts.flatMap(([h, list]) => [el('h3', { textContent: `${h} · ${list.length}` }), ...list.map(b => bookRow(b))]) : [el('p', { className: 'muted', textContent: 'None of your books are by them any more.' })]));
		if (!$('author-dialog').open) $('author-dialog').showModal();
	}
	const refreshAuthor = () => { if ($('author-dialog').open && authorShown) openAuthor(authorShown); };

	// ── Views ────────────────────────────────────

	const view = () => document.querySelector('[name=view]:checked').value;
	function showView() { for (const v of ['next', 'read', 'authors']) $('view-' + v).hidden = view() !== v; }
	document.querySelectorAll('[name=view]').forEach(r => r.addEventListener('change', showView));

	// ── Start, finish, and moving a book ─────────

	function changeBook(b, edits, said, undoSaid) {
		const before = Object.assign({}, b);
		Object.assign(b, edits);
		queue({ type: 'save', id: b.id });
		render();
		refreshAuthor();
		sync();
		say(said, () => { Object.assign(b, before); queue({ type: 'save', id: b.id }); render(); refreshAuthor(); sync(); say(undoSaid); });
	}
	function startReading(id) {
		const b = data.books[id];
		if (b) changeBook(b, { status: 'Reading', started: b.started || today() }, `Started ${b.title}.`, `${b.title} is back in Up next.`);
	}
	function finishReading(id) {
		const b = data.books[id];
		if (!b) return;
		changeBook(b, { status: 'Read', finished: today(), started: b.started || today() }, `Finished ${b.title}. Rate it and add any notes.`, `${b.title} is back in Reading now.`);
		openBook(id);
		$('rating-box').scrollIntoView({ block: 'center' });
	}

	// ── Finding a book ───────────────────────────

	let pickedSubjects = [], searching;
	$('add-book').addEventListener('click', () => {
		$('find-text').value = '';
		$('find-status').textContent = '';
		$('search-results').replaceChildren();
		$('find-dialog').showModal();
		$('find-text').focus();
	});
	$('find-form').addEventListener('submit', async e => {
		e.preventDefault();
		const text = $('find-text').value.trim();
		if (!text) return $('find-text').focus();
		if (searching) searching.abort();
		searching = new AbortController();
		$('find-status').textContent = 'Searching…';
		$('search-results').replaceChildren();
		let hits;
		try { hits = await Books.search(text, searching.signal); } catch (err) {
			if (err.name === 'AbortError') return;
			$('find-status').textContent = navigator.onLine ? 'The book search isn\u2019t answering right now. Try again, or type the book in yourself.' : 'You\u2019re offline. Type the book in yourself, or search when you\u2019re back online.';
			return;
		}
		$('find-status').textContent = hits.length ? `${plural(hits.length, 'match', 'matches')}. Tap the right one.` : 'No matches. Try fewer words, the author, or the ISBN.';
		const have = allBooks();
		$('search-results').replaceChildren(...hits.map(h => {
			const mine = have.find(b => b.title.toLowerCase() === h.title.toLowerCase() && (!h.authors[0] || b.authors.some(a => a.toLowerCase() === h.authors[0].toLowerCase())));
			const btn = el('button', { type: 'button', className: 'search-result' }, cover(h),
				el('div', {}, el('b', { textContent: h.title }), el('span', { className: 'muted', textContent: [h.authors.join(', '), h.published, h.pages ? plural(h.pages, 'page') : ''].filter(Boolean).join(' · ') }),
					...(mine ? [el('span', { className: 'muted already-added', textContent: `Already in ${mine.status === 'Read' ? 'Read' : mine.status === 'Reading' ? 'Reading now' : 'Up next'}` })] : [])));
			btn.addEventListener('click', () => (mine ? openBook(mine.id) : pickResult(h)));
			return btn;
		}));
	});
	$('add-by-hand').addEventListener('click', () => { const t = $('find-text').value.trim(); $('find-dialog').close(); openBook(null, { title: t }); });

	// A search match: fill in the form, then the description (and anything else missing) as it arrives
	async function pickResult(result) {
		pickedSubjects = result.subjects;
		$('find-dialog').close();
		openBook(null, result);
		$('description').placeholder = 'Getting the description…';
		const more = await Books.details(result);
		$('description').placeholder = '';
		if (!$('book-dialog').open || editing) return;
		if (more.description && !$('description').value) $('description').value = more.description;
		if (more.pages && !$('pages').value) $('pages').value = more.pages;
		if (more.cover && !formCover) { formCover = more.cover; showCover(); }
		coverOptions = [more.appleCover, result.cover, more.cover, more.altCover].filter(Boolean);
		if (more.appleCover) { formCover = more.appleCover; showCover(); return; }  // Apple's is the sharpest
		// Open Library's cover didn't load here: keep Google's instead
		const shown = $('cover-preview').querySelector('img');
		if (more.altCover && formCover !== more.altCover && (!shown || !shown.naturalWidth) && shown && shown.complete) { formCover = more.altCover; showCover(); }
	}

	// ── Choosing a cover ─────────────────────────
	// Every cover found for the book, each with its size, plus your own

	const sourceOf = url => url.startsWith('data:') || isDrive(url) ? 'Your own' : Apple.isApple(url) ? 'Apple Books' : url.includes('openlibrary') ? 'Open Library' : url.includes('google') ? 'Google Books' : 'Cover';
	function coverChoice(url) {
		const label = el('small', { textContent: sourceOf(url) });
		const pic = cover({ title: $('title').value, cover: url, isbn: '' }, true);
		const img = pic.querySelector('img');
		const button = el('button', { type: 'button', className: 'cover-choice' + (url === formCover ? ' on' : '') }, pic, label);
		if (img) {
			img.loading = 'eager';
			img.addEventListener('load', () => { if (img.naturalWidth > 4) label.textContent = `${sourceOf(url)}\n${img.naturalWidth} × ${img.naturalHeight}`; });
			img.addEventListener('error', () => { if (url !== formCover) button.remove(); });  // not there after all
		}
		button.setAttribute('aria-label', `Use the ${sourceOf(url)} cover`);
		button.addEventListener('click', () => { formCover = url; showCover(); $('cover-dialog').close(); });
		return button;
	}
	$('change-cover').addEventListener('click', async () => {
		const title = $('title').value.trim();
		const author = Books.splitAuthors($('authors').value)[0] || '';
		const have = [...new Set([formCover, ...coverOptions, Books.altCover($('isbn').value.replace(/[^\dXx]/g, ''))].filter(Boolean))];
		$('cover-grid').replaceChildren(...have.map(coverChoice));
		$('cover-status').textContent = title ? 'Looking for more covers…' : 'Type the title first to look for covers.';
		$('upload-note').textContent = syncer.sheetOn() ? `Bigger numbers are sharper. Your own is saved full size in ${data.settings.folder || 'reading-tracker/covers'} in your Google Drive.` : 'Bigger numbers are sharper. Your own is kept small, in the Sheet; with sync on, it would be saved full size in your Google Drive.';
		$('cover-dialog').showModal();
		if (!title) return;
		const apple = (await Books.appleCovers(title, author)).filter(r => r.score >= 1).slice(0, 8).map(r => r.art);
		const extra = apple.filter(u => !have.includes(u));
		$('cover-grid').append(...extra.map(coverChoice));
		$('cover-status').textContent = have.length + extra.length ? 'Tap one to use it.' : 'No covers found. Upload your own, or leave it without one.';
	});
	$('no-cover').addEventListener('click', () => { formCover = ''; showCover(); $('cover-dialog').close(); });
	$('upload-cover').addEventListener('click', () => $('cover-file').click());

	// Your own picture. With sync on it goes to your Google Drive, up to 1600 pixels tall; without,
	// it's shrunk to at most 400 by 600 so it fits in a Sheet cell.
	const shrink = (img, w, h) => {
		const k = Math.min(1, w / img.naturalWidth, h / img.naturalHeight);
		const c = el('canvas', { width: Math.round(img.naturalWidth * k) || w, height: Math.round(img.naturalHeight * k) || h });
		c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
		return c;
	};
	async function toDrive(canvas) {
		const imageData = canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
		const name = `${($('title').value.trim() || 'cover').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 80)}.jpg`;
		const answer = await fetch(data.settings.url, { method: 'POST', body: JSON.stringify({ key: data.settings.key, upload: { folder: data.settings.folder || 'reading-tracker/covers', type: 'image/jpeg', name, data: imageData } }) }).then(r => r.json());
		if (!answer.ok) throw new Error(answer.error === 'key' ? 'key' : answer.error || 'failed');
		if (!answer.file || !answer.file.id) throw new Error('old script');  // a script from before uploads
		return `https://drive.google.com/thumbnail?id=${encodeURIComponent(answer.file.id)}&sz=w1200`;
	}
	function isPlaceholder(img) {
		const c = shrink(img, 400, 600);
		let data = '', q = 0.85;
		do { data = c.toDataURL('image/webp', q); if (!data.startsWith('data:image/webp')) data = c.toDataURL('image/jpeg', q); q -= 0.1; } while (data.length > 45000 && q > 0.3);
		return data.length > 45000 ? '' : data;
	}
	$('cover-file').addEventListener('change', async () => {
		const file = $('cover-file').files[0];
		$('cover-file').value = '';
		if (!file) return;
		const url = URL.createObjectURL(file);
		let img;
		try { img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; }); } catch (e) {
			URL.revokeObjectURL(url);
			return say('Couldn\u2019t read that picture. Try a different one.');
		}
		let saved = '', said = '';
		if (syncer.sheetOn() && navigator.onLine) {  // covers go to Drive through the Sheet's script
			$('cover-status').textContent = 'Saving it to your Google Drive…';
			$('upload-cover').disabled = true;
			try {
				saved = await toDrive(shrink(img, 1600, 1600 * 1.6));
				said = `Saved to ${data.settings.folder || 'reading-tracker/covers'} in your Google Drive.`;
			} catch (err) {
				said = err.message === 'old script' ? 'Your Sheet\u2019s script needs updating to save covers to Drive (the Guide shows how), so this one is kept small for now.'
					: err.message === 'key' ? 'The key wasn\u2019t accepted, so this cover is kept small for now.'
					: /permission|authoriz|access/i.test(err.message) ? 'The script needs permission for Drive: run setup again in Apps Script. This cover is kept small for now.'
					: 'Couldn\u2019t reach your Google Drive, so this cover is kept small for now.';
			}
			$('upload-cover').disabled = false;
		}
		if (!saved) {
			saved = isPlaceholder(img);
			if (!saved) { URL.revokeObjectURL(url); return say('That picture is too detailed to keep. Try a smaller one.'); }
			said = said || 'Using your own cover. It\u2019s kept small, in the Sheet; with sync on it would go to your Google Drive at full size.';
		}
		URL.revokeObjectURL(url);
		formCover = saved;
		showCover();
		$('cover-dialog').close();
		say(said);
	});

	// ── Adding and editing ───────────────────────

	let editing = null, formCover = '', rating = '', coverOptions = [];
	const status = () => document.querySelector('[name=status]:checked').value;
	function showStatus() {
		const s = status();
		$('started-box').hidden = s === 'To read';
		$('finished-box').hidden = s !== 'Read';
		$('rating-box').hidden = s !== 'Read';
		if (s !== 'To read' && !$('started').value) $('started').value = today();
		if (s === 'Read' && !$('finished').value) $('finished').value = today();
	}
	document.querySelectorAll('[name=status]').forEach(r => r.addEventListener('change', showStatus));
	function showStars() {
		document.querySelectorAll('.star').forEach(s => {
			const on = Number(s.dataset.star) <= (rating || 0);
			s.classList.toggle('on', on);
			s.setAttribute('aria-pressed', String(Number(s.dataset.star) === rating));
		});
	}
	document.querySelectorAll('.star').forEach(s => s.addEventListener('click', () => {
		const n = Number(s.dataset.star);
		rating = rating === n ? '' : n;  // the same star again clears it
		showStars();
	}));
	function showCover() {
		$('cover-preview').replaceWith(Object.assign(cover({ title: $('title').value, cover: formCover, isbn: $('isbn').value }, true), { id: 'cover-preview' }));
	}
	$('title').addEventListener('input', () => { if (!formCover) showCover(); });

	function openBook(id, fill = {}) {
		const book = id && data.books[id];
		editing = book ? id : null;
		const values = book || fill;
		$('book-title').textContent = book ? 'Edit book' : 'New book';
		$('book-save').textContent = book ? 'Save' : 'Add';
		$('delete').hidden = !book;
		$('move-to-top').hidden = !(book && book.status === 'To read');
		$('title').value = values.title || '';
		$('authors').value = (values.authors || []).join('; ');
		const st = book ? book.status : 'To read';
		document.querySelectorAll('[name=status]').forEach(r => { r.checked = r.value === st; });
		$('started').value = values.started || '';
		$('finished').value = values.finished || '';
		$('pages').value = values.pages || '';
		$('category').value = values.category || '';
		$('notes').value = values.notes || '';
		$('description').value = values.description || '';
		$('description').placeholder = '';
		$('published').value = values.published || '';
		$('isbn').value = values.isbn || '';
		formCover = values.cover || '';
		formOpenLibraryId = values.olid || '';
		coverOptions = [];
		rating = book ? book.rating : '';
		showStars();
		showStatus();
		showCover();
		showProblem('');
		if (!$('book-dialog').open) $('book-dialog').showModal();
		if (!book && !values.title) $('title').focus();
	}
	let formOpenLibraryId = '';

	function showProblem(text, box) {
		$('book-status').textContent = text;
		$('book-status').classList.toggle('error', !!text);
		document.querySelectorAll('#book-form .bad').forEach(x => x.classList.remove('bad'));
		if (box) { box.classList.add('bad'); box.focus(); }
	}

	$('book-form').addEventListener('submit', e => {
		e.preventDefault();
		const title = $('title').value.trim().replace(/\s+/g, ' ');
		if (!title) return showProblem('Type the title.', $('title'));
		const newStatus = status();
		const pagesText = $('pages').value.trim().replace(/[,\s]/g, '');
		if (pagesText && !/^\d{1,5}$/.test(pagesText)) return showProblem('Pages is a whole number, like 320.', $('pages'));
		const started = newStatus === 'To read' ? '' : $('started').value, finished = newStatus === 'Read' ? $('finished').value : '';
		if (started && finished && finished < started) return showProblem('Finished is before Started.', $('finished'));
		const before = editing && data.books[editing];
		const book = Books.tidy({
			id: editing || uuid(), status: newStatus, title, authors: Books.splitAuthors($('authors').value), pages: pagesText ? Number(pagesText) : '',
			started, finished, category: $('category').value.trim().replace(/\s+/g, ' '), rating: newStatus === 'Read' ? rating : (before ? before.rating : ''),
			description: $('description').value.trim(), notes: $('notes').value.trim(), published: $('published').value.trim(), isbn: $('isbn').value.replace(/[^\dXx]/g, ''),
			cover: formCover, olid: before ? before.olid : formOpenLibraryId, order: before ? before.order : nextOrder(), added: before ? before.added : new Date().toISOString(),
		});
		$('book-dialog').close();
		if (before && JSON.stringify(Books.row(before)) === JSON.stringify(Books.row(book))) return;
		data.books[book.id] = book;
		queue({ type: 'save', id: book.id });
		render();
		refreshAuthor();
		say(before ? `Saved ${title}.` : `Added ${title} to ${newStatus === 'Read' ? 'Read' : newStatus === 'Reading' ? 'Reading now' : 'Up next'}.`);
		sync();
	});
	// New books go to the end of Up next; Read this next puts one at the top
	const nextOrder = () => Math.max(0, ...Books.upNext(allBooks()).map(b => b.order || 0)) + 1;
	$('move-to-top').addEventListener('click', () => {
		const b = data.books[editing];
		if (!b) return;
		$('book-dialog').close();
		changeBook(b, { order: Math.min(0, ...Books.upNext(allBooks()).map(x => x.order || 0)) - 1 }, `${b.title} is next.`, `${b.title} is back where it was.`);
	});
	$('delete').addEventListener('click', () => {
		const book = data.books[editing];
		if (!book) return;
		delete data.books[book.id];
		queue({ type: 'delete', id: book.id });
		$('book-dialog').close();
		render();
		refreshAuthor();
		sync();
		say(`Deleted ${book.title}.`, () => { data.books[book.id] = book; queue({ type: 'save', id: book.id }); render(); refreshAuthor(); sync(); say(`${book.title} is back.`); });
	});

	$('export').addEventListener('click', () => {
		const cell = v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
		const lines = [Books.COLUMNS.map(c => c[0])].concat(allBooks().map(Books.row));
		const link = el('a', { href: URL.createObjectURL(new Blob([lines.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' })), download: `books-${today()}.csv` });
		link.click();
		setTimeout(() => URL.revokeObjectURL(link.href), 60000);
	});

	// ── Starting up ──────────────────────────────

	render();
	showSync();
	sync();
	addEventListener('online', sync);
	document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - data.lastSync > 60000) sync(); });
})();
