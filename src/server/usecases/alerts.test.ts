import { describe, expect, it, vi } from "vitest";
import { MemoryDeps } from "../adapter/memory";
import { scopeDeps } from "../adapter/http/scopedDeps";
import type { AccessContext } from "./accessContext";
import type { Product, Sale } from "../domain/types";
import { demandPlanningDefaults } from "../domain/demandPlanning";
import { createOrderFromAlert, listAlerts, planByProduct, recomputeAlerts } from "./alerts";
import { getProductDemandForecast } from "./getProductDemandForecast";
import { forecastDailyDemand, monthlyDailyRates } from "../domain/demandPlanning";
const base:Product={id:"P-1",name:"商品",code:"C-1",jan:"J-1",department:"本・コミック",condition:"used",price:4400,leadTimeDays:1,safetyStock:1,targetStock:1,tradeTerm:"中古買取"};
const kinds=async(product:Product,onHand=1,sales:Sale[]=[])=>{const d=new MemoryDeps();d.productsData.push(product);d.salesData.push(...sales);d.stocks.push({storeId:"S-001",productId:"P-1",onHand,inTransit:0,onOrder:0,asOf:"2026-12-18"});await recomputeAlerts(d,new Date("2026-12-18T00:00:00Z"), true);return new Set(d.alertsData.map(a=>a.kind));};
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

    await recomputeAlerts(d, new Date("2026-12-18T00:00:00Z"), true);

    expect(d.alertsData.map((alert) => alert.kind).sort()).toEqual([...expected].sort());
  });
});

