/* global process */

import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

const projectRoot = process.cwd();
const distRoot = path.join(projectRoot, "dist");
const assets = {};

assets["/index.html"] = {
  body: await readFile(path.join(distRoot, "index.html"), "utf8"),
  type: "text/html; charset=utf-8",
};

for (const name of await readdir(path.join(distRoot, "assets"))) {
  const type = name.endsWith(".css") ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8";
  assets[`/assets/${name}`] = { body: await readFile(path.join(distRoot, "assets", name), "utf8"), type };
}

const workerSource = await readFile(path.join(projectRoot, "sites-worker.js"), "utf8");
await mkdir(path.join(distRoot, "server"), { recursive: true });
await writeFile(
  path.join(distRoot, "server", "index.js"),
  `globalThis.__OOGIRI_ASSETS__ = ${JSON.stringify(assets)};\n${workerSource}`,
  "utf8",
);
