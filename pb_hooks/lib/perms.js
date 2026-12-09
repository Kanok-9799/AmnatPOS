// Access Level (เมนูที่ใช้งานได้): the rights of each officer, copied key for key from SabuySoft's AccessLevel
// table (286 keys) so the owner finds every right where it used to be. AmnatPOS-only rights are marked x.
// Each user stores the full map { key: true/false } in users.perms. PocketBase API rules read it directly
// (@request.auth.perms.AddProduct = true) and server routes call can(auth, key). Admins always have every right.
//
// Entry: [item no. as in SabuySoft, key, English text, Thai text, who gets it by default, flags]
// (SabuySoft skips items 118-121; AmnatPOS-only rights are numbered from 291.)
//   who: "c" = everyone (พนักงานขาย and up), "m" = ผู้จัดการ and admin, "a" = admin only
//   flags: "n" = the feature is not in AmnatPOS yet (kept so the list matches SabuySoft), "x" = AmnatPOS only

const GROUPS = [
  ["0. Admin Level", [
    [1, "ManageAccessLevel", "Can Manage Access Level", "สามารถ เซ็ตระดับการใช้งานของพนักงานได้", "a"],
    [2, "ManageUserNamePassword", "Can Manage UserName and Password", "สามารถ กำหนด รหัสผ่านของพนักงานได้", "a"],
    [3, "SetOfficerLimitSearch", "Can Set Officer Limit Search", "สามารถ ตั้งค่าการจำกัดการค้นหาเอกสารของพนักงานได้", "a"],
    [4, "CanViewCost", "Can View Cost", "สามารถดูต้นทุนสินค้าได้", "m"],
    [5, "CanViewProfit", "Can View Profit", "สามารถดูกำไรได้", "m"],
    [6, "CanApprove", "Can Approve Document", "สามารถอนุมัติเอกสารได้", "a"],
  ]],
  ["1. General Level", [
    [7, "OpenMultipleProcess", "Can Open Multiple SabuySoft Process", "สามารถ เปิดโปรแกรมได้มากกว่า 1 หน้าต่าง", "c"],
    [8, "EditLanguage", "Can Edit Language", "สามารถ แก้ไขปรับปรุงภาษา ภายในโปรแกรมได้", "a", "n"],
    [9, "CopyGridDataToClipboard", "Can Copy Grid Data To Clipboard", "สามารถ คัดลอกข้อมูลจากตารางลง Clipboard / ส่งออก Excel ได้", "m"],
    [10, "CanViewNumStock", "Can View NumStock", "สามารถดูจำนวนสินค้าคงเหลือในคลังสินค้าได้", "c"],
  ]],
  ["2. File (ไฟล์)", [
    [11, "BackupDatabase", "Can Backup Database", "สามารถ สำรองฐานข้อมูลได้", "a"],
    [12, "ExportToWebsite", "Can Export Data To Website", "สามารถ ส่งออกข้อมูลเพื่อนำไปเข้า up load เข้าเวปไซต์ได้", "a", "n"],
    [13, "UpdateProgram", "Can Update Program", "สามารถ Update Program ให้เป็น Version ใหม่ล่าสุดได้", "a"],
    [14, "ManageConnections", "Can Manage Connections", "สามารถ จัดการการเชื่อมต่อ ที่มีผลเฉพาะของเครื่องนี้ได้", "a", "n"],
    [15, "ProgramConfig", "Can Program Config", "สามารถ กำหนดค่าการใช้งานของโปรแกรม ที่มีผลเฉพาะของเครื่องนี้ได้", "a", "n"],
    [16, "Deactivate", "Can Deactivate Program", "สามารถ ถอดสิทธิ์การใช้งานโปรแกรมของเครื่องนี้ได้", "a", "n"],
  ]],
  ["3. Data (ข้อมูล)", [
    [17, "GroupData", "Can Use Menu Group Data", "สามารถใช้งาน กลุ่มเมนูข้อมูลได้", "c"],
    [18, "ProductGroup", "Can Use Menu Product Group", "สามารถใช้งาน เมนูกลุ่มสินค้าได้", "c"],
    [19, "AddProductGroup", "Can Add Product Group", "สามารถ เพิ่ม ข้อมูลกลุ่มสินค้าได้", "m"],
    [20, "EditCancelProductGroup", "Can Edit Cancel Product Group", "สามารถ แก้ไข, ยกเลิก ข้อมูลกลุ่มสินค้าได้", "m"],
    [21, "Brand", "Can Use Menu Brand", "สามารถใช้งาน เมนูยี่ห้อสินค้าได้", "c"],
    [22, "AddBrand", "Can Add Brand", "สามารถ เพิ่ม ข้อมูลยี่ห้อสินค้าได้", "m"],
    [23, "EditCancelBrand", "Can Edit Cancel Brand", "สามารถ แก้ไข, ยกเลิก ข้อมูลยี่ห้อสินค้าได้", "m"],
    [24, "Product", "Can Use Menu Product", "สามารถใช้งาน เมนูสินค้าได้", "c"],
    [25, "AddProduct", "Can Add Product", "สามารถ เพิ่ม ข้อมูลสินค้าได้", "m"],
    [26, "EditProduct", "Can Edit Product", "สามารถ แก้ไข ข้อมูลสินค้าได้", "m"],
    [27, "CancelProduct", "Can Cancel Product", "สามารถ ยกเลิก ข้อมูลสินค้าได้ (รวมสินค้าซ้ำ)", "m"],
    [28, "EditProductPrice", "Can Multi Edit Product", "สามารถ แก้ไขข้อมูลสินค้าแบบทีละหลายรายการได้", "m"],
    [29, "ManageProductUnit", "Can Manage Product Unit", "สามารถ เลือกหน่วยที่ใช้บ่อย, เพิ่ม, แก้ไข, ยกเลิก ข้อมูลหน่วยสินค้าได้", "m"],
    [30, "UseProductPrice2", "Can Use Product Price 2", "สามารถใช้ราคาขายสินค้าช่อง 2 ได้", "c"],
    [31, "UseProductPrice3", "Can Use Product Price 3", "สามารถใช้ราคาขายสินค้าช่อง 3 ได้", "c"],
    [32, "UseProductPrice4", "Can Use Product Price 4", "สามารถใช้ราคาขายสินค้าช่อง 4 ได้", "c"],
    [33, "UseProductPrice5", "Can Use Product Price 5", "สามารถใช้ราคาขายสินค้าช่อง 5 ได้", "c"],
    [34, "ViewMinPrice", "Can View Min Price", "สามารถดูราคาขายต่ำสุดได้", "c"],
    [35, "ViewStandardCost", "Can View Standard Cost", "สามารถดูต้นทุนมาตรฐานได้", "m"],
    [36, "ManageProductGroupPrice", "Can Manage Product Group Price", "สามารถ เพิ่ม, แก้ไข กลุ่มราคาขายสินค้าได้", "m", "n"],
    [37, "ProductSet", "Can Use Menu ProductSet", "สามารถใช้งาน เมนูสินค้าชุดได้", "m", "n"],
    [38, "AddProductSet", "Can Add ProductSet", "สามารถ เพิ่ม ข้อมูลสินค้าชุดได้", "m", "n"],
    [39, "EditCancelProductSet", "Can Edit Cancel ProductSet", "สามารถ แก้ไข, ยกเลิก ข้อมูลสินค้าชุดได้", "m", "n"],
    [40, "Service", "Can Use Menu Service", "สามารถใช้งาน เมนูบริการได้", "c"],
    [41, "AddService", "Can Add Service", "สามารถ เพิ่ม ข้อมูลบริการได้", "m"],
    [42, "EditCancelService", "Can Edit Cancel Service", "สามารถ แก้ไข, ยกเลิก ข้อมูลบริการได้", "m"],
    [43, "ProductVolume", "Can Use Menu Product Volume", "สามารถใช้งาน เมนูจำนวนที่สัมพันธ์กับราคาขายสินค้าได้", "m", "n"],
    [44, "AddProductVolume", "Can Add Product Volume", "สามารถ เพิ่ม ข้อมูลจำนวนที่สัมพันธ์กับราคาขายสินค้าได้", "m", "n"],
    [45, "EditCancelProductVolume", "Can Edit Cancel Product Volume", "สามารถ แก้ไข, ยกเลิก ข้อมูลจำนวนที่สัมพันธ์กับราคาขายสินค้าได้", "m", "n"],
    [46, "ProductColor", "Can Use Menu Color", "สามารถใช้งาน เมนูสีได้", "m", "n"],
    [47, "AddProductColor", "Can Add Color", "สามารถ เพิ่ม ข้อมูลสีได้", "m", "n"],
    [48, "EditCancelProductColor", "Can Edit Cancel Color", "สามารถ แก้ไข, ยกเลิก ข้อมูลสีได้", "m", "n"],
    [49, "ProductSize", "Can Use Menu Size", "สามารถใช้งาน เมนูขนาดสินค้าได้", "m", "n"],
    [50, "AddProductSize", "Can Add Size", "สามารถ เพิ่ม ข้อมูลขนาดสินค้าได้", "m", "n"],
    [51, "EditCancelProductSize", "Can Edit Cancel Size", "สามารถ แก้ไข, ยกเลิก ข้อมูลขนาดสินค้าได้", "m", "n"],
    [52, "Unit", "Can Use Menu Unit", "สามารถใช้งาน เมนูหน่วยได้ (เพิ่ม, แก้ไข หน่วย)", "m"],
    [53, "ProductAlert", "Can Use Menu Set Reorder Point", "กำหนดจุดสั่งซื้อ / ตั้งเตือนสินค้าใกล้หมด", "m"],
    [54, "AutorunSerialNumber", "Can Use Menu Autorun Serial Number", "สามารถใช้งานเมนู กำหนดวิธี สร้างหมายเลข Serial แบบอัตโนมัติ", "m", "n"],
    [55, "TableFoodZone", "Can Use Menu Table Food Zone", "สามารถใช้งาน เมนูโซนโต๊ะอาหารได้", "m", "n"],
    [56, "AddTableFoodZone", "Can Add Table Food Zone", "สามารถ เพิ่ม ข้อมูลโซนโต๊ะอาหารได้", "m", "n"],
    [57, "EditCancelTableFoodZone", "Can Edit Cancel Table Food", "สามารถ แก้ไข, ยกเลิก ข้อมูลโซนโต๊ะอาหารได้", "m", "n"],
    [58, "TableFood", "Can Use Menu Table Food", "สามารถใช้งาน เมนูโต๊ะอาหารได้", "m", "n"],
    [59, "AddTableFood", "Can Add Table Food", "สามารถ เพิ่ม ข้อมูลโต๊ะอาหารได้", "m", "n"],
    [60, "EditCancelTableFood", "Can Edit Table Food", "สามารถ แก้ไข ข้อมูลโต๊ะอาหารได้", "m", "n"],
    [61, "FoodOrderComment", "Can Use Menu Food Order Comment", "สามารถใช้งาน เมนู หมายเหตุคำกับการสั่งอาหารได้", "m", "n"],
    [62, "AddFoodOrderComment", "Can Add Food Order Comment", "สามารถ เพิ่ม ข้อมูลหมายเหตุคำกับการสั่งอาหารได้", "m", "n"],
    [63, "EditCancelFoodOrderComment", "Can Edit Cancel Food Order Comment", "สามารถ แก้ไข, ยกเลิก ข้อมูลหมายเหตุคำกับการสั่งอาหารได้", "m", "n"],
    [64, "Printer", "Can Use Menu Printer", "สามารถใช้งาน เมนูเครื่องพิมพ์ได้", "m", "n"],
    [65, "AddPrinter", "Can Add Printer", "สามารถ เพิ่ม ข้อมูลเครื่องพิมพ์ได้", "m", "n"],
    [66, "EditCancelPrinter", "Can Edit Cancel Printer", "สามารถ แก้ไข, ยกเลิก ข้อมูลเครื่องพิมพ์ได้", "m", "n"],
    [67, "Gate", "Can Use Menu Gate", "สามารถใช้งาน เมนูประตูได้", "m", "n"],
    [68, "AddGate", "Can Add Gate", "สามารถ เพิ่ม ข้อมูลประตูได้", "m", "n"],
    [69, "EditCancelGate", "Can Edit Cancel Gate", "สามารถ แก้ไข, ยกเลิก ข้อมูลประตูได้", "m", "n"],
    [70, "EmbeddedBarcode", "Can Use Menu Embedded Barcode", "สามารถใช้งาน เมนูตั้งค่าบาร์โค้ดสำหรับเครื่องชั่งน้ำหนัก", "m", "n"],
    [71, "PrintBarcodeProduct", "Can Use Menu Print Barcode Product", "สามารถใช้งาน เมนูพิมพ์ Barcode สินค้าได้", "m", "n"],
    [72, "PrintBarcodeSN", "Can Use Menu Print Barcode Serial Number", "สามารถใช้งาน เมนูพิมพ์ Barcode Serial Number ได้", "m", "n"],
    [73, "PrintShippingLabel", "Can Use Menu Print Shipping Label", "สามารถใช้งาน เมนูพิมพ์ป้ายชื่อการจัดส่งสินค้า", "m", "n"],
    [74, "PrintCoupon", "Can Use Menu Print Coupon", "สามารถใช้งาน เมนูพิมพ์ คูปอง ได้", "m", "n"],
    [75, "PMT", "Can Use Menu Promotion", "สามารถใช้งาน เมนูโปรโมชั่นได้", "m", "n"],
    [76, "AddEditCancelPMT", "Can Add Edit Cancel Promotion", "สามารถ เพิ่ม,แก้ไข,ยกเลิก โปรโมชั่นได้", "m", "n"],
    [77, "CollectPoint", "Can Use Menu Collect Point", "สามารถใช้งาน เมนูสะสมแต้มได้", "m", "n"],
    [78, "AddEditCancelCPoint", "Can Add Edit Cancel Collect Point", "สามารถ เพิ่ม,แก้ไข,ยกเลิก วิธีการสะสมแต้มได้", "m", "n"],
    [79, "MCard", "Can Use Menu Money Card", "สามารถใช้งาน บัตรเงินสดได้", "m", "n"],
    [80, "AddMCard", "Can Add MCard", "สามารถ เพิ่ม ข้อมูลบัตรเงินสดได้", "m", "n"],
    [81, "EditCancelMCard", "Can Edit Cancel MCard", "สามารถ แก้ไข, ยกเลิก ข้อมูลบัตรเงินสดได้", "m", "n"],
    [82, "AddRemoveMoneyInMCard", "Can Add Remove Money In Money Card", "สามารถ เพิ่ม,ลด เงินในบัตรเติมเงินได้", "m", "n"],
    [83, "Coupon", "Can Use Menu Coupon", "สามารถใช้งาน คูปอง", "m", "n"],
    [84, "AddEditCancelCoupon", "Can Add Edit Cancel Coupon", "สามารถ เพิ่ม,แก้ไข,ยกเลิก คูปองได้", "m", "n"],
    [85, "SetCustomerPrice", "Can Use Menu Set Customer Price", "สามารถใช้งาน เมนูกำหนดราคา และ ส่วนลด ที่จะขายให้กับลูกค้าแต่ละราย", "m", "n"],
    [86, "Supplier", "Can Use Menu Supplier", "สามารถใช้งาน เมนูผู้ขายได้", "m"],
    [87, "AddSupplier", "Can Add Supplier", "สามารถ เพิ่ม ข้อมูลผู้ขายได้", "m"],
    [88, "EditSupplier", "Can Edit Supplier", "สามารถ แก้ไข ข้อมูลผู้ขายได้", "m"],
    [89, "CancelSupplier", "Can Cancel Supplier", "สามารถ ยกเลิก ข้อมูลผู้ขายได้", "m"],
    [90, "AddRemoveSupplierACN", "Can Add Remove Supplier Advance Credit Note", "สามารถ เพิ่ม, ลบ เงินที่ชำระให้ผู้จำหน่ายล่วงหน้าได้", "m", "n"],
    [91, "Customer", "Can Use Menu Customer", "สามารถใช้งาน เมนูลูกค้าได้", "c"],
    [92, "AddCustomer", "Can Add Customer", "สามารถ เพิ่ม ข้อมูลลูกค้าได้", "m"],
    [93, "EditCustomer", "Can Edit Customer", "สามารถ แก้ไข ข้อมูลลูกค้าได้", "m"],
    [94, "CancelCustomer", "Can Cancel Customer", "สามารถ ยกเลิก ข้อมูลลูกค้าได้ (รวมลูกค้าซ้ำ)", "m"],
    [95, "SetMemberExpire", "Can Set Member Expire", "สามารถตั้งค่าวันหมดอายุสมาชิกของลูกค้าได้", "m", "n"],
    [96, "SetMemberLevelExpire", "Can Set Member Level Expire", "สามารถกำหนดวันหมดอายุตามระดับสมาชิกของลูกค้าได้", "m", "n"],
    [97, "AddRemoveCustomerPoint", "Can Add Remove Customer Point", "สามารถ เพิ่ม, ลบ Point ของลูกค้าได้", "m", "n"],
    [98, "AddRemoveCustomerACN", "Can Add Remove Customer Advance Credit Note", "สามารถ เพิ่ม, ลบ เงินที่ลูกค้าชำระล่วงหน้าได้", "m", "n"],
    [99, "BFI", "Can Use Menu BFI", "สามารถใช้งาน เมนูสถาบันการเงินได้", "m", "n"],
    [100, "AddBFI", "Can Add BFI", "สามารถ เพิ่ม ข้อมูลสถาบันการเงินได้", "m", "n"],
    [101, "EditCancelBFI", "Can Edit Cancel BFI", "สามารถ แก้ไข, ยกเลิก ข้อมูลสถาบันการเงินได้", "m", "n"],
    [102, "BankAccount", "Can User Menu Bank Account", "สามารถใช้งาน เมนูบัญชีธนาคารได้", "m", "n"],
    [103, "AddBankAccount", "Can Add Bank Account", "สามารถ เพิ่ม ข้อมูลบัญชีธนาคารได้", "m", "n"],
    [104, "EditCancelBankAccount", "Can Edit Cancel Bank Account", "สามารถ แก้ไข, ยกเลิก ข้อมูลบัญชีธนาคารได้", "m", "n"],
    [105, "Currency", "Can Use Menu Currency", "สามารถใช้งาน เมนูสกุลเงินและอัตราแลกเปลี่ยนได้", "m", "n"],
    [106, "AddCurrency", "Can Add Currency", "สามารถ เพิ่ม ข้อมูลสกุลเงินและอัตราแลกเปลี่ยนได้", "m", "n"],
    [107, "EditCancelCurrency", "Can Edit Cancel Currency", "สามารถ แก้ไข, ยกเลิก ข้อมูลสกุลเงินและอัตราแลกเปลี่ยนได้", "m", "n"],
    [108, "Banknote", "Can User Menu Banknote", "สามารถใช้งานเมนู ธนบัตรได้", "m", "n"],
    [109, "BanknoteAddEditCancel", "Can Add Edit Cancel Banknote", "สามารถ เพิ่ม, แก้ไข, ยกเลิก ธนบัตรได้", "m", "n"],
    [110, "Delivery", "Can Use Menu Delivery", "สามารถใช้งาน เมนูการจัดส่งได้", "m", "n"],
    [111, "AddDelivery", "Can Add Delivery", "สามารถ เพิ่ม ข้อมูลการจัดส่งได้", "m", "n"],
    [112, "EditCancelDelivery", "Can Edit Cancel Delivery", "สามารถ แก้ไข, ยกเลิก ข้อมูลการจัดส่งได้", "m", "n"],
    [113, "AutorunBillNumber", "Can Autorun BillNumber", "สามารถใช้งาน เมนู กำหนดวิธีการสร้างเลขที่บิลแบบอัตโนมัติได้", "m"],
    [114, "EditAutorunBillNumber", "Can Edit Autorun BillNumber", "สามารถ แก้ไข วิธีการสร้างเลขที่บิลแบบอัตโนมัติได้", "a"],
    [115, "Officer", "Can Use Menu Officer", "สามารถใช้งาน เมนูพนักงานได้", "m"],
    [116, "AddOfficer", "Can Add Officer", "สามารถ เพิ่ม ข้อมูลพนักงานได้", "a"],
    [117, "EditCancelOfficer", "Can Edit Cancel Officer", "สามารถ แก้ไข, ยกเลิก ข้อมูลพนักงานได้ (อนุมัติพนักงานใหม่)", "a"],
    [122, "Branch", "Can Use Menu Branch", "สามารถใช้งาน เมนูสาขาได้", "m"],
    [123, "EditBranch", "Can Edit Branch", "สามารถ แก้ไข ข้อมูลสาขาได้", "a"],
    [124, "EditBranchDefaultProperty", "Can Edit Branch Default Property", "สามารถ แก้ไข ค่าเริ่มต้นการใช้งานโปรแกรมของสาขาได้", "a"],
    [125, "Company", "Can Use Menu Company", "สามารถใช้งาน เมนูบริษัทได้", "m"],
    [126, "AddCompany", "Can Add Company", "สามารถ เพิ่ม ข้อมูลบริษัทได้", "a"],
    [127, "EditCancelCompany", "Can Edit Cancel Company", "สามารถ แก้ไข, ยกเลิก ข้อมูลการบริษัทได้", "a"],
    [128, "ChangePassword", "Can Change Password", "สามารถ แก้ไข รหัสผ่านได้", "c"],
    [129, "Preferences", "Can Use Menu Preferences", "สามารถใช้งานเมนู ตั้งค่าทั่วไปได้", "a"],
  ]],
  ["4. Buy (ซื้อ)", [
    [130, "GroupBuy", "Can Use Group Menu Buy", "สามารถใช้งาน กลุ่มเมนูซื้อได้", "m"],
    [131, "Buy", "Can Use Menu Buy", "สามารถใช้งาน เมนูซื้อสินค้าได้", "m"],
    [132, "ChangeBuyDate", "Can Change Buy Date", "สามารถเปลี่ยนวันที่ซื้อสินค้าได้", "m"],
    [133, "BuyDetail", "Can Use Menu Buy View", "สามารถใช้งาน เมนูดูรายการซื้อสินค้าได้", "m"],
    [134, "ViewOtherBranchBuy", "Can View Other Branch Buy", "สามารถดูรายการซื้อ และ ยอดจ่ายเงิน ของสาขาอื่นได้", "m"],
    [135, "EditBuy", "Can Edit Buy", "สามารถ แก้ไขรายการซื้อสินค้าได้", "m", "n"],
    [136, "EditBuyPrice", "Can Edit Buy Price", "สามารถ แก้ไขราคาซื้อสินค้าได้", "m"],
    [137, "PayMoneyForBuy", "Can Pay Money For Buy", "สามารถ ทำชำระเงินในรายการซื้อสินค้าได้", "m", "n"],
    [138, "CancelBuy", "Can Cancel Buy", "สามารถ ยกเลิก รายการซื้อสินค้าได้", "m"],
    [139, "CancelPayToSupplier", "Can Cancel Pay To Supplier", "สามารถ ยกเลิกรายการชำระเงินให้ผู้จำหน่ายได้", "m", "n"],
    [140, "BuyItemDetail", "Can Use Menu Buy Item View", "สามารถใช้งาน เมนูดูรายการซื้อแยกตามสินค้าได้", "m"],
    [141, "PurchaseOrder", "Can Use Menu Purchase Order", "สามารถใช้งาน เมนูสั่งซื้อสินค้าได้", "m", "n"],
    [142, "ChangePODate", "Can Change Purchase Order Date", "สามารถเปลี่ยนวันที่สั่งซื้อสินค้าได้", "m", "n"],
    [143, "PODetail", "Can Use Menu Purchase Order View", "สามารถใช้งาน เมนูดูรายการสั่งซื้อสินค้าได้", "m", "n"],
    [144, "EditPO", "Can Edit Purchase Order", "สามารถ แก้ไข รายการสั่งซื้อสินค้าได้", "m", "n"],
    [145, "CancelPO", "Can Cancel Purchase Order", "สามารถ ยกเลิก รายการสั่งซื้อสินค้าได้", "m", "n"],
    [146, "EditPOPrintForm", "Can Edit Purchase Order Print Form", "สามารถ แก้ไขแบบฟอร์มการพิมพ์ใบสั่งซื้อได้", "m", "n"],
    [147, "PrintBuyBillNote", "Can Use Menu Print Buy Billing Note", "สามารถใช้งาน เมนูพิมพ์ใบรับวางบิลได้", "m", "n"],
    [148, "CNSupplier", "Can Use Menu Credit Note Supplier", "สามารถใช้งาน ลดหนี้ผู้จำหน่ายได้", "m", "n"],
    [149, "CNSupplierNoRefer", "Can Use Menu Credit Note Supplier No Refer", "สามารถใช้งาน ลดหนี้ผู้จำหน่าย แบบไม่อ้างอิงใบซื้อได้", "m", "n"],
    [150, "CNSupplierDetail", "Can Use Menu Credit Note Supplier View", "สามารถใช้งาน เมนูดูรายการลดหนี้ผู้จำหน่ายได้", "m", "n"],
    [151, "ViewOtherBranchCNSupplier", "Can View Other Branch Credit Note Supplier", "สามารถดูรายการลดหนี้ผู้จำหน่าย ของสาขาอื่นได้", "m", "n"],
    [152, "EditCancelCNSupplier", "Can Edit Cancel Credit Note Supplier", "สามารถแก้ไข,ยกเลิก รายการลดหนี้ผู้จำหน่ายได้", "m", "n"],
  ]],
  ["5. Stock (คลังสินค้า)", [
    [153, "GroupStock", "Can Use Group Menu Stock", "สามารถใช้งาน กลุ่มเมนูคลังสินค้าได้", "c"],
    [154, "Stock", "Can Use Menu Stock View", "สามารถใช้งาน เมนูคลังสินค้าได้", "c"],
    [155, "StockSerialView", "Can Use Menu Stock Serial View", "สามารถใช้งาน เมนู Serial Number ในคลังสินค้าได้", "m", "n"],
    [156, "StockExpireView", "Can Use Menu Stock Expire View", "สามารถใช้งาน เมนู วันหมดอายุ ในคลังสินค้าได้", "m", "n"],
    [157, "StockSizeView", "Can Use Menu Stock Size View", "สามารถใช้งาน เมนู คลังสินค้า ดูตามขนาดได้", "m", "n"],
    [158, "ViewOtherBranchStock", "Can View Other Branch Stock", "สามารถดูสินค้าในคลังสินค้า ของสาขาอื่นได้", "c"],
    [159, "StockOut", "Can Use Menu Stock Out", "สามารถใช้งาน เมนูนำสินค้าออกได้", "m", "n"],
    [160, "StockIn", "Can Use Menu Stock In", "สามารถ ทำรายการรับสินค้าเข้าได้", "m", "n"],
    [161, "StockInOutDetail", "Can Use Menu Stock In Out View", "สามารถใช้งาน เมนูรายการโอนสินค้า เข้า - ออกได้", "m"],
    [162, "StockInOutItemDetail", "Can Use Menu Stock In Out Item View", "สามารถใช้งาน เมนูรายการโอนสินค้า เข้า - ออก แยกตามสินค้าได้", "m"],
    [163, "Produce", "Can Use Menu Produce", "สามารถใช้งาน เมนูผลิตสินค้าได้ - [เฉพาะระบบผลิตเท่านั้น]", "m", "n"],
    [164, "ProduceView", "Can Use Menu Produce View", "สามารถใช้งาน เมนูรายการผลิตสินค้าได้ - [เฉพาะระบบผลิตเท่านั้น]", "m", "n"],
    [165, "ViewOtherBranchProduce", "Can View Other Branch Produce", "สามารถดูข้อมูลการผลิต ของสาขาอื่นได้ - [เฉพาะระบบผลิตเท่านั้น]", "m", "n"],
    [166, "CancelProduce", "Can Cancel Produce", "สามารถ ยกเลิก รายการผลิตสินค้าได้ - [เฉพาะระบบผลิตเท่านั้น]", "m", "n"],
    [167, "EditCancelStockOut", "Can Edit Cancel Stock Out", "สามารถ แก้ไข, ยกเลิก รายการโอนสินค้าออกได้", "m", "n"],
    [168, "InventoryCount", "Can Use Menu Inventory Count", "สามารถใช้งานเมนู ตรวจนับสินค้าในคลังสินค้าได้", "m"],
    [169, "InputInventoryCount", "Can Input Inventory Count", "สามารถป้อนข้อมูลเพื่อตรวจนับสินค้าในคลังสินค้าได้", "m"],
    [170, "InputInventoryCountFromProductList", "Can Input Inventory Count From Product List", "สามารถป้อนข้อมูลเพื่อตรวจนับสินค้า โดยเลือกจากข้อมูลสินค้าได้", "m"],
    [171, "StockAdjustment", "Can Use Menu Stock Adjustment", "สามารถใช้งานเมนู ปรับปรุงจำนวนสินค้าในคลังสินค้าได้", "m"],
    [172, "StockAdjustmentDetail", "Can Use Menu Stock Adjustment View", "สามารถใช้งานเมนู ดูรายการปรับปรุงจำนวนสินค้าในคลังสินค้าได้", "m"],
  ]],
  ["6. Sell (ขาย)", [
    [173, "GroupSell", "Can Use Group Sell", "สามารถใช้งาน กลุ่มเมนูขายได้", "c"],
    [174, "Sell", "Can Use Menu Sell", "สามารถใช้งาน เมนูขายสินค้าได้", "c"],
    [175, "OpenMultipleSellPage", "Can Open Multiple Sell Pages", "สามารถเปิดหน้าขายได้มากกว่า 1 หน้า", "c"],
    [176, "SellSelectCustomer", "Can Select Customer In Sell Page", "สามารถเลือกลูกค้าในหน้าขายได้", "c"],
    [177, "SellInputCustomerBarcodeByKeyboard", "Can Input Customer Barcode by Keyboard In Sell Page", "สามารถป้อนบาร์โค้ดลูกค้าในหน้าขายโดยใช้ Keyboard ได้", "c"],
    [178, "ChangeSellDate", "Can Change Sell Date", "สามารถเปลี่ยนวันที่ขายสินค้าได้", "m"],
    [179, "SellChangeUnit", "Can Change Unit In Sell", "สามารถเปลี่ยนหน่วยสินค้าในหน้าขายสินค้าได้", "c"],
    [180, "SellUseEditButton", "Can Use Edit Button In Sell Page", "สามารถกดปุ่ม Edit ในหน้าขายได้", "c"],
    [181, "SellUseDeleteButton", "Can Use Delete Button In Sell Page", "สามารถกดปุ่ม Delete ในหน้าขายได้", "c"],
    [182, "SellManageItemInProductSet", "Can Manage Item In Product Set In Sell Page", "สามารถเพิ่ม/แก้ไข/ลบ รายการสินค้าในสินค้าชุด ในหน้าขายได้", "c", "n"],
    [183, "EditSellPrice", "Can Edit Sell Item Price", "สามารถแก้ไข ราคาและส่วนลดเวลาขายสินค้าแต่ละชนิดได้", "c"],
    [184, "SellLowerThanMinPrice", "Can Sell Lower Than Min Price", "สามารถขายสินค้าต่ำกว่าราคาต่ำสุดที่กำหนดไว้ได้", "m"],
    [185, "EditSellEndDiscount", "Can Edit Sell Bill Discount", "สามารถแก้ไข ส่วนลดท้ายบิลขายได้", "c"],
    [186, "EditSellServiceCharge", "Can Edit Sell Bill Service Charge", "สามารถแก้ไข Service Charge ท้ายบิลขายได้", "c"],
    [187, "EditSellInvoice", "Can Edit Sell Invoice", "สามารถแก้ไข เลขที่ใบกำกับใบขายได้", "c"],
    [188, "SellImportExcelFile", "Can Import Sell Data From Excel File", "สามารถนำเข้ารายการขายสินค้าจากไฟล์ Excel ได้", "m", "n"],
    [189, "CollectSomeCash", "Can Collect Come Cash", "สามารถเก็บเงินสดบางส่วนได้", "c", "n"],
    [190, "ReceiveCCard", "Can Receive Credit Card", "สามารถรับบัตรเครดิตได้", "c", "n"],
    [191, "ReceiveLoan", "Can Receive Loan", "สามารถรับเงินผ่อนได้", "c", "n"],
    [192, "ReceiveCheque", "Can Receive Cheque", "สามารถรับเช็คได้", "c", "n"],
    [193, "ReceiveTransfer", "Can Receive Transfer", "สามารถรับเงินโอนได้", "c"],
    [194, "CreateCreditSell", "Can Create Credit Sell", "สามารถเปิดใบขายโดยที่ยังมียอดค้างชำระได้", "c"],
    [195, "SellExitWhenHaveItemInList", "Can Exit Sell When Have Item In List", "สามารถออกจากหน้าขายโดยที่ยังมีรายการขายค้างอยู่ได้", "c"],
    [196, "SellByTableFood", "Can Use Menu Sell By Table Food", "สามารถใช้งาน ขายโดยใช้ โต๊ะอาหารได้ - [เฉพาะ ระบบร้านอาหาร เท่านั้น]", "c", "n"],
    [197, "CancelOrder", "Can Cancel Food Order", "สามารถยกเลิกรายการสั่งอาหารได้ - [เฉพาะ ระบบร้านอาหาร เท่านั้น]", "m", "n"],
    [198, "CancelOrderWhenServe", "Can Cancel Food Order When Serve", "สามารถยกเลิกรายการสั่งอาหารที่เสิร์ฟไปแล้วได้ - [เฉพาะ ระบบร้านอาหาร เท่านั้น]", "m", "n"],
    [199, "RestaurantWebApp", "Can User Restaurant Web Application", "สามารถสั่งอาหารผ่าน Web Application ได้ - [เฉพาะ ระบบร้านอาหาร เท่านั้น]", "c", "n"],
    [200, "SellDetail", "Can Use Menu Sell View", "สามารถใช้งาน เมนูดูการขายสินค้าได้", "c"],
    [201, "ViewCancelSellBill", "Can View Cancel Sell Bill", "สามารถดูใบขายที่ยกเลิกได้", "c"],
    [202, "SellViewShowDocumentNumber", "Display Sell ID, DocNo, Invoice Number In Sell View", "สามารถดู ID, เลขที่เอกสาร, เลขที่ใบกำกับ ของใบขายในหน้า Sell View ได้", "c"],
    [203, "SellDetailViewTopSummary", "Can View Top Sell Summary in Menu Sell View", "สามารถดูผลรวมยอดขายที่ค้นหาได้ในเมนู ดูการขายสินค้า", "c"],
    [204, "ViewOtherBranchSell", "Can View Other Branch Sell", "สามารถดูยอดขาย และ ยอดรับเงิน ของสาขาอื่นได้", "m"],
    [205, "EditSell", "Can Edit Sell", "สามารถ แก้ไข รายการขายสินค้าได้", "m"],
    [206, "ReceiveMoneyFromSell", "Can Receive Money From Sell", "สามารถ รับเงิน จากรายการขายสินค้าได้", "m", "n"],
    [207, "CancelSell", "Can Cancel Sell", "สามารถ ยกเลิก รายการขายสินค้าได้", "m"],
    [208, "EditCancelSellWhenNotCurrentDay", "Can Edit Cancel Sell When Not Current Day", "สามารถ แก้ไข ยกเลิก รายการขายสินค้าที่ไม่ได้เป็นของวันที่ปัจจุบันได้", "m"],
    [209, "SellItemDetail", "Can Use Menu Sell Item View", "สามารถใช้งาน เมนูดูการขาย แยกตามสินค้าได้", "c"],
    [210, "EditSellPrintForm9x11", "Can Edit Sell Print Form", "สามารถ แก้ไขแบบฟอร์มการพิมพ์ใบกำกับภาษีขายได้", "a", "n"],
    [211, "SellProductSetDetail", "Can Use Menu Sell Product Set View", "สามารถใช้งาน เมนูดูรายการขาย แยกตามสินค้าชุดได้", "c", "n"],
    [212, "PMTUse", "Can Use Menu Promotion Use", "สามารถใช้งาน เมนูรายการโปรโมชั่นที่ขายไปได้ - [เฉพาะ Promotion Add On เท่านั้น]", "c", "n"],
    [213, "PMTMPackageUse", "Can Use Menu Mobile Package Use", "สามารถใช้งาน เมนูรายการแพ็กเกจมือถือที่ขายไปได้ - [เฉพาะ Mobile Package Add On เท่านั้น]", "c", "n"],
    [214, "EditPMTMPackageUse", "Can Edit Mobile Package Use", "สามารถแก้ไข สถานะการรับเงินจากแพ็กเกจมือถือที่ขายไปได้ - [เฉพาะ Mobile Package Add On เท่านั้น]", "m", "n"],
    [215, "MonitorFoodOrderStatus", "Can Monitor Food Order Status", "สามารถตรวจสอบสถานะการสั่งอาหารได้ - [เฉพาะ ระบบร้านอาหาร เท่านั้น]", "c", "n"],
    [216, "Quotation", "Can Use Menu Quotation", "สามารถใช้งาน เมนูเสนอราคาได้", "c"],
    [217, "ChangeQuotationDate", "Can Change Quotation Date", "สามารถเปลี่ยนวันที่เสนอราคาได้", "m"],
    [218, "QuotationDetail", "Can Use Menu Quotation View", "สามารถใช้งาน เมนูดูรายการเสนอราคาได้", "c"],
    [219, "EditQuotation", "Can Edit Quotation", "สามารถ แก้ไข รายการเสนอราคาได้", "c"],
    [220, "CancelQuotation", "Can Cancel Quotation", "สามารถ ยกเลิก รายการเสนอราคาได้", "m"],
    [221, "EditQuotationPrintForm", "Can Edit Quotation Print Form", "สามารถ แก้ไขแบบฟอร์มการพิมพ์ใบเสนอราคาได้", "a", "n"],
    [222, "ChangeSalesOrderDate", "Can Change Sales Order Date", "สามารถ เปลี่ยนวันที่ใบสั่งขายได้", "m", "n"],
    [223, "SellBillNote", "Can Use Menu Sell Billing Note", "สามารถใช้งาน เมนูวางบิลได้", "m", "n"],
    [224, "SellBillNoteDetail", "Can Use Menu Sell Billing Note View", "สามารถใช้งาน เมนูดูรายการวางบิลได้", "m", "n"],
    [225, "EditSellBillNote", "Can Edit Sell Billing Note", "สามารถใช้งาน แก้ไข รายการวางบิลได้", "m", "n"],
    [226, "CancelSellBillNote", "Can Cancel Sell Billing Note", "สามารถใช้งาน ยกเลิก รายการวางบิลได้", "m", "n"],
    [227, "EditSellBillNotePrintForm", "Can Edit Sell Bill Note Print Form", "สามารถ แก้ไขแบบฟอร์มการพิมพ์ใบวางบิลได้", "a", "n"],
    [228, "CNCustomer", "Can Use Menu Credit Note Customer", "สามารถใช้งาน เมนูลดหนี้ลูกค้าได้", "m", "n"],
    [229, "CNCustomerDetail", "Can Use Menu Credit Note Customer View", "สามารถใช้งาน เมนูดูรายการลดหนี้ลูกค้าได้", "m", "n"],
    [230, "ViewOtherBranchCNCustomer", "Can View Other Branch Credit Note Customer", "สามารถดูรายการลดหนี้ลูกค้า ของสาขาอื่นได้", "m", "n"],
    [231, "EditCancelCNCustomer", "Can Edit Cancel Credit Note Customer", "สามารถแก้ไข,ยกเลิก รายการลดหนี้ลูกค้าได้", "m", "n"],
    [232, "MCardTopUpCheckBalance", "Can Use Menu Money Card - Top Up / Check Balance", "สามารถใช้งาน เมนูเติมเงิน/เช็คยอด บัตรเงินสดได้", "c", "n"],
    [233, "WorkingTimeOpen", "Can Open Working Time", "สามารถ เปิดกะได้", "c"],
    [234, "WorkingTimeClose", "Can Close Working Time", "สามารถ ปิดกะได้", "c"],
    [235, "WorkingTimeDetail", "Can Use Menu Working Time View", "สามารถใช้งาน เมนูรายการกะได้ (ของทุกคน)", "m"],
    [236, "SellWithoutOpenWorkingTime", "Can Sell Without Open Working Time", "สามารถทำรายการขายได้โดยไม่ต้องเปิดกะ", "c"],
  ]],
  ["7. Money (ระบบเงิน)", [
    [237, "GroupMoney", "Can Use Group Menu Money", "สามารถใช้งาน กลุ่มเมนูระบบเงินได้", "c"],
    [238, "Drawer", "Can Use Menu Drawer", "สามารถใช้งาน เมนูลิ้นชักเก็บเงินได้", "c"],
    [239, "OpenDrawerForReceiveMoney", "Can Open Drawer For Put Receive Money Without Sell Bill", "สามารถ เปิดลิ้นชักเก็บเงินเพื่อเก็บเงินลูกค้าแบบไม่มีใบขายได้", "c"],
    [240, "OpenDrawer", "Can Open Drawer For Put Money In And Take Money Out", "สามารถ เปิดลิ้นชักเก็บเงินเพื่อเอาเงินเข้า และ เอาเงินออกได้", "c"],
    [241, "OpenDrawerForExchangeMoney", "Can Open Drawer For Exchange Money", "สามารถ เปิดลิ้นชักเก็บเงินเพื่อแลกเงินได้", "c"],
    [242, "CreditCard", "Can Use Menu Credit Card Receive", "สามารถใช้งาน เมนูรายการรับบัตรเครดิตได้", "m", "n"],
    [243, "Loan", "Can Use Menu Loan Receive", "สามารถใช้งาน เมนูรายการรับเงินผ่อน", "m", "n"],
    [244, "ChequeReceive", "Can Use Menu Cheque Receive", "สามารถใช้งาน เมนูรายการรับเช็คได้", "m", "n"],
    [245, "EditChequeReceive", "Can Edit Cheque Receive", "สามารถ แก้ไขหมายเหตุ และ สถานะเช็ครับได้", "m", "n"],
    [246, "TransferReceive", "Can Use Menu Transfer Receive", "สามารถใช้งาน เมนูรายการรับเงินโอนได้", "m", "n"],
    [247, "CustomerACNUsage", "Can Use Menu Customer Advance CN Usage", "สามารถใช้งาน รายการที่ลูกค้าใช้เงินที่ชำระล่วงหน้าได้", "m", "n"],
    [248, "CashPay", "Can Use Menu Cash Pay", "สามารถใช้งาน เมนูรายการจ่ายเงินสดให้ผู้จำหน่ายได้", "m", "n"],
    [249, "ChequePay", "Can Use Menu Check Pay", "สามารถใช้งาน เมนูรายการจ่ายเช็คให้ผู้จำหน่ายได้", "m", "n"],
    [250, "TransferMoneyForChequePay", "Can Transfer Money for Check Pay", "สามารถ ทำรายการ นำเข้าบัญชีเพื่อให้มีพอจ่ายเช็คได้", "m", "n"],
    [251, "ChequePayTransfer", "Can Use Menu Check Pay Transfer", "สามารถใช้งาน เมนูรายการนำเงินเข้าบัญชีเพื่อให้มีพอจ่ายเช็คได้", "m", "n"],
    [252, "TransferPay", "Can Use Menu Transfer Pay", "สามารถใช้งาน เมนู รายการโอนเงินให้ผู้จำหน่ายได้", "m", "n"],
    [253, "Expensed", "Can Use Menu Expensed", "สามารถใช้งาน เมนู ค่าใช้จ่ายได้", "m", "n"],
    [254, "ViewOtherBranchExpensed", "Can View Other Branch Expensed", "สามารถดูรายการค่าใช้จ่าย ของสาขาอื่นได้", "m", "n"],
    [255, "AddExpensed", "Can Add Expensed", "สามารถเพิ่มข้อมูลค่าใช้จ่ายได้", "m", "n"],
    [256, "EditExpensed", "Can Edit Expensed", "สามารถแก้ไขข้อมูลค่าใช้จ่ายได้", "m", "n"],
    [257, "CancelExpensed", "Can Cancel Expensed", "สามารถยกเลิกรายการค่าใช้จ่ายได้", "m", "n"],
  ]],
  ["8. Repair (ของซ่อม)", [
    [258, "GroupRepair", "Can Use Group Menu Repair", "สามารถใช้งาน กลุ่มเมนูของซ่อมได้", "m", "n"],
    [259, "RepairJob", "Can Use Menu Repair Job", "สามารถใช้งาน เมนู งานรับซ่อมได้", "m", "n"],
    [260, "AddEditCancelRepairJob", "Can Add Edit Cancel Repair Job", "สามารถ เพิ่ม, แก้ไข, ยกเลิก รายการงานรับซ่อมได้", "m", "n"],
    [261, "SelectOfficerInRepairJob", "Can Select Officer In Repair Job", "สามารถ เลือกพนักงานที่รับผิดชอบงานซ่อมได้", "m", "n"],
    [262, "EditRepairJobPrintForm", "Can Edit Repair Job Print Form", "สามารถ แก้ไขแบบฟอร์มการพิมพ์ใบงานรับซ่อมได้", "m", "n"],
    [263, "Repair", "Can Use Menu Repair Product", "สามารถใช้งาน เมนูรับซ่อม-รับเคลมสินค้าได้", "m", "n"],
    [264, "EditCancelRepair", "Can Add Edit Cancel Repair", "สามารถ เพิ่ม, แก้ไข, ยกเลิก รายการรับซ่อม-รับเคลมสินค้าได้", "m", "n"],
    [265, "EditRepairPrintForm", "Can Edit Repair Print Form", "สามารถ แก้ไขแบบฟอร์มการพิมพ์ใบรับซ่อม-รับเคลมสินค้าได้", "m", "n"],
    [266, "CarCheck", "Can Use Menu Car Check", "สามารถใช้งาน เมนูตรวจสภาพรถได้ [สำหรับ Add on ตรวจสภาพรถเท่านั้น]", "m", "n"],
    [267, "AddEditCancelCarCheck", "Can Add Edit Cancel Car Check", "สามารถ เพิ่ม, แก้ไข, ยกเลิก รายการตรวจสภาพรถได้ [สำหรับ Add on ตรวจสภาพรถเท่านั้น]", "m", "n"],
  ]],
  ["9. Report (รายงาน)", [
    [268, "GroupReport", "Can Use Group Menu Report", "สามารถใช้งาน กลุ่มเมนูรายงานได้", "m"],
    [269, "ViewOtherBranchReport", "Can View Other Branch Report", "สามารถดูรายงานของ สาขาอื่นได้", "m"],
    [270, "ReportBuyProduct", "Can Use Menu Buy Product", "สามารถใช้งานเมนู รายงานเกี่ยวกับการซื้อสินค้าได้", "m"],
    [271, "ReportSellProduct", "Can Use Menu Sell Product", "สามารถใช้งานเมนู รายงานเกี่ยวกับการขายสินค้าได้", "m"],
    [272, "ReportSellService", "Can Use Menu Sell Service", "สามารถใช้งานเมนู รายงานเกี่ยวกับการขายบริการได้", "m"],
    [273, "ReportSellByCompareSale", "Can Use Menu Report Sell By Compare Sale", "สามารถใช้งาน เมนูรายงานเปรียบเทียบยอดขาย ของพนักงานขายได้", "m"],
    [274, "ReportProfit", "Can Use Menu Report Profit", "สามารถใช้งาน เมนูรายงานกำไร เป็นช่วงเวลาได้", "m"],
    [275, "ReportProfitDayMonthYear", "Can Use Menu Report Profit Daily Monthly Yearly", "สามารถใช้งาน เมนูรายงานกำไร รายวัน, รายเดือน, รายปีได้", "m"],
    [276, "ReportVatBuy", "Can Use Menu Report Vat Buy", "สามารถใช้งาน เมนูรายงานภาษีซื้อได้", "m"],
    [277, "ReportVatSell", "Can Use Menu Report Vat Sell", "สามารถใช้งาน เมนูรายงานภาษีขายได้", "m"],
    [278, "ReportStockCard", "Can Use Menu Report Stock Card", "สามารถใช้งาน เมนูรายงานความเคลื่อนไหวของสินค้าและวัตถุดิบได้", "m"],
    [279, "ReportStockLeft", "Can Use Menu Report Stock Left", "สามารถใช้งาน เมนูรายงานสินค้าคงเหลือ และ สินค้าที่หมดได้", "m"],
    [280, "ReportStockMinNumber", "Can Use Menu Report Reorder Point", "สามารถใช้งาน เมนูรายงานจุดสั่งซื้อ / เตือนสินค้าที่ใกล้หมดได้", "m"],
    [281, "ReportProductLastBuyPrice", "Can View Product Last Buy Pirce", "สามารถดูราคาซื้อสินค้าล่าสุดได้", "m"],
    [282, "ReportProductLastSellPrice", "Can View Product Last Sell Price", "สามารถดูราคาขายสินค้าล่าสุดได้", "m"],
    [283, "ReportUnpaidSupplier", "Can Use Menu Report Unpaid Supplier", "สามารถใช้งาน เมนูรายงานเจ้าหนี้ค้างชำระได้", "m"],
    [284, "ReportUnpaidCustomer", "Can Use Menu Report Unpaid Customer", "สามารถใช้งาน เมนูรายงานลูกหนี้ค้างชำระได้", "m"],
    [285, "ReportSellDeleteItem", "Can Use Menu Report Delete Item In Sell Page", "สามารถใช้งาน เมนูรายงานการลบรายการในหน้าขายได้", "m"],
    [286, "ReportTableFoodCancelOrder", "Can Use Menu Report Cancel Order Food", "สามารถใช้งาน เมนูรายงานการยกเลิกการสั่งอาหารได้ - [เฉพาะ ระบบร้านอาหาร เท่านั้น]", "m", "n"],
    [287, "ReportSerialMovement", "Can Use Menu Report Serial Movement", "สามารถใช้งาน เมนูรายงานความเคลื่อนไหวของสินค้าตาม Serial ได้", "m", "n"],
    [288, "ReportMedicineMovement", "Can Use Menu Report Medicine Movement", "สามารถใช้งาน เมนูรายงานบัญชียา - [เฉพาะ ระบบร้านขายยา เท่านั้น]", "m", "n"],
    [289, "ReportLogInLogOutTime", "Can Use Menu Report Log In-Out Time", "สามารถใช้งาน เมนูรายงานเวลาเปิดปิดโปรแกรมได้", "a"],
    [290, "ReportSpecific", "Can Use Menu Report Specific", "สามารถใช้งาน เมนูรายงานที่เฉพาะเจาะจงได้", "m", "n"],
  ]],
  ["10. AmnatPOS (เพิ่มจาก SabuySoft)", [
    [291, "StockTransfer", "Can Transfer Stock Between Branches", "สามารถ โอนสินค้าระหว่างสาขาได้", "c", "x"],
    [292, "StockLoan", "Can Lend / Borrow Stock", "สามารถ ยืม / คืนสินค้าข้ามร้าน/สาขาได้", "c", "x"],
    [293, "StockLoanSettle", "Can Settle Loan", "สามารถ ปิดยอดใบยืมส่วนที่ไม่คืนได้", "m", "x"],
    [294, "CrossShopSell", "Can Sell In Name Of VAT Shop", "สามารถ ส่งออเดอร์ข้ามร้าน (ขายในนามร้านที่จด VAT) ได้", "m", "x"],
    [295, "DeliveryNote", "Can Use Menu Delivery Note", "สามารถใช้งาน เมนูใบส่งของได้", "c", "x"],
    [296, "ViewEditHistory", "Can View Edit History", "สามารถ ดูประวัติการแก้ไขข้อมูล (เมนู Help) ได้", "a", "x"],
  ]],
];

