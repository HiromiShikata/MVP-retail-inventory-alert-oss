import type { Alert,Order,Product,Store,Voucher } from "./server/domain/types";
export const product:Product={id:"P-001",name:"サンプル商品A",code:"C-001",jan:"9780000003218",department:"本・コミック",condition:"new",price:1200,leadTimeDays:7,safetyStock:3,targetStock:13,stock:3,monthlySales:[32,35,30],averageDailySales:1};
export const store:Store={id:"S-001",name:"サンプル店舗A",departments:["book","magazine"],stockDaysMedian:14,unhandledAlertCount:2};
export const alert:Alert={id:"A-001",kind:"shortage-risk",productId:"P-001",storeId:"S-001",status:"未対応",createdAt:"2026-12-17",stockDays:3,returnable:true};
export const order:Order={id:"O-001",storeId:"S-001",status:"提案",supplier:"サンプル卸A",createdAt:"2026-12-12",lines:[{productId:"P-001",quantity:3,unitPrice:1200}]};
export const voucher:Voucher={id:"V-001",supplier:"サンプル卸A",type:"請求書",date:"2026-12-06",total:3600,status:"読取済み",lines:[{name:product.name,quantity:3,unitPrice:1200}]};
