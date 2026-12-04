import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = new URL("../dist/", import.meta.url);
const entries = await readdir(root, { recursive: true, withFileTypes: true });
const paths = entries
  .filter((entry) => entry.isFile())
  .map((entry) =>
    relative(fileURLToPath(root), join(entry.parentPath, entry.name))
      .split(sep)
      .join("/"),
  );
// Use relative asset URLs so all cache keys share the export's scope.
const files = paths
  .filter((path) =>
    /^(index\.html|favicon\.(ico|svg)|assets\/.*\.(png|jpg|webp|ttf|woff2?)|_expo\/static\/js\/web\/.*\.js)$/.test(
      path,
    ),
  )
  .sort();
if (
  !files.includes("index.html") ||
  !files.some((path) => path.endsWith(".js"))
)
  throw Error("Export web incomplet");
const version = createHash("sha256")
  .update(files.join("\n"))
  .update(await readFile(new URL("index.html", root)))
  .digest("hex")
  .slice(0, 16);
await writeFile(
  new URL("offline.js", root),
  `
const prefix = "infraguard-shell-" + self.registration.scope + "-";
const name = prefix + "${version}";
const assets = ${JSON.stringify(files)}.map(path => new URL(path, self.registration.scope).href);
const index = new URL("index.html", self.registration.scope).href;
self.addEventListener("install", event => {
  event.waitUntil(caches.open(name).then(cache => cache.addAll(assets)));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith(prefix) && key !== name).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const key = event.request.mode === "navigate" && event.request.url.startsWith(self.registration.scope) ? index : event.request.url;
  if (assets.includes(key)) event.respondWith(caches.open(name).then(cache => cache.match(key)).then(hit => hit || fetch(event.request)));
});
`,
);
console.log("Offline shell ready (" + files.length + " resources).");
