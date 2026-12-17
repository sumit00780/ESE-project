import React from "react";
import "../styles/visualizer.css";

function extractPairFields(item) {
  if (!item || typeof item !== "object" || Array.isArray(item)) return null;
  const node = item.node ?? item.to ?? item.v ?? item.vertex ?? item.neighbor ?? item.id;
  const dist = item.distance ?? item.dist ?? item.weight ?? item.w ?? item.cost ?? item.priority ?? item.val;
  if (node !== undefined && dist !== undefined) {
    return { node, dist };
  }
  return null;
}

function formatHeapValue(item) {
  if (item === null || item === undefined) return "null";
  const pair = extractPairFields(item);
  if (pair) {
    return `(${pair.node}, d=${pair.dist})`;
  }
  if (typeof item === "object") {
    const entries = Object.entries(item).filter(([k]) => !k.startsWith("__"));
    return `{${entries.map(([k, v]) => `${k}:${v}`).join(",")}}`;
  }
  return String(item);
}

function getPreviousHeapValues(events, currentStep, varName) {
  if (currentStep <= 0 || !events[currentStep - 1]) return null;
  const prevRaw = events[currentStep - 1]?.variables?.[varName];
  if (!prevRaw) return null;
  if (Array.isArray(prevRaw)) return prevRaw;
  if (typeof prevRaw === "object") {
    const candidate =
      prevRaw.values || prevRaw.heap || prevRaw.arr || prevRaw.data || prevRaw.items || prevRaw.elements;
    if (Array.isArray(candidate)) return candidate;
  }
  return null;
}

function layoutBinaryHeapTree(values) {
  if (!Array.isArray(values) || values.length === 0) {
    return { nodes: [], edges: [], width: 320, height: 140 };
  }
  const capped = values.slice(0, 15);
  const maxDepth = Math.floor(Math.log2(capped.length));
  const leafSlots = Math.pow(2, maxDepth);
  const width = Math.max(360, leafSlots * 74 + 40);
  const height = (maxDepth + 1) * 76 + 34;

  const nodes = [];
  const edges = [];
  const coords = {};

  capped.forEach((val, idx) => {
    const level = Math.floor(Math.log2(idx + 1));
    const levelStart = Math.pow(2, level) - 1;
    const posInLevel = idx - levelStart;
    const slotsInLevel = Math.pow(2, level);
    const x = ((posInLevel + 0.5) / slotsInLevel) * (width - 40) + 20;
    const y = level * 76 + 40;
    coords[idx] = { x, y };
    nodes.push({ idx, val, x, y, level });
    if (idx > 0) {
      const parentIdx = Math.floor((idx - 1) / 2);
      edges.push({
        from: coords[parentIdx],
        to: { x, y },
        fromIdx: parentIdx,
        toIdx: idx,
      });
    }
  });

  return { nodes, edges, width, height };
}

