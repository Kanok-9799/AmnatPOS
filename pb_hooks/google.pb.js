/// <reference path="../pb_data/types.d.ts" />
// Sign in with Google for staff.
// Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (config.bat on Windows, or the server environment)
// and the users collection gets the Google provider on every start. Or set it by hand in /_/ dashboard:
// Collections > users > Options > OAuth2.
//
// Only staff an admin already added can sign in: the Google account's email must match a user's
// email (PocketBase links them), because users.createRule lets only admins create users.
onBootstrap((e) => {
  e.next();
  const id = $os.getenv("GOOGLE_CLIENT_ID");
  const secret = $os.getenv("GOOGLE_CLIENT_SECRET");
  if (!id || !secret) return;
  try {
    const users = $app.findCollectionByNameOrId("users");
    const cfg = users.oauth2;
    const others = (cfg.providers || []).filter((p) => p.name !== "google");
    const current = (cfg.providers || []).find((p) => p.name === "google");
    if (cfg.enabled && current && current.clientId === id && current.clientSecret === secret) return;
    cfg.enabled = true;
    cfg.providers = [...others, { name: "google", clientId: id, clientSecret: secret }];
    cfg.mappedFields.name = "name";
    $app.save(users);
    console.log("Google sign-in enabled");
  } catch (err) {
    console.log("Google sign-in setup failed", err);
  }
});
