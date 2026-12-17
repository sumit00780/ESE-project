import React from "react";
import "../styles/visualizer.css";

function getPreviousSegState(events, currentStep, varName) {
  if (currentStep <= 0 || !events[currentStep - 1]) return { tree: null, lazy: null };
  const vars = events[currentStep - 1]?.variables || {};
  const raw = vars[varName];
  if (Array.isArray(raw)) {
    return {
      tree: raw,
      lazy: Array.isArray(vars.lazy) ? vars.lazy : Array.isArray(vars.lz) ? vars.lz : null,
    };
  }
  if (raw && typeof raw === "object") {
    const arrKey = ["tree", "st", "seg", "segTree", "nodes", "bit"].find((k) =>
      Array.isArray(raw[k])
    );
    const lazyKey = ["lazy", "lz"].find((k) => Array.isArray(raw[k]));
    return {
      tree: arrKey ? raw[arrKey] : null,
      lazy: lazyKey ? raw[lazyKey] : null,
    };
  }
  return { tree: null, lazy: null };
}

function layoutSegTree(tree, lazy) {
  const maxIdx = Math.min(tree.length - 1, 31);
  if (maxIdx < 1) return { nodes: [], edges: [], width: 340, height: 150 };

  let lastNonZero = maxIdx;
  while (lastNonZero > 1 && (tree[lastNonZero] == null || tree[lastNonZero] === 0) && (!lazy || !lazy[lastNonZero])) {
    lastNonZero--;
  }
  const activeCount = Math.max(lastNonZero, Math.min(maxIdx, 7));
  const maxDepth = Math.floor(Math.log2(activeCount));
  const slots = Math.pow(2, maxDepth);
  const width = Math.max(380, slots * 70 + 40);
  const height = (maxDepth + 1) * 80 + 36;

  const nodes = [];
  const edges = [];
  const coords = {};

  for (let idx = 1; idx <= activeCount; idx++) {
    const level = Math.floor(Math.log2(idx));
    const levelStart = Math.pow(2, level);
    const posInLevel = idx - levelStart;
    const countInLevel = levelStart;
    const x = ((posInLevel + 0.5) / countInLevel) * (width - 40) + 20;
    const y = level * 80 + 40;
    coords[idx] = { x, y };
    nodes.push({
      idx,
      val: tree[idx],
      lazyVal: lazy && idx < lazy.length ? lazy[idx] : 0,
      x,
      y,
      level,
    });
    if (idx > 1) {
      const parentIdx = Math.floor(idx / 2);
      if (coords[parentIdx]) {
        edges.push({ from: coords[parentIdx], to: { x, y }, isLeft: idx % 2 === 0 });
      }
    }
  }

  return { nodes, edges, width, height };
}

