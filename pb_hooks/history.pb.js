/// <reference path="../pb_data/types.d.ts" />
// Edit history (Help > ประวัติการแก้ไขข้อมูล). The work is in lib/history.js.

onRecordCreateRequest((e) => {
  require(`${__hooks}/lib/history.js`).recordRequest(e, "create");
});
onRecordUpdateRequest((e) => {
  require(`${__hooks}/lib/history.js`).recordRequest(e, "update");
});
onRecordDeleteRequest((e) => {
  require(`${__hooks}/lib/history.js`).recordRequest(e, "delete");
});

routerUse((e) => {
  const req = e.request;
  if (req.method !== "POST" || !req.url.path.startsWith("/api/pos/")) return e.next();
  return require(`${__hooks}/lib/history.js`).route(e);
});
