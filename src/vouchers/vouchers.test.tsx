import {beforeEach,describe,expect,it,vi} from "vitest";
import {fireEvent,render,screen,waitFor} from "@testing-library/react";
import Vouchers,{isFileWithinLimit,MAX_FILE_SIZE} from "./index";
import {voucherTotal} from "../server/domain/types";
import {api} from "../api/client";

vi.mock("../api/client",()=>({api:{vouchers:vi.fn().mockResolvedValue([]),orders:vi.fn().mockResolvedValue([]),stores:vi.fn().mockResolvedValue([]),createVoucher:vi.fn(),uploadVoucherFile:vi.fn(),matchVoucher:vi.fn(),confirmVoucher:vi.fn()}}));

describe("voucher entry",()=>{
  beforeEach(()=>{
    vi.clearAllMocks();
    vi.mocked(api.vouchers).mockResolvedValue([]);
    vi.mocked(api.orders).mockResolvedValue([]);
    vi.mocked(api.stores).mockResolvedValue([]);
  });

  it("sums voucher lines",()=>{expect(voucherTotal([{name:"A",quantity:2,unitPrice:150},{name:"B",quantity:1,unitPrice:40}])).toBe(340)});
  it("checks the 1 MB limit",()=>{expect(isFileWithinLimit(MAX_FILE_SIZE)).toBe(true);expect(isFileWithinLimit(MAX_FILE_SIZE+1)).toBe(false)});
  it("computes total from line values",async()=>{
    render(<Vouchers/>);
    await waitFor(()=>expect(screen.getByText("帳票を登録")).toBeTruthy());
    const numbers=screen.getAllByRole("spinbutton");
    fireEvent.change(numbers[0],{target:{value:"2"}});
    fireEvent.change(numbers[1],{target:{value:"150"}});
    expect(screen.getByText("合計: ¥300")).toBeTruthy();
  });
  it("creates a voucher from the entry form",async()=>{
    const {api}=await import("../api/client");
    vi.mocked(api.createVoucher).mockResolvedValue({id:"V-001",supplier:"仕入先",type:"請求書",date:"2026-12-18",total:300,status:"読取済み",storeId:"S-001",lines:[{name:"商品",quantity:2,unitPrice:150}]});
    vi.mocked(api.stores).mockResolvedValue([{id:"S-001",name:"店舗",departments:[]}]);
    render(<Vouchers/>);
    await waitFor(()=>expect(screen.getAllByText("帳票を登録").length).toBeGreaterThan(0));
    fireEvent.change(screen.getAllByLabelText("取引先")[0],{target:{value:"仕入先"}});
    fireEvent.change(screen.getAllByLabelText("店舗")[0],{target:{value:"S-001"}});
    fireEvent.change(screen.getAllByLabelText("日付")[0],{target:{value:"2026-12-18"}});
    fireEvent.change(screen.getAllByLabelText("名前")[0],{target:{value:"商品"}});
    fireEvent.change(screen.getAllByLabelText("数量")[0],{target:{value:"2"}});
    fireEvent.change(screen.getAllByLabelText("単価")[0],{target:{value:"150"}});
    fireEvent.click(screen.getAllByRole("button",{name:"帳票を登録"})[0]);
    await waitFor(()=>expect(api.createVoucher).toHaveBeenCalledWith(expect.objectContaining({supplier:"仕入先",date:"2026-12-18",total:300,lines:[{name:"商品",quantity:2,unitPrice:150}]})));
  });

  it("pins the voucher list row rendered from the loaded voucher",async()=>{
    const {api}=await import("../api/client");
    vi.mocked(api.vouchers).mockResolvedValue([{id:"V-001",supplier:"仕入先",type:"請求書",date:"2026-12-18",total:300,status:"確認待ち",storeId:"S-001",lines:[{name:"商品",quantity:2,unitPrice:150}]}]);

    render(<Vouchers/>);

    expect(await screen.findByRole("button",{name:/2026-12-18.*仕入先/})).toBeInTheDocument();
  });

  it("shows every missing registration field in Japanese and does not call the API",async()=>{
    const {api}=await import("../api/client");
    render(<Vouchers/>);
    await waitFor(()=>expect(screen.getByText("帳票を登録")).toBeTruthy());

    fireEvent.click(screen.getByRole("button",{name:"帳票を登録"}));

    expect(await screen.findByRole("alert")).toHaveTextContent(/^入力してください: 取引先、店舗、明細、名前、数量$/);
    expect(api.createVoucher).not.toHaveBeenCalled();
  });

  it("requires a store while allowing a zero unit price and an empty date",async()=>{
    const {api}=await import("../api/client");
    render(<Vouchers/>);
    await waitFor(()=>expect(screen.getByText("帳票を登録")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("取引先"),{target:{value:"仕入先"}});
    fireEvent.change(screen.getByLabelText("名前"),{target:{value:"商品"}});
    fireEvent.change(screen.getByLabelText("数量"),{target:{value:"1"}});
    fireEvent.change(screen.getByLabelText("単価"),{target:{value:"0"}});
    fireEvent.click(screen.getByRole("button",{name:"帳票を登録"}));

    expect(api.createVoucher).not.toHaveBeenCalled();
  });

  it("pins registration with zero unit price and no date when a store is selected",async()=>{
    vi.mocked(api.stores).mockResolvedValue([{id:"S-001",name:"店舗",departments:[]}]);
    vi.mocked(api.createVoucher).mockResolvedValue({id:"V-002",supplier:"仕入先",type:"請求書",date:"",total:0,status:"読取済み",storeId:"S-001",lines:[{name:"商品",quantity:1,unitPrice:0}]});
    render(<Vouchers/>);
    await waitFor(()=>expect(screen.getByText("帳票を登録")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("取引先"),{target:{value:"仕入先"}});
    fireEvent.change(screen.getByLabelText("店舗"),{target:{value:"S-001"}});
    fireEvent.change(screen.getByLabelText("名前"),{target:{value:"商品"}});
    fireEvent.change(screen.getByLabelText("数量"),{target:{value:"1"}});
    fireEvent.change(screen.getByLabelText("単価"),{target:{value:"0"}});
    fireEvent.click(screen.getByRole("button",{name:"帳票を登録"}));

    await waitFor(()=>expect(api.createVoucher).toHaveBeenCalledWith(expect.objectContaining({supplier:"仕入先",storeId:"S-001",date:"",lines:[{name:"商品",quantity:1,unitPrice:0}]})));
  });

  it("attaches a registration file only to the newly created voucher after success",async()=>{
    const {api}=await import("../api/client");
    const existing = {id:"V-001",supplier:"既存仕入先",type:"請求書" as const,date:"2026-12-18",total:300,status:"確認待ち" as const,storeId:"S-001",lines:[{name:"既存商品",quantity:1,unitPrice:300}]};
    const created = {id:"V-002",supplier:"新規仕入先",type:"請求書" as const,date:"",total:0,status:"読取済み" as const,storeId:"S-001",lines:[{name:"新商品",quantity:1,unitPrice:0}]};
    vi.mocked(api.vouchers).mockResolvedValue([existing]);
    vi.mocked(api.createVoucher).mockResolvedValue(created);
    vi.mocked(api.uploadVoucherFile).mockResolvedValue({ok:true});
    render(<Vouchers/>);
    await waitFor(()=>expect(screen.getByText("帳票登録")).toBeTruthy());
    const file = new File(["voucher"],"voucher.pdf",{type:"application/pdf"});
    fireEvent.change(screen.getByLabelText("ファイルを選択"),{target:{files:[file]}});
    expect(api.uploadVoucherFile).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("取引先"),{target:{value:"新規仕入先"}});
    fireEvent.change(screen.getByLabelText("名前"),{target:{value:"新商品"}});
    fireEvent.change(screen.getByLabelText("数量"),{target:{value:"1"}});
    fireEvent.change(screen.getByLabelText("単価"),{target:{value:"0"}});
    fireEvent.change(screen.getByLabelText("店舗"),{target:{value:"S-001"}});
    fireEvent.click(screen.getByRole("button",{name:"帳票を登録"}));
    await waitFor(()=>expect(api.createVoucher).toHaveBeenCalled());
    await waitFor(()=>expect(api.uploadVoucherFile).toHaveBeenCalledWith("V-002",file));
    expect(api.uploadVoucherFile).not.toHaveBeenCalledWith("V-001",file);
  });

  it("does not create a voucher twice when its file upload fails",async()=>{
    vi.mocked(api.stores).mockResolvedValue([{id:"S-001",name:"店舗",departments:[]}]);
    vi.mocked(api.createVoucher).mockResolvedValue({id:"V-NEW",supplier:"仕入先",type:"請求書",date:"2026-12-18",total:300,status:"読取済み",storeId:"S-001",lines:[{name:"商品",quantity:2,unitPrice:150}]});
    vi.mocked(api.uploadVoucherFile).mockRejectedValue(new Error("upload failed"));
    render(<Vouchers/>);
    await waitFor(()=>expect(screen.getByText("帳票を登録")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("取引先"),{target:{value:"仕入先"}});
    fireEvent.change(screen.getByLabelText("店舗"),{target:{value:"S-001"}});
    fireEvent.change(screen.getByLabelText("日付"),{target:{value:"2026-12-18"}});
    fireEvent.change(screen.getByLabelText("名前"),{target:{value:"商品"}});
    fireEvent.change(screen.getByLabelText("数量"),{target:{value:"2"}});
    fireEvent.change(screen.getByLabelText("単価"),{target:{value:"150"}});
    const file = new File(["voucher"],"voucher.png",{type:"image/png"});
    fireEvent.change(screen.getByLabelText("ファイルを選択"),{target:{files:[file]}});
    const submit = screen.getByRole("button",{name:"帳票を登録"});
    fireEvent.click(submit);
    await waitFor(()=>expect(api.uploadVoucherFile).toHaveBeenCalledWith("V-NEW",file));
    expect(api.createVoucher).toHaveBeenCalledTimes(1);
    fireEvent.click(submit);

    expect(api.createVoucher).toHaveBeenCalledTimes(1);
  });

  it("shows the save failure in Japanese, uploads no file, and adds no voucher when registration fails",async()=>{
    vi.mocked(api.stores).mockResolvedValue([{id:"S-001",name:"店舗",departments:[]}]);
    vi.mocked(api.createVoucher).mockRejectedValue(new Error("create failed"));
    render(<Vouchers/>);
    await waitFor(()=>expect(screen.getByText("帳票を登録")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("取引先"),{target:{value:"仕入先"}});
    fireEvent.change(screen.getByLabelText("店舗"),{target:{value:"S-001"}});
    fireEvent.change(screen.getByLabelText("日付"),{target:{value:"2026-12-18"}});
    fireEvent.change(screen.getByLabelText("名前"),{target:{value:"商品"}});
    fireEvent.change(screen.getByLabelText("数量"),{target:{value:"2"}});
    fireEvent.change(screen.getByLabelText("単価"),{target:{value:"150"}});
    fireEvent.change(screen.getByLabelText("ファイルを選択"),{target:{files:[new File(["voucher"],"voucher.png",{type:"image/png"})]}});
    fireEvent.click(screen.getByRole("button",{name:"帳票を登録"}));

    expect(await screen.findByRole("alert")).toHaveTextContent(/^保存できませんでした$/);
    expect(api.createVoucher).toHaveBeenCalledTimes(1);
    expect(api.uploadVoucherFile).not.toHaveBeenCalled();
    expect(screen.queryByRole("button",{name:/2026-12-18.*仕入先/})).toBeNull();
  });

  it("rejects unsupported voucher files with the Japanese message and does not send them",async()=>{
    const {api}=await import("../api/client");
    vi.mocked(api.vouchers).mockResolvedValue([{id:"V-001",supplier:"仕入先",type:"請求書",date:"2026-12-18",total:300,status:"確認待ち",storeId:"S-001",lines:[{name:"商品",quantity:1,unitPrice:300}]}]);
    render(<Vouchers/>);
    await waitFor(()=>expect(screen.getByLabelText("ファイルを選択")).toBeTruthy());
    const file = new File(["voucher"],"voucher.txt",{type:"text/plain"});
    fireEvent.change(screen.getByLabelText("ファイルを選択"),{target:{files:[file]}});

    expect(api.uploadVoucherFile).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent(/^未対応の形式です。PNG、JPEG、PDF のファイルを選んでください$/);
  });
  it("rejects unsupported voucher files with no voucher selected",async()=>{
    const {api}=await import("../api/client");
    render(<Vouchers/>);
    await waitFor(()=>expect(screen.getByLabelText("ファイルを選択")).toBeTruthy());
    const file = new File(["voucher"],"voucher.gif",{type:"image/gif"});
    fireEvent.change(screen.getByLabelText("ファイルを選択"),{target:{files:[file]}});

    expect(api.uploadVoucherFile).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent(/^未対応の形式です。PNG、JPEG、PDF のファイルを選んでください$/);
  });
  it("does not send a file chosen before a rejected selection",async()=>{
    const {api}=await import("../api/client");
    vi.mocked(api.stores).mockResolvedValue([{id:"S-001",name:"店舗",departments:[]}]);
    vi.mocked(api.createVoucher).mockResolvedValue({id:"V-NEW",supplier:"仕入先",type:"請求書",date:"2026-12-18",total:300,status:"読取済み",storeId:"S-001",lines:[{name:"商品",quantity:2,unitPrice:150}]});
    vi.mocked(api.uploadVoucherFile).mockResolvedValue({ok:true});
    render(<Vouchers/>);
    await waitFor(()=>expect(screen.getByText("帳票を登録")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("取引先"),{target:{value:"仕入先"}});
    fireEvent.change(screen.getByLabelText("店舗"),{target:{value:"S-001"}});
    fireEvent.change(screen.getByLabelText("名前"),{target:{value:"商品"}});
    fireEvent.change(screen.getByLabelText("数量"),{target:{value:"2"}});
    fireEvent.change(screen.getByLabelText("単価"),{target:{value:"150"}});
    fireEvent.change(screen.getByLabelText("ファイルを選択"),{target:{files:[new File(["voucher"],"voucher.png",{type:"image/png"})]}});
    fireEvent.change(screen.getByLabelText("ファイルを選択"),{target:{files:[new File(["voucher"],"voucher.gif",{type:"image/gif"})]}});
    fireEvent.click(screen.getByRole("button",{name:"帳票を登録"}));
    await waitFor(()=>expect(api.createVoucher).toHaveBeenCalledTimes(1));
    expect(api.uploadVoucherFile).not.toHaveBeenCalled();
  });

  it("tells the owner the voucher is saved when only its file upload fails",async()=>{
    const {api}=await import("../api/client");
    vi.mocked(api.stores).mockResolvedValue([{id:"S-001",name:"店舗",departments:[]}]);
    vi.mocked(api.createVoucher).mockResolvedValue({id:"V-NEW",supplier:"仕入先",type:"請求書",date:"2026-12-18",total:300,status:"読取済み",storeId:"S-001",lines:[{name:"商品",quantity:2,unitPrice:150}]});
    vi.mocked(api.uploadVoucherFile).mockRejectedValue(new Error("upload failed"));
    render(<Vouchers/>);
    await waitFor(()=>expect(screen.getByText("帳票を登録")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("取引先"),{target:{value:"仕入先"}});
    fireEvent.change(screen.getByLabelText("店舗"),{target:{value:"S-001"}});
    fireEvent.change(screen.getByLabelText("名前"),{target:{value:"商品"}});
    fireEvent.change(screen.getByLabelText("数量"),{target:{value:"2"}});
    fireEvent.change(screen.getByLabelText("単価"),{target:{value:"150"}});
    fireEvent.change(screen.getByLabelText("ファイルを選択"),{target:{files:[new File(["voucher"],"voucher.png",{type:"image/png"})]}});
    fireEvent.click(screen.getByRole("button",{name:"帳票を登録"}));
    expect(await screen.findByRole("alert")).toHaveTextContent(/^帳票は登録しました。ファイルは保存できませんでした。登録欄でファイルを選び直してください$/);
    expect(api.createVoucher).toHaveBeenCalledTimes(1);
  });
});
