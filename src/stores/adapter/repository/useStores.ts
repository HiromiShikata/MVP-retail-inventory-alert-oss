import { useEffect,useState } from "react"; import { api } from "../../../api/client"; import type { Store } from "../../../server/domain/types";
export const useStores=()=>{const [rows,setRows]=useState<Store[]>([]);useEffect(()=>{api.stores().then(setRows).catch(()=>window.alert("通信に失敗しました"))},[]);return {rows,setRows};};
