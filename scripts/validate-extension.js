#!/usr/bin/env node
const path = require("path");
const { validateExtension, ROOT, DIST } = require("./build.js");

try {
  validateExtension(ROOT, "manifest.json", "root Chrome manifest");
  validateExtension(ROOT, "manifest.firefox.json", "root Firefox manifest");
  validateExtension(path.join(DIST, "chrome"), "manifest.json", "dist/chrome");
  validateExtension(path.join(DIST, "firefox"), "manifest.json", "dist/firefox");
  console.log("Validation passed for root and dist manifests.");
} catch (error) {
  console.error("Validation failed:", error.message);
  process.exit(1);
}
