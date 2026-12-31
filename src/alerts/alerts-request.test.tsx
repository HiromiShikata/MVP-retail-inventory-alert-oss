import {describe,expect,it,vi} from "vitest";
import {fireEvent,render,screen,waitFor} from "@testing-library/react";
const {updateProductPrice}=vi.hoisted(()=>({updateProductPrice:vi.fn()}));
vi.mock("../api/client",()=>({api:{updateProductPrice}}));
vi.mock("./adapter/repository/useAlerts",()=>({useAlerts:()=>({rows:[{id:"A-001",kind:"price-drift",productId:"P-001",storeId:"S-001",status:"未対応",createdAt:"2026-12-18"}],products:[{id:"P-001",name:"商品",code:"C",jan:"J",department:"本",condition:"new",price:100,leadTimeDays:1,safetyStock:1,targetStock:1}],stores:[],summary:{sellThroughRate:null,crossRatio:null,productsWithoutCostCount:0},countsLoaded:true,referencesLoaded:true,setRows:vi.fn(),setProducts:vi.fn()})}));
import Alerts from "./index";
describe("alert request errors",()=>{it("shows the price save error",async()=>{updateProductPrice.mockRejectedValue(new Error("売価を保存できませんでした"));window.history.replaceState({},"","/#/alerts?tab=inventory");render(<Alerts/>);fireEvent.change(screen.getByLabelText("新しい売価"),{target:{value:"200"}});fireEvent.click(screen.getByRole("button",{name:"売価を保存"}));await waitFor(()=>expect(screen.getByRole("status").textContent).toContain("売価を保存できませんでした"));});});
