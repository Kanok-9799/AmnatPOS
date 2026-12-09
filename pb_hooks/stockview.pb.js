/// <reference path="../pb_data/types.d.ts" />
// Stock View (คลังสินค้า) like SabuySoft: one row per branch and product with quantity, sell prices, average
// cost before / after VAT (from the lots still in stock), value at sell price 1 and the estimated profit.
// GET /api/pos/stock/view?branch=&name=&code=&barcode=&group=&brand=&show=&page=&sort=
// GET /api/pos/stock/lots?product=&branch=   (More Detail: the lots still in stock)

routerAdd(
  "GET",
  "/api/pos/stock/view",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    const perms = require(`${__hooks}/lib/perms.js`);
    pos.need(e.auth, "Stock", "ไม่มีสิทธิ์ดูคลังสินค้า");
    const qv = (k) => String(e.request.url.query().get(k) || "").trim();
    const branch = qv("branch");
    const wide = pos.can(e.auth, "ViewOtherBranchStock") || pos.role(e.auth) === "admin";
    const mine = perms.allowedBranches(e.auth);
    if (branch && !wide && mine.indexOf(branch) < 0) throw new ForbiddenError("ไม่มีสิทธิ์ดูสต็อกสาขาอื่น");
    const where = ["p.active = 1"];
    const params = {};
    if (branch) { where.push("s.branch = {:branch}"); params.branch = branch; }
    else if (!wide) { where.push("s.branch IN (" + mine.map((b, i) => ((params["b" + i] = b), "{:b" + i + "}")).join(",") + ")"); }
    qv("name").split(/\s+/).filter(Boolean).slice(0, 5).forEach((w, i) => { where.push("p.name LIKE {:n" + i + "}"); params["n" + i] = "%" + w + "%"; });
    if (qv("code")) { where.push("p.code LIKE {:code}"); params.code = "%" + qv("code") + "%"; }
    if (qv("barcode")) { where.push("p.barcode LIKE {:bc}"); params.bc = "%" + qv("barcode") + "%"; }
    if (qv("group")) { where.push('p."group" = {:grp}'); params.grp = qv("group"); }
    if (qv("brand")) { where.push("p.brand = {:brand}"); params.brand = qv("brand"); }
    const show = qv("show");
    if (show === "has") where.push("s.qty > 0");
    if (show === "zero") where.push("s.qty = 0");
    if (show === "neg") where.push("s.qty < 0");
    if (show === "low") where.push("p.reorder_point > 0 AND s.qty <= p.reorder_point");
    const SORTS = { name: "p.name", code: "p.code", qty: "s.qty", grp: "g.name, p.name", branch: "b.name, p.name" };
    const sort = SORTS[qv("sort")] || "g.name, p.name";

    const rows = arrayOf(new DynamicModel({ branch: "", bname: "", id: "", pn: 0, code: "", barcode: "", name: "", unit: "", grp: "", qty: -0, p1: -0, p2: -0, p3: -0, last: -0, lq: -0, lv: -0, lvat: -0, image: "" }));
    $app
      .db()
      .newQuery(
        `SELECT s.branch AS branch, IFNULL(b.name,'') AS bname, p.id AS id, IFNULL(p.legacy_pn,0) AS pn, p.code AS code, p.barcode AS barcode, p.name AS name, p.unit AS unit,
          IFNULL(g.name,'') AS grp, s.qty AS qty, p.price1 AS p1, p.price2 AS p2, p.price3 AS p3, IFNULL(p.last_buy_cost,0) AS last,
          IFNULL(l.lq,0) AS lq, IFNULL(l.lv,0) AS lv, IFNULL(l.lvat,0) AS lvat, IFNULL(p.image,'') AS image
         FROM branch_stock s JOIN products p ON p.id = s.product
         LEFT JOIN branches b ON b.id = s.branch
         LEFT JOIN product_groups g ON g.id = p."group"
         LEFT JOIN (SELECT product, branch, SUM(qty_left) AS lq, SUM(qty_left * unit_cost) AS lv, SUM(qty_left * unit_cost * vat_pct / 100.0) AS lvat
                    FROM stock_lots WHERE qty_left > 0 GROUP BY product, branch) l ON l.product = s.product AND l.branch = s.branch
         WHERE ${where.join(" AND ")} ORDER BY ${sort}`
      )
      .bind(params)
      .all(rows);
    const showCost = pos.can(e.auth, "CanViewCost");
    const r2 = pos.r2;
    const out = rows.map((x) => {
      const avg = x.lq > 0 ? x.lv / x.lq : x.last;
      const vatPct = x.lv > 0 ? (x.lvat / x.lv) * 100 : 0;
      const after = avg * (1 + vatPct / 100);
      const value = x.qty * x.p1;
      const o = { branch: x.branch, bname: x.bname, id: x.id, pn: x.pn, code: x.code, barcode: x.barcode, name: x.name, unit: x.unit, grp: x.grp, qty: x.qty, p1: x.p1, p2: x.p2, p3: x.p3, value: r2(value), image: x.image };
      if (showCost) Object.assign(o, { avg: pos.r4(avg), cost: r2(x.qty * avg), vat: r2(vatPct), after: pos.r4(after), cost_vat: r2(x.qty * after), profit: r2(value - x.qty * after) });
      return o;
    });
    const sum = (k) => r2(out.reduce((a, x) => a + (x[k] || 0), 0));
    const totals = { qty: pos.r4(out.reduce((a, x) => a + x.qty, 0)), value: sum("value") };
    if (showCost) Object.assign(totals, { cost: sum("cost"), cost_vat: sum("cost_vat"), profit: sum("profit") });
    // per product group, for Group View and the group lines
    const groups = {};
    for (const x of out) {
      const g = groups[x.grp] || (groups[x.grp] = { grp: x.grp, n: 0, qty: 0, value: 0, cost: 0, cost_vat: 0, profit: 0 });
      g.n++; g.qty += x.qty; g.value += x.value; g.cost += x.cost || 0; g.cost_vat += x.cost_vat || 0; g.profit += x.profit || 0;
    }
    const per = 100;
    const page = Math.max(1, parseInt(qv("page")) || 1);
    const items = out.slice((page - 1) * per, page * per);
    // จำนวน (ทุกหน่วย): the quantity in the product's bigger units, for the rows on this page
    const ids = items.map((x) => x.id).filter((v, i, a) => a.indexOf(v) === i);
    const units = {};
    if (ids.length) {
      const ur = arrayOf(new DynamicModel({ product: "", name: "", factor: -0 }));
      const up = {};
      $app.db().newQuery(`SELECT product, name, factor FROM product_units WHERE factor > 1 AND product IN (${ids.map((id, i) => ((up["u" + i] = id), "{:u" + i + "}")).join(",")}) ORDER BY factor DESC`).bind(up).all(ur);
      ur.forEach((u) => (units[u.product] = units[u.product] || []).push({ name: u.name, factor: u.factor }));
    }
    return e.json(200, { items, units, totals, groups: Object.keys(groups).sort().map((k) => groups[k]), page, totalPages: Math.max(1, Math.ceil(out.length / per)), totalItems: out.length, showCost });
  },
  $apis.requireAuth("users")
);

