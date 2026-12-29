(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.YCF = root.YCF || {};
    root.YCF.Logger = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  let debugEnabled = false;
  const PREFIX = "[YCF]";

  function setDebug(value) {
    debugEnabled = !!value;
  }

  function isDebug() {
    return debugEnabled;
  }

  function make(scope) {
    const tag = scope ? PREFIX + " " + scope : PREFIX;
    return {
      debug: function () {
        if (!debugEnabled) return;
        try { console.debug.apply(console, [tag].concat(Array.prototype.slice.call(arguments))); } catch (_) {}
      },
      info: function () {
        try { console.info.apply(console, [tag].concat(Array.prototype.slice.call(arguments))); } catch (_) {}
      },
      warn: function () {
        try { console.warn.apply(console, [tag].concat(Array.prototype.slice.call(arguments))); } catch (_) {}
      },
      error: function () {
        try { console.error.apply(console, [tag].concat(Array.prototype.slice.call(arguments))); } catch (_) {}
      }
    };
  }

  return { setDebug: setDebug, isDebug: isDebug, create: make };
});
