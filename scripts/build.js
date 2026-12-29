#!/usr/bin/env node
/*
 * Builds load-unpacked folders for Chrome and Firefox under dist/.
 * The only difference between the two packages is the manifest: Chrome uses
 * background.service_worker, Firefox uses background.scripts (event page).
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const DIST = path.join(ROOT, "dist");
const COPY_ENTRIES = [
  "popup", "options", "content", "background", "data", "utils", "icons", "assets", "docs",
  "README.md", "PRIVACY.md", "privacy_policy.html", "LICENSE"
];

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function checkFile(baseDir, relativePath, context) {
  const target = path.join(baseDir, relativePath);
  if (!fs.existsSync(target)) {
    throw new Error(context + ": missing file " + relativePath);
  }
}

function validateHtmlReferences(baseDir, htmlPath, context) {
  const html = fs.readFileSync(path.join(baseDir, htmlPath), "utf8");
  const refs = [];
  const attrRegex = /(?:src|href)="([^"]+)"/g;
  let match;
  while ((match = attrRegex.exec(html))) {
    const ref = match[1];
    if (/^(https?:|#|data:|mailto:)/i.test(ref)) continue;
    refs.push(ref);
  }
  for (const ref of refs) {
    const cleaned = ref.split("#")[0].split("?")[0];
    if (!cleaned) continue;
    const resolved = path.resolve(path.dirname(path.join(baseDir, htmlPath)), cleaned);
    if (!fs.existsSync(resolved)) {
      throw new Error(context + ": broken reference " + ref + " in " + htmlPath);
    }
  }
}

function validateExtension(baseDir, manifestName, label) {
  const manifestPath = path.join(baseDir, manifestName || "manifest.json");
  const manifest = readJson(manifestPath);
  const ctx = label || manifestName || "extension";
  if (manifest.manifest_version !== 3) throw new Error(ctx + ": manifest_version must be 3");
  if (!manifest.name || !manifest.version) throw new Error(ctx + ": missing name or version");
  // Chrome Web Store / AMO manifest field limits.
  if (manifest.name.length > 75) throw new Error(ctx + ": name exceeds 75 characters (" + manifest.name.length + ")");
  if (manifest.short_name && manifest.short_name.length > 12) throw new Error(ctx + ": short_name exceeds 12 characters (" + manifest.short_name.length + ")");
  if (manifest.description && manifest.description.length > 132) {
    throw new Error(ctx + ": description exceeds 132 characters (" + manifest.description.length + ")");
  }
  for (const size of ["16", "32", "48", "128"]) {
    checkFile(baseDir, manifest.icons[size], ctx + " icons");
  }
  if (manifest.action && manifest.action.default_popup) {
    checkFile(baseDir, manifest.action.default_popup, ctx + " popup");
    validateHtmlReferences(baseDir, manifest.action.default_popup, ctx + " popup");
  }
  if (manifest.options_ui && manifest.options_ui.page) {
    checkFile(baseDir, manifest.options_ui.page, ctx + " options");
    validateHtmlReferences(baseDir, manifest.options_ui.page, ctx + " options");
  }
  if (manifest.background) {
    if (manifest.background.service_worker) checkFile(baseDir, manifest.background.service_worker, ctx + " background");
    if (Array.isArray(manifest.background.scripts)) {
      if (!manifest.background.scripts.length) throw new Error(ctx + ": background.scripts is empty");
      manifest.background.scripts.forEach((s) => checkFile(baseDir, s, ctx + " background script"));
    }
  }
  const contentScripts = manifest.content_scripts || [];
  if (!contentScripts.length) throw new Error(ctx + ": no content scripts declared");
  for (const cs of contentScripts) {
    (cs.js || []).forEach((file) => checkFile(baseDir, file, ctx + " content script"));
    (cs.css || []).forEach((file) => checkFile(baseDir, file, ctx + " content css"));
  }
  const requiredPermissions = ["storage"];
  for (const p of requiredPermissions) {
    if (!(manifest.permissions || []).includes(p)) throw new Error(ctx + ": missing permission " + p);
  }
  if (!(manifest.host_permissions || []).some((h) => h.includes("youtube.com"))) {
    throw new Error(ctx + ": missing YouTube host permission");
  }
  for (const group of manifest.web_accessible_resources || []) {
    for (const resource of group.resources || []) {
      if (resource.includes("*")) {
        const prefix = resource.split("*")[0];
        const dir = path.join(baseDir, path.dirname(prefix));
        if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
          throw new Error(ctx + ": missing web accessible directory " + resource);
        }
      } else {
        checkFile(baseDir, resource, ctx + " web accessible resource");
      }
    }
  }
  // Scan JavaScript for accidental hard-coded API keys.
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(js|json|html)$/.test(entry.name)) {
        const text = fs.readFileSync(full, "utf8");
        if (/AIza[0-9A-Za-z_-]{25,}/.test(text)) {
          throw new Error(ctx + ": possible hard-coded API key in " + path.relative(baseDir, full));
        }
      }
    }
  };
  walk(baseDir);
  return manifest;
}

function build() {
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });
  const targets = [
    { name: "chrome", manifest: "manifest.json" },
    { name: "firefox", manifest: "manifest.firefox.json" }
  ];
  for (const target of targets) {
    const out = path.join(DIST, target.name);
    fs.mkdirSync(out, { recursive: true });
    fs.copyFileSync(path.join(ROOT, target.manifest), path.join(out, "manifest.json"));
    for (const entry of COPY_ENTRIES) {
      copyRecursive(path.join(ROOT, entry), path.join(out, entry));
    }
    validateExtension(out, "manifest.json", "dist/" + target.name);
    console.log("Built dist/" + target.name + " (" + target.manifest + ")");
  }
  validateExtension(ROOT, "manifest.json", "root Chrome manifest");
  validateExtension(ROOT, "manifest.firefox.json", "root Firefox manifest");
  console.log("All manifests and referenced assets validated.");
}

if (require.main === module) {
  try {
    build();
  } catch (error) {
    console.error("Build failed:", error.message);
    process.exit(1);
  }
}

module.exports = { validateExtension, build, DIST, ROOT };