routerAdd(
  "GET",
  "/api/pos/stock/lots",
  (e) => {
    const pos = require(`${__hooks}/lib/pos.js`);
    pos.need(e.auth, "Stock", "ไม่มีสิทธิ์ดูคลังสินค้า");
    const qv = (k) => String(e.request.url.query().get(k) || "").trim();
    const params = { p: qv("product") };
    let w = "l.product = {:p} AND l.qty_left > 0";
    if (qv("branch")) { w += " AND l.branch = {:b}"; params.b = qv("branch"); }
    const rows = arrayOf(new DynamicModel({ source: "", source_id: "", doc_no: "", sup_doc: "", legacy: 0, qty: -0, cost: -0, vat: -0, date: "", from_branch: "", bname: "" }));
    $app
      .db()
      .newQuery(
        `SELECT l.source AS source, l.source_id AS source_id, l.doc_no AS doc_no, IFNULL(pu.supplier_doc_no,'') AS sup_doc, IFNULL(pu.legacy_id,0) AS legacy,
          l.qty_left AS qty, l.unit_cost AS cost, l.vat_pct AS vat, l.date AS date, '' AS from_branch, IFNULL(b.name,'') AS bname
         FROM stock_lots l LEFT JOIN purchases pu ON pu.id = l.source_id LEFT JOIN branches b ON b.id = l.branch
         WHERE ${w} ORDER BY l.date, l.created LIMIT 500`
      )
      .bind(params)
      .all(rows);
    const showCost = pos.can(e.auth, "CanViewCost");
    return e.json(200, rows.map((r) => ({ source: r.source, doc_no: r.doc_no, sup_doc: r.sup_doc, legacy: r.legacy, qty: r.qty, date: r.date, branch: r.bname, ...(showCost ? { cost: r.cost, vat: r.vat, after: pos.r4(r.cost * (1 + r.vat / 100)) } : {}) })));
  },
  $apis.requireAuth("users")
);
