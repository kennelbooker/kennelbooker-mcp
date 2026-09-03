/**
 * Builds the .mcpb bundle - the drag-and-drop installer for Claude Desktop.
 *
 *   npm run bundle
 *
 * A bundle is a zip holding the compiled server, its production dependencies
 * and a manifest. The user needs no Node install and no config file: the
 * desktop app supplies the runtime and prompts for the API key declared in
 * `user_config`.
 *
 * Output: build/kennelbooker-mcp-<version>.mcpb
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const staging = path.join(root, "build", "bundle");
const outDir = path.join(root, "build");

const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));

const run = (command, args, cwd = root) =>
  execFileSync(command, args, { cwd, stdio: "inherit", shell: process.platform === "win32" });

// The two version numbers are shown in different places - npm and the desktop
// app's extension list - and nothing keeps them in step but this check.
if (manifest.version !== pkg.version) {
  console.error(
    `Version mismatch: package.json is ${pkg.version}, manifest.json is ${manifest.version}.\n` +
      "Update both before building a bundle."
  );
  process.exit(1);
}

console.log("Building TypeScript...");
run("npm", ["run", "build"]);

console.log("Staging bundle...");
fs.rmSync(staging, { recursive: true, force: true });
fs.mkdirSync(staging, { recursive: true });

fs.cpSync(path.join(root, "dist"), path.join(staging, "server"), { recursive: true });

for (const file of ["manifest.json", "README.md", "LICENSE", "icon.png"]) {
  const source = path.join(root, file);

  if (fs.existsSync(source)) {
    fs.copyFileSync(source, path.join(staging, file));
  } else if (file === "icon.png") {
    // The manifest names an icon; without it the desktop app shows a blank tile.
    console.warn("  warning: icon.png is missing, the extension will have no icon");
  } else {
    console.warn(`  warning: ${file} is missing`);
  }
}

// The compiled server is ESM. Node decides that from the nearest package.json,
// so the bundle needs its own with "type": "module" - without it every import
// in server/index.js fails at load with ERR_REQUIRE_ESM.
fs.writeFileSync(
  path.join(staging, "package.json"),
  JSON.stringify(
    {
      name: pkg.name,
      version: pkg.version,
      description: pkg.description,
      license: pkg.license,
      type: "module",
      main: "server/index.js",
      dependencies: pkg.dependencies,
    },
    null,
    2
  ) + "\n"
);

console.log("Installing production dependencies...");
run("npm", ["install", "--omit=dev", "--no-package-lock", "--ignore-scripts"], staging);

console.log("Packing...");
const output = path.join(outDir, `kennelbooker-mcp-${pkg.version}.mcpb`);

run("npx", ["-y", "@anthropic-ai/mcpb@2.1.2", "pack", staging, output]);

const sizeMb = (fs.statSync(output).size / 1024 / 1024).toFixed(2);

console.log(`\nBuilt ${path.relative(root, output)} (${sizeMb} MB)`);
console.log("Drag it onto Claude Desktop's Settings > Extensions page to test.");
