// Every extension script must parse. Unit tests only import the logic modules (lib.js, view.js,
// pages-logic.js, …); the page scripts people actually load (sessions.js, downloads.js, popup.js,
// background.js, …) are never imported by a test, so a syntax error in one slips through the whole
// suite and only breaks at runtime. This guard runs `node --check` over every extension script so
// that class of bug — e.g. an unescaped apostrophe closing a single-quoted string — fails CI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const EXT_DIR = dirname(fileURLToPath(import.meta.url));

function scripts(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) scripts(p, out);
    // .js only: .test.mjs files are run by the test runner itself, and other .mjs are tools.
    else if (name.endsWith(".js")) out.push(p);
  }
  return out;
}

test("every extension script parses (node --check) — catches syntax errors UI scripts' tests never load", () => {
  const files = scripts(EXT_DIR);
  assert.ok(files.length > 20, `expected to find the extension scripts, found ${files.length}`);
  const broken = [];
  for (const f of files) {
    try {
      execFileSync(process.execPath, ["--check", f], { stdio: "pipe" });
    } catch (e) {
      const line = String(e.stderr || e.message).split("\n").find((l) => /SyntaxError|Error:/.test(l)) || "parse error";
      broken.push(`${f.slice(EXT_DIR.length + 1)}: ${line.trim()}`);
    }
  }
  assert.deepEqual(broken, [], `extension scripts with syntax errors:\n${broken.join("\n")}`);
});
