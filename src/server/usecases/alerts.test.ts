import { describe, expect, it, vi } from "vitest";
import { MemoryDeps } from "../adapter/memory";
import { scopeDeps } from "../adapter/http/scopedDeps";
import type { AccessContext } from "./accessContext";
import type { Product, Sale } from "../domain/types";
import { demandPlanningDefaults } from "../domain/demandPlanning";
import { createOrderFromAlert, listAlerts, planByProduct, recomputeAlerts } from "./alerts";
const base:Product={id:"P-1",name:"商品",code:"C-1",jan:"J-1",department:"本・コミック",condition:"used",price:4400,leadTimeDays:1,safetyStock:1,targetStock:1,tradeTerm:"中古買取"};
const kinds=async(product:Product,onHand=1,sales:Sale[]=[])=>{const d=new MemoryDeps();d.productsData.push(product);d.salesData.push(...sales);d.stocks.push({storeId:"S-001",productId:"P-1",onHand,inTransit:0,onOrder:0,asOf:"2026-12-18"});await recomputeAlerts(d,new Date("2026-12-18T00:00:00Z"));return new Set(d.alertsData.map(a=>a.kind));};
describe("recomputeAlerts",()=>{it.each([["outside",{marketPrice:3500},true],["inside",{price:3600,marketPrice:3500},false],["missing",{},false],["not used",{condition:"new",tradeTerm:"買切",marketPrice:3500},false]])("price drift %s",async(_,changes,expected)=>expect((await kinds({...base,...changes} as Product)).has("price-drift")).toBe(expected));it.each([["新刊委託","2026-12-28",true],["買切","2026-12-28",false],["新刊委託","2027-01-27",false]] as const)("return deadline %s",async(tradeTerm,returnDeadline,expected)=>expect((await kinds({...base,condition:"new",tradeTerm,returnDeadline})).has("return-deadline")).toBe(expected));});

describe("recomputeAlerts inventory wiring", () => {
  it.each([
    {
      name: "effective inventory covers the reorder point",
      onHand: 0,
      inTransit: 1_000_000,
      onOrder: 0,
      expected: ["shortage-risk"],
    },
    {
      name: "effective inventory is below the reorder point",
      onHand: 0,
      inTransit: 0,
      onOrder: 0,
      expected: ["shortage-risk", "reorder-point-breach"],
    },
  ])("uses $name", async ({ onHand, inTransit, onOrder, expected }) => {
    const d = new MemoryDeps();
    d.productsData.push({ ...base, leadTimeDays: 7 });
    d.salesData.push({ storeId: "S-001", productId: "P-1", soldOn: "2026-12-01", quantity: 31 });
    d.stocks.push({ storeId: "S-001", productId: "P-1", onHand, inTransit, onOrder, asOf: "2026-12-18" });

    await recomputeAlerts(d, new Date("2026-12-18T00:00:00Z"));

    expect(d.alertsData.map((alert) => alert.kind).sort()).toEqual([...expected].sort());
  });
});

