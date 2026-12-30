// Offline support for «مطبخي». The logic is shared with the sister app.
const APP = "kitchen";
const FILES = [
  "./", "index.html", "manifest.webmanifest", "icon.svg", "js/kitchen.js",
  "../shared/css/fonts.css", "../shared/css/tokens.css", "../shared/css/components.css", "../shared/css/app.css", "../shared/css/compat.css",
  "../shared/js/ui.js", "../shared/js/api.js", "../shared/js/fmt.js",
];
importScripts("../shared/sw-core.js");
