// ═════════════════════════════════════════════
// Apple's search (the iTunes Search API): titles and large artwork for books,
// and later movies and TV shows. No account or key. It's read with fetch where the
// browser allows it, and otherwise the way Apple documents (a "callback" script).
// ═════════════════════════════════════════════
const Apple = (function () {
	const SEARCH_URL = 'https://itunes.apple.com/search';
	let requestCount = 0;

	// The callback way: Apple's answer arrives as a script that calls a function of ours
	function viaScript(url) {
		return new Promise((ok, no) => {
			const name = `appleAnswer${Date.now()}${requestCount++}`, s = document.createElement('script');
			const done = () => { clearTimeout(timer); delete window[name]; s.remove(); };
			const timer = setTimeout(() => { done(); no(new Error('timeout')); }, 9000);
			window[name] = data => { done(); ok(data); };
			s.onerror = () => { done(); no(new Error('unreachable')); };
			s.src = `${url}&callback=${name}`;
			document.head.append(s);
		});
	}
	async function ask(params) {
		const url = `${SEARCH_URL}?${new URLSearchParams(Object.assign({ country: 'CA', limit: '10' }, params))}`;
		try {
			const r = await fetch(url);
			if (r.ok) return await r.json();
		} catch (e) {}
		return viaScript(url);
	}

	// Artwork at any size: Apple's addresses end in e.g. 100x100bb.jpg, and the numbers can change
	const sized = (url, px) => String(url || '').replace(/\/\d+x\d+(bb|cc|sr)?(-\d+)?\.(jpg|png|webp)$/, `/${px}x${px}bb.$3`);
	const isApple = url => /mzstatic\.com\//.test(url || '');

	// media: ebook (books), movie, tvShow. Each result: title, by (author or director), year, art (large)
	async function search(term, media = 'ebook') {
		const data = await ask({ term, media });
		return (data.results || []).filter(r => r.artworkUrl100).map(r => ({
			title: r.trackName || r.collectionName || '',
			by: r.artistName || '',
			year: (r.releaseDate || '').slice(0, 4),
			art: sized(r.artworkUrl100, 1200),
			description: r.description ? String(r.description) : '',
		}));
	}

	return { search, sized, isApple };
})();
