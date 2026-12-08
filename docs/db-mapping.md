# SabuySoft (NewStock) → AmnatPOS

รหัสเดิมเก็บไว้ในฟิลด์ `legacy_*` และ id ใหม่สร้างจากเลขเดิม (เช่น PN 4474 → `pn0000000004474`)

| SabuySoft | AmnatPOS | หมายเหตุ |
|---|---|---|
| Branch | branches | |
| Company | settings | ชื่อ ที่อยู่ เลขผู้เสียภาษี |
| ProductGroup / Brand / Unit | product_groups / brands / units | |
| Product | products | Price1-5 → price1-5, MinPrice, StandardCost, SUnit → unit, AllowDecimal, VatStatus → vat, FinishProduct → is_produced, HotProduct → hot, Status 1 → active = false |
| ProductUnit | product_units | LUnit → name, NumSPerLUnit → factor (จำนวนหน่วยเล็ก), Barcode, Price1-5 |
| Stock | stock_lots + stock_moves (opening) | ล็อตคงเหลือ, BuyPrice = ทุนไม่รวม VAT ต่อหน่วยเล็ก |
| Customer / CustomerShippingAddress | customers / customer_addresses | Credit, LimitCreditMoney, DiscountP, PriceType |
| Supplier | suppliers | |
| Sell (Status NULL = ฉบับล่าสุด) | sales | VatType 0 = แยกนอก, 1 = รวมใน; PriceBV, PriceVat, TotalPrice, Profit; แก้ไขบิล = แถวใหม่ EditCount+1 |
| SellD | sale_items | Type 2 = บรรทัดข้อความ (เช่น ค่ารถ) → kind = text |
| SellStock | sale_items.cost | ทุน FIFO ต่อบิล/สินค้า |
| Buy / BuyD | purchases / purchase_items | BillNumber → supplier_doc_no |
| SellDeleteItem | pos_removed_lines | (ไม่ได้ย้าย ประวัติเก่า) |
| LogInOutRec | login_logs | (ไม่ได้ย้าย) |

ยังไม่ย้าย (เฟส 2): Quotation, SellBillNote, CNCustomer, CNSupplier, PO, Produce, ProductRawMaterial, Expensed, Drawer, TransferReceive, CashPay
