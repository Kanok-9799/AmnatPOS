/// <reference path="../pb_data/types.d.ts" />
// Codes and barcodes may not repeat (SabuySoft manual). The check is in lib/unique.js.
onRecordCreateRequest((e) => { require(`${__hooks}/lib/unique.js`).checkUnique(e); e.next(); }, "products", "customers", "suppliers");
onRecordUpdateRequest((e) => { require(`${__hooks}/lib/unique.js`).checkUnique(e); e.next(); }, "products", "customers", "suppliers");
