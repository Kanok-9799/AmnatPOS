/// <reference path="../pb_data/types.d.ts" />
// Compress responses (product lists, JS, CSS): much faster over mobile data to the cloud server.
routerUse($apis.gzip());

// Pages and scripts: the browser must ask the server again each time (a cheap 304 when unchanged),
// so a new version shows at once after an update instead of an old cached copy.
routerUse((e) => {
  if (!e.request.url.path.startsWith("/api/") && !e.request.url.path.startsWith("/_/")) {
    e.response.header().set("Cache-Control", "no-cache");
  }
  return e.next();
});
