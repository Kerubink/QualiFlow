import { app, BrowserWindow, Menu, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startBridge } from './bridge.js';
import { registerIpc } from './ipc.js';
import { startNotifier } from './notifier.js';
import { initStore } from './store.js';

// Linux: o Chromium so reconhece GNOME/KDE e, em outros desktops (Hyprland, Sway, i3...), ignora o cofre de senhas
// mesmo instalado e cai em texto simples. Pedimos o Secret Service (gnome-keyring, KWallet, KeePassXC) explicitamente.
if (process.platform === 'linux') app.commandLine.appendSwitch('password-store', 'gnome-libsecret');

const here = path.dirname(fileURLToPath(import.meta.url));
const rendererIndex = path.join(here, '../renderer/index.html');

if (!app.requestSingleInstanceLock()) app.quit();

function createWindow() {
    const win = new BrowserWindow({
        width: 1280,
        height: 820,
        minWidth: 960,
        minHeight: 640,
        title: 'QualiFlow Hub',
        backgroundColor: '#0a0c14',
        show: false,
        webPreferences: {
            preload: path.join(here, '../preload/preload.cjs'),
            contextIsolation: true,
            sandbox: true,
            nodeIntegration: false,
            webSecurity: true
        }
    });

    win.once('ready-to-show', () => win.show());
    win.webContents.setWindowOpenHandler(({ url }) => {
        if (url.startsWith('https://')) shell.openExternal(url);
        return { action: 'deny' };
    });
    win.webContents.on('will-navigate', (event, url) => {
        if (!url.startsWith('file://')) event.preventDefault();
    });
    win.loadFile(rendererIndex);
    return win;
}

app.whenReady().then(async () => {
    await initStore();
    registerIpc();
    Menu.setApplicationMenu(null);
    createWindow();
    startNotifier();
    startBridge();
    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) {
        if (win.isMinimized()) win.restore();
        win.focus();
    }
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});
