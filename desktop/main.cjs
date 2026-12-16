const { app, BrowserWindow, Menu, dialog, session } = require("electron");
const path = require("node:path");
const { serverOrigin } = require("./origin.cjs");

app.setName("Execute");
if (process.platform === "linux") app.setDesktopName("app.execute.desktop");
let mainWindow;
let origin;

function showWindow() {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    return;
  }
  const win = new BrowserWindow({
    title: "Execute",
    width: 880,
    height: 780,
    minWidth: 360,
    minHeight: 460,
    backgroundColor: "#000000",
    icon: path.join(__dirname, "icon.png"),
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      devTools: !app.isPackaged,
    },
  });
  mainWindow = win;
  win.on("closed", () => {
    mainWindow = undefined;
  });
  const contents = win.webContents;
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (e) => e.preventDefault());
  contents.on("will-redirect", (e) => e.preventDefault());
  contents.on("will-attach-webview", (e) => e.preventDefault());
  contents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown" || !(input.control || input.meta)) return;
    if (input.key.toLowerCase() === "r") {
      event.preventDefault();
      contents.reloadIgnoringCache();
    } else if (input.key.toLowerCase() === "w") win.close();
  });
  // A new launch should load the latest shell even if an old PWA worker is active.
  const connect = () =>
    win.loadURL(origin + "/?desktop").catch(async () => {
      if (win.isDestroyed()) return;
      const { response } = await dialog.showMessageBox(win, {
        type: "warning",
        buttons: ["Retry", "Close"],
        cancelId: 1,
        message: "Execute is unavailable",
        detail: "Check that " + origin + " is running and reachable.",
      });
      if (win.isDestroyed()) return;
      if (response === 0) connect();
      else win.close();
    });
  connect();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (mainWindow) showWindow();
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
  app.whenReady().then(() => {
    try {
      origin = serverOrigin(process.env.EXECUTE_URL);
    } catch {
      dialog.showErrorBox(
        "Invalid Execute server",
        "Set EXECUTE_URL to an HTTPS origin or HTTP localhost.",
      );
      app.quit();
      return;
    }
    const browser = session.defaultSession;
    browser.setPermissionRequestHandler((_wc, _permission, done) =>
      done(false),
    );
    browser.setPermissionCheckHandler(() => false);
    browser.on("will-download", (event) => event.preventDefault());
    browser.webRequest.onBeforeRequest((details, callback) => {
      callback({ cancel: new URL(details.url).origin !== origin });
    });
    if (process.platform !== "darwin") Menu.setApplicationMenu(null);
    showWindow();
    app.on("activate", showWindow);
  });
}
