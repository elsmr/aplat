/** The Electron of the server as a Chromium for `aplat dashboard picture`: one page that nobody sees. */
import { BrowserWindow, app } from 'electron'

app.dock?.hide()
void app.whenReady().then(() => new BrowserWindow({ show: false, webPreferences: { offscreen: { deviceScaleFactor: 1 }, backgroundThrottling: false } }).loadURL('about:blank'))
