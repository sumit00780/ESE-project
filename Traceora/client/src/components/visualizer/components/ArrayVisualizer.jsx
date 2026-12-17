import React from "react";
import "../styles/visualizer.css";
import {
  computeLinearStructureHistory,
  extractIndexPointers,
} from "../engine/diffTraceState";

function formatValue(value) {
  if (value === null) return "null";
  if (typeof value === "number" && (value >= 1e9 || value <= -1e9)) {
    return value > 0 ? "∞" : "-∞";
  }
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function ArrayVisualizer({
  data,
  selectedIndex = -1,
  events = [],
  currentStep = 0,
  allVariables = {},
}) {
  if (!data || (data.type !== "array" && data.type !== "set")) {
    return (
      <div className="visualizerEmpty">
        No array data available.
      </div>
    );
  }

  const elements = data.elements || [];
  const is2D = elements.length > 0 && elements.every((el) => Array.isArray(el.value));
  const isAllNumeric =
    !is2D &&
    elements.length > 1 &&
    elements.every((el) => typeof el.value === "number" && Number.isFinite(el.value));

  const history = computeLinearStructureHistory(
    events,
    currentStep,
    data.name,
    "array"
  );
  const pointers = extractIndexPointers(allVariables, elements.length);

  const swappedSet = new Set(history.swappedPairs.flat());
  const movedSet = new Set(history.movedIndices);

  const numericVals = isAllNumeric
    ? elements.map((e) => e.value).filter((v) => Math.abs(v) < 1e9)
    : [];
  const maxVal = numericVals.length ? Math.max(...numericVals.map((v) => Math.abs(v)), 1) : 1;

  const getSwapDirectionClass = (idx) => {
    for (const [a, b] of history.swappedPairs) {
      if (idx === a) return "swapMoveRight";
      if (idx === b) return "swapMoveLeft";
    }
    return "";
  };

  return (
    <div className="arrayVisualizer">
      <div className="visualizerHeader">
        <div>
          <h3>{data.type === "set" ? "Set Visualizer" : "Array & Sorting Visualizer"}</h3>
          <span className="visualizerVariableName">
            Variable: <code>{data.name}</code>
            {history.lastAction ? ` — ${history.lastAction}` : ""}
          </span>
        </div>

        <div className="arrayMetadata">
          Length: {elements.length}
        </div>
      </div>

      {history.swappedPairs.length > 0 && (
        <div className="swapBanner">
          <span>⇄ Position Swap Detected:</span>
          {history.swappedPairs.map(([a, b], i) => (
            <strong key={i}>
              index {a} ↔ index {b}
            </strong>
          ))}
        </div>
      )}

      {elements.length === 0 ? (
        <div className="visualizerEmpty">
          This {data.type === "set" ? "set" : "array"} is empty.
        </div>
      ) : is2D ? (
        <div className="matrixGrid">
          {elements.map((row) => (
            <div className="matrixRow" key={row.index}>
              <span className="matrixRowIndex">[{row.index}]</span>
              {row.value.map((cell, colIdx) => (
                <div className="matrixCell" key={colIdx}>
                  <span className="matrixCellValue">{formatValue(cell)}</span>
                  <span className="matrixCellCoord">{row.index},{colIdx}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <>
          {isAllNumeric && (
            <div className="sortingBarsContainer" aria-label="Sorting bar visualization">
              {elements.map((element) => {
                const ratio = Math.max(12, Math.round((Math.abs(element.value) / maxVal) * 100));
                const isSwapped = swappedSet.has(element.index);
                const isChanged = history.changedIndices.includes(element.index);
                const hasPointer = (pointers[element.index] || []).length > 0;
                return (
                  <div className="sortingBarSlot" key={element.index}>
                    <span className="sortingBarValue">{element.value}</span>
                    <div
                      className={`sortingBar ${
                        isSwapped
                          ? "isSwapped"
                          : isChanged
                            ? "isChanged"
                            : hasPointer
                              ? "isPointed"
                              : ""
                      } ${getSwapDirectionClass(element.index)}`}
                      style={{ height: `${ratio}px` }}
                    />
                  </div>
                );
              })}
            </div>
          )}

          <div className="arrayElements">
            {elements.map((element) => {
              const isSwapped = swappedSet.has(element.index);
              const isMoved = movedSet.has(element.index);
              const isChanged = history.changedIndices.includes(element.index);
              const isSelected = selectedIndex === element.index;
              const ptrNames = pointers[element.index] || [];

              return (
                <div className="arrayElementSlot" key={element.index}>
                  {ptrNames.length > 0 && (
                    <div className="arrayPointerRow">
                      {ptrNames.map((p) => (
                        <span className="arrayPointerTag" key={p}>{p}</span>
                      ))}
                    </div>
                  )}

                  <div
                    className={`arrayElement ${
                      isSelected ? "arrayElementActive" : ""
                    } ${
                      isSwapped
                        ? "arrayElementSwapped"
                        : isMoved || isChanged
                          ? "arrayElementChanged"
                          : ""
                    } ${getSwapDirectionClass(element.index)}`}
                  >
                    <div className="arrayElementValue">
                      {formatValue(element.value)}
                    </div>

                    <div className="arrayElementIndex">
                      [{element.index}]
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {history.operations.length > 1 && (
            <div className="dsInlineHistory">
              {history.operations.slice(-5).map((op, i) => (
                <span key={i} className="dsHistoryChip">
                  S{op.step}: {op.action}
                </span>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default ArrayVisualizer;
