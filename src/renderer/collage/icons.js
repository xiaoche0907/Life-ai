const paths={
 stamp:'M5 21h14M3 17v-2a3 3 0 0 1 3-3h3c1-3-1-3-1-6a4 4 0 0 1 8 0c0 3-2 3-1 6h3a3 3 0 0 1 3 3v2H3z',
 home:'M3 10 12 3l9 7v11h-6v-7H9v7H3z',down:'m6 9 6 6 6-6',
 undo:'M9 5 3 11l6 6M3 11h11a7 7 0 0 1 7 7v1',
 redo:'m15 5 6 6-6 6M21 11H10a7 7 0 0 0-7 7v1',
 bookmark:'M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z',
 download:'M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
 plus:'M12 4v16M4 12h16',minus:'M5 12h14',x:'M5 5l14 14M5 19 19 5',max:'M5 5h14v14H5z',
 trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15m-9 4v7m4-7v7',
 layers:'m12 2 10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5',
 files:'M9 3h9l3 3v11H9zM5 7H3v14h12v-1',
 sort:'M4 6h11M4 12h8M4 18h5M18 6v13m-3-3 3 3 3-3',
 shuffle:'M3 6h3c5 0 7 12 12 12h3m-3-3 3 3-3 3M3 18h3c2 0 3-1 4-3m4-6c1-2 2-3 4-3h3m-3-3 3 3-3 3',
 image:'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM3 17l5-4 4 3 5-6 4 4M10 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3c-1 .4-1 1-1 2m0 3v.1',
 spark:'M10 4Q11 12 18 13Q11 14 10 22Q9 14 2 13Q9 12 10 4ZM19 2v6M16 5h6',
 fit:'M3 8V3h5m8 0h5v5m0 8v5h-5M8 21H3v-5M7 8h10v8H7Z',
 expand:'M3 9V3h6m6 0h6v6m0 6v6h-6M9 21H3v-6',
 reset:'M4 4v6h6m-6 0a8.5 8.5 0 1 1 1 7',swap:'M4 8h16l-4-4m4 12H4l4 4',
 drag:'M9 5v1m6-1v1m0 6v1m-6-1v1m0 6v1m6-1v1',
 crop:'M6 2v16h16M2 6h16v16',tick:'m4 12 5 5L20 6',
 folder:'M3 5h6l3 3h9v12H3Z',left:'m15 5-7 7 7 7',right:'m9 5 7 7-7 7'
}
const icon=k=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[k]+'"/></svg>'
document.querySelectorAll('[data-i]').forEach(el=>el.insertAdjacentHTML('afterbegin',icon(el.dataset.i)))
