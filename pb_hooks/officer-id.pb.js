/// <reference path="../pb_data/types.d.ts" />
// New officers (added here, self sign-up or first Google sign-in) get the next Officer ID (legacy_no, the ID column SabuySoft shows), like SabuySoft's Add new Officer.
onRecordCreate((e) => {
  if (!e.record.getInt("legacy_no")) {
    const row = new DynamicModel({ n: 0 });
    e.app.db().newQuery("SELECT IFNULL(MAX(legacy_no),0) AS n FROM users").one(row);
    e.record.set("legacy_no", row.n + 1);
  }
  e.next();
}, "users");
