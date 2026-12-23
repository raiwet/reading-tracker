(function () {
	const $ = id => document.getElementById(id);
	const today = B.today;
	const niceDate = d => new Date(d + 'T12:00').toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: d.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric' });
	const uuid = () => crypto.randomUUID ? crypto.randomUUID() : [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
	const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
	const PENCIL = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>';
	const plural = (n, one, many) => `${n.toLocaleString('en-CA')} ${n === 1 ? one : many || one + 's'}`;
	const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 864e5);

	// ── What's kept on this device ───────────────
	// books: everything, by ID. queue: changes the Sheet hasn't got yet.

	const STORE = 'reading-tracker';
	let D;
	try { D = JSON.parse(localStorage.getItem(STORE)); } catch (e) {}
	D = Object.assign({ books: {}, queue: [], lastSync: 0 }, D || {});
	// What's saved has a version. When its shape changes, raise DATA_VERSION and upgrade older
	// data here, one version at a time (if (D.v < 2) { …; D.v = 2; }), so nothing saved is lost.
	const DATA_VERSION = 1;
	if (!(D.v >= 1)) D.v = 1;  // saved before versions were added
	if (D.v > DATA_VERSION) console.warn('Saved by a newer version of this tool; it may not all show here.');
	D.settings = Object.assign({ url: '', key: '', folder: 'reading-tracker/covers' }, D.settings || {});
	for (const id in D.books) D.books[id] = B.tidy(D.books[id]);
	const keep = () => { try { localStorage.setItem(STORE, JSON.stringify(D)); } catch (e) { say('This device is out of room, so this wasn\u2019t saved.'); } };
	const all = () => Object.values(D.books);

	const queue = (op, later) => SY.queue(op, later);  // waits for the next sync (sync.js)

	// ── Syncing with the Sheet ───────────────────

	const connected = () => SY.connected();  // to a Sheet, or a file
	const headers = cols => cols.map(c => c[0]), formats = cols => cols.map(c => c[1]);

	const SETTINGS = 'Reading settings', DEFAULT_FOLDER = 'reading-tracker/covers';  // its own tab, so it can't clash with another tracker's
	function toSheet(op) {
		if (op.type === 'save') return D.books[op.id] && { action: 'save', table: B.TABLE, headers: headers(B.COLUMNS), formats: formats(B.COLUMNS), rows: [B.row(D.books[op.id])] };
		if (op.type === 'delete') return { action: 'delete', table: B.TABLE, id: 'Book ID', ids: [op.id] };
		// Settings every device shares: the covers folder
		if (op.type === 'settings') return { action: 'save', table: SETTINGS, headers: ['Setting', 'Value'], formats: ['@', '@'], rows: [['Covers folder', D.settings.folder || DEFAULT_FOLDER]] };
	}

	// Saving and syncing are the shared sync.js: the Sheet, or a file on this computer. This says
	// how changes become rows (toSheet) and how what comes back is merged in (apply).
	const SY = ToolSync({
		tool: 'reading-tracker', name: 'Reading Tracker',
		data: () => D, keep,
		conn: { get: () => D.settings },
		toOps: toSheet,
		pull: () => [B.TABLE, SETTINGS],
		apply(tables) {
			// The covers folder from the Sheet, unless it was just changed here and is still on its way
			const set = tables[SETTINGS], row = set && (set.rows || []).find(r => r[0] === 'Covers folder');
			if (row && String(row[1] || '').trim() && !D.queue.some(op => op.type === 'settings')) {
				D.settings.folder = String(row[1]).trim();
				if (!editingFolder) $('folder').value = D.settings.folder;
			}
			// What the Sheet has, with any changes made while this was happening on top
			const fresh = B.fromTable(tables[B.TABLE]);
			for (const op of D.queue) {
				if (op.type === 'save' && D.books[op.id]) fresh[op.id] = D.books[op.id];
				if (op.type === 'delete') delete fresh[op.id];
			}
			D.books = fresh;
		},
		everything: () => Object.keys(D.books).map(id => ({ type: 'save', id })).concat((D.settings.folder || DEFAULT_FOLDER) !== DEFAULT_FOLDER ? [{ type: 'settings' }] : []),
		render: () => { render(); },
		shown: () => { $('nudge').hidden = connected() || nudgeClosed; },
	});
	const sync = () => SY.run();

	const showSync = () => SY.show();

	// ── Messages ─────────────────────────────────

	// Messages pop up at the bottom for a few seconds, longer if there's more to read; a deletion offers Undo.
	let toastTimer;
	function say(text, undo) {
		if (!text) return;
		const t = $('toast');
		clearTimeout(toastTimer);
		$('toast-text').textContent = text;
		$('toast-undo').hidden = !undo;
		$('toast-undo').onclick = () => { hide(); undo(); };
		// An open pop-up blocks taps outside it, so the toast goes inside the top one (or back under the page)
		const host = [...document.querySelectorAll('dialog[open]')].pop() || $('toast-home');
		if (t.parentElement !== host) { t.classList.remove('show'); host.append(t); }
		requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add('show')));
		const hide = () => t.classList.remove('show');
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
		const vv = window.visualViewport;
		if (vv) {
			const fit = () => {
				document.documentElement.style.setProperty('--vh', vv.height + 'px');
				const keyboard = vv.height < innerHeight - 80;
				document.querySelectorAll('dialog[open]').forEach(d => {
					if (keyboard) Object.assign(d.style, { top: vv.offsetTop + 8 + 'px', bottom: 'auto', margin: '0 auto', maxHeight: vv.height - 16 + 'px' });
					else Object.assign(d.style, { top: '', bottom: '', margin: '', maxHeight: '' });
					const f = d.querySelector(':focus');
					if (keyboard && f && f.matches('input, textarea, select')) { d.scrollTop = 0; f.scrollIntoView({ block: 'nearest' }); }
				});
			};
			vv.addEventListener('resize', fit);
			vv.addEventListener('scroll', fit);
			fit();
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
		const on = SY.sheetOn(), locked = on && !editingSheet;  // the Sheet itself, whichever place is chosen
		for (const id of ['url', 'key']) { $(id).readOnly = locked; $(id).classList.toggle('locked', locked); }
		$('connect').disabled = locked;
		$('edit-sheet').disabled = !on;
		$('edit-sheet').textContent = editingSheet ? 'Cancel' : 'Edit';
		$('disconnect').hidden = !(on && editingSheet);
		$('sheet-state').className = 'sheet-state' + (on ? ' on' : '') + (on && SY.problem && SY.problem !== 'offline' ? ' trouble' : '');
		$('sheet-state-text').textContent = !on ? 'Not connected' : SY.problem === 'key' ? 'Key not accepted' : SY.problem && SY.problem !== 'offline' ? 'Connected, but not syncing' : SY.problem === 'offline' ? 'Connected, offline for now' : 'Sync is on';
		$('connect-status').textContent = message !== undefined ? message : on ? $('sync-status').textContent : 'Paste in the address and key from setting up sync, then tap Save. The Guide shows how.';
	}
	function fillConnection() {
		$('folder').value = D.settings.folder || DEFAULT_FOLDER;
		editingFolder = false;
		showFolder();
		$('url').value = D.settings.url;
		$('key').value = D.settings.key;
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
		if (!editingFolder) $('folder').value = D.settings.folder || DEFAULT_FOLDER;  // Cancel: back to what's saved
		showFolder(editingFolder ? 'Change the folder, then tap Save.' : undefined);
		if (editingFolder) $('folder').focus();
	});
	function saveFolder() {
		const path = $('folder').value.split('/').map(s => s.trim()).filter(Boolean).join('/') || DEFAULT_FOLDER;
		D.settings.folder = path;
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
		$('url').focus();
	});
	async function connect(url, key, done) {
		Object.assign(D.settings, { url, key });
		// Everything here goes up to the Sheet
		for (const id of Object.keys(D.books)) if (!D.queue.some(o => o.id === id)) D.queue.push({ type: 'save', id });
		keep();
		editingSheet = false;
		showConnection('Connecting…');
		await sync();
		showConnection(SY.problem ? $('sync-status').textContent : done);
	}
	$('connect').addEventListener('click', async () => {
		const url = $('url').value.trim(), key = $('key').value.trim();
		if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) return showConnection('That address doesn\u2019t look right. It starts with https://script.google.com/macros/s/ and ends with /exec.');
		if (!key) return showConnection('Paste in the key too.');
		showConnection('Checking the Sheet…');
		if (!(await SY.checkSheet(url, key))) return showConnection('Not connected. Nothing was changed in that Sheet.');  // another tracker's Sheet, and you said no
		connect(url, key, 'Connected. Your books are syncing.');
	});
	$('disconnect').addEventListener('click', () => {
		Object.assign(D.settings, { url: '', key: '' });
		keep();
		SY.problem = '';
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
	function cover(b, big) {
		const box = el('span', { className: 'cover' + (big ? ' big' : '') });
		box.setAttribute('aria-hidden', 'true');
		const words = () => box.replaceChildren(el('span', { className: 'cover-title', textContent: b.title || '?' }));
		if (!b.cover) { words(); return box; }
		const src = APPLE.isApple(b.cover) ? APPLE.sized(b.cover, big ? 600 : 240) : isDrive(b.cover) ? b.cover.replace(/sz=w\d+/, big ? 'sz=w600' : 'sz=w240') : big || b.cover.startsWith('data:') ? b.cover : b.cover.replace('-L.jpg', '-M.jpg');
		const img = el('img', { src, alt: '', loading: 'lazy' });
		// If it won't load, Google Books' cover for the same ISBN, then the title
		const backup = !b.cover.includes('books.google.com') && !b.cover.startsWith('data:') && !isDrive(b.cover) && B.altCover(b.isbn);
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

	function bookRow(b, kind) {
		const pencil = el('button', { type: 'button', className: 'icon-btn', innerHTML: PENCIL });
		pencil.setAttribute('aria-label', `Edit ${b.title}`);
		pencil.addEventListener('click', () => openBook(b.id));
		const acts = el('div', { className: 'book-actions' });
		const info = [];
		if (b.status === 'Reading') {
			const days = b.started ? daysBetween(b.started, today()) : 0;
			info.push(b.started ? `Started ${niceDate(b.started)}${days > 0 ? ` · ${plural(days, 'day')}` : ''}` : 'Reading', b.pages ? plural(b.pages, 'page') : '');
			const fin = el('button', { type: 'button', textContent: 'Finished' });
			fin.addEventListener('click', () => finish(b.id));
			acts.append(fin);
		} else if (b.status === 'To read') {
			info.push(b.pages ? plural(b.pages, 'page') : '', b.category, b.published);
			const go = el('button', { type: 'button', textContent: 'Start' });
			go.setAttribute('aria-label', `Start reading ${b.title}`);
			go.addEventListener('click', () => start(b.id));
			acts.append(go);
		} else {
			info.push(b.finished ? `Finished ${niceDate(b.finished)}` : 'Read', b.pages ? plural(b.pages, 'page') : '', b.category);
		}
		acts.prepend(pencil);
		return el('div', { className: 'book' },
			cover(b),
			el('div', {}, el('b', { textContent: b.title }), ...(b.authors.length ? [byLine(b)] : []),
				...(b.status === 'Read' && b.rating ? [el('span', { className: 'book-rating', textContent: starsText(b.rating), title: `${b.rating} out of 5` })] : []),
				el('span', { className: 'muted', textContent: info.filter(Boolean).join(' · ') })),
			acts);
	}

	let readShown = 40;
	function render() {
		const books = all();
		// Reading now, then up next
		const now = B.reading(books), next = B.upNext(books);
		$('now').replaceChildren(...(now.length ? [el('div', { className: 'list-head' }, el('h2', { textContent: 'Reading now' })), el('div', { className: 'reading-now' }, ...now.map(b => bookRow(b)))] : []));
		$('next').replaceChildren(el('div', { className: 'list-head' }, el('h2', { textContent: 'Up next' }), el('span', { className: 'muted', textContent: next.length ? plural(next.length, 'book') : '' })),
			...(next.length ? next.map(b => bookRow(b)) : [el('p', { className: 'muted', textContent: books.length ? 'Nothing up next. Tap Add a book to find one.' : 'No books yet. Tap Add a book to search for one.' })]));

		// Read: newest first, a heading for each year
		const read = B.done(books), found = B.find(read, $('read-q').value);
		const year = today().slice(0, 4), thisYear = read.filter(b => (b.finished || '').startsWith(year));
		const pages = list => list.reduce((t, b) => t + (Number(b.pages) || 0), 0);
		const stat = (label, value, note) => el('div', {}, el('dt', { textContent: label }), el('dd', { textContent: value }), ...(note ? [el('span', { className: 'muted', textContent: note })] : []));
		$('read-glance').replaceChildren(stat(`In ${year}`, plural(thisYear.length, 'book'), plural(pages(thisYear), 'page')), stat('All time', plural(read.length, 'book'), plural(pages(read), 'page')));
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
		bars($('by-cat'), cats, v => plural(v, 'book'));
		$('by-cat-head').hidden = !cats.length;
		$('read-side').hidden = !read.length;

		renderAuthors();
		// Suggestions for the form
		const used = [...new Set(books.map(b => b.category).filter(Boolean))].sort(B.alpha);
		$('categories').replaceChildren(...used.concat(hitSubjects.filter(s => !used.includes(s))).map(c => el('option', { value: c })));
		$('author-names').replaceChildren(...authorNames().map(a => el('option', { value: a })));
	}
	$('read-q').addEventListener('input', () => { readShown = 40; render(); });
	$('read-more').addEventListener('click', () => { readShown += 40; render(); });

	// ── Authors ──────────────────────────────────

	function authorCounts() {
		const c = {};
		for (const b of all()) for (const a of b.authors) {
			const k = Object.keys(c).find(x => x.toLowerCase() === a.toLowerCase()) || a;
			c[k] = c[k] || { all: 0, read: 0 };
			c[k].all++;
			if (b.status === 'Read') c[k].read++;
		}
		return c;
	}
	const authorNames = () => Object.keys(authorCounts()).sort(B.alpha);
	// Sorted by last name, the way shelves are
	const lastName = a => a.split(' ').filter(w => !/^(jr\.?|sr\.?|ii|iii|iv)$/i.test(w)).pop() || a;
	function renderAuthors() {
		const c = authorCounts(), q = $('author-q').value.trim().toLowerCase();
		const names = Object.keys(c).filter(a => !q || a.toLowerCase().includes(q)).sort((a, b) => B.alpha(lastName(a), lastName(b)) || B.alpha(a, b));
		$('author-list').replaceChildren(...(names.length ? names.map(a => {
			const row = el('button', { type: 'button', className: 'author-row' }, el('span', { textContent: a }),
				el('span', { className: 'muted', textContent: plural(c[a].all, 'book') + (c[a].read && c[a].read !== c[a].all ? ` · ${c[a].read} read` : c[a].read ? ' · all read' : '') }));
			row.addEventListener('click', () => openAuthor(a));
			return row;
		}) : [el('p', { className: 'muted', textContent: Object.keys(c).length ? 'No author by that name.' : 'Authors of your books show up here.' })]));
	}
	$('author-q').addEventListener('input', renderAuthors);

	// Your books by one author, in all your lists
	let authorShown = '';
	function openAuthor(name) {
		authorShown = name;
		const books = B.byAuthor(all(), name);
		const parts = [['Reading now', B.reading(books)], ['Up next', B.upNext(books)], ['Read', B.done(books)]].filter(p => p[1].length);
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

	function change(b, edits, said, undoSaid) {
		const before = Object.assign({}, b);
		Object.assign(b, edits);
		queue({ type: 'save', id: b.id });
		render();
		refreshAuthor();
		sync();
		say(said, () => { Object.assign(b, before); queue({ type: 'save', id: b.id }); render(); refreshAuthor(); sync(); say(undoSaid); });
	}
	function start(id) {
		const b = D.books[id];
		if (b) change(b, { status: 'Reading', started: b.started || today() }, `Started ${b.title}.`, `${b.title} is back in Up next.`);
	}
	function finish(id) {
		const b = D.books[id];
		if (!b) return;
		change(b, { status: 'Read', finished: today(), started: b.started || today() }, `Finished ${b.title}. Rate it and add any notes.`, `${b.title} is back in Reading now.`);
		openBook(id);
		$('rating-box').scrollIntoView({ block: 'center' });
	}

	// ── Finding a book ───────────────────────────

	let hitSubjects = [], searching;
	$('add').addEventListener('click', () => {
		$('find-q').value = '';
		$('find-status').textContent = '';
		$('hits').replaceChildren();
		$('find-dialog').showModal();
		$('find-q').focus();
	});
	$('find-form').addEventListener('submit', async e => {
		e.preventDefault();
		const text = $('find-q').value.trim();
		if (!text) return $('find-q').focus();
		if (searching) searching.abort();
		searching = new AbortController();
		$('find-status').textContent = 'Searching…';
		$('hits').replaceChildren();
		let hits;
		try { hits = await B.search(text, searching.signal); } catch (err) {
			if (err.name === 'AbortError') return;
			$('find-status').textContent = navigator.onLine ? 'The book search isn\u2019t answering right now. Try again, or type the book in yourself.' : 'You\u2019re offline. Type the book in yourself, or search when you\u2019re back online.';
			return;
		}
		$('find-status').textContent = hits.length ? `${plural(hits.length, 'match', 'matches')}. Tap the right one.` : 'No matches. Try fewer words, the author, or the ISBN.';
		const have = all();
		$('hits').replaceChildren(...hits.map(h => {
			const mine = have.find(b => b.title.toLowerCase() === h.title.toLowerCase() && (!h.authors[0] || b.authors.some(a => a.toLowerCase() === h.authors[0].toLowerCase())));
			const btn = el('button', { type: 'button', className: 'search-result' }, cover(h),
				el('div', {}, el('b', { textContent: h.title }), el('span', { className: 'muted', textContent: [h.authors.join(', '), h.published, h.pages ? plural(h.pages, 'page') : ''].filter(Boolean).join(' · ') }),
					...(mine ? [el('span', { className: 'muted already-added', textContent: `Already in ${mine.status === 'Read' ? 'Read' : mine.status === 'Reading' ? 'Reading now' : 'Up next'}` })] : [])));
			btn.addEventListener('click', () => (mine ? openBook(mine.id) : pickHit(h)));
			return btn;
		}));
	});
	$('manual').addEventListener('click', () => { const t = $('find-q').value.trim(); $('find-dialog').close(); openBook(null, { title: t }); });

	// A search match: fill in the form, then the description (and anything else missing) as it arrives
	async function pickHit(h) {
		hitSubjects = h.subjects;
		$('find-dialog').close();
		openBook(null, h);
		$('description').placeholder = 'Getting the description…';
		const more = await B.details(h);
		$('description').placeholder = '';
		if (!$('book-dialog').open || editing) return;
		if (more.description && !$('description').value) $('description').value = more.description;
		if (more.pages && !$('pages').value) $('pages').value = more.pages;
		if (more.cover && !formCover) { formCover = more.cover; showCover(); }
		coverOptions = [more.appleCover, h.cover, more.cover, more.altCover].filter(Boolean);
		if (more.appleCover) { formCover = more.appleCover; showCover(); return; }  // Apple's is the sharpest
		// Open Library's cover didn't load here: keep Google's instead
		const shown = $('cover-preview').querySelector('img');
		if (more.altCover && formCover !== more.altCover && (!shown || !shown.naturalWidth) && shown && shown.complete) { formCover = more.altCover; showCover(); }
	}

	// ── Choosing a cover ─────────────────────────
	// Every cover found for the book, each with its size, plus your own

	const sourceOf = url => url.startsWith('data:') || isDrive(url) ? 'Your own' : APPLE.isApple(url) ? 'Apple Books' : url.includes('openlibrary') ? 'Open Library' : url.includes('google') ? 'Google Books' : 'Cover';
	function coverChoice(url) {
		const label = el('small', { textContent: sourceOf(url) });
		const pic = cover({ title: $('title').value, cover: url, isbn: '' }, true);
		const img = pic.querySelector('img');
		const btn = el('button', { type: 'button', className: 'cover-choice' + (url === formCover ? ' on' : '') }, pic, label);
		if (img) {
			img.loading = 'eager';
			img.addEventListener('load', () => { if (img.naturalWidth > 4) label.textContent = `${sourceOf(url)}\n${img.naturalWidth} × ${img.naturalHeight}`; });
			img.addEventListener('error', () => { if (url !== formCover) btn.remove(); });  // not there after all
		}
		btn.setAttribute('aria-label', `Use the ${sourceOf(url)} cover`);
		btn.addEventListener('click', () => { formCover = url; showCover(); $('cover-dialog').close(); });
		return btn;
	}
	$('change-cover').addEventListener('click', async () => {
		const title = $('title').value.trim();
		const author = B.splitAuthors($('authors').value)[0] || '';
		const have = [...new Set([formCover, ...coverOptions, B.altCover($('isbn').value.replace(/[^\dXx]/g, ''))].filter(Boolean))];
		$('cover-grid').replaceChildren(...have.map(coverChoice));
		$('cover-status').textContent = title ? 'Looking for more covers…' : 'Type the title first to look for covers.';
		$('upload-note').textContent = SY.sheetOn() ? `Bigger numbers are sharper. Your own is saved full size in ${D.settings.folder || 'reading-tracker/covers'} in your Google Drive.` : 'Bigger numbers are sharper. Your own is kept small, in the Sheet; with sync on, it would be saved full size in your Google Drive.';
		$('cover-dialog').showModal();
		if (!title) return;
		const apple = (await B.appleCovers(title, author)).filter(r => r.score >= 1).slice(0, 8).map(r => r.art);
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
		const data = canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
		const name = `${($('title').value.trim() || 'cover').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 80)}.jpg`;
		const answer = await fetch(D.settings.url, { method: 'POST', body: JSON.stringify({ key: D.settings.key, upload: { folder: D.settings.folder || 'reading-tracker/covers', type: 'image/jpeg', name, data } }) }).then(r => r.json());
		if (!answer.ok) throw new Error(answer.error === 'key' ? 'key' : answer.error || 'failed');
		if (!answer.file || !answer.file.id) throw new Error('old script');  // a script from before uploads
		return `https://drive.google.com/thumbnail?id=${encodeURIComponent(answer.file.id)}&sz=w1200`;
	}
	function small(img) {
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
		if (SY.sheetOn() && navigator.onLine) {  // covers go to Drive through the Sheet's script
			$('cover-status').textContent = 'Saving it to your Google Drive…';
			$('upload-cover').disabled = true;
			try {
				saved = await toDrive(shrink(img, 1600, 1600 * 1.6));
				said = `Saved to ${D.settings.folder || 'reading-tracker/covers'} in your Google Drive.`;
			} catch (err) {
				said = err.message === 'old script' ? 'Your Sheet\u2019s script needs updating to save covers to Drive (the Guide shows how), so this one is kept small for now.'
					: err.message === 'key' ? 'The key wasn\u2019t accepted, so this cover is kept small for now.'
					: /permission|authoriz|access/i.test(err.message) ? 'The script needs permission for Drive: run setup again in Apps Script. This cover is kept small for now.'
					: 'Couldn\u2019t reach your Google Drive, so this cover is kept small for now.';
			}
			$('upload-cover').disabled = false;
		}
		if (!saved) {
			saved = small(img);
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
		const b = id && D.books[id];
		editing = b ? id : null;
		const v = b || fill;
		$('book-title').textContent = b ? 'Edit book' : 'New book';
		$('book-go').textContent = b ? 'Save' : 'Add';
		$('delete').hidden = !b;
		$('to-top').hidden = !(b && b.status === 'To read');
		$('title').value = v.title || '';
		$('authors').value = (v.authors || []).join('; ');
		const st = b ? b.status : 'To read';
		document.querySelectorAll('[name=status]').forEach(r => { r.checked = r.value === st; });
		$('started').value = v.started || '';
		$('finished').value = v.finished || '';
		$('pages').value = v.pages || '';
		$('category').value = v.category || '';
		$('notes').value = v.notes || '';
		$('description').value = v.description || '';
		$('description').placeholder = '';
		$('published').value = v.published || '';
		$('isbn').value = v.isbn || '';
		formCover = v.cover || '';
		formOlid = v.olid || '';
		coverOptions = [];
		rating = b ? b.rating : '';
		showStars();
		showStatus();
		showCover();
		problemAt('');
		if (!$('book-dialog').open) $('book-dialog').showModal();
		if (!b && !v.title) $('title').focus();
	}
	let formOlid = '';

	function problemAt(text, box) {
		$('book-status').textContent = text;
		$('book-status').classList.toggle('error', !!text);
		document.querySelectorAll('#book-form .bad').forEach(x => x.classList.remove('bad'));
		if (box) { box.classList.add('bad'); box.focus(); }
	}

	$('book-form').addEventListener('submit', e => {
		e.preventDefault();
		const title = $('title').value.trim().replace(/\s+/g, ' ');
		if (!title) return problemAt('Type the title.', $('title'));
		const st = status();
		const pagesText = $('pages').value.trim().replace(/[,\s]/g, '');
		if (pagesText && !/^\d{1,5}$/.test(pagesText)) return problemAt('Pages is a whole number, like 320.', $('pages'));
		const started = st === 'To read' ? '' : $('started').value, finished = st === 'Read' ? $('finished').value : '';
		if (started && finished && finished < started) return problemAt('Finished is before Started.', $('finished'));
		const old = editing && D.books[editing];
		const b = B.tidy({
			id: editing || uuid(), status: st, title, authors: B.splitAuthors($('authors').value), pages: pagesText ? Number(pagesText) : '',
			started, finished, category: $('category').value.trim().replace(/\s+/g, ' '), rating: st === 'Read' ? rating : (old ? old.rating : ''),
			description: $('description').value.trim(), notes: $('notes').value.trim(), published: $('published').value.trim(), isbn: $('isbn').value.replace(/[^\dXx]/g, ''),
			cover: formCover, olid: old ? old.olid : formOlid, order: old ? old.order : nextOrder(), added: old ? old.added : new Date().toISOString(),
		});
		$('book-dialog').close();
		if (old && JSON.stringify(B.row(old)) === JSON.stringify(B.row(b))) return;
		D.books[b.id] = b;
		queue({ type: 'save', id: b.id });
		render();
		refreshAuthor();
		say(old ? `Saved ${title}.` : `Added ${title} to ${st === 'Read' ? 'Read' : st === 'Reading' ? 'Reading now' : 'Up next'}.`);
		sync();
	});
	// New books go to the end of Up next; Read this next puts one at the top
	const nextOrder = () => Math.max(0, ...B.upNext(all()).map(b => b.order || 0)) + 1;
	$('to-top').addEventListener('click', () => {
		const b = D.books[editing];
		if (!b) return;
		$('book-dialog').close();
		change(b, { order: Math.min(0, ...B.upNext(all()).map(x => x.order || 0)) - 1 }, `${b.title} is next.`, `${b.title} is back where it was.`);
	});
	$('delete').addEventListener('click', () => {
		const b = D.books[editing];
		if (!b) return;
		delete D.books[b.id];
		queue({ type: 'delete', id: b.id });
		$('book-dialog').close();
		render();
		refreshAuthor();
		sync();
		say(`Deleted ${b.title}.`, () => { D.books[b.id] = b; queue({ type: 'save', id: b.id }); render(); refreshAuthor(); sync(); say(`${b.title} is back.`); });
	});

	$('export').addEventListener('click', () => {
		const cell = v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
		const lines = [B.COLUMNS.map(c => c[0])].concat(all().map(B.row));
		const link = el('a', { href: URL.createObjectURL(new Blob([lines.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' })), download: `books-${today()}.csv` });
		link.click();
		setTimeout(() => URL.revokeObjectURL(link.href), 60000);
	});

	// ── Starting up ──────────────────────────────

	render();
	showSync();
	sync();
	addEventListener('online', sync);
	document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - D.lastSync > 60000) sync(); });
})();
