import type { Meta,StoryObj } from "@storybook/react"; import ImportPresentation from "./index"; const meta={title:"画面/取り込み",component:ImportPresentation} satisfies Meta<typeof ImportPresentation>; export default meta; const args={kind:"sales",headers:["JAN","店舗","日付","数量","在庫数"],mapping:{JAN:"JAN",店舗:"店舗",日付:"日付",数量:"数量",在庫数:"在庫数"},onKind:()=>undefined,onFile:()=>undefined,onMapping:()=>undefined,onRun:()=>undefined}; export const Default:StoryObj<typeof meta>={args}; export const Reading:StoryObj<typeof meta>={args:{...args,reading:true}};
export const Purchase:StoryObj<typeof meta>={args:{...args,importPurchaseEnabled:true,kind:"purchase",headers:[],mapping:{},fileName:"purchase.csv",canRun:true}};
export const PurchaseRejected:StoryObj<typeof meta>={args:{...args,importPurchaseEnabled:true,kind:"purchase",headers:[],mapping:{},fileName:"purchase-unknown.csv",canRun:true,result:{inserted:0,duplicates:0,rejected:[{line:1,reason:"形式を判別できません"}]}}};
export const SalesDuplicates:StoryObj<typeof meta>={args:{...args,importPurchaseEnabled:true,result:{inserted:0,duplicates:24,rejected:[]}}};

export const StockWithoutDate:StoryObj<typeof meta>={args:{...args,kind:"stock",headers:["JAN","店舗","在庫数"],mapping:{JAN:"JAN",店舗:"店舗",在庫数:"在庫数"},fileName:"stock.csv",canRun:true}};
export const Running:StoryObj<typeof meta>={args:{...args,fileName:"sales.csv",canRun:true,running:true}};
export const Failed:StoryObj<typeof meta>={args:{...args,fileName:"sales.csv",canRun:true,failed:true}};
export const SalesRejected:StoryObj<typeof meta>={args:{...args,fileName:"sales.csv",canRun:true,result:{inserted:1,duplicates:0,rejected:[{line:4,reason:"日付が正しくありません"}]}}};
