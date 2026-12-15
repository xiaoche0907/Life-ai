'use strict';

function createPortraitLibrary({ $, API, st, SVG, stat, blocked, snapshot, release, restore, addPaths, albums, jpeg }) {
  const page = $('library'), grid = $('taskGrid'), note = $('saveNote'), msg = $('libraryMsg');
  const visible = () => !page.hidden;
  const previews = new Map();
  let cards = [], current = null, timer, busy = false, edit, saving, revision = 0, saved = 0;

  async function call(action, payload = {}) {
    const res = await API.portrait('tasks', { action, ...payload });
    if (!res?.ok) throw Error(res?.error || '本机任务暂时不可用');
    return res;
  }
  function status(text, error = false) {
    note.textContent = text;
    note.classList.toggle('problem', error);
    $('toLibrary').title = [current?.name, text, '返回最近任务'].filter(Boolean).join(' · ');
  }
  function fail(e) {
    const text = e.message || '无法读取本机记录，请重试';
    if (visible()) msg.textContent = text;
    else { status('未保存', true); stat(text, 'err'); }
  }
  async function save() {
    clearTimeout(timer);
    if (saving) await saving;
    if (visible() || !st.items.length || revision === saved) return;
    current ||= { id: crypto.randomUUID(), name: st.items[0].name.replace(/\.[^.]+$/, '').trim() || '未命名精修' };
    const draft = snapshot(), active = draft.items.find(it => it.id === draft.curId) || draft.items[0];
    const rev = revision, pending = Object.fromEntries(previews);
    if (st.loaded && st.full && active.id === st.curId) {
      if (current.coverId !== active.id) {
        current.image = jpeg(st.full, 500, .86);
        current.coverId = active.id;
      }
    }
    status('正在保存…');
    const cover = current.coverId === active.id && current.image || active.thumb || draft.items.find(x => x.thumb)?.thumb;
    saving = call('save', { id: current.id, name: current.name, draft, cover, previews: pending });
    try {
      const res = await saving;
      for (const [key, value] of Object.entries(pending)) if (previews.get(key) === value) previews.delete(key);
      saved = rev;
      status(res.linked ? res.linked + ' 张原图缺失' : '已保存到本机', !!res.linked);
    } catch (e) {
      throw Error('任务未保存，请检查磁盘空间和原图后重试。' + e.message);
    } finally { saving = null; }
  }
  function schedule() {
    if (busy || visible() || !st.items.length) return;
    revision++;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (blocked()) return schedule();
      save().catch(fail);
    }, 850);
  }
  function loaded(it) {
    if (it.src === 'ps') {
      const pic = jpeg(st.full, 2048, .92);
      if (pic) previews.set(it.id, pic);
      it.thumb = jpeg(st.full, 180, .81) || it.thumb;
    }
    schedule();
  }
  async function job(fn) {
    if (busy) return;
    if (blocked()) return stat('当前操作完成后就可以返回首页。', 'warn');
    busy = true;
    $('card').inert = true;
    try { await fn(); }
    catch (e) { fail(e); }
    finally { $('card').inert = false; busy = false; }
  }
  function editor() {
    if (!visible()) return;
    page.hidden = true;
    document.body.classList.remove('library');
    restore();
  }
  async function home() {
    const leaving = !visible();
    if (leaving) {
      revision++;
      await save();
    }
    const res = await call('list');
    if (!leaving && !visible()) return;
    clearTimeout(timer);
    if (leaving) release();
    current = null;
    saved = revision = 0;
    previews.clear();
    status('');
    $('findTask').value = '';
    page.hidden = false;
    document.body.classList.add('library');
    cards = res.cards;
    render();
    if (res.skipped) msg.textContent = res.skipped + ' 条记录暂时无法读取，其余任务可以继续使用。';
    page.scrollTop = 0;
  }
  async function resume(card) {
    const { draft } = await call('open', { id: card.id });
    if (!draft?.items?.length) throw Error('这条记录里没有照片');
    page.hidden = true;
    document.body.classList.remove('library');
    current = { id: card.id, name: card.name };
    status('已保存到本机');
    await restore(draft);
    revision++;
    await save();
  }
  function dialog(card, remove) {
    edit = { card, remove };
    $('taskTitle').textContent = remove ? '删除本机任务？' : '重命名任务';
    $('taskHelp').textContent = remove
      ? '将删除「' + card.name + '」的编辑记录和任务副本。原文件、PS 图层、套图记录和已导出的图片都会保留。'
      : '只修改任务名称，照片文件名保持不变。';
    $('taskConfirm').textContent = remove ? '删除任务' : '保存';
    $('taskConfirm').classList.toggle('danger', remove);
    const input = $('renameText');
    input.hidden = remove;
    input.value = card.name;
    $('taskDialog').showModal();
    if (!remove) { input.focus(); input.select(); }
  }
  function tile(card) {
    const node = document.createElement('div');
    node.className = 'taskEntry';
    const pencil = SVG('<path d="m15 5 4 4M4 20l5-1L21 7l-4-4L5 15z"/>');
    const bin = SVG('<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>');
    node.innerHTML = '<button class="taskOpen" data-pass><span class="taskCover"><i>上次编辑</i><em></em></span>' +
      '<span class="taskCaption"><b></b><small><span></span><time></time></small></span></button>' +
      '<div class="taskTools"><button class="taskRename" data-pass title="重命名">' + pencil +
      '</button><button class="taskRemove" data-pass title="删除任务">' + bin + '</button></div>';
    if (card.image) {
      const img = new Image();
      img.alt = ''; img.loading = 'lazy'; img.src = card.image;
      node.querySelector('.taskCover').prepend(img, img.cloneNode());
    }
    node.querySelector('i').hidden = card !== cards[0];
    node.querySelector('em').textContent = card.names.length + ' 张照片';
    node.querySelector('b').textContent = card.name;
    node.querySelector('small span').textContent = card.edited ? '已调整 ' + card.edited + ' 张' : '待精修';
    const d = new Date(card.updated);
    const day = d.toDateString() === new Date().toDateString() ? '今天' : d.toLocaleDateString('zh-CN');
    node.querySelector('time').textContent = day + ' ' + d.toTimeString().slice(0, 5);
    const open = node.querySelector('.taskOpen');
    open.title = card.name;
    open.onclick = () => job(() => resume(card));
    for (const btn of node.querySelectorAll('.taskTools button')) {
      btn.setAttribute('aria-label', btn.title + ' ' + card.name);
      btn.onclick = () => dialog(card, btn.classList.contains('taskRemove'));
    }
    return node;
  }
  function render() {
    const q = $('findTask').value.trim().toLowerCase();
    const matches = cards.filter(c => [c.name, ...c.names].some(n => n.toLowerCase().includes(q)));
    grid.replaceChildren($('startNew'), ...matches.map(tile));
    $('recentHint').textContent = cards.length ? cards.length + ' 个本机任务 · 点击继续编辑' : '自动保存在本机，随时回来继续编辑';
    msg.textContent = q && !matches.length ? '没有匹配的任务' : '';
  }
  $('taskCancel').onclick = () => $('taskDialog').close();
  $('taskForm').onsubmit = e => {
    e.preventDefault();
    const { card, remove } = edit, name = $('renameText').value.trim();
    if (!remove && !name) return $('renameText').focus();
    $('taskDialog').close();
    job(async () => {
      const r = await call(remove ? 'delete' : 'rename', { id: card.id, name });
      if (remove) cards = cards.filter(c => c !== card);
      else card.name = r.name;
      render();
    });
  };
  $('findTask').oninput = render;
  $('toLibrary').onclick = () => job(home);
  $('startNew').onclick = editor;
  $('openAlbums').onclick = () => { editor(); albums(); };
  page.ondragover = e => { e.preventDefault(); page.classList.add('dragging'); };
  page.ondragleave = e => { if (!page.contains(e.relatedTarget)) page.classList.remove('dragging'); };
  page.ondrop = e => {
    e.preventDefault(); page.classList.remove('dragging');
    if (busy) return;
    const paths = Array.from(e.dataTransfer.files, f => API.filePath(f) || f.path).filter(Boolean);
    if (paths.length) { editor(); addPaths(paths); }
  };
  for (const event of ['click', 'change', 'pointerup', 'wheel', 'keyup']) {
    $('card').addEventListener(event, schedule, { capture: true, passive: true });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !busy && !blocked()) save().catch(fail);
  });
  return { start: () => job(home), get busy() { return busy; }, visible, editor, loaded, schedule, save };
}
