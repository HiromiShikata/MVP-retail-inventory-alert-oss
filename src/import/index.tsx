import { useRef, useState } from "react";
import { api } from "../api/client";
import { csvRows } from "../server/domain/types";
import { decodeImportBytes, detectImportFormat, parseCsvRecords } from "../server/domain/salesImport";
import ImportPresentation, { validateImportMapping, type ImportResult } from "./adapter/presentation";
export { validateImportMapping } from "./adapter/presentation";
const serverMappingKeys = { JAN: "jan", 店舗: "store", 日付: "date", 数量: "quantity", 在庫数: "onHand", 実在庫数: "countedQuantity", 棚卸日: "countedOn" } as const;
export const submitImport = (kind: string, csv: string, mapping: Record<string, number | string>) => {
  const serverMapping = Object.fromEntries(Object.entries(mapping).flatMap(([key, value]) => { const serverKey = serverMappingKeys[key as keyof typeof serverMappingKeys]; return serverKey ? [[serverKey, value]] : []; }));
  return api.importCsv(kind === "売上" ? "sales" : kind === "在庫" ? "stock" : kind, csv, serverMapping);
};
const keepMappingOnHeaders = (mapping: Record<string, string>, headers: string[]) => Object.fromEntries(Object.entries(mapping).filter(([, header]) => headers.includes(header)));
export default function Import({ importPurchaseEnabled = false }: { importPurchaseEnabled?: boolean }) {
  const [kind, setKind] = useState("sales");
  const [headers, setHeaders] = useState<string[]>([]);
  const [csv, setCsv] = useState("");
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [supported, setSupported] = useState(false);
  const [reading, setReading] = useState(false);
  const [running, setRunning] = useState(false);
  const [failed, setFailed] = useState(false);
  const [result, setResult] = useState<ImportResult>();
  const [fileName, setFileName] = useState("");
  const latestReader = useRef<FileReader | null>(null);
  const latestImportRun = useRef(0);
  const onKind = (nextKind: string) => {
    latestImportRun.current += 1;
    setKind(nextKind);
    setResult(undefined);
    setFailed(false);
  };
  const onFile = (file: File) => {
    latestImportRun.current += 1;
    setFileName(file.name);
    setCsv("");
    setHeaders([]);
    setSupported(false);
    setResult(undefined);
    setFailed(false);
    setReading(true);
    const reader = new FileReader();
    latestReader.current = reader;
    reader.onload = () => {
      if (latestReader.current !== reader) return;
      const text = decodeImportBytes(new Uint8Array(reader.result as ArrayBuffer));
      const nextHeaders = csvRows(text).headers;
      setCsv(text);
      setHeaders(nextHeaders);
      setMapping((current) => keepMappingOnHeaders(current, nextHeaders));
      setSupported(detectImportFormat(parseCsvRecords(text)) !== null);
      setReading(false);
    };
    reader.onerror = () => {
      if (latestReader.current !== reader) return;
      console.error("Failed to read import file");
      setReading(false);
    };
    reader.readAsArrayBuffer(file);
  };
  const canRun = csv !== "" && (supported || validateImportMapping(mapping, kind));
  const onRun = async () => {
    if (!canRun || running) return;
    setResult(undefined);
    setFailed(false);
    setRunning(true);
    const importRun = ++latestImportRun.current;
    try {
      const importResult = await submitImport(kind, csv, kind === "purchase" ? {} : mapping);
      if (latestImportRun.current === importRun) setResult(importResult);
    } catch (error) {
      console.error("Failed to import CSV", error);
      if (latestImportRun.current === importRun) setFailed(true);
    } finally {
      setRunning(false);
    }
  };
  return <ImportPresentation kind={kind} headers={headers} mapping={mapping} result={result} fileName={fileName} importPurchaseEnabled={importPurchaseEnabled} canRun={canRun} reading={reading} running={running} failed={failed} onKind={onKind} onFile={onFile} onMapping={(key, value) => setMapping((current) => ({ ...current, [key]: value }))} onRun={onRun} />;
}