function SegmentTreeVisualizer({
  data,
  events = [],
  currentStep = 0,
  allVariables = {},
}) {
  const seg = data?.segTree;
  if (!data || !seg || !Array.isArray(seg.tree) || seg.tree.length === 0) {
    return <div className="visualizerEmpty">No segment / Fenwick tree data available.</div>;
  }

  const { kind, tree, lazy } = seg;
  const prev = getPreviousSegState(events, currentStep, data.name);
  const changedTree = new Set();
  const changedLazy = new Set();

  tree.forEach((v, idx) => {
    if (prev.tree && prev.tree[idx] !== v) changedTree.add(idx);
  });
  if (lazy && prev.lazy) {
    lazy.forEach((v, idx) => {
      if (prev.lazy[idx] !== v) changedLazy.add(idx);
    });
  }

  const activeNodeIdx = allVariables.node ?? allVariables.idx ?? allVariables.i ?? null;
  const queryRange =
    allVariables.l != null && allVariables.r != null
      ? `[${allVariables.l}..${allVariables.r}]`
      : allVariables.start != null && allVariables.end != null
        ? `[${allVariables.start}..${allVariables.end}]`
        : null;

  if (kind === "fenwick") {
    return (
      <div className="arrayVisualizer">
        <div className="visualizerHeader">
          <div>
            <h3>Fenwick Tree (Binary Indexed Tree)</h3>
            <span className="visualizerVariableName">
              Variable: <code>{data.name}</code> · 1-indexed prefix sums (LSB jumps)
            </span>
          </div>
          <div className="arrayMetadata">Size: {tree.length - 1}</div>
        </div>

        <div className="dsuMiniCells">
          {tree.slice(1).map((val, offset) => {
            const idx = offset + 1;
            const lsb = idx & -idx;
            const rangeStart = idx - lsb + 1;
            const isActive = activeNodeIdx === idx;
            const isChanged = changedTree.has(idx);
            return (
              <div
                key={idx}
                className={`dsuMiniCell ${isActive ? "isActive" : ""} ${isChanged ? "isChanged" : ""}`}
              >
                <span className="dsuCellVal">{val}</span>
                <span className="dsuCellIdx">
                  bit[{idx}] [{rangeStart}..{idx}]
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  const { nodes, edges, width, height } = layoutSegTree(tree, lazy);

  return (
    <div className="arrayVisualizer">
      <div className="visualizerHeader">
        <div>
          <h3>Segment Tree{lazy ? " (with Lazy Propagation)" : ""}</h3>
          <span className="visualizerVariableName">
            Variable: <code>{data.name}</code> · 1-indexed node hierarchy
            {queryRange ? ` · Active range ${queryRange}` : ""}
          </span>
        </div>
        <div className="arrayMetadata">
          Nodes: {nodes.length}{lazy ? " · Lazy enabled" : ""}
        </div>
      </div>

      {(changedTree.size > 0 || changedLazy.size > 0 || activeNodeIdx != null) && (
        <div className="llActionStrip">
          {activeNodeIdx != null && (
            <span className="llActionPill move">Active node idx = {String(activeNodeIdx)}</span>
          )}
          {[...changedTree].map((idx) => (
            <span key={`t-${idx}`} className="llActionPill connect">
              tree[{idx}]: {prev.tree?.[idx]} → {tree[idx]}
            </span>
          ))}
          {[...changedLazy].map((idx) => (
            <span key={`l-${idx}`} className="llActionPill new">
              lazy[{idx}]: {prev.lazy?.[idx]} → {lazy[idx]}
            </span>
          ))}
        </div>
      )}

      <div className="svgCanvasScroll" style={{ marginBottom: 10 }}>
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="dsSvgCanvas"
          role="img"
          aria-label="Segment tree visualization"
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
            const isActive = activeNodeIdx === node.idx;
            const isChanged = changedTree.has(node.idx);
            const hasLazy = node.lazyVal != null && node.lazyVal !== 0;

            return (
              <g key={node.idx} transform={`translate(${node.x}, ${node.y})`}>
                <circle
                  r={21}
                  className={`dsSvgNode ${node.idx === 1 ? "isRoot" : ""} ${
                    isActive ? "isActive" : ""
                  } ${isChanged ? "dsuNodeUpdated" : ""}`}
                />
                <text y="3" textAnchor="middle" className="dsSvgNodeText">
                  {String(node.val)}
                </text>
                <text y="-26" textAnchor="middle" className="dsSvgTag">
                  [{node.idx}]
                </text>
                {hasLazy && (
                  <text y="33" textAnchor="middle" className="segLazyTag">
                    lazy:{node.lazyVal}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      <div className="dsuArraysGrid">
        <div className="dsuArrayBlock">
          <h4>Segment Array (1-indexed)</h4>
          <div className="dsuMiniCells">
            {nodes.map((node) => (
              <div
                key={node.idx}
                className={`dsuMiniCell ${activeNodeIdx === node.idx ? "isActive" : ""} ${
                  changedTree.has(node.idx) ? "isChanged" : ""
                }`}
              >
                <span className="dsuCellVal">{node.val}</span>
                <span className="dsuCellIdx">[{node.idx}]</span>
              </div>
            ))}
          </div>
        </div>

        {lazy && (
          <div className="dsuArrayBlock">
            <h4>Pending Lazy Updates</h4>
            <div className="dsuMiniCells">
              {nodes.map((node) => (
                <div
                  key={node.idx}
                  className={`dsuMiniCell ${changedLazy.has(node.idx) ? "isRankChanged" : ""} ${
                    node.lazyVal !== 0 && node.lazyVal != null ? "isActive" : ""
                  }`}
                >
                  <span className="dsuCellVal">{node.lazyVal ?? 0}</span>
                  <span className="dsuCellIdx">lazy[{node.idx}]</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default SegmentTreeVisualizer;
