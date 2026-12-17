import React from "react";
import "../styles/visualizer.css";

function formatVal(v) {
  if (v === null) return "null";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

function HashTableVisualizer({ data, allVariables = {}, events = [], currentStep = 0 }) {
  if (!data) {
    return <div className="visualizerEmpty">No hash table data available.</div>;
  }

  const prevVars = currentStep > 0 ? (events[currentStep - 1]?.variables || {}) : {};
  const prevRaw = prevVars[data.name];
  const entries = data.hashTable?.entries || [];
  const prevMap = new Map();

  if (prevRaw && typeof prevRaw === "object" && !Array.isArray(prevRaw)) {
    if (Array.isArray(prevRaw.entries)) {
      prevRaw.entries.forEach((item, idx) => {
        const k = Array.isArray(item) ? item[0] : (item?.key ?? idx);
        const v = Array.isArray(item) ? item[1] : (item?.value ?? item);
        prevMap.set(String(k), JSON.stringify(v));
      });
    } else {
      Object.entries(prevRaw).forEach(([k, v]) => {
        if (!k.startsWith("__")) {
          prevMap.set(String(k), JSON.stringify(v));
        }
      });
    }
  }

  const lookupKeys = new Set();
  for (const [k, v] of Object.entries(allVariables || {})) {
    if (/^(key|k|target|query|lookup|word)$/i.test(k) && v != null && typeof v !== "object") {
      lookupKeys.add(String(v));
    }
  }

  return (
    <div className="arrayVisualizer">
      <div className="visualizerHeader">
        <div>
          <h3>Hash Table / Map Visualizer</h3>
          <span className="visualizerVariableName">
            Variable: <code>{data.name}</code>
          </span>
        </div>

        <div className="arrayMetadata">
          Entries: {entries.length}
        </div>
      </div>

      {entries.length === 0 ? (
        <div className="visualizerEmpty">Hash table is currently empty.</div>
      ) : (
        <div className="hashTableGrid">
          {entries.map((entry, idx) => {
            const keyStr = String(entry.key);
            const valJson = JSON.stringify(entry.value);
            const isNew = prevRaw && !prevMap.has(keyStr);
            const isUpdated = prevRaw && prevMap.has(keyStr) && prevMap.get(keyStr) !== valJson;
            const isLookup = lookupKeys.has(keyStr);

            return (
              <div
                key={keyStr}
                className={`hashBucketRow ${isNew ? "isNew" : ""} ${
                  isUpdated ? "isUpdated" : ""
                } ${isLookup ? "isLookup" : ""}`}
              >
                <span className="hashBucketIdx">#{idx}</span>
                <code className="hashKey">{keyStr}</code>
                <span className="hashArrow">→</span>
                <code className="hashVal">{formatVal(entry.value)}</code>
                {isNew && <span className="hashTag new">inserted</span>}
                {isUpdated && <span className="hashTag upd">updated</span>}
                {isLookup && <span className="hashTag hit">lookup</span>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default HashTableVisualizer;
