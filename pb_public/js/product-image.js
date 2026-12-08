// Product pictures (AmnatPOS): made small in the browser (longest side 800 px, JPEG) and stored on the product record.
import { auth, col } from "./api.js";

const MAX = 800;

export const imageUrl = (p, thumb = "0x300") => (p?.image ? `/api/files/products/${p.id}/${encodeURIComponent(p.image)}${thumb ? `?thumb=${thumb}` : ""}` : "");

/** Shrink an image file to at most 800 px on the longest side, as JPEG. A small file is sent as it is. */
export async function shrink(file) {
  if (!file.type.startsWith("image/")) throw new Error("ไฟล์นี้ไม่ใช่รูป");
  const img = await new Promise((ok, bad) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => bad(new Error("เปิดรูปไม่ได้"));
    i.src = URL.createObjectURL(file);
  });
  const k = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
  if (k === 1 && file.size < 300 * 1024 && /jpeg|png|webp/.test(file.type)) return file;
  const c = document.createElement("canvas");
  c.width = Math.round(img.naturalWidth * k);
  c.height = Math.round(img.naturalHeight * k);
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; // a transparent PNG gets a white background
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(img.src);
  const blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.82));
  return new File([blob], "product.jpg", { type: "image/jpeg" });
}

/** Upload a picture for the product; returns the updated record. */
export async function uploadImage(productId, file) {
  const fd = new FormData();
  fd.append("image", await shrink(file));
  const res = await fetch(`/api/collections/products/records/${productId}`, { method: "PATCH", headers: { Authorization: auth.token }, body: fd });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.message || "อัปโหลดรูปไม่สำเร็จ");
  return data;
}

export const removeImage = (productId) => col("products").update(productId, { image: null });

/** The first picture in a paste or drop, if any. */
export function imageFrom(dt) {
  if (!dt) return null;
  for (const f of dt.files || []) if (f.type.startsWith("image/")) return f;
  for (const it of dt.items || []) if (it.kind === "file" && it.type.startsWith("image/")) return it.getAsFile();
  return null;
}

/** The picture link in a drop or paste from another web site (dragging a picture gives its link, not a file). */
export function linkFrom(dt) {
  if (!dt) return "";
  const html = dt.getData("text/html");
  const src = html && new DOMParser().parseFromString(html, "text/html").querySelector("img[src]")?.getAttribute("src");
  if (src && /^(https?:|data:image\/)/i.test(src)) return src;
  const uri = (dt.getData("text/uri-list") || "").split(/\r?\n/).find((l) => l && !l.startsWith("#"));
  if (uri && /^https?:/i.test(uri)) return uri.trim();
  const t = (dt.getData("text/plain") || "").trim();
  return /^https?:\/\/\S+\.(jpe?g|png|webp|gif|avif)(\?\S*)?$/i.test(t) ? t : "";
}

/** A picture file from a link: the server fetches it (a browser may not read another site's picture). */
export async function fileFromLink(url) {
  if (url.startsWith("data:")) {
    const blob = await (await fetch(url)).blob();
    return new File([blob], "picture", { type: blob.type });
  }
  const res = await fetch(`/api/pos/image-proxy?url=${encodeURIComponent(url)}`, { headers: { Authorization: auth.token } });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.message || "ดึงรูปจากเว็บนั้นไม่ได้");
  const blob = await res.blob();
  return new File([blob], "picture", { type: blob.type });
}

/** Ask for image files (on a phone this offers the camera too). */
export function pickFiles(multiple = false) {
  return new Promise((ok) => {
    const inp = document.createElement("input");
    inp.type = "file";
    inp.accept = "image/*";
    inp.multiple = multiple;
    inp.addEventListener("change", () => ok([...inp.files]));
    inp.click();
  });
}
