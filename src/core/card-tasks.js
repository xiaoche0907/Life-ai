

const { BrowserWindow, ipcMain } = require('electron');
const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, handler) => handle(channel, (event, ...args) => {
  const win = event?.sender ? BrowserWindow.fromWebContents(event.sender) : null;
  const result = handler(event, ...args);
  if (!win || win.isDestroyed() || !result || typeof result.then !== 'function') return result;
  win._pendingCardTasks = (win._pendingCardTasks || 0) + 1;
  return Promise.resolve(result).finally(() => {
    if (!win.isDestroyed()) win._pendingCardTasks = Math.max(0, win._pendingCardTasks - 1);
  });
});
