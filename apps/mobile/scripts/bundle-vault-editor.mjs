// Bundle the same WebView document with local dependencies. A vault must never
// give plaintext to a script fetched at runtime.
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
const app = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
const source = readFileSync(join(app, "src/editor/editorHtml.ts"), "utf8");
const { editorHtml } = await import(
  "data:text/javascript;base64," +
    Buffer.from(
      (await import("esbuild")).transformSync(source, { loader: "ts", format: "esm" }).code,
    ).toString("base64")
);
const html = editorHtml("light")
  .replace(/<link rel="stylesheet"[^>]+>/g, "")
  .replace(/<script type="importmap">[\s\S]*?<\/script>/, "");
const script = html
  .match(/<script type="module">([\s\S]*?)<\/script>/)[1]
  .replace(
    /https:\/\/esm.sh\/(@blocknote\/core|katex|lib0|y-protocols)@[\d.]+(\/\w+)?(\?external=yjs)?/g,
    "$1$2",
  );
const result = await build({
  stdin: {
    contents: 'import "@blocknote/core/style.css"; import "katex/dist/katex.min.css";\n' + script,
    resolveDir: app,
  },
  bundle: true,
  write: false,
  outdir: "out",
  minify: true,
  platform: "browser",
  target: "es2020",
  alias: { yjs: dirname(require.resolve("yjs/package.json")) },
  loader: { ".woff": "dataurl", ".woff2": "dataurl", ".ttf": "dataurl" },
});
const js = result.outputFiles.find((f) => f.path.endsWith(".js")).text;
const css = result.outputFiles.find((f) => f.path.endsWith(".css")).text;
const bundled = html
  .replace(
    "<head>",
    () => `<head>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:">
<style>${css}</style>`,
  )
  .replace(
    /<script type="module">[\s\S]*?<\/script>/,
    () => "<script>" + js.replace(/<\/script/gi, "<\\/script") + "</script>",
  );
if (/<(?:script|link) [^>]*(?:src|href)="https?:/i.test(bundled))
  throw Error("Remote dependency in vault editor");
writeFileSync(join(app, "src/editor/vaultBundle.js"), "module.exports = " + JSON.stringify(bundled) + ";\n");
