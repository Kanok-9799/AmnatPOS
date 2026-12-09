/// <reference path="../pb_data/types.d.ts" />
// Officer (พนักงาน) and Access Level (เมนูที่ใช้งานได้). The list of rights is in lib/perms.js.

// The list of rights for the Access Level window.
routerAdd(
  "GET",
  "/api/pos/perms",
  (e) => {
    const P = require(`${__hooks}/lib/perms.js`);
    return e.json(200, { groups: P.GROUPS, defaults: { cashier: P.defaults("cashier"), manager: P.defaults("manager"), admin: P.defaults("admin") } });
  },
  $apis.requireAuth("users")
);

// Every user carries the full map of rights, so API rules can read it. Users from before Access Level
// existed get their role's rights plus the old per-user switches (lib/perms.js fillAll). The JS hooks have no
// "after migrations" event, so this runs at log in and once a minute (it does nothing once everyone is filled).
onRecordAuthRequest((e) => {
  try { require(`${__hooks}/lib/perms.js`).fillAll($app); } catch (err) { console.log("Access Level fill failed", err); }
  e.next();
}, "users");
cronAdd("accessLevelFill", "* * * * *", () => {
  try { require(`${__hooks}/lib/perms.js`).fillAll($app); } catch (err) { console.log("Access Level fill failed", err); }
});

// Saving a user: keep the full map. A new role without a new map = that role's standard rights.
onRecordCreate((e) => {
  const P = require(`${__hooks}/lib/perms.js`);
  let given = null;
  try { given = require(`${__hooks}/lib/perms.js`).readPerms(e.record); } catch (_) {}
  e.record.set("perms", P.complete(e.record.getString("role") || "cashier", given));
  e.next();
}, "users");

onRecordUpdate((e) => {
  const P = require(`${__hooks}/lib/perms.js`);
  const role = e.record.getString("role") || "cashier";
  const old = e.record.original();
  let given = null;
  try { given = require(`${__hooks}/lib/perms.js`).readPerms(e.record); } catch (_) {}
  let before = null;
  try { before = require(`${__hooks}/lib/perms.js`).readPerms(old); } catch (_) {}
  const roleChanged = old.getString("role") !== role;
  if (roleChanged && JSON.stringify(given) === JSON.stringify(before)) given = null;
  e.record.set("perms", P.complete(role, given));
  e.next();
}, "users");

// Who may change what: lib/perms.js guardOfficer.
onRecordCreateRequest((e) => {
  require(`${__hooks}/lib/perms.js`).guardOfficer(e, true);
  if (e.auth) e.record.set("created_by_name", e.auth.getString("name"));
  e.next();
}, "users");

onRecordUpdateRequest((e) => {
  require(`${__hooks}/lib/perms.js`).guardOfficer(e, false);
  e.next();
}, "users");

onRecordDeleteRequest((e) => {
  if (!e.hasSuperuserAuth() && e.auth && e.auth.getString("role") !== "admin" && e.record.getString("role") === "admin") {
    throw new ForbiddenError("ลบผู้ดูแลระบบ (admin) ได้เฉพาะผู้ดูแลระบบ");
  }
  e.next();
}, "users");

// Officer details (pay, ID card, address, rights) are shown only to the person and to those with the
// Officer menu right (an admin's only to admins); everyone else (e.g. a bill showing who sold it) sees name and code only.
onRecordEnrich((e) => {
  const auth = e.requestInfo && e.requestInfo.auth;
  if (!e.requestInfo || e.requestInfo.hasSuperuserAuth && e.requestInfo.hasSuperuserAuth()) return e.next();
  const self = auth && auth.id === e.record.id;
  // the owner / admins: their personal details and rights are for admins only, whatever rights others have
  const adminRec = e.record.getString("role") === "admin" && !(auth && auth.getString("role") === "admin");
  if (!self && (adminRec || !require(`${__hooks}/lib/perms.js`).can(auth, "Officer"))) {
    e.record.hide("salary", "people_id", "address", "tel", "mobile", "perms", "branches", "barcode", "email");
  }
  e.next();
}, "users");