describe("createOrderFromAlert quantity wiring", () => {
  it("creates a whole-number order quantity by rounding a fractional requirement up", async () => {
    const d = new MemoryDeps();
    d.productsData.push({ ...base, leadTimeDays: 7 });
    d.salesData.push(
      { storeId: "S-001", productId: "P-1", soldOn: "2026-01-01", quantity: 15.5 },
      { storeId: "S-001", productId: "P-1", soldOn: "2026-02-01", quantity: 14 },
      { storeId: "S-001", productId: "P-1", soldOn: "2026-03-01", quantity: 15.5 },
      { storeId: "S-001", productId: "P-1", soldOn: "2026-04-01", quantity: 15 },
    );
    d.stocks.push({ storeId: "S-001", productId: "P-1", onHand: 0, inTransit: 0, onOrder: 0, asOf: "2026-12-18" });

    await recomputeAlerts(d, new Date("2026-12-18T00:00:00Z"));
    const breach = d.alertsData.find((alert) => alert.kind === "reorder-point-breach");
    expect(breach).toBeDefined();

    await createOrderFromAlert(d, breach!.id);

    const quantity = d.ordersData.at(-1)?.lines[0]?.quantity;
    expect(Number.isInteger(quantity)).toBe(true);
    expect(quantity).toBe(11);
  });

  it("uses the requested as-of date for the order quantity", async () => {
    const d = new MemoryDeps();
    d.productsData.push({ ...base, leadTimeDays: 7 });
    d.stocks.push({ storeId: "S-001", productId: "P-1", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-20" });
    d.salesData.push(
      { storeId: "S-001", productId: "P-1", soldOn: "2026-01-01", quantity: 31 },
      { storeId: "S-001", productId: "P-1", soldOn: "2026-06-01", quantity: 600 },
      { storeId: "S-001", productId: "P-1", soldOn: "2026-12-01", quantity: 31 },
    );
    d.alertsData.push({ id: "A-DATED", kind: "reorder-point-breach", productId: "P-1", storeId: "S-001", status: "未対応", createdAt: "2026-01-10T00:00:00Z" });
    const read = await recomputeAlerts(d, new Date("2026-12-20T00:00:00Z"));
    const shown = (await listAlerts(d, undefined, read)).find((row) => row.id === "A-DATED");

    await createOrderFromAlert(d, "A-DATED", "2026-12-20");

    expect(d.ordersData.at(-1)?.lines[0]?.quantity).toBe(shown?.reorderBreakdown?.orderQuantity);
  });
});
describe("alert breakdown as-of date", () => {
  it("uses one viewed date for both alerts and all reorder values", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-26T12:00:00Z"));
    try {
      const d = new MemoryDeps();
      d.productsData.push({ ...base, leadTimeDays: 7 });
      d.stocks.push({ storeId: "S-001", productId: "P-1", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-26" });
      d.salesData.push(
        { storeId: "S-001", productId: "P-1", soldOn: "2026-01-01", quantity: 31 },
        { storeId: "S-001", productId: "P-1", soldOn: "2026-06-01", quantity: 600 },
        { storeId: "S-001", productId: "P-1", soldOn: "2026-12-01", quantity: 31 },
      );
      d.alertsData.push(
        { id: "A-OLD", kind: "reorder-point-breach", productId: "P-1", storeId: "S-001", status: "未対応", createdAt: "2026-01-10T00:00:00Z" },
        { id: "A-NEW", kind: "shortage-risk", productId: "P-1", storeId: "S-001", status: "未対応", createdAt: "2026-06-10T00:00:00Z" },
      );

      const latestRows = await listAlerts(d);
      const selectedRows = await listAlerts(d, undefined, await recomputeAlerts(d, new Date("2026-12-20T00:00:00Z")));
      const breakdown = (row: typeof latestRows[number]) => ({
        dailyDemand: row.reorderBreakdown?.dailyDemand,
        safetyStock: row.reorderBreakdown?.safetyStock,
        reorderPoint: row.reorderBreakdown?.reorderPoint,
        targetStock: row.reorderBreakdown?.targetStock,
        orderQuantity: row.reorderBreakdown?.orderQuantity,
      });

      expect(latestRows).toHaveLength(2);
      expect(breakdown(latestRows[0]!)).toEqual(breakdown(latestRows[1]!));
      expect(breakdown(selectedRows[0]!)).toEqual(breakdown(selectedRows[1]!));
      expect(breakdown(latestRows[0]!)).not.toEqual(breakdown(selectedRows[0]!));
    } finally {
      vi.useRealTimers();
    }
  });

  it("numbers a new order after hidden orders of a restricted user", async () => {
    const d = new MemoryDeps("T-001");
    d.productsData.push(base, { ...base, id: "P-HIDDEN" });
    d.stocks.push({ storeId: "S-001", productId: "P-1", onHand: 0, inTransit: 0, onOrder: 0, asOf: "2026-12-18" });
    d.alertsData.push({ id: "A-001", kind: "shortage-risk", productId: "P-1", storeId: "S-001", status: "未対応", createdAt: "2026-12-18" });
    d.ordersData.push({ id: "O-002", storeId: "S-002", status: "提案", supplier: "supplier", createdAt: "2026-12-18", lines: [{ productId: "P-HIDDEN", quantity: 1, unitPrice: 4400 }] });
    const restricted = scopeDeps(d, {
      user: { id: "U-001", displayName: "Restricted user", roleId: "scoped-admin", roleName: "Scoped admin" },
      permissions: ["ordering"],
      tenantId: "T-001",
      visibleNodeIds: new Set(["NODE-S-001"]),
      placement: { storeNodeIds: new Map([["S-001", "NODE-S-001"]]), departmentNodeIds: new Map() },
    } satisfies AccessContext);

    expect(await restricted.orders.list()).toEqual([]);
    const created = await createOrderFromAlert(restricted, "A-001");

    expect(created.id, "restricted users must number new orders after hidden tenant orders").toBe("O-003");
  });

  it("uses all tenant order ids when the visible order list omits O-002", async () => {
    const d = new MemoryDeps("T-001");
    d.productsData.push(base);
    d.stocks.push({ storeId: "S-001", productId: "P-1", onHand: 0, inTransit: 0, onOrder: 0, asOf: "2026-12-18" });
    d.alertsData.push({ id: "A-002", kind: "shortage-risk", productId: "P-1", storeId: "S-001", status: "未対応", createdAt: "2026-12-18" });
    d.ordersData.push({ id: "O-002", storeId: "S-002", status: "提案", supplier: "supplier", createdAt: "2026-12-18", lines: [{ productId: "P-1", quantity: 1, unitPrice: 4400 }] });
    const restricted = scopeDeps(d, {
      user: { id: "U-002", displayName: "Restricted user", roleId: "scoped-admin", roleName: "Scoped admin" },
      permissions: ["ordering"],
      tenantId: "T-001",
      visibleNodeIds: new Set(["NODE-S-001"]),
      placement: { storeNodeIds: new Map([["S-001", "NODE-S-001"], ["S-002", "NODE-S-002"]]), departmentNodeIds: new Map() },
    } satisfies AccessContext);

    expect(await restricted.orders.list()).toEqual([]);
    expect(await d.orders.nextOrderNumber()).toBe(3);
    const created = await createOrderFromAlert(restricted, "A-002");

    expect(created.id).toBe("O-003");
  });
});
describe("listAlerts",()=>{it("reads products, stock and sales a fixed number of times regardless of alert count",async()=>{const d=new MemoryDeps();for(let i=1;i<=40;i++){d.productsData.push({...base,id:`P-${i}`,code:`C-${i}`,jan:`J-${i}`});d.stocks.push({storeId:"S-001",productId:`P-${i}`,onHand:1,inTransit:0,onOrder:0,asOf:"2026-12-18"});d.salesData.push({storeId:"S-001",productId:`P-${i}`,soldOn:"2026-12-01",quantity:10});}await recomputeAlerts(d,new Date("2026-12-18T00:00:00Z"));const products=vi.spyOn(d.products,"list");const stock=vi.spyOn(d.stock,"list");const sales=vi.spyOn(d.sales,"list");const rows=await listAlerts(d);expect(rows.length).toBeGreaterThan(0);expect(products.mock.calls.length+stock.mock.calls.length+sales.mock.calls.length).toBeLessThanOrEqual(3);});});
describe("listAlerts output",()=>{it("keeps severity order, stock days, return policy view and store filter",async()=>{const d=new MemoryDeps();const p2={...base,id:"P-2",code:"C-2",jan:"J-2",condition:"new",tradeTerm:"新刊委託",returnDeadline:"2026-12-28"} as Product;d.productsData.push(base,p2);d.stocks.push({storeId:"S-001",productId:"P-1",onHand:1,inTransit:0,onOrder:0,asOf:"2026-12-18"},{storeId:"S-001",productId:"P-2",onHand:2,inTransit:0,onOrder:0,asOf:"2026-12-18"},{storeId:"S-002",productId:"P-1",onHand:5,inTransit:0,onOrder:0,asOf:"2026-12-18"});d.salesData.push({storeId:"S-001",productId:"P-1",soldOn:"2026-12-01",quantity:10},{storeId:"S-001",productId:"P-2",soldOn:"2026-12-01",quantity:365});const createdAt="2026-12-18T09:00:00Z";d.alertsData.push({id:"A-1",kind:"stagnation",productId:"P-1",storeId:"S-001",status:"未対応",createdAt},{id:"A-2",kind:"return-deadline",productId:"P-2",storeId:"S-001",status:"未対応",createdAt},{id:"A-3",kind:"shortage-risk",productId:"P-missing",storeId:"S-001",status:"未対応",createdAt},{id:"A-4",kind:"reorder-point-breach",productId:"P-1",storeId:"S-002",status:"未対応",createdAt});vi.useFakeTimers();vi.setSystemTime(new Date("2026-12-18T12:00:00Z"));const rows=await listAlerts(d);vi.useRealTimers();expect(rows).toMatchObject([{id:"A-3",kind:"shortage-risk",productId:"P-missing",storeId:"S-001",status:"未対応",createdAt,stockDays:null,returnable:false,returnDeadline:null,returnReason:"返品期限 －"},{id:"A-4",kind:"reorder-point-breach",productId:"P-1",storeId:"S-002",status:"未対応",createdAt,stockDays:null,returnable:false,returnDeadline:null,returnReason:"返品期限 －"},{id:"A-2",kind:"return-deadline",productId:"P-2",storeId:"S-001",status:"未対応",createdAt,stockDays:expect.closeTo(2*18/365,9),returnable:true,returnDeadline:"2026-12-28",returnReason:"返品期限 2026-12-28"},{id:"A-1",kind:"stagnation",productId:"P-1",storeId:"S-001",status:"未対応",createdAt,stockDays:expect.closeTo(1.8,9),returnable:false,returnDeadline:null,returnReason:"返品期限 －"}]);expect((await listAlerts(d,"S-001")).map(r=>r.id)).toEqual(["A-3","A-2","A-1"]);});});

describe("listAlerts reorder breakdown", () => {
  it("uses the same effective stock and order quantity when in-transit stock exists", async () => {
    const d = new MemoryDeps();
    d.productsData.push({ ...base, targetStock: 20 });
    d.stocks.push({ storeId: "S-001", productId: "P-1", onHand: 1, inTransit: 3, onOrder: 2, asOf: "2026-12-18" });
    d.salesData.push({ storeId: "S-001", productId: "P-1", soldOn: "2026-12-01", quantity: 31 });
    d.alertsData.push({ id: "A-TRANSIT", kind: "reorder-point-breach", productId: "P-1", storeId: "S-001", status: "未対応", createdAt: "2026-12-18T09:00:00Z" });
    d.purchaseCostsData.push({ productId: "P-1", unitCost: 100, arrivedOn: "2026-12-18" });

    const row = (await listAlerts(d))[0];

    expect(row.effectiveStock).toBe(row.reorderBreakdown?.effectiveStock);
    expect(row.quantity).toBe(row.reorderBreakdown?.orderQuantity);
    expect(row.purchaseAmount).toBe(row.quantity * 100);
  });
});
describe("createOrderFromAlert", () => {
  it("assigns the next padded order number and UTC date", async () => {
    const d = new MemoryDeps();
    d.productsData.push(base);
    d.stocks.push({ storeId: "S-001", productId: base.id, onHand: 0, inTransit: 0, onOrder: 0, asOf: "2026-12-24" });
    d.alertsData.push({ id: "A-ORDER", kind: "shortage-risk", productId: base.id, storeId: "S-001", status: "未対応", createdAt: "2026-12-24T00:00:00Z" });
    d.ordersData.push(
      { id: "O-001", storeId: "S-001", status: "提案", supplier: "仕入先", createdAt: "2026-12-12", lines: [] },
      { id: "O-003", storeId: "S-001", status: "提案", supplier: "仕入先", createdAt: "2026-12-13", lines: [] },
      { id: "not-a-sequence", storeId: "S-001", status: "提案", supplier: "仕入先", createdAt: "2026-12-14", lines: [] },
    );

    const created = await createOrderFromAlert(d, "A-ORDER");

    expect(created.id).toBe("O-004");
    expect(created.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(created.lines.every(line => Number.isInteger(line.quantity))).toBe(true);
  });
  it("numbers the new order after the largest order number that the caller cannot see", async () => {
    const d = new MemoryDeps();
    d.productsData.push(base);
    d.stocks.push({ storeId: "S-001", productId: base.id, onHand: 0, inTransit: 0, onOrder: 0, asOf: "2026-12-24" });
    d.alertsData.push({ id: "A-ORDER", kind: "shortage-risk", productId: base.id, storeId: "S-001", status: "未対応", createdAt: "2026-12-24T00:00:00Z" });
    d.ordersData.push(
      { id: "O-001", storeId: "S-001", status: "提案", supplier: "仕入先", createdAt: "2026-12-12", lines: [] },
      { id: "O-009", storeId: "S-001", status: "提案", supplier: "仕入先", createdAt: "2026-12-13", lines: [] },
    );
    vi.spyOn(d.orders, "list").mockResolvedValue([d.ordersData[0]]);

    const created = await createOrderFromAlert(d, "A-ORDER");

    expect(created.id).toBe("O-010");
  });
  it("numbers the new order after every legacy order that has a UUID id", async () => {
    const d = new MemoryDeps();
    d.productsData.push(base);
    d.stocks.push({ storeId: "S-001", productId: base.id, onHand: 0, inTransit: 0, onOrder: 0, asOf: "2026-12-24" });
    d.alertsData.push({ id: "A-ORDER", kind: "shortage-risk", productId: base.id, storeId: "S-001", status: "未対応", createdAt: "2026-12-24T00:00:00Z" });
    d.ordersData.push(
      { id: "6f1c2a0e-1111-4aaa-8bbb-000000000001", storeId: "S-001", status: "提案", supplier: "仕入先", createdAt: "2026-12-12", lines: [] },
      { id: "6f1c2a0e-1111-4aaa-8bbb-000000000002", storeId: "S-001", status: "提案", supplier: "仕入先", createdAt: "2026-12-13", lines: [] },
      { id: "6f1c2a0e-1111-4aaa-8bbb-000000000003", storeId: "S-001", status: "提案", supplier: "仕入先", createdAt: "2026-12-14", lines: [] },
    );

    const created = await createOrderFromAlert(d, "A-ORDER");

    expect(created.id).toBe("O-004");
    expect(created.displayNumber).toBe("O-004");
  });
});
describe("recomputeAlerts reads",()=>{it("reads products, sales, order history and alerts once per call, not once per stock row",async()=>{const d=new MemoryDeps();for(let i=1;i<=40;i++){d.productsData.push({...base,id:`P-${i}`,code:`C-${i}`,jan:`J-${i}`});d.stocks.push({storeId:"S-001",productId:`P-${i}`,onHand:1,inTransit:0,onOrder:0,asOf:"2026-12-18"});d.salesData.push({storeId:"S-001",productId:`P-${i}`,soldOn:"2026-12-01",quantity:10});}const receipts=vi.spyOn(d.orderHistory,"list");const alerts=vi.spyOn(d.alerts,"list");await recomputeAlerts(d,new Date("2026-12-18T00:00:00Z"));expect(d.alertsData.length).toBeGreaterThan(0);expect(receipts.mock.calls.length).toBeLessThanOrEqual(1);expect(alerts.mock.calls.length).toBeLessThanOrEqual(1);});});
describe("recomputeAlerts raises stagnation for stock beyond the stagnation threshold",()=>{const steady=Array.from({length:12},(_,month)=>({storeId:"S-001",productId:"P-1",soldOn:`2026-${String(month+1).padStart(2,"0")}-01`,quantity:31}));const stoppedAfterJanuary=[{storeId:"S-001",productId:"P-1",soldOn:"2026-01-01",quantity:62}];const fallingDemandQuantities=[38.75,35,38.75,37.5,38.75,37.5,38.75,38.75,37.5,38.75,37.5];const fallingDemand=Array.from({length:11},(_,month)=>({storeId:"S-001",productId:"P-1",soldOn:`2026-${String(month+1).padStart(2,"0")}-01`,quantity:fallingDemandQuantities[month]}));it.each([{name:"stopped demand with stock is stagnant",sales:stoppedAfterJanuary,onHand:100,expected:["stagnation"]},{name:"steady demand with stock beyond the stagnation threshold is stagnant",sales:steady,onHand:500,expected:["stagnation"]},{name:"steady demand with stock below the computed reorder point raises both breach kinds",sales:steady,onHand:5,expected:["shortage-risk","reorder-point-breach"]}])("$name",async({sales,onHand,expected})=>{const d=new MemoryDeps();d.productsData.push(base);d.salesData.push(...sales);d.stocks.push({storeId:"S-001",productId:"P-1",onHand,inTransit:0,onOrder:0,asOf:"2026-12-18"});await recomputeAlerts(d,new Date("2026-12-18T00:00:00Z"));expect(d.alertsData.map(a=>a.kind).sort()).toEqual([...expected].sort());});it.each([{name:"outright purchase 8-day cover with falling demand is not stagnant",onHand:8,expected:false},{name:"outright purchase 180-day cover with falling demand is stagnant",onHand:demandPlanningDefaults.stagnationDays*3,expected:true}])("$name",async({onHand,expected})=>{const outrightPurchase={...base,condition:"new",tradeTerm:"買切",returnDeadline:null} as Product;expect((await kinds(outrightPurchase,onHand,fallingDemand)).has("stagnation")).toBe(expected);});});
describe("planByProduct",()=>{it("uses the code default lead time and zero plan when there is no history",async()=>{const d=new MemoryDeps();d.productsData.push({...base,id:"P-1"});const plans=await planByProduct(d,"2026-12-18");expect(plans.get("P-1")).toEqual({targetStock:0,safetyStock:0,leadTimeDays:7});});it("takes the lead time as the median of order-to-receipt days",async()=>{const d=new MemoryDeps();d.productsData.push({...base,id:"P-2"});d.historyData.push({productId:"P-2",supplier:"S-A",orderedAt:"2026-12-01",receivedOn:"2026-12-05"},{productId:"P-2",supplier:"S-A",orderedAt:"2026-12-01",receivedOn:"2026-12-07"},{productId:"P-2",supplier:"S-A",orderedAt:"2026-12-10",receivedOn:null});const plans=await planByProduct(d,"2026-12-18");expect(plans.get("P-2")?.leadTimeDays).toBe(5);});});
describe("alert derivation cost at production scale",()=>{it("recomputes and lists alerts for about 180000 sales within the declared 1000 ms budget",async()=>{const d=new MemoryDeps();const start=Date.UTC(2025,0,1);for(let i=1;i<=60;i++){d.productsData.push({...base,id:`P-${i}`,code:`C-${i}`,jan:`J-${i}`});d.stocks.push({storeId:"S-001",productId:`P-${i}`,onHand:5,inTransit:0,onOrder:0,asOf:"2026-12-18"});for(let day=0;day<3000;day++)d.salesData.push({storeId:"S-001",productId:`P-${i}`,soldOn:new Date(start+day*86400000).toISOString().slice(0,10),quantity:(day+i)%3});}const began=performance.now();await recomputeAlerts(d,new Date("2026-12-18T00:00:00Z"));const rows=await listAlerts(d);const elapsed=performance.now()-began;expect(rows.length).toBeGreaterThan(0);expect(elapsed).toBeLessThan(1000);});});


describe("recomputeAlerts stagnation uses the upper fence of cover days in the same store and department", () => {
  const steady = (productId: string) => Array.from({ length: 12 }, (_, month) => ({ storeId: "S-001", productId, soldOn: `2026-${String(month + 1).padStart(2, "0")}-01`, quantity: 31 }));
  const outrightBook = (id: string) => ({ ...base, id, code: `C-${id}`, jan: `J-${id}`, department: "本・コミック", condition: "new", tradeTerm: "買切", returnDeadline: null }) as Product;
  const stagnantProductIds = async (products: Product[], sales: Sale[], onHandByProductId: Record<string, number>) => {
    const d = new MemoryDeps();
    d.productsData.push(...products);
    d.salesData.push(...sales);
    for (const [productId, onHand] of Object.entries(onHandByProductId)) d.stocks.push({ storeId: "S-001", productId, onHand, inTransit: 0, onOrder: 0, asOf: "2026-12-18" });
    await recomputeAlerts(d, new Date("2026-12-18T00:00:00Z"));
    return d.alertsData.filter((alert) => alert.kind === "stagnation").map((alert) => alert.productId).sort();
  };
  it("flags only the stock whose cover days lie above the upper fence of its department group", async () => {
    const ids = ["P-1", "P-2", "P-3", "P-4", "P-5"];
    const products = ids.map(outrightBook);
    const sales = ids.flatMap(steady);
    expect(await stagnantProductIds(products, sales, { "P-1": 10, "P-2": 12, "P-3": 14, "P-4": 16, "P-5": 300 })).toEqual(["P-5"]);
  });
  it("falls back to the stagnation standard of 60 days when the group has too few products for a fence", async () => {
    const products = [outrightBook("P-1")];
    const sales = steady("P-1");
    expect(await stagnantProductIds(products, sales, { "P-1": 40 })).toEqual([]);
    expect(await stagnantProductIds(products, sales, { "P-1": 100 })).toEqual(["P-1"]);
  });
  it("flags stock with no sales in the forecast as stagnant from ten units", async () => {
    expect(await stagnantProductIds([outrightBook("P-1")], [], { "P-1": 9 })).toEqual([]);
    expect(await stagnantProductIds([outrightBook("P-1")], [], { "P-1": 10 })).toEqual(["P-1"]);
  });
});
