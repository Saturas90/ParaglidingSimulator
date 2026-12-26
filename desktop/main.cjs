const {
  app,
  BrowserWindow,
  dialog,
  Menu,
  protocol,
  session,
} = require("electron");
const { join } = require("node:path");
const { scheme, baseURL, createResourceHandler } = require("./protocol.cjs");

app.enableSandbox();
protocol.registerSchemesAsPrivileged([
  {
    scheme,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

async function start() {
  // The default persistent session uses the product's per-user profile across EXE replacements.
  const local = session.defaultSession;
  local.protocol.handle(
    scheme,
    await createResourceHandler(join(app.getAppPath(), "dist-desktop")),
  );
  local.setPermissionCheckHandler(() => false);
  local.setPermissionRequestHandler((_contents, _permission, reply) =>
    reply(false),
  );
  local.webRequest.onBeforeRequest(({ url }, reply) =>
    reply({ cancel: !url.startsWith(baseURL) }),
  );
  local.on("will-download", (event) => event.preventDefault());

  Menu.setApplicationMenu(null);
  const window = new BrowserWindow({
    width: 1360,
    height: 800,
    webPreferences: {
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-frame-navigate", (event) =>
    event.preventDefault(),
  );
  await window.loadURL(`${baseURL}index.html`);
}

app.on("window-all-closed", () => app.quit());
app
  .whenReady()
  .then(start)
  .catch(() => {
    dialog.showErrorBox(
      "ParaglidingSimulator",
      "Spielstart fehlgeschlagen. / Could not start the game.",
    );
    app.exit(1);
  });
