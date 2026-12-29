#!/usr/bin/env node
/* Generates human-readable JSON mirrors of the runtime data modules. */
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const countries = require(path.join(root, "data", "countries.js"));
const languages = require(path.join(root, "data", "language-map.js"));

const countriesOut = {
  countries: countries.COUNTRIES,
  other: countries.OTHER,
  defaultBlocked: countries.DEFAULT_BLOCKED,
  defaultAllowed: countries.DEFAULT_ALLOWED
};
const languagesOut = {
  languages: languages.LANGUAGES,
  defaultBlocked: languages.DEFAULT_BLOCKED_LANGUAGES,
  scriptLanguages: languages.SCRIPT_LANGUAGES
};
fs.writeFileSync(path.join(root, "data", "countries.json"), JSON.stringify(countriesOut, null, 2) + "\n", "utf8");
fs.writeFileSync(path.join(root, "data", "language-map.json"), JSON.stringify(languagesOut, null, 2) + "\n", "utf8");
console.log("Wrote data/countries.json and data/language-map.json");
