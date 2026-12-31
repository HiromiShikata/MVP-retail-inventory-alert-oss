import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../adapter/memory";
import type { Product } from "../domain/types";
import { listAlerts, recomputeAlerts } from "./alerts";

const base:Product={id:"P-1",name:"商品",code:"C-1",jan:"J-1",department:"本・コミック",condition:"used",price:4400,leadTimeDays:1,safetyStock:1,targetStock:1,tradeTerm:"中古買取"};

describe("alert derivation cost at production scale",()=>{it("recomputes and lists alerts for about 180000 sales within the declared 1000 ms budget",async()=>{const d=new MemoryDeps();const start=Date.UTC(2025,0,1);for(let i=1;i<=60;i++){d.productsData.push({...base,id:`P-${i}`,code:`C-${i}`,jan:`J-${i}`});d.stocks.push({storeId:"S-001",productId:`P-${i}`,onHand:5,inTransit:0,onOrder:0,asOf:"2026-12-18"});for(let day=0;day<3000;day++)d.salesData.push({storeId:"S-001",productId:`P-${i}`,soldOn:new Date(start+day*86400000).toISOString().slice(0,10),quantity:(day+i)%3});}const began=performance.now();await recomputeAlerts(d,new Date("2026-12-18T00:00:00Z"), true);const rows=await listAlerts(d, undefined, undefined, true);const elapsed=performance.now()-began;expect(rows.length).toBeGreaterThan(0);expect(elapsed).toBeLessThan(1000);});});