describe("createOrderFromAlert quantity wiring", () => {
  it("creates a whole-number order quantity by rounding a fractional requirement up", async () => {
    const d = new MemoryDeps();
    d.productsData.push({ ...base, leadTimeDays: 7 });
    d.salesData.push(
      { storeId: "S-001", productId: "P-1", soldOn: "2026-01-01", quantity: 17.05 },
      { storeId: "S-001", productId: "P-1", soldOn: "2026-02-01", quantity: 15.4 },
      { storeId: "S-001", productId: "P-1", soldOn: "2026-03-01", quantity: 17.05 },
      { storeId: "S-001", productId: "P-1", soldOn: "2026-04-01", quantity: 16.5 },
    );
    d.stocks.push({ storeId: "S-001", productId: "P-1", onHand: 0, inTransit: 0, onOrder: 0, asOf: "2026-12-18" });

    const read = await recomputeAlerts(d, new Date("2026-12-18T00:00:00Z"), true);
    const breach = d.alertsData.find((alert) => alert.kind === "reorder-point-breach");
    expect(breach).toBeDefined();

    const shown = (await listAlerts(d, undefined, read, true)).find((alert) => alert.id === breach!.id);
    expect(shown!.reorderBreakdown!.targetStock).toBeGreaterThan(11);
    expect(shown!.reorderBreakdown!.targetStock).toBeLessThan(12);
    await createOrderFromAlert(d, breach!.id, "2026-12-18", true);

    const quantity = d.ordersData.at(-1)?.lines[0]?.quantity;
    expect(Number.isInteger(quantity)).toBe(true);
    expect(quantity).toBe(12);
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
    const read = await recomputeAlerts(d, new Date("2026-12-20T00:00:00Z"), true);
    const shown = (await listAlerts(d, undefined, read, true)).find((row) => row.id === "A-DATED");

    await createOrderFromAlert(d, "A-DATED", "2026-12-20", true);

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
        { id: "A-OLD", kind: "reorder-point-breach", productId: "P-1", storeId: "S-001", status: "未対応", createdAt: "2026-11-16T00:00:00Z" },
        { id: "A-NEW", kind: "shortage-risk", productId: "P-1", storeId: "S-001", status: "未対応", createdAt: "2026-12-26T00:00:00Z" },
      );

      const latestRows = await listAlerts(d, undefined, undefined, true);
      const selectedRows = await listAlerts(d, undefined, await recomputeAlerts(d, new Date("2026-12-20T00:00:00Z"), true), true);
      const breakdown = (row: typeof latestRows[number]) => ({
        stockDays: row.stockDays,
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
    const created = await createOrderFromAlert(restricted, "A-001", undefined, true);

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
    const created = await createOrderFromAlert(restricted, "A-002", undefined, true);

    expect(created.id).toBe("O-003");
  });
});
describe("listAlerts",()=>{it("reads products, stock and sales a fixed number of times regardless of alert count",async()=>{const d=new MemoryDeps();for(let i=1;i<=40;i++){d.productsData.push({...base,id:`P-${i}`,code:`C-${i}`,jan:`J-${i}`});d.stocks.push({storeId:"S-001",productId:`P-${i}`,onHand:10,inTransit:0,onOrder:0,asOf:"2026-12-18"});d.salesData.push({storeId:"S-001",productId:`P-${i}`,soldOn:"2026-12-01",quantity:10});}await recomputeAlerts(d,new Date("2026-12-18T00:00:00Z"), true);const products=vi.spyOn(d.products,"list");const stock=vi.spyOn(d.stock,"list");const sales=vi.spyOn(d.sales,"list");const rows=await listAlerts(d, undefined, undefined, true);expect(rows.length).toBe(0);expect(products.mock.calls.length+stock.mock.calls.length+sales.mock.calls.length).toBeLessThanOrEqual(3);});});
describe("listAlerts output",()=>{it("keeps severity order, stock days, return policy view and store filter",async()=>{const d=new MemoryDeps();const p2={...base,id:"P-2",code:"C-2",jan:"J-2",condition:"new",tradeTerm:"新刊委託",returnDeadline:"2026-12-28"} as Product;d.productsData.push(base,p2);d.stocks.push({storeId:"S-001",productId:"P-1",onHand:1,inTransit:0,onOrder:0,asOf:"2026-12-18"},{storeId:"S-001",productId:"P-2",onHand:2,inTransit:0,onOrder:0,asOf:"2026-12-18"},{storeId:"S-002",productId:"P-1",onHand:5,inTransit:0,onOrder:0,asOf:"2026-12-18"});d.salesData.push({storeId:"S-001",productId:"P-1",soldOn:"2026-12-01",quantity:10},{storeId:"S-001",productId:"P-2",soldOn:"2026-12-01",quantity:365});const createdAt="2026-12-18T09:00:00Z";d.alertsData.push({id:"A-1",kind:"stagnation",productId:"P-1",storeId:"S-001",status:"未対応",createdAt},{id:"A-2",kind:"return-deadline",productId:"P-2",storeId:"S-001",status:"未対応",createdAt},{id:"A-3",kind:"shortage-risk",productId:"P-missing",storeId:"S-001",status:"未対応",createdAt},{id:"A-4",kind:"reorder-point-breach",productId:"P-1",storeId:"S-002",status:"未対応",createdAt});vi.useFakeTimers();vi.setSystemTime(new Date("2026-12-18T12:00:00Z"));const rows=await listAlerts(d, undefined, undefined, true);vi.useRealTimers();expect(rows).toMatchObject([{id:"A-3",kind:"shortage-risk",productId:"P-missing",storeId:"S-001",status:"未対応",createdAt,stockDays:null,returnable:false,returnDeadline:null,returnReason:"返品期限 －"},{id:"A-4",kind:"reorder-point-breach",productId:"P-1",storeId:"S-002",status:"未対応",createdAt,stockDays:null,returnable:false,returnDeadline:null,returnReason:"返品期限 －"},{id:"A-2",kind:"return-deadline",productId:"P-2",storeId:"S-001",status:"未対応",createdAt,stockDays:expect.closeTo(36/365,12),returnable:true,returnDeadline:"2026-12-28",returnReason:"返品期限 2026-12-28"},{id:"A-1",kind:"stagnation",productId:"P-1",storeId:"S-001",status:"未対応",createdAt,stockDays:expect.closeTo(1.8,12),returnable:false,returnDeadline:null,returnReason:"返品期限 －"}]);expect(rows).toMatchObject([{id:"A-3",kind:"shortage-risk",productId:"P-missing",storeId:"S-001",status:"未対応",createdAt,stockDays:null,returnable:false,returnDeadline:null,returnReason:"返品期限 －",recent4WeeksSales:0,previous4WeeksSales:0},{id:"A-4",kind:"reorder-point-breach",productId:"P-1",storeId:"S-002",status:"未対応",createdAt,stockDays:null,returnable:false,returnDeadline:null,returnReason:"返品期限 －",recent4WeeksSales:0,previous4WeeksSales:0},{id:"A-2",kind:"return-deadline",productId:"P-2",storeId:"S-001",status:"未対応",createdAt,stockDays:expect.closeTo(36/365,12),returnable:true,returnDeadline:"2026-12-28",returnReason:"返品期限 2026-12-28",recent4WeeksSales:365,previous4WeeksSales:0},{id:"A-1",kind:"stagnation",productId:"P-1",storeId:"S-001",status:"未対応",createdAt,stockDays:expect.closeTo(1.8,12),returnable:false,returnDeadline:null,returnReason:"返品期限 －",recent4WeeksSales:10,previous4WeeksSales:0}]);expect((await listAlerts(d,"S-001", undefined, true)).map(r=>r.id)).toEqual(["A-3","A-2","A-1"]);});});

describe("listAlerts reorder breakdown", () => {
  it("uses the same effective stock and order quantity when in-transit stock exists", async () => {
    const d = new MemoryDeps();
    d.productsData.push({ ...base, targetStock: 20 });
    d.stocks.push({ storeId: "S-001", productId: "P-1", onHand: 1, inTransit: 3, onOrder: 2, asOf: "2026-12-18" });
    d.salesData.push({ storeId: "S-001", productId: "P-1", soldOn: "2026-12-01", quantity: 31 });
    d.alertsData.push({ id: "A-TRANSIT", kind: "reorder-point-breach", productId: "P-1", storeId: "S-001", status: "未対応", createdAt: "2026-12-18T09:00:00Z" });
    d.purchaseCostsData.push({ productId: "P-1", unitCost: 100, arrivedOn: "2026-12-18" });

    const row = (await listAlerts(d, undefined, undefined, true))[0];

    expect(row.effectiveStock).toBe(row.reorderBreakdown?.effectiveStock);
    expect(row.quantity).toBe(row.reorderBreakdown?.orderQuantity);
    expect(row.purchaseAmount).toBe(row.quantity * 100);
  });
});
describe("recomputeAlerts reads",()=>{it("reads products, sales, order history and alerts once per call, not once per stock row",async()=>{const d=new MemoryDeps();for(let i=1;i<=40;i++){d.productsData.push({...base,id:`P-${i}`,code:`C-${i}`,jan:`J-${i}`});d.stocks.push({storeId:"S-001",productId:`P-${i}`,onHand:10,inTransit:0,onOrder:0,asOf:"2026-12-18"});d.salesData.push({storeId:"S-001",productId:`P-${i}`,soldOn:"2026-12-01",quantity:10});}const receipts=vi.spyOn(d.orderHistory,"list");const alerts=vi.spyOn(d.alerts,"list");await recomputeAlerts(d,new Date("2026-12-18T00:00:00Z"), true);expect(d.alertsData.length).toBe(0);expect(receipts.mock.calls.length).toBeLessThanOrEqual(1);expect(alerts.mock.calls.length).toBeLessThanOrEqual(1);});});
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

    const created = await createOrderFromAlert(d, "A-ORDER", undefined, true);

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

    const created = await createOrderFromAlert(d, "A-ORDER", undefined, true);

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

    const created = await createOrderFromAlert(d, "A-ORDER", undefined, true);

    expect(created.id).toBe("O-004");
    expect(created.displayNumber).toBe("O-004");
  });
});
describe("recomputeAlerts raises stagnation for stock beyond the stagnation threshold",()=>{const steady=Array.from({length:12},(_,month)=>({storeId:"S-001",productId:"P-1",soldOn:`2026-${String(month+1).padStart(2,"0")}-01`,quantity:31}));const stoppedAfterJanuary=[{storeId:"S-001",productId:"P-1",soldOn:"2026-01-01",quantity:62}];const fallingDemandQuantities=[38.75,35,38.75,37.5,38.75,37.5,38.75,38.75,37.5,38.75,37.5];const fallingDemand=Array.from({length:11},(_,month)=>({storeId:"S-001",productId:"P-1",soldOn:`2026-${String(month+1).padStart(2,"0")}-01`,quantity:fallingDemandQuantities[month]}));it.each([{name:"stopped demand with stock is stagnant",sales:stoppedAfterJanuary,onHand:100,expected:["stagnation"]},{name:"steady demand with stock beyond the stagnation threshold is stagnant",sales:steady,onHand:500,expected:["stagnation"]},{name:"steady demand with stock below the computed reorder point raises both breach kinds",sales:steady,onHand:5,expected:["shortage-risk","reorder-point-breach"]}])("$name",async({sales,onHand,expected})=>{const d=new MemoryDeps();d.productsData.push(base);d.salesData.push(...sales);d.stocks.push({storeId:"S-001",productId:"P-1",onHand,inTransit:0,onOrder:0,asOf:"2026-12-18"});await recomputeAlerts(d,new Date("2026-12-18T00:00:00Z"), true);expect(d.alertsData.map(a=>a.kind).sort()).toEqual([...expected].sort());});it.each([{name:"outright purchase 8-day cover with falling demand is not stagnant",onHand:8,expected:false},{name:"outright purchase 180-day cover with falling demand is stagnant",onHand:demandPlanningDefaults.stagnationDays*3,expected:true}])("$name",async({onHand,expected})=>{const outrightPurchase={...base,condition:"new",tradeTerm:"買切",returnDeadline:null} as Product;expect((await kinds(outrightPurchase,onHand,fallingDemand)).has("stagnation")).toBe(expected);});});
describe("planByProduct",()=>{it("uses the code default lead time and zero plan when there is no history",async()=>{const d=new MemoryDeps();d.productsData.push({...base,id:"P-1"});const plans=await planByProduct(d,"2026-12-18", undefined, true);expect(plans.get("P-1")).toEqual({targetStock:0,safetyStock:0,leadTimeDays:7});});it("takes the lead time as the median of order-to-receipt days",async()=>{const d=new MemoryDeps();d.productsData.push({...base,id:"P-2"});d.historyData.push({productId:"P-2",supplier:"S-A",orderedAt:"2026-12-01",receivedOn:"2026-12-05"},{productId:"P-2",supplier:"S-A",orderedAt:"2026-12-01",receivedOn:"2026-12-07"},{productId:"P-2",supplier:"S-A",orderedAt:"2026-12-10",receivedOn:null});const plans=await planByProduct(d,"2026-12-18", undefined, true);expect(plans.get("P-2")?.leadTimeDays).toBe(5);});});



