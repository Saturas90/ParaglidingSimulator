import { beforeAll, expect, test } from "vitest";
import {
  mkdirSync,
  mkdtempDisposableSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { baseURL, createResourceHandler } from "./protocol.cjs";

const assets = [
  ["index.html", "text/html"],
  ["assets/index-B8_w.js", "text/javascript"],
  ["assets/index-xyz.css", "text/css"],
  ["assets/bassano-D3_x.webp", "image/webp"],
  ["areas/monte-baldo/area.json", "application/json"],
  ["areas/monte-baldo/terrain-5.bin", "application/octet-stream"],
];
const bytes = new Uint8Array([0, 128, 255]);
let serve;

beforeAll(async () => {
  const fixture = mkdtempDisposableSync(
    join(import.meta.dirname, ".protocol-"),
  );
  const root = join(fixture.path, "dist-desktop");
  for (const [file] of [...assets, ["secret.json"], ["../private/area.json"]]) {
    const target = join(root, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes);
  }
  symlinkSync(
    join(fixture.path, "private"),
    join(root, "areas", "linked"),
    "junction",
  );
  serve = await createResourceHandler(root);
  return () => fixture.remove();
});

test.each(assets)(
  "serves %s as packaged with its browser MIME type",
  async (file, type) => {
    const response = await serve(new Request(baseURL + file));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type").split(";")[0]).toBe(type);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
  },
);

test.each([
  "file:///index.html",
  "https://game/index.html",
  "paragliding://user@game/index.html",
  "paragliding://game.example/index.html",
  "paragliding://game:80/index.html",
  baseURL + "secret.json",
  baseURL + "../private/area.json",
  baseURL + "%2e%2e%2fprivate/area.json",
  baseURL + "areas/..\\..\\private/area.json",
  baseURL + "index.html::$DATA",
  baseURL + "areas/linked/area.json",
  baseURL + "areas/missing/area.json",
])(
  "refuses out-of-scope or absent resources without disclosing paths: %s",
  async (url) => {
    const response = await serve({ method: "GET", url });
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
  },
);

test("the game origin permits only reads", async () => {
  const response = await serve(
    new Request(baseURL + "index.html", { method: "POST" }),
  );
  expect(response.status).toBe(405);
  expect(response.headers.get("allow")).toBe("GET");
});
