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
  const entry = `${baseURL}index.html`;
  const isAreaEntry = (url) =>
    url === `${entry}#fassatal` || url === `${entry}#monte-baldo`;
  const serve = await createResourceHandler(
    join(app.getAppPath(), "dist-desktop"),
  );
  // Electron includes the fragment in the request to the local protocol.
  local.protocol.handle(scheme, (request) =>
    serve(
      isAreaEntry(request.url)
        ? { url: entry, method: request.method }
        : request,
    ),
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
  // Only the main process may reload the game after an area switch.
  window.webContents.on("did-navigate-in-page", (_event, url, isMainFrame) => {
    if (isMainFrame && isAreaEntry(url) && window.webContents.getURL() === url)
      window.reload();
  });
  await window.loadURL(entry);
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