describe("recomputeAlerts stagnation uses the upper fence of cover days in the same store and department", () => {
  const steady = (productId: string) => Array.from({ length: 12 }, (_, month) => ({ storeId: "S-001", productId, soldOn: `2026-${String(month + 1).padStart(2, "0")}-01`, quantity: 31 }));
  const outrightBook = (id: string) => ({ ...base, id, code: `C-${id}`, jan: `J-${id}`, department: "本・コミック", condition: "new", tradeTerm: "買切", returnDeadline: null }) as Product;
  const stagnantProductIds = async (products: Product[], sales: Sale[], onHandByProductId: Record<string, number>) => {
    const d = new MemoryDeps();
    d.productsData.push(...products);
    d.salesData.push(...sales);
    for (const [productId, onHand] of Object.entries(onHandByProductId)) d.stocks.push({ storeId: "S-001", productId, onHand, inTransit: 0, onOrder: 0, asOf: "2026-12-18" });
    await recomputeAlerts(d, new Date("2026-12-18T00:00:00Z"), true);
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

describe("planByProduct uses only the last 365 days of sales",()=>{
  const planWith=async(soldSales:Sale[])=>{const d=new MemoryDeps();d.productsData.push({...base,id:"P-1"});d.stocks.push({storeId:"S-001",productId:"P-1",onHand:5,inTransit:0,onOrder:0,asOf:"2026-12-24"});d.salesData.push({storeId:"S-001",productId:"P-1",soldOn:"2026-12-01",quantity:31},...soldSales);return (await planByProduct(d,"2026-12-24", undefined, true)).get("P-1");};
  const recentOnly=[] as Sale[];
  it.each([
    {name:"a sale three years before the as-of day",soldOn:"2023-12-24",quantity:900,changes:false},
    {name:"a sale on the day before the window",soldOn:"2025-12-24",quantity:900,changes:false},
    {name:"a sale on the first day of the window",soldOn:"2025-12-25",quantity:365,changes:true},
  ])("$name changes the reorder and target plan: $changes",async({soldOn,quantity,changes})=>{
    const baseline=await planWith(recentOnly);
    const withOld=await planWith([{storeId:"S-001",productId:"P-1",soldOn,quantity}]);
    if(changes) expect(withOld).not.toEqual(baseline);
    else expect(withOld).toEqual(baseline);
  });
  it("gives the zero plan when the window has no sales",async()=>{
    const d=new MemoryDeps();d.productsData.push({...base,id:"P-1"});d.stocks.push({storeId:"S-001",productId:"P-1",onHand:5,inTransit:0,onOrder:0,asOf:"2026-12-24"});d.salesData.push({storeId:"S-001",productId:"P-1",soldOn:"2023-12-24",quantity:900});
    expect((await planByProduct(d,"2026-12-24", undefined, true)).get("P-1")?.targetStock).toBe(0);
  });
});

describe("trend-adjusted alert demand", () => {
  const trendRows = (productId: string, asOfDate: string) => {
    const monday = new Date(`${asOfDate}T00:00:00Z`);
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    return Array.from({ length: 52 }, (_, index) => {
      const date = new Date(monday);
      date.setUTCDate(date.getUTCDate() - (51 - index) * 7);
      return { weekStart: date.toISOString().slice(0, 10), value: index < 48 ? 40 : 80, searchTerm: "商品 trend", fetchedAt: "2026-12-18T00:00:00.000Z" };
    });
  };
  const dailySales = (productId: string, asOfDate: string): Sale[] => Array.from({ length: 365 }, (_, index) => {
    const date = new Date(`${asOfDate}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() - index);
    return { storeId: "S-001", productId, soldOn: date.toISOString().slice(0, 10), quantity: 1 };
  });

  it("uses the regular forecast when trend data misses used demand days", async () => {
    const asOfDate = "2026-12-18";
    const sales = dailySales("P-1", asOfDate);
    const d = new MemoryDeps(null, { googleTrends: trendRows("P-1", asOfDate) });
    d.productsData.push(base);
    d.salesData.push(...sales);
    d.stocks.push({ storeId: "S-001", productId: "P-1", onHand: 1, inTransit: 0, onOrder: 0, asOf: asOfDate });
    const read = await recomputeAlerts(d, new Date(`${asOfDate}T00:00:00Z`), true);
    const row = (await listAlerts(d, undefined, read, true)).find((alert) => alert.productId === "P-1");
    const dailyDemand = forecastDailyDemand(monthlyDailyRates(sales, asOfDate)).dailyDemand;
    expect(row?.stockDays).toBeCloseTo(1 / dailyDemand, 9);
  });

  it("uses the uncorrected forecast when trend data is unavailable", async () => {
    const asOfDate = "2026-12-18";
    const sales = dailySales("P-1", asOfDate);
    const d = new MemoryDeps(null, { googleTrends: [] });
    d.productsData.push(base);
    d.salesData.push(...sales);
    d.stocks.push({ storeId: "S-001", productId: "P-1", onHand: 1, inTransit: 0, onOrder: 0, asOf: asOfDate });
    const read = await recomputeAlerts(d, new Date(`${asOfDate}T00:00:00Z`), true);
    const row = (await listAlerts(d, undefined, read, true)).find((alert) => alert.productId === "P-1");
    const dailyDemand = forecastDailyDemand(monthlyDailyRates(sales, asOfDate)).dailyDemand;
    expect(row?.stockDays).toBeCloseTo(1 / dailyDemand, 9);
  });
});

describe("priced sale weeks in alert demand", () => {
  it("excludes discounted weeks from the regular demand used for alerts", async () => {
    const asOfDate = "2026-12-24";
    const d = new MemoryDeps();
    d.productsData.push({ ...base, price: 100, marketPrice: 1 });
    d.salesData.push(
      { storeId: "S-001", productId: "P-1", soldOn: "2026-12-15", quantity: 10, amount: 500 },
      { storeId: "S-001", productId: "P-1", soldOn: "2026-12-22", quantity: 5, amount: 500 },
    );
    d.stocks.push({ storeId: "S-001", productId: "P-1", onHand: 1, inTransit: 0, onOrder: 0, asOf: asOfDate });

    const read = await recomputeAlerts(d, new Date(`${asOfDate}T00:00:00Z`), true);

    const row = (await listAlerts(d, undefined, read, true)).find((alert) => alert.productId === "P-1");
    expect(row).toBeDefined();
    expect(row?.stockDays).toBeCloseTo(17 / 5, 9);
  });
});

describe("alerts with no regular demand base", () => {
  it("keeps no-sales-window demand at zero in alerts and product detail", async () => {
    const asOfDate = "2026-12-24";
    const d = new MemoryDeps();
    d.productsData.push(base);
    d.salesData.push({ storeId: "S-001", productId: "P-1", soldOn: "2025-12-24", quantity: 900 });
    d.stocks.push({ storeId: "S-001", productId: "P-1", onHand: 1, inTransit: 0, onOrder: 0, asOf: asOfDate });
    d.alertsData.push({ id: "A-NO-SALES", kind: "reorder-point-breach", productId: "P-1", storeId: "S-001", status: "未対応", createdAt: `${asOfDate}T09:00:00Z` });

    const row = (await listAlerts(d, undefined, undefined, true)).find((alert) => alert.id === "A-NO-SALES");
    const detail = await getProductDemandForecast(d, "P-1", asOfDate);

    expect(row?.reorderBreakdown?.dailyDemand).toBe(0);
    expect(detail.forecast.regularDaily).toBe(0);
  });

  it("does not use annual forecast demand when every window week is a sale week", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-24T12:00:00Z"));
    try {
      const asOfDate = "2026-12-24";
      const d = new MemoryDeps();
      d.productsData.push({ ...base, price: 100 });
      d.salesData.push(...Array.from({ length: 365 }, (_, index) => {
        const date = new Date(`${asOfDate}T00:00:00Z`);
        date.setUTCDate(date.getUTCDate() - index);
        return { storeId: "S-001", productId: "P-1", soldOn: date.toISOString().slice(0, 10), quantity: 1, amount: 0 };
      }));
      d.stocks.push({ storeId: "S-001", productId: "P-1", onHand: 1, inTransit: 0, onOrder: 0, asOf: asOfDate });
      d.alertsData.push({ id: "A-NO-BASE", kind: "reorder-point-breach", productId: "P-1", storeId: "S-001", status: "未対応", createdAt: `${asOfDate}T09:00:00Z` });

      const row = (await listAlerts(d, undefined, undefined, true))[0];

      expect(row?.reorderBreakdown?.dailyDemand).toBeNull();
      expect(row?.stockDays).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("listAlerts recent four-week sales per store", () => {
  it("counts each store row from that store's own sales", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const soldOn = new Date(Date.parse(`${today}T00:00:00.000Z`) - 3 * 86_400_000).toISOString().slice(0, 10);
    const d = new MemoryDeps();
    d.productsData.push(base);
    d.stocks.push(
      { storeId: "S-001", productId: "P-1", onHand: 1, inTransit: 0, onOrder: 0, asOf: today },
      { storeId: "S-002", productId: "P-1", onHand: 1, inTransit: 0, onOrder: 0, asOf: today },
    );
    d.salesData.push(
      { storeId: "S-001", productId: "P-1", soldOn, quantity: 3 },
      { storeId: "S-002", productId: "P-1", soldOn, quantity: 9 },
    );
    d.alertsData.push(
      { id: "A-1", kind: "stagnation", productId: "P-1", storeId: "S-001", status: "未対応", createdAt: `${today}T09:00:00Z` },
      { id: "A-2", kind: "stagnation", productId: "P-1", storeId: "S-002", status: "未対応", createdAt: `${today}T09:00:00Z` },
    );
    const rows = await listAlerts(d, undefined, undefined, true);
    expect(rows.find((row) => row.id === "A-1")?.recent4WeeksSales).toBe(3);
    expect(rows.find((row) => row.id === "A-2")?.recent4WeeksSales).toBe(9);
  });

  it("uses the viewed past date for recent and previous four-week sales", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-26T12:00:00Z"));
    try {
      const asOfDate = "2026-01-15";
      const d = new MemoryDeps();
      d.productsData.push(base);
      d.stocks.push({ storeId: "S-001", productId: "P-1", onHand: 1, inTransit: 0, onOrder: 0, asOf: asOfDate });
      d.salesData.push(
        { storeId: "S-001", productId: "P-1", soldOn: "2026-01-10", quantity: 3 },
        { storeId: "S-001", productId: "P-1", soldOn: "2025-12-10", quantity: 5 },
        { storeId: "S-001", productId: "P-1", soldOn: "2026-01-16", quantity: 100 },
      );
      const computed = await recomputeAlerts(d, new Date(`${asOfDate}T00:00:00Z`), true);
      const read = {
        ...computed,
        alerts: [...computed.alerts, { id: "A-PAST", kind: "stagnation" as const, productId: "P-1", storeId: "S-001", status: "未対応" as const, createdAt: `${asOfDate}T09:00:00Z` }],
      };

      const row = (await listAlerts(d, undefined, read, true)).find((alert) => alert.id === "A-PAST");

      expect(row).toMatchObject({ recent4WeeksSales: 3, previous4WeeksSales: 5 });
    } finally {
      vi.useRealTimers();
    }
  });
});


describe("weighted demand forecast", () => {
  it("uses the production monthly forecast for rising sales in detail and alerts", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-31T12:00:00Z"));
    try {
      const d = new MemoryDeps();
      d.productsData.push({ ...base, price: 100 });
      d.salesData.push(...Array.from({ length: 12 }, (_, index) => ({
        storeId: "S-001", productId: "P-1", soldOn: `2026-${String(index + 1).padStart(2, "0")}-01`,
        quantity: (index + 1) * new Date(Date.UTC(2026, index + 1, 0)).getUTCDate(),
      })));
      d.stocks.push({ storeId: "S-001", productId: "P-1", onHand: 10, inTransit: 0, onOrder: 0, asOf: "2026-12-31" });
      d.alertsData.push({ id: "A-RISING", kind: "reorder-point-breach", productId: "P-1", storeId: "S-001", status: "未対応", createdAt: "2026-12-31T00:00:00Z" });
      const [alert] = await listAlerts(d, undefined, undefined, true);
      const detail = await getProductDemandForecast(d, "P-1", "2026-12-31");
      expect(detail.forecast.annualDaily).toBeCloseTo(8.34359738368, 11);
      expect(detail.forecast.regularDaily).toBeCloseTo(8.34359738368, 11);
      expect(detail.forecast.regularDaily!).toBeGreaterThan(d.salesData.reduce((sum, sale) => sum + sale.quantity, 0) / 365);
      expect(alert.reorderBreakdown?.dailyDemand).toBeCloseTo(8.34359738368, 11);
      expect(alert.reorderBreakdown?.dailyDemand).toBe(detail.forecast.correctedDaily);
    } finally { vi.useRealTimers(); }
  });

  it("removes sale-week and overlapping stockout days once before forecasting", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-24T12:00:00Z"));
    try {
      const d = new MemoryDeps();
      d.productsData.push({ ...base, price: 100 });
      d.salesData.push(
        { storeId: "S-001", productId: "P-1", soldOn: "2026-12-01", quantity: 18, amount: 1800 },
        { storeId: "S-001", productId: "P-1", soldOn: "2026-12-15", quantity: 10, amount: 500 },
        { storeId: "S-001", productId: "P-1", soldOn: "2026-12-22", quantity: 5, amount: 500 },
      );
      d.stockDailyData.push(
        { storeId: "S-001", productId: "P-1", date: "2026-12-16", onHand: 0 },
        { storeId: "S-001", productId: "P-1", date: "2026-12-23", onHand: 0 },
      );
      d.stocks.push({ storeId: "S-001", productId: "P-1", onHand: 10, inTransit: 0, onOrder: 0, asOf: "2026-12-24" });
      d.alertsData.push({ id: "A-SALE", kind: "reorder-point-breach", productId: "P-1", storeId: "S-001", status: "未対応", createdAt: "2026-12-24T00:00:00Z" });
      const [alert] = await listAlerts(d, undefined, undefined, true);
      const detail = await getProductDemandForecast(d, "P-1", "2026-12-24");
      expect(detail.forecast.regularDaily).toBeCloseTo(23 / 16, 12);
      expect(alert.reorderBreakdown?.dailyDemand).toBeCloseTo(23 / 16, 12);
      expect(detail.forecast.correctedDaily).toBe(alert.reorderBreakdown?.dailyDemand);
    } finally { vi.useRealTimers(); }
  });
});
