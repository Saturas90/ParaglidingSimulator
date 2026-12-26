import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { writeFile } from "node:fs/promises";

const name = "ParaglidingSimulator.exe";
const file = new URL(`../release/${name}`, import.meta.url);
const hash = createHash("sha256");
for await (const chunk of createReadStream(file)) hash.update(chunk);
await writeFile(new URL(`${file}.sha256`), `${hash.digest("hex")}  ${name}\n`);
