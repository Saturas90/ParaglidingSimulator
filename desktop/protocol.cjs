const { readFile, realpath } = require("node:fs/promises");
const { extname, join } = require("node:path");

const scheme = "paragliding";
const baseURL = `${scheme}://game/`;
const asset =
  /^(?:index\.html|assets\/[A-Za-z0-9_-]+\.(?:js|css|webp)|areas\/[a-z0-9-]+\/(?:area\.json|[a-z0-9-]+\.bin))$/;
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".webp": "image/webp",
  ".json": "application/json",
  ".bin": "application/octet-stream",
};

async function createResourceHandler(buildDirectory) {
  // Use the same realpath API for both sides. A portable launch can use a
  // Windows 8.3 profile path, which realpathSync may leave unexpanded.
  const root = await realpath(buildDirectory);
  return async ({ url, method }) => {
    if (method !== "GET")
      return new Response(null, { status: 405, headers: { Allow: "GET" } });

    // Match canonical build names directly. Never decode URLs into filesystem paths.
    const name = url.slice(baseURL.length);
    if (!url.startsWith(baseURL) || !asset.test(name))
      return new Response(null, { status: 404 });

    const file = join(root, name);
    try {
      if ((await realpath(file)) !== file)
        return new Response(null, { status: 404 });
      return new Response(await readFile(file), {
        headers: {
          "Content-Type": types[extname(name)],
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy":
            "default-src 'self'; img-src 'self' data:; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        },
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  };
}

module.exports = { scheme, baseURL, createResourceHandler };
