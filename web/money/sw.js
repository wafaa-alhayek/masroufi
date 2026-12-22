// Offline support for «مصروفي». The logic is shared with the sister app.
const APP = "money";
const FILES = [
  "./", "index.html", "manifest.webmanifest", "icon.svg", "js/money.js",
  "../shared/css/tokens.css", "../shared/css/components.css", "../shared/css/app.css",
  "../shared/js/ui.js", "../shared/js/api.js", "../shared/js/fmt.js",
];
importScripts("../shared/sw-core.js");
