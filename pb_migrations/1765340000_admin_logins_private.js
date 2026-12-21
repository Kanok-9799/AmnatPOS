/// <reference path="../pb_data/types.d.ts" />
// Report LogIn LogOut Time: people who are not admins never see the log ins of the owner / admins.
const OLD = '(@request.auth.role = "admin" || @request.auth.perms.ReportLogInLogOutTime = true)';
const NEW = '(@request.auth.role = "admin" || (@request.auth.perms.ReportLogInLogOutTime = true && user.role != "admin"))';
migrate(
  (app) => {
    const c = app.findCollectionByNameOrId("login_logs");
    c.listRule = c.viewRule = NEW;
    app.save(c);
  },
  (app) => {
    const c = app.findCollectionByNameOrId("login_logs");
    c.listRule = c.viewRule = OLD;
    app.save(c);
  }
);
