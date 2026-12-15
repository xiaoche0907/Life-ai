

const { app } = require('electron');
const path = require('path');
let install = null;
if (process.platform === 'win32') {
  const koffi = require('koffi');
  const dll = path.join(__dirname, '..', 'native', 'mouse-activation.dll').replace('app.asar', 'app.asar.unpacked');
  const library = koffi.load(dll);
  install = library.func('bool InstallCardInput(void* hwnd)');
  app.on('browser-window-created', (_event, win) => {
    const handle = win.getNativeWindowHandle().readBigUInt64LE();
    if (!install(koffi.as(handle, 'void*'))) {
      throw new Error('无法初始化窗口鼠标交互');
    }
  });
}