const ALL = [];
GROUPS.forEach((g) => g[1].forEach((p) => ALL.push(p)));
const RANK = { cashier: 1, manager: 2, admin: 3 };
const NEED = { c: 1, m: 2, a: 3 };

// The full map of rights a role starts with.
function defaults(role) {
  const r = RANK[role] || 1;
  const out = {};
  ALL.forEach((p) => (out[p[1]] = r >= NEED[p[4]]));
  return out;
}

// Fill in every key: given values win, missing ones come from the role. Unknown keys are dropped.
function complete(role, given) {
  const d = defaults(role);
  if (role === "admin") return d;
  if (given && typeof given === "object") ALL.forEach((p) => { if (typeof given[p[1]] === "boolean") d[p[1]] = given[p[1]]; });
  return d;
}

// The perms JSON field as an object ({} when empty). get() gives raw bytes, so read the JSON text.
function readPerms(record) {
  if (!record) return {};
  try {
    const v = JSON.parse(record.getString("perms") || "null");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch (_) {
    return {};
  }
}
const perms = readPerms;

// Does this user have the right? Admins always do. Users whose map has no such key use their role's default.
function can(auth, key) {
  if (!auth) return false;
  const role = auth.getString("role");
  if (role === "admin") return true;
  const p = perms(auth);
  if (typeof p[key] === "boolean") return p[key];
  return !!defaults(role)[key];
}

function need(auth, key, msg) {
  if (!can(auth, key)) {
    const item = ALL.find((p) => p[1] === key);
    throw new ForbiddenError(msg || "ไม่มีสิทธิ์: " + (item ? item[3] : key) + " (ให้ผู้ดูแลเปิดสิทธิ์ที่ Data > Officer (พนักงาน) > Access Level)");
  }
}

// Branches the user may log in to and work in (SabuySoft's OfficerBranch). Admins: every branch.
// Empty list = only the user's own branch.
function allowedBranches(auth) {
  if (!auth) return [];
  const own = auth.getString("branch");
  let list = [];
  try { list = auth.getStringSlice("branches") || []; } catch (_) {}
  if (own && list.indexOf(own) < 0) list = [own].concat(list);
  return list;
}

// Give every user without a full map of rights their role's rights (and the old per-user switches).
// Cheap when there is nothing to do: one COUNT query.
function fillAll(app) {
  if (!app.findCollectionByNameOrId("users").fields.getByName("perms")) return 0;
  const todo = arrayOf(new DynamicModel({ id: "" }));
  app.db().newQuery("SELECT id FROM users WHERE perms IS NULL OR perms = '' OR perms = 'null' OR (SELECT COUNT(*) FROM json_each(users.perms)) < {:n}").bind({ n: ALL.length }).all(todo);
  if (!todo.length) return 0;
  const branchIds = app.findAllRecords("branches").map((b) => b.id);
  for (const row of todo) {
    const u = app.findRecordById("users", row.id);
    const role = u.getString("role") || "cashier";
    let cur = null;
    try { cur = readPerms(u); } catch (_) {}
    const given = cur && typeof cur === "object" ? cur : {};
    if (!Object.keys(given).length) {
      if (u.getBool("can_edit_bills")) Object.assign(given, { EditSell: true, ChangeSellDate: true, EditCancelSellWhenNotCurrentDay: true });
      if (u.getBool("can_cross_shop")) given.CrossShopSell = true;
      // managers used to work in every branch; keep that
      if ((role === "manager" || role === "admin") && !u.getStringSlice("branches").length) u.set("branches", branchIds);
    }
    u.set("perms", complete(role, given));
    app.unsafeWithoutHooks().save(u);
  }
  console.log("Access Level: filled rights for " + todo.length + " users");
  return todo.length;
}

// Who may change what. API rules let in users with EditCancelOfficer / ManageAccessLevel / ManageUserNamePassword;
// here each change is checked, and nobody but an admin can make an admin or give rights they don't have.
function guardOfficer(e, isNew) {
  if (e.hasSuperuserAuth()) return;
  const auth = e.auth;
  if (!auth) return; // public sign-up / Google sign-in: limited by the API rule
  const P = module.exports;
  const isAdmin = auth.getString("role") === "admin";
  const self = !isNew && auth.id === e.record.id;
  if (isAdmin) return;
  const body = e.requestInfo().body || {};
  const has = (k) => Object.prototype.hasOwnProperty.call(body, k);
  // nobody but an admin changes their own level, rights, branches, status or pay, even with officer rights
  if (self) {
    const own = ["role", "perms", "branch", "branches", "active", "pending", "salary", "position"];
    const old0 = e.record.original();
    if (own.some((k) => has(k) && JSON.stringify(old0.get(k)) !== JSON.stringify(e.record.get(k)))) {
      throw new ForbiddenError("แก้ระดับผู้ใช้ สิทธิ์ สาขา สถานะ หรือเงินเดือนของตัวเองไม่ได้ ให้ผู้ดูแลระบบแก้ให้");
    }
    return;
  }
  const old = isNew ? null : e.record.original();
  if ((old && old.getString("role") === "admin") || e.record.getString("role") === "admin") throw new ForbiddenError("แก้ไขหรือตั้งผู้ดูแลระบบ (admin) ได้เฉพาะผู้ดูแลระบบ");
  const changed = (k) => has(k) && (!old || JSON.stringify(old.get(k)) !== JSON.stringify(e.record.get(k)));
  const detail = ["name", "code", "barcode", "sex", "address", "tel", "mobile", "people_id", "position", "salary", "picture", "branch", "branches", "role", "active", "pending"];
  if (detail.some(changed)) P.need(auth, isNew ? "AddOfficer" : "EditCancelOfficer");
  if (changed("username") || changed("email") || has("password") || changed("must_change_pw")) {
    if (isNew) P.need(auth, "AddOfficer");
    else P.need(auth, "ManageUserNamePassword");
  }
  if (changed("perms") && !isNew) P.need(auth, "ManageAccessLevel");
  // never more rights than the person giving them
  let given = {};
  try { given = readPerms(e.record) || {}; } catch (_) {}
  let before = {};
  try { before = old ? readPerms(old) || {} : {}; } catch (_) {}
  const role = e.record.getString("role") || "cashier";
  const full = P.complete(role, has("perms") ? given : null);
  for (const k of Object.keys(full)) {
    if (full[k] && !before[k] && !P.can(auth, k)) {
      const item = P.ALL.find((p) => p[1] === k);
      throw new ForbiddenError("ให้สิทธิ์ที่ตัวเองไม่มีไม่ได้: " + (item ? item[3] : k));
    }
  }
}

module.exports = { GROUPS, ALL, defaults, complete, can, need, allowedBranches, fillAll, guardOfficer, readPerms };
