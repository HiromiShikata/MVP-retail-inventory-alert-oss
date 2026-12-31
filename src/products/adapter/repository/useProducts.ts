import { useEffect,useState } from "react"; import { api } from "../../../api/client"; import type { Product } from "../../../server/domain/types";
export const useProducts=()=>{const [rows,setRows]=useState<Product[]>([]);useEffect(()=>{api.products().then(setRows)},[]);return {rows,setRows};};