function HeapVisualizer({
  data,
  events = [],
  currentStep = 0,
  allVariables = {},
}) {
  if (!data) {
    return <div className="visualizerEmpty">No heap / priority queue data available.</div>;
  }

  const heapInfo = data.heap || { values: [], hasComparator: false, mode: "min" };
  const values = heapInfo.values || [];
  const prevValues = getPreviousHeapValues(events, currentStep, data.name);
  const distSource = allVariables?.dist || allVariables?.distances || null;

  const isOutdatedEntry = (item) => {
    const pair = extractPairFields(item);
    if (!pair || !distSource || typeof distSource !== "object") return false;
    const best = Array.isArray(distSource) ? distSource[Number(pair.node)] : distSource[pair.node];
    return typeof best === "number" && typeof pair.dist === "number" && pair.dist > best;
  };

  let opSummary = values.length === 0 ? "Empty priority queue" : `Top: ${formatHeapValue(values[0])}`;
  if (prevValues) {
    if (values.length > prevValues.length) {
      const prevSet = new Set(prevValues.map((v) => JSON.stringify(v)));
      const added = values.find((v) => !prevSet.has(JSON.stringify(v)));
      opSummary = added !== undefined ? `Enqueued ${formatHeapValue(added)}` : `Enqueued (+${values.length - prevValues.length})`;
    } else if (values.length < prevValues.length) {
      opSummary = `Polled root ${formatHeapValue(prevValues[0])}`;
    } else if (JSON.stringify(values) !== JSON.stringify(prevValues)) {
      opSummary = "Heapified / reordered";
    }
  }

  const prevSet = prevValues ? new Set(prevValues.map((v) => JSON.stringify(v))) : new Set();
  const { nodes, edges, width, height } = layoutBinaryHeapTree(values);

  return (
    <div className="arrayVisualizer">
      <div className="visualizerHeader">
        <div>
          <h3>Heap / Priority Queue Visualizer</h3>
          <span className="visualizerVariableName">
            Variable: <code>{data.name}</code> ·{" "}
            {heapInfo.hasComparator ? "Custom Comparator" : heapInfo.mode === "max" ? "Max-Heap" : "Min-Heap"}
          </span>
        </div>

        <div className="arrayMetadata">
          Size: {values.length} · Root: {values.length > 0 ? formatHeapValue(values[0]) : "empty"}
        </div>
      </div>

      <div className="llActionStrip">
        <span className={`llActionPill ${prevValues && values.length > prevValues.length ? "connect" : prevValues && values.length < prevValues.length ? "disconnect" : "move"}`}>
          {opSummary}
        </span>
        {values.some(isOutdatedEntry) && (
          <span className="llActionPill disconnect">
            Contains outdated queue entry (&gt; best dist)
          </span>
        )}
      </div>

      {values.length === 0 ? (
        <div className="visualizerEmpty">Priority Queue / Heap is currently empty.</div>
      ) : (
        <>
          <div className="svgCanvasScroll" style={{ marginBottom: 10 }}>
            <svg
              width={width}
              height={height}
              viewBox={`0 0 ${width} ${height}`}
              className="dsSvgCanvas"
              role="img"
              aria-label="Binary Heap tree visualization"
            >
              {edges.map((e, i) => (
                <line
                  key={i}
                  x1={e.from.x}
                  y1={e.from.y}
                  x2={e.to.x}
                  y2={e.to.y}
                  className="dsSvgEdge"
                />
              ))}

              {nodes.map((node) => {
                const label = formatHeapValue(node.val);
                const isRoot = node.idx === 0;
                const stale = isOutdatedEntry(node.val);
                const isNew = prevValues && !prevSet.has(JSON.stringify(node.val));
                const r = label.length > 6 ? 27 : 22;

                return (
                  <g key={node.idx} transform={`translate(${node.x}, ${node.y})`}>
                    <circle
                      r={r}
                      className={`dsSvgNode ${isRoot ? "isRoot isActive" : ""} ${
                        stale ? "heapNodeStale" : ""
                      } ${isNew && !isRoot ? "dsuNodeUpdated" : ""}`}
                    />
                    <text y="4" textAnchor="middle" className="dsSvgNodeText">
                      {label.length > 10 ? `${label.slice(0, 9)}…` : label}
                    </text>
                    {isRoot && (
                      <text y={-(r + 6)} textAnchor="middle" className="dsSvgTag">
                        TOP
                      </text>
                    )}
                    {stale && (
                      <text y={r + 12} textAnchor="middle" className="heapStaleTag">
                        stale
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="dsuArrayBlock">
            <h4>Heap Array Order (Index 0 = Top Priority)</h4>
            <div className="dsuMiniCells">
              {values.map((item, idx) => {
                const stale = isOutdatedEntry(item);
                const isNew = prevValues && !prevSet.has(JSON.stringify(item));
                return (
                  <div
                    key={idx}
                    className={`dsuMiniCell ${idx === 0 ? "isActive" : ""} ${
                      isNew ? "isChanged" : ""
                    } ${stale ? "heapCellStale" : ""}`}
                  >
                    <span className="dsuCellVal">{formatHeapValue(item)}</span>
                    <span className="dsuCellIdx">
                      [{idx}]{stale ? " stale" : idx === 0 ? " top" : ""}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default HeapVisualizer;
