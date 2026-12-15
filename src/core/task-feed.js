'use strict';
function summary(tasks, scope) {
  const text = scope === 'text';
  const first = tasks.find((t) => (text ? t.kind === 'text' : t.status === 'running'));
  if (!first) return [];
  const key = first.batchId || first.id;
  return tasks
    .filter((t) => (t.batchId || t.id) === key && (!text || t.kind === 'text'))
    .map((t) =>
      text
        ? {
            id: t.id,
            batchId: t.batchId,
            status: t.status,
            kind: 'text',
            file: !!t.file,
            noPlace: t.noPlace,
            textReturn: t.textReturn,
          }
        : { id: t.id, batchId: t.batchId, status: t.status }
    );
}

function snapshot(ctx, sender, tasks) {
  if (sender && sender === ctx.cardWins?.['prompt-box']?.webContents) return summary(tasks, 'text');
  if (sender && (sender === ctx.getBallWin?.()?.webContents || sender === ctx.getHubWin?.()?.webContents))
    return summary(tasks, 'home');
  return tasks;
}



const feeds = new WeakMap();
const watched = new WeakSet();
function stamp(task) {
  const result = {};
  for (const k of Object.keys(task)) {
    const v = task[k];
    result[k] = v && typeof v === 'object' ? JSON.stringify(v) : v;
  }
  return result;
}
function update(state, tasks) {
  const byId = new Map(),
    changed = [],
    ids = [];
  for (const t of tasks) {
    if (t.id == null || byId.has(t.id)) return null;
    const previous = state.byId?.get(t.id);
    const fields = stamp(t);
    ids.push(t.id);
    if (
      !previous ||
      Object.keys(fields).length !== Object.keys(previous).length ||
      Object.keys(fields).some((k) => !Object.hasOwn(previous, k) || fields[k] !== previous[k])
    )
      changed.push(t);
    byId.set(t.id, fields);
  }
  const reordered =
    !state.order || ids.length !== state.order.length || ids.some((id, i) => id !== state.order[i]);
  state.byId = byId;
  state.order = ids;
  return { changed, order: reordered ? ids : undefined };
}
function subscribe(ctx, sender) {
  const tasks = ctx.getGenTasks();
  if (ctx.cardWins?.progress?.webContents === sender) {


    if (sender.on && !watched.has(sender)) {
      watched.add(sender);
      sender.on('did-start-navigation', (e) => {
        if (e.isMainFrame && !e.isSameDocument) feeds.delete(sender);
      });
    }
    const state = {};
    if (update(state, tasks)) feeds.set(sender, state);
    else feeds.delete(sender);
  }
  return tasks;
}
function progress(win, tasks) {
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return;
  const wc = win.webContents,
    state = feeds.get(wc);
  if (state && ((win.isVisible && !win.isVisible()) || win.isMinimized?.())) {
    if (!state.waiting) {
      state.waiting = true;
      const resume = () => {
        win.removeListener('show', resume);
        win.removeListener('restore', resume);
        state.waiting = false;
        if (feeds.get(wc) === state && state.latest) progress(win, state.latest);
      };
      win.once('show', resume);
      win.once('restore', resume);
    }
    state.latest = tasks;
    return;
  }
  if (state) {
    state.latest = null;
    const delta = update(state, tasks);
    if (delta) {
      if (delta.order || delta.changed.length) wc.send('progress-changed', delta);
      return;
    }
    feeds.delete(wc);
  }
  wc.send('gen-tasks', tasks);
}
function send(ctx, tasks) {
  function push(win, data) {
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return;
    win.webContents.send('gen-tasks', data);
  }
  progress(ctx.cardWins?.progress, tasks);
  const home = summary(tasks, 'home');
  push(ctx.getBallWin?.(), home);
  push(ctx.getHubWin?.(), home);
  push(ctx.cardWins?.['prompt-box'], summary(tasks, 'text'));
}

module.exports = { snapshot, send, subscribe };
