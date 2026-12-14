import type { LanguageCode } from "../../types/domain";

type TranslationParams = Record<string, string | number>;
type TranslationValue = string | ((params: TranslationParams) => string);

const customerTranslations = {
  contactEmail: { EN: "Email", MM: "အီးမေးလ်", TH: "อีเมล" },
  visitWebsite: { EN: "Visit website", MM: "ဝက်ဘ်ဆိုက်သို့ သွားရန်", TH: "เยี่ยมชมเว็บไซต์" },
  guestWifi: { EN: "Guest Wi-Fi", MM: "ဧည့်သည် Wi-Fi", TH: "Wi-Fi สำหรับลูกค้า" },
  wifiNetwork: { EN: "Network", MM: "ကွန်ရက်အမည်", TH: "ชื่อเครือข่าย" },
  wifiPassword: { EN: "Password", MM: "စကားဝှက်", TH: "รหัสผ่าน" },
  menu: {
    EN: "Menu",
    MM: "Menu",
    TH: "Menu",
  },
  cart: {
    EN: "Cart",
    MM: "Cart",
    TH: "Cart",
  },
  orders: {
    EN: "Orders",
    MM: "Orders",
    TH: "Orders",
  },
  more: {
    EN: "More",
    MM: "More",
    TH: "More",
  },
  changeLanguage: {
    EN: "Change language",
    MM: "ဘာသာစကားပြောင်းရန်",
    TH: "เปลี่ยนภาษา",
  },
  openCart: {
    EN: "Open cart",
    MM: "လှည်းဖွင့်ရန်",
    TH: "เปิดตะกร้า",
  },
  goBack: {
    EN: "Go back",
    MM: "နောက်သို့",
    TH: "ย้อนกลับ",
  },
  shoppingCart: {
    EN: "Shopping Cart",
    MM: "စျေးဝယ်လှည်း",
    TH: "ตะกร้าสินค้า",
  },
  yourCartIsEmpty: {
    EN: "Your cart is empty",
    MM: "သင့်လှည်းမှာ ပစ္စည်းမရှိသေးပါ",
    TH: "ตะกร้าของคุณว่างอยู่",
  },
  addFavoritesToStart: {
    EN: "Add some tea shop favorites to start an order.",
    MM: "အော်ဒါစတင်ရန် လက်ဖက်ရည်ဆိုင်အကြိုက်ဆုံးမီနူးများ ထည့်ပါ။",
    TH: "เพิ่มเมนูโปรดของร้านชาเพื่อเริ่มสั่งซื้อ",
  },
  browseMenu: {
    EN: "Browse Menu",
    MM: "မီနူးကြည့်ရန်",
    TH: "ดูเมนู",
  },
  remove: {
    EN: "Remove",
    MM: "ဖယ်ရှားမည်",
    TH: "ลบ",
  },
  note: {
    EN: "Note",
    MM: "မှတ်ချက်",
    TH: "หมายเหตุ",
  },
  options: {
    EN: "Options",
    MM: "ရွေးချယ်မှုများ",
    TH: "ตัวเลือก",
  },
  addOns: {
    EN: "Add-ons",
    MM: "အပိုထည့်စရာ",
    TH: "ส่วนเสริม",
  },
  leftInStock: {
    EN: ({ count }) => `${count} left`,
    MM: ({ count }) => `${count} ခု ကျန်`,
    TH: ({ count }) => `เหลือ ${count}`,
  },
  onlyLeftInStock: {
    EN: ({ count }) => `Only ${count} left in stock`,
    MM: ({ count }) => `လက်ကျန် ${count} ခုသာ ရှိပါသည်`,
    TH: ({ count }) => `เหลือในสต็อกเพียง ${count}`,
  },
  orderNote: {
    EN: "Order note",
    MM: "အော်ဒါမှတ်ချက်",
    TH: "หมายเหตุคำสั่งซื้อ",
  },
  orderNotePlaceholder: {
    EN: "Any request for the whole order?",
    MM: "အော်ဒါတစ်ခုလုံးအတွက် တောင်းဆိုချက်ရှိပါသလား။",
    TH: "มีคำขอเพิ่มเติมสำหรับออเดอร์นี้ไหม",
  },
  orderSummary: {
    EN: "Order Summary",
    MM: "Order Summary",
    TH: "Order Summary",
  },
  basePrice: {
    EN: "Base price",
    MM: "မူလဈေးနှုန်း",
    TH: "ราคาพื้นฐาน",
  },
  extras: {
    EN: "Extras",
    MM: "အပိုများ",
    TH: "ส่วนเพิ่ม",
  },
  boxFee: {
    EN: "Box fee",
    MM: "ဘူးခ",
    TH: "ค่ากล่อง",
  },
  total: {
    EN: "Total",
    MM: "စုစုပေါင်း",
    TH: "รวมทั้งหมด",
  },
  proceedToCheckout: {
    EN: "Proceed to Checkout",
    MM: "Proceed to Checkout",
    TH: "Proceed to Checkout",
  },
  checkout: {
    EN: "Checkout",
    MM: "Checkout",
    TH: "Checkout",
  },
  noItemsToCheckout: {
    EN: "No items to checkout",
    MM: "ငွေရှင်းရန် ပစ္စည်းမရှိပါ",
    TH: "ไม่มีสินค้าให้ชำระเงิน",
  },
  cartEmptyCheckout: {
    EN: "Your cart is empty. Add items before checkout.",
    MM: "သင့်လှည်းထဲတွင် ပစ္စည်းမရှိပါ။ ငွေမရှင်းမီ ပစ္စည်းထည့်ပါ။",
    TH: "ตะกร้าของคุณว่างอยู่ เพิ่มสินค้าก่อนชำระเงิน",
  },
  orderType: {
    EN: "Order Type",
    MM: "Order Type",
    TH: "Order Type",
  },
  dineIn: {
    EN: "Dine In (Eat here)",
    MM: "Dine In (Eat here)",
    TH: "Dine In (Eat here)",
  },
  takeaway: {
    EN: "Take Away",
    MM: "Take Away",
    TH: "Take Away",
  },
  delivery: {
    EN: "Delivery",
    MM: "Delivery",
    TH: "Delivery",
  },
  placeOrder: {
    EN: "Place Order",
    MM: "အော်ဒါတင်မည်",
    TH: "ยืนยันคำสั่งซื้อ",
  },
  checkingCart: {
    EN: "Checking Cart...",
    MM: "လှည်းစစ်ဆေးနေသည်...",
    TH: "กำลังตรวจสอบตะกร้า...",
  },
  sendingOrder: {
    EN: "Sending Order...",
    MM: "အော်ဒါပို့နေသည်...",
    TH: "กำลังส่งคำสั่งซื้อ...",
  },
  ordersTitle: {
    EN: "Orders",
    MM: "Orders",
    TH: "Orders",
  },
  refreshingSharedOrders: {
    EN: "Refreshing shared table orders...",
    MM: "မျှဝေထားသော စားပွဲအော်ဒါများကို ပြန်လည်စစ်ဆေးနေသည်...",
    TH: "กำลังรีเฟรชคำสั่งซื้อของโต๊ะร่วม...",
  },
  noOrdersThisSession: {
    EN: "No orders this session",
    MM: "ဤ session အတွင်း အော်ဒါမရှိသေးပါ",
    TH: "ไม่มีคำสั่งซื้อในรอบนี้",
  },
  ordersSessionDescription: {
    EN: "Items you order during this table or delivery session will appear here.",
    MM: "ဤစားပွဲ သို့မဟုတ် ပို့ဆောင်မှု session အတွင်း မှာယူသောပစ္စည်းများကို ဤနေရာတွင် ပြသမည်။",
    TH: "รายการที่คุณสั่งในรอบโต๊ะหรือเดลิเวอรีนี้จะแสดงที่นี่",
  },
  orderedThisSession: {
    EN: "Ordered This Session",
    MM: "ဤ session အတွင်း မှာယူထားသည်များ",
    TH: "คำสั่งซื้อในรอบนี้",
  },
  sharedOrdersForTable: {
    EN: ({ table }) => `${table} shared orders`,
    MM: ({ table }) => `${table} မျှဝေအော်ဒါများ`,
    TH: ({ table }) => `คำสั่งซื้อร่วมของ ${table}`,
  },
  tableOrder: {
    EN: "Table order",
    MM: "Table order",
    TH: "Table order",
  },
  deliveryOrder: {
    EN: "Delivery order",
    MM: "Delivery order",
    TH: "Delivery order",
  },
  takeawayOrder: {
    EN: "Takeaway order",
    MM: "Takeaway order",
    TH: "Takeaway order",
  },
  recentlyOrdered: {
    EN: "Recently ordered",
    MM: "မကြာသေးမီက မှာယူထားသည်",
    TH: "สั่งล่าสุด",
  },
  menuItem: {
    EN: "Menu item",
    MM: "မီနူးပစ္စည်း",
    TH: "รายการเมนู",
  },
  moreTitle: {
    EN: "More",
    MM: "More",
    TH: "More",
  },
  accountSession: {
    EN: "Account / Session",
    MM: "Account / Session",
    TH: "Account / Session",
  },
  sessionInfo: {
    EN: "Session Info",
    MM: "Session Info",
    TH: "Session Info",
  },
  currentOrderingContext: {
    EN: "Your current ordering context",
    MM: "သင့်လက်ရှိ အော်ဒါအခြေအနေ",
    TH: "บริบทการสั่งซื้อปัจจุบันของคุณ",
  },
  currentMode: {
    EN: "Current mode",
    MM: "Current mode",
    TH: "Current mode",
  },
  table: {
    EN: "Table",
    MM: "Table",
    TH: "Table",
  },
  myOrders: {
    EN: "My Orders",
    MM: "ကျွန်ုပ်၏အော်ဒါများ",
    TH: "คำสั่งซื้อของฉัน",
  },
  viewCurrentOrderStatus: {
    EN: "View your current order status",
    MM: "သင့်လက်ရှိ အော်ဒါအခြေအနေကို ကြည့်ပါ",
    TH: "ดูสถานะคำสั่งซื้อปัจจุบันของคุณ",
  },
  open: {
    EN: "Open",
    MM: "ဖွင့်မည်",
    TH: "เปิด",
  },
  preferences: {
    EN: "Preferences",
    MM: "Preferences",
    TH: "Preferences",
  },
  language: {
    EN: "Language",
    MM: "ဘာသာစကား",
    TH: "ภาษา",
  },
  choosePreferredLanguage: {
    EN: "Choose your preferred language",
    MM: "သင်ကြိုက်နှစ်သက်သော ဘာသာစကားကို ရွေးပါ",
    TH: "เลือกภาษาที่คุณต้องการ",
  },
  shop: {
    EN: "Shop",
    MM: "Shop",
    TH: "Shop",
  },
  shopInfo: {
    EN: "Shop Info",
    MM: "Shop Info",
    TH: "Shop Info",
  },
  basicShopInfo: {
    EN: "Basic information about the shop",
    MM: "ဆိုင်နှင့်ပတ်သက်သော အခြေခံအချက်အလက်",
    TH: "ข้อมูลพื้นฐานเกี่ยวกับร้าน",
  },
  shopName: {
    EN: "Shop name",
    MM: "ဆိုင်အမည်",
    TH: "ชื่อร้าน",
  },
  address: {
    EN: "Address",
    MM: "လိပ်စာ",
    TH: "ที่อยู่",
  },
  phone: {
    EN: "Phone",
    MM: "ဖုန်း",
    TH: "โทรศัพท์",
  },
  availableServices: {
    EN: "Available services",
    MM: "ရရှိနိုင်သောဝန်ဆောင်မှုများ",
    TH: "บริการที่มี",
  },
  support: {
    EN: "Support",
    MM: "Support",
    TH: "Support",
  },
  needHelp: {
    EN: "Need help?",
    MM: "အကူအညီလိုပါသလား",
    TH: "ต้องการความช่วยเหลือ?",
  },
  askStaffForAssistance: {
    EN: "Please ask our staff for assistance.",
    MM: "အကူအညီလိုပါက ကျွန်ုပ်တို့ဝန်ထမ်းများကို မေးမြန်းပါ။",
    TH: "กรุณาสอบถามพนักงานของเราเพื่อขอความช่วยเหลือ",
  },
  contactUsAt: {
    EN: ({ phone }) => `Please contact us at ${phone}.`,
    MM: ({ phone }) => `ကျေးဇူးပြု၍ ${phone} သို့ ဆက်သွယ်ပါ။`,
    TH: ({ phone }) => `กรุณาติดต่อเราที่ ${phone}`,
  },
  contactShopDirectly: {
    EN: "Please contact the shop directly.",
    MM: "ကျေးဇူးပြု၍ ဆိုင်ကို တိုက်ရိုက်ဆက်သွယ်ပါ။",
    TH: "กรุณาติดต่อร้านโดยตรง",
  },
  chooseOrderType: {
    EN: "Choose Order Type",
    MM: "Choose Order Type",
    TH: "Choose Order Type",
  },
  chooseHowToOrder: {
    EN: "Choose how to order",
    MM: "Choose how to order",
    TH: "Choose how to order",
  },
  checkingYourTable: {
    EN: "Checking your table...",
    MM: "သင့်စားပွဲကို စစ်ဆေးနေသည်...",
    TH: "กำลังตรวจสอบโต๊ะของคุณ...",
  },
  chooseDeliveryOrTakeaway: {
    EN: "Please choose delivery or takeaway to continue.",
    MM: "ဆက်လုပ်ရန် Delivery သို့မဟုတ် Take Away ကို ရွေးပါ။",
    TH: "กรุณาเลือก Delivery หรือ Take Away เพื่อดำเนินการต่อ",
  },
  chooseDineInOrTakeawayForTable: {
    EN: ({ table }) => `Please choose dine-in or takeaway for ${table}.`,
    MM: ({ table }) => `${table} အတွက် Dine In (Eat here) သို့မဟုတ် Take Away ကို ရွေးပါ။`,
    TH: ({ table }) => `กรุณาเลือก Dine In (Eat here) หรือ Take Away สำหรับ ${table}`,
  },
  chooseTakeawayToContinue: {
    EN: "Please choose takeaway to continue.",
    MM: "ဆက်လုပ်ရန် Take Away ကို ရွေးပါ။",
    TH: "กรุณาเลือก Take Away เพื่อดำเนินการต่อ",
  },
  useNormalMenuPrice: {
    EN: "Use the normal menu price.",
    MM: "ပုံမှန်မီနူးဈေးနှုန်းကို အသုံးပြုမည်။",
    TH: "ใช้ราคาปกติของเมนู",
  },
  deliveryFeeSlipReady: {
    EN: "Adds delivery fee and keeps the delivery slip ready.",
    MM: "ပို့ခထပ်ပေါင်းပြီး ပို့ဆောင်မှုစလစ်ကို အဆင်သင့်ထားမည်။",
    TH: "เพิ่มค่าจัดส่งและเตรียมสลิปเดลิเวอรีไว้",
  },
  boxFeePackaging: {
    EN: "Adds box fee for items that need packaging.",
    MM: "ထုပ်ပိုးရန်လိုအပ်သော ပစ္စည်းများအတွက် ဘူးခ ထပ်ပေါင်းမည်။",
    TH: "เพิ่มค่ากล่องสำหรับรายการที่ต้องบรรจุ",
  },
  orderMenu: {
    EN: "Order Menu",
    MM: "Order Menu",
    TH: "Order Menu",
  },
  selectedTable: {
    EN: "Selected table",
    MM: "Selected table",
    TH: "Selected table",
  },
  searchMenuPlaceholder: {
    EN: "Search tea, snacks, noodles...",
    MM: "လက်ဖက်ရည်၊ မုန့်၊ ခေါက်ဆွဲ ရှာရန်...",
    TH: "ค้นหาชา ของว่าง ก๋วยเตี๋ยว...",
  },
  all: {
    EN: "All",
    MM: "All",
    TH: "All",
  },
  todaysSpecials: {
    EN: "Today's Specials",
    MM: "Today's Specials",
    TH: "Today's Specials",
  },
  availableTodayOnly: {
    EN: "Available today only",
    MM: "ယနေ့သာ ရရှိနိုင်သည်",
    TH: "มีเฉพาะวันนี้",
  },
  menuTitle: {
    EN: "Menu",
    MM: "Menu",
    TH: "Menu",
  },
  searchResults: {
    EN: "Search Results",
    MM: "Search Results",
    TH: "Search Results",
  },
  regularMenu: {
    EN: "Regular Menu",
    MM: "Regular Menu",
    TH: "Regular Menu",
  },
  itemCount: {
    EN: ({ count }) => `${count} item${count === 1 ? "" : "s"}`,
    MM: ({ count }) => `${count} ခု`,
    TH: ({ count }) => `${count} รายการ`,
  },
  noMenuAvailable: {
    EN: "No menu available",
    MM: "မီနူးမရှိသေးပါ",
    TH: "ยังไม่มีเมนู",
  },
  menuNotReady: {
    EN: "The menu is not ready for customer ordering yet.",
    MM: "ဖောက်သည်များ မှာယူရန် မီနူးမပြင်ဆင်ရသေးပါ။",
    TH: "เมนูยังไม่พร้อมสำหรับการสั่งซื้อของลูกค้า",
  },
  noItemsFound: {
    EN: "No items found",
    MM: "ပစ္စည်းမတွေ့ပါ",
    TH: "ไม่พบรายการ",
  },
  tryAnotherSearch: {
    EN: "Try another search or choose a different category.",
    MM: "အခြားစကားလုံးဖြင့် ရှာကြည့်ပါ သို့မဟုတ် အခြားအမျိုးအစားကို ရွေးပါ။",
    TH: "ลองค้นหาใหม่หรือเลือกหมวดหมู่อื่น",
  },
  selectOptionsBeforeAdding: {
    EN: "Please select options before adding",
    MM: "မထည့်မီ ရွေးချယ်စရာများကို ရွေးပါ",
    TH: "กรุณาเลือกตัวเลือกก่อนเพิ่ม",
  },
  addedToCart: {
    EN: ({ name }) => `${name} added to cart`,
    MM: ({ name }) => `${name} ကို လှည်းထဲသို့ ထည့်ပြီးပါပြီ`,
    TH: ({ name }) => `เพิ่ม ${name} ลงตะกร้าแล้ว`,
  },
  tableClosedOrdering: {
    EN: ({ table }) => `${table} is currently closed for ordering.`,
    MM: ({ table }) => `${table} သည် လတ်တလော မှာယူ၍မရပါ။`,
    TH: ({ table }) => `${table} ปิดรับออเดอร์ชั่วคราว`,
  },
  tableOrderingUnavailable: {
    EN: "Ordering unavailable",
    MM: "မှာယူ၍ မရသေးပါ",
    TH: "ยังไม่สามารถสั่งอาหารได้",
  },
  tableOrderingHelp: {
    EN: "Ask staff for help or scan the QR code at your table again.",
    MM: "ဝန်ထမ်းကို အကူအညီတောင်းပါ သို့မဟုတ် သင့်စားပွဲရှိ QR ကုဒ်ကို ထပ်မံစကန်ဖတ်ပါ။",
    TH: "ขอความช่วยเหลือจากพนักงาน หรือสแกนคิวอาร์โค้ดที่โต๊ะอีกครั้ง",
  },
  viewRestaurantWebsite: {
    EN: "Visit the restaurant website",
    MM: "စားသောက်ဆိုင် ဝက်ဘ်ဆိုက်ကို ကြည့်ရန်",
    TH: "ไปที่เว็บไซต์ร้านอาหาร",
  },
  invalidTableLink: {
    EN: "Invalid table link. You can still order takeaway.",
    MM: "စားပွဲလင့်ခ် မမှန်ကန်ပါ။ ပါဆယ်မှာယူနိုင်သေးသည်။",
    TH: "ลิงก์โต๊ะไม่ถูกต้อง แต่ยังสั่งกลับบ้านได้",
  },
  loading: {
    EN: "Loading...",
    MM: "กำลังโหลด...",
    TH: "กำลังโหลด...",
  },
  itemNotFound: {
    EN: "Item not found",
    MM: "မတွေ့သောပစ္စည်း",
    TH: "ไม่พบรายการ",
  },
  itemUnavailable: {
    EN: "Item unavailable",
    MM: "မရနိုင်သောပစ္စည်း",
    TH: "รายการไม่พร้อมให้สั่ง",
  },
  itemRemovedOrPaused: {
    EN: "This menu item may have been removed or paused.",
    MM: "ဤမီနူးပစ္စည်းကို ဖယ်ရှားထားနိုင်သည် သို့မဟုတ် ခဏရပ်ထားနိုင်သည်။",
    TH: "รายการเมนูนี้อาจถูกลบหรือหยุดขายชั่วคราว",
  },
  menuDetail: {
    EN: "Menu Detail",
    MM: "မီနူးအသေးစိတ်",
    TH: "รายละเอียดเมนู",
  },
  itemFreshlyPrepared: {
    EN: "Freshly prepared after you place the order.",
    MM: "မှာယူပြီးနောက်မှသာ အသစ်စက်စက် ပြင်ဆင်ပေးပါသည်။",
    TH: "ปรุงสดใหม่หลังจากคุณสั่งซื้อ",
  },
  includesBoxFee: {
    EN: ({ amount }) => `Includes box fee ${amount} for takeaway/delivery.`,
    MM: ({ amount }) => `ပါဆယ်/ပို့ဆောင်မှုအတွက် ဘူးခ ${amount} ပါဝင်ပါသည်။`,
    TH: ({ amount }) => `รวมค่ากล่อง ${amount} สำหรับสั่งกลับบ้าน/เดลิเวอรี`,
  },
  quantityLabel: {
    EN: "Quantity",
    MM: "အရေအတွက်",
    TH: "จำนวน",
  },
  chooseHowManyToAdd: {
    EN: "Choose how many to add",
    MM: "ထည့်မည့် အရေအတွက်ကို ရွေးပါ",
    TH: "เลือกจำนวนที่ต้องการเพิ่ม",
  },
  currentlyAvailableCount: {
    EN: ({ count }) => `${count} currently available`,
    MM: ({ count }) => `လက်ရှိ ${count} ခု ရနိုင်ပါသည်`,
    TH: ({ count }) => `มีพร้อมขายตอนนี้ ${count}`,
  },
  chooseOneOption: {
    EN: "Choose 1 option",
    MM: "ရွေးချယ်မှု 1 ခု ရွေးပါ",
    TH: "เลือก 1 ตัวเลือก",
  },
  chooseOneOptionOrEmpty: {
    EN: "Choose 1 option or leave empty",
    MM: "ရွေးချယ်မှု 1 ခု ရွေးပါ သို့မဟုတ် မရွေးဘဲထားနိုင်သည်",
    TH: "เลือก 1 ตัวเลือก หรือไม่เลือกก็ได้",
  },
  chooseRangeOptions: {
    EN: ({ min, max }) => `Choose ${min} to ${max} options`,
    MM: ({ min, max }) => `ရွေးချယ်မှု ${min} မှ ${max} ခု ရွေးပါ`,
    TH: ({ min, max }) => `เลือก ${min} ถึง ${max} ตัวเลือก`,
  },
  chooseUpToOptions: {
    EN: ({ max }) => `Choose up to ${max} options`,
    MM: ({ max }) => `အများဆုံး ${max} ခုအထိ ရွေးပါ`,
    TH: ({ max }) => `เลือกได้สูงสุด ${max} ตัวเลือก`,
  },
  unselect: {
    EN: "Unselect",
    MM: "မရွေးတော့ပါ",
    TH: "ยกเลิกการเลือก",
  },
  required: {
    EN: "Required",
    MM: "လိုအပ်သည်",
    TH: "จำเป็น",
  },
  noExtraPrice: {
    EN: "No extra price",
    MM: "အပိုဈေးမရှိ",
    TH: "ไม่มีราคาเพิ่ม",
  },
  requiredSelectionsMissing: {
    EN: "Required selections missing",
    MM: "လိုအပ်သော ရွေးချယ်မှုများ မပြည့်စုံပါ",
    TH: "ยังขาดการเลือกที่จำเป็น",
  },
  specialRequest: {
    EN: "Special request",
    MM: "အထူးတောင်းဆိုချက်",
    TH: "คำขอพิเศษ",
  },
  specialRequestPlaceholder: {
    EN: "Less sugar, no ice, extra spicy...",
    MM: "သကြားနည်းနည်း၊ ရေခဲမထည့်ပါ၊ ပိုစပ်ပေးပါ...",
    TH: "หวานน้อย ไม่ใส่น้ำแข็ง เพิ่มความเผ็ด...",
  },
  itemCurrentlyUnavailable: {
    EN: "This item is currently unavailable.",
    MM: "ဤပစ္စည်းကို လက်တလော မှာယူ၍မရပါ။",
    TH: "รายการนี้ไม่พร้อมให้สั่งในขณะนี้",
  },
  itemSoldOut: {
    EN: "This item is sold out.",
    MM: "ဤပစ္စည်း ကုန်သွားပါပြီ။",
    TH: "รายการนี้หมดแล้ว",
  },
  addToCartButton: {
    EN: "Add to Cart",
    MM: "Add to Cart",
    TH: "Add to Cart",
  },
  chooseValidOptionsFor: {
    EN: ({ group, item }) => `Please choose valid options for ${group} (${item})`,
    MM: ({ group, item }) => `${group} (${item}) အတွက် မှန်ကန်သော ရွေးချယ်မှုများကို ရွေးပါ`,
    TH: ({ group, item }) => `กรุณาเลือกตัวเลือกที่ถูกต้องสำหรับ ${group} (${item})`,
  },
  unavailableTableHours: {
    EN: ({ table }) => `${table} is closed. Automatic ordering hours are 5:00 AM to 9:00 PM.`,
    MM: ({ table }) => `${table} ပိတ်ထားသည်။ အလိုအလျောက် မှာယူချိန်မှာ မနက် ၅:၀၀ မှ ည ၉:၀၀ ထိ ဖြစ်သည်။`,
    TH: ({ table }) => `${table} ปิดอยู่ เวลาสั่งอัตโนมัติคือ 5:00 น. ถึง 21:00 น.`,
  },
} satisfies Record<string, Record<LanguageCode, TranslationValue>>;

export type CustomerTranslationKey = keyof typeof customerTranslations;

export const getCustomerText = (
  language: LanguageCode,
  key: CustomerTranslationKey,
  params?: TranslationParams,
) => {
  const value = customerTranslations[key][language] ?? customerTranslations[key].EN;
  return typeof value === "function" ? value(params ?? {}) : value;
};
