// AmnatPOS: รับไฟล์สำรองจากเซิร์ฟเวอร์ แล้วเก็บใน Google Drive ของเจ้าของร้าน
// ติดตั้งครั้งเดียวที่ script.google.com (ขั้นตอนอยู่ในหน้า File > Backup Database ของ AmnatPOS)
// สคริปต์นี้ทำงานในนามบัญชี Google ของคุณ เขียนได้เฉพาะโฟลเดอร์ด้านล่าง และรับไฟล์เฉพาะที่มีรหัส KEY ถูกต้อง
const KEY = "__KEY__";
const PATH = ["AmnatPOS", "02-โปรเจกต์-AmnatPOS", "backups-cloud"];
const KEEP = 60; // เก็บไฟล์ล่าสุดกี่ไฟล์

function folder_() {
  let f = DriveApp.getRootFolder();
  for (const name of PATH) {
    const it = f.getFoldersByName(name);
    f = it.hasNext() ? it.next() : f.createFolder(name);
  }
  return f;
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    const b = JSON.parse(e.postData.contents);
    if (b.key !== KEY) return out_({ ok: false, error: "รหัสไม่ถูกต้อง" });
    const f = folder_();
    if (b.name) {
      if (!/^amnatpos-[\w.-]+\.db\.gz$/.test(b.name)) return out_({ ok: false, error: "ชื่อไฟล์ไม่ถูกต้อง" });
      const old = f.getFilesByName(b.name);
      while (old.hasNext()) old.next().setTrashed(true);
      f.createFile(Utilities.newBlob(Utilities.base64Decode(b.data), "application/gzip", b.name));
    }
    const files = [];
    const it = f.getFiles();
    while (it.hasNext()) {
      const x = it.next();
      if (/^amnatpos-.*\.db\.gz$/.test(x.getName())) files.push(x);
    }
    files.sort((a, c) => (a.getName() < c.getName() ? -1 : 1));
    files.slice(0, Math.max(0, files.length - KEEP)).forEach((x) => x.setTrashed(true));
    return out_({ ok: true, folder: f.getUrl(), count: Math.min(files.length, KEEP) });
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  }
}

// กด Run ฟังก์ชันนี้ครั้งแรก เพื่อให้ Google ขออนุญาตเข้าถึง Drive
function authorize() {
  Logger.log(folder_().getUrl());
}
