import { Badge } from "./badge";
export const yen=(n:number)=>`¥${Math.round(n).toLocaleString("ja-JP")}`;
export const days=(n:number|null|undefined)=>n==null?"－":`${Math.round(n)}日`;
export const Empty=()=> <p className="py-8 text-center text-muted-foreground">データがありません</p>;
export const statusBadge=(s:string)=><Badge className="whitespace-nowrap" variant={s.includes("未")||s.includes("待")?"secondary":"default"}>{s}</Badge>;
