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
export default function Import({ importPurchaseEnabled = false }: { importPurchaseEnabled?: boolean }) {
  const [kind, setKind] = useState("sales");
  const [headers, setHeaders] = useState<string[]>([]);
  const [csv, setCsv] = useState("");
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [supported, setSupported] = useState(false);
  const [reading, setReading] = useState(false);
  const [result, setResult] = useState<ImportResult>();
  const [fileName, setFileName] = useState("");
  const latestReader = useRef<FileReader | null>(null);
  const onFile = (file: File) => {
    setFileName(file.name);
    setCsv("");
    setHeaders([]);
    setSupported(false);
    setReading(true);
    const reader = new FileReader();
    latestReader.current = reader;
    reader.onload = () => {
      if (latestReader.current !== reader) return;
      const text = decodeImportBytes(new Uint8Array(reader.result as ArrayBuffer));
      setCsv(text);
      setHeaders(csvRows(text).headers);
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
  return <ImportPresentation kind={kind} headers={headers} mapping={mapping} result={result} fileName={fileName} importPurchaseEnabled={importPurchaseEnabled} canRun={canRun} reading={reading} onKind={setKind} onFile={onFile} onMapping={(key, value) => setMapping((current) => ({ ...current, [key]: value }))} onRun={async () => { if (canRun) setResult(await submitImport(kind, csv, kind === "purchase" ? {} : mapping)); }} />;
}
