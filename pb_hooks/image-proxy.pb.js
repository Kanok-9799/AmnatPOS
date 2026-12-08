/// <reference path="../pb_data/types.d.ts" />
// A picture dragged from another web site (a maker's product page) arrives in the browser as a link, and the browser
// may not read another site's picture itself. The server fetches it and hands the bytes back; the browser then
// shrinks it and saves it on the product like any other picture. Managers only, pictures only, public web only.
routerAdd(
  "GET",
  "/api/pos/image-proxy",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    if (!pos.isManager(e.auth)) throw new ForbiddenError("เฉพาะผู้จัดการ");
    const url = String(e.request.url.query().get("url") || "").trim();
    const m = /^https?:\/\/([^/:?#]+)(:\d+)?([/?#].*)?$/i.exec(url);
    if (!m) throw new BadRequestError("ลิงก์รูปไม่ถูกต้อง");
    const host = m[1].toLowerCase();
    // never reach into the server's own network
    if (
      host === "localhost" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      /^(127|10|0)\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^169\.254\./.test(host) ||
      host.includes(":") ||
      /^\d+$/.test(host)
    )
      throw new BadRequestError("ลิงก์นี้ใช้ไม่ได้");
    let res;
    try {
      res = $http.send({ url, method: "GET", timeout: 20, headers: { "User-Agent": "Mozilla/5.0 (AmnatPOS picture fetch)", Accept: "image/*" } });
    } catch (err) {
      console.log("image-proxy:", url, err);
      throw new BadRequestError("ดึงรูปจากเว็บนั้นไม่ได้");
    }
    const type = String((res.headers["Content-Type"] || res.headers["content-type"] || [""])[0]).toLowerCase();
    if (res.statusCode !== 200) throw new BadRequestError(`เว็บนั้นตอบกลับ ${res.statusCode}`);
    if (!/^image\/(jpeg|png|webp|gif|avif|bmp)/.test(type)) throw new BadRequestError("ลิงก์นี้ไม่ใช่รูป");
    if (res.body.length > 10 * 1024 * 1024) throw new BadRequestError("รูปใหญ่เกิน 10 MB");
    return e.blob(200, type, res.body);
  },
  $apis.requireAuth("users")
);
