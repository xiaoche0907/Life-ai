const glyphs={
 back:'M15 5l-7 7 7 7',search:'M17 17l4 4M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0',
 edit:'m15 5 4 4M4 16l13-13 4 4-13 13-5 1z',remove:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
 feather:'M3 7v10M7.5 4v16M12 4v3m0 3v4m0 3v3M16.5 5v1m0 5v2m0 5v1M21 8v.2m0 3.7v.2m0 3.7v.2',
 grid:'M3 3h7v7H3ZM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 layers:'M2 7l10-5 10 5-10 5Z M2 12l10 5 10-5 M2 17l10 5 10-5',
 undo:'M4 4v5h5 M4 9a8 8 0 1 1 1 8',copy:'M8 8h12v13H8Z M16 5V3H4v14h1',save:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
 min:'M5 12h14',max:'M5 5h14v14H5z',close:'m6 6 12 12M6 18 18 6',wipe:'M12 2v20M8 5H3v14h5m8-14h5v14h-5',
 pair:'M2 5h8v14H2zM14 5h8v14h-8z',focus:'M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5M9 9h6v6H9z',plus:'M5 12h14M12 5v14',
 move:'M8 7l-5 5 5 5m8-10 5 5-5 5',play:'M7 4l12 8-12 8Z',pause:'M8 5v14m8-14v14',
 eye:'M2 12Q12-4 22 12Q12 28 2 12ZM15 12a3 3 0 1 0-6 0a3 3 0 1 0 6 0',
 spark:'M10 4Q11 12 18 13Q11 14 10 22Q9 14 2 13Q9 12 10 4ZM18 2v6m-3-3h6',folder:'M3 19V5h7l2 3h9v11H3Z',
 swap:'M3 8h17l-4-4m5 12H4l4 4',rotate:'M6 5a9 9 0 1 1-3 8M6 2v6h6',
 upload:'M12 16V3M7 8l5-5 5 5M4 16v5h16v-5',image:'M3 4h18v16H3zM3 17l6-6 4 4 3-3 5 5M15 8h.5',video:'M3 5h12v14H3Zm12 5 6-3v10l-6-3'
}
const icon=k=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+glyphs[k]+'"/></svg>'
document.querySelectorAll('[data-i]').forEach(b=>b.insertAdjacentHTML('afterbegin',icon(b.dataset.i)))
