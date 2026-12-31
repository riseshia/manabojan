import { useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { TableHandle, TableIntent, TableMark } from "../../table/types.ts";
import { markCompact } from "../../ui/device.ts";
import { Table3D } from "../Table3D.tsx";
import { DEMO_CASES, discardStep } from "./scenes.ts";

markCompact();
const initialCase = new URLSearchParams(location.search).get("case") ?? "study";

function Demo() {
  const [name, setName] = useState(initialCase in DEMO_CASES ? initialCase : "study");
  const demo = DEMO_CASES[name]!;
  const [scene, setScene] = useState(demo.scene);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [log, setLog] = useState("");
  const tableRef = useRef<TableHandle>(null);
  const marks = useMemo<TableMark[]>(
    () => [...(selectedKey ? [{ key: selectedKey, kind: "selected" as const }] : []), ...(demo.marks ?? [])],
    [selectedKey, demo],
  );
  const { hand, drawn } = scene.seats.me;
  const selectableKeys = useMemo(
    () => demo.selectableKeys ?? [...hand, ...(drawn ? [drawn] : [])].map((tile) => tile.key),
    [demo, hand, drawn],
  );
  const onIntent = (intent: TableIntent) => {
    const key = intent.kind === "clear" ? null : intent.key;
    setLog(`${JSON.stringify(intent)} ${JSON.stringify(key && tableRef.current?.boxOf(key))}`);
    if (intent.kind === "clear") setSelectedKey(null);
    if (intent.kind !== "select" && intent.kind !== "click") return;
    if (intent.key !== selectedKey) return setSelectedKey(intent.key);
    setScene(discardStep(scene, intent.key));
    setSelectedKey(null);
  };
  const open = (next: string) => {
    setName(next);
    setScene(DEMO_CASES[next]!.scene);
    setSelectedKey(null);
  };
  return (
    <>
      <Table3D ref={tableRef} scene={scene} names={["私", "ハル", "アオイ", "シズ"]} marks={marks} selectableKeys={selectableKeys} onIntent={onIntent} wins={demo.wins} />
      <div style={{ position: "fixed", right: 8, top: 8, display: "grid", gap: 4, justifyItems: "end" }}>
        <select value={name} onChange={(event) => open(event.target.value)}>
          {Object.entries(DEMO_CASES).map(([key, { title }]) => <option key={key} value={key}>{title}</option>)}
        </select>
        <output style={{ font: "11px monospace", color: "#fff8" }}>{log}</output>
      </div>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<Demo />);
