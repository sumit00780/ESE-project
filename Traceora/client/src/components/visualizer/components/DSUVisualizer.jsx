import React from "react";
import "../styles/visualizer.css";

function extractDsuArrays(variables = {}, varName = "") {
  const target = variables?.[varName];
  if (target && typeof target === "object" && !Array.isArray(target)) {
    const parent = target.parent || target.parents || target.par || target.p;
    const rank = target.rank || target.ranks || target.size || target.sz || [];
    const rankLabel = target.size || target.sz ? "Size" : "Rank";
    if (Array.isArray(parent)) {
      return { parent, rank: Array.isArray(rank) ? rank : [], rankLabel };
    }
  }
  if (variables?.parent && Array.isArray(variables.parent)) {
    const rank = variables.rank || variables.size || [];
    const rankLabel = variables.size ? "Size" : "Rank";
    return {
      parent: variables.parent,
      rank: Array.isArray(rank) ? rank : [],
      rankLabel,
    };
  }
  return null;
}

function buildDsuComponents(parent = []) {
  const n = parent.length;
  const childrenMap = Array.from({ length: n }, () => []);
  const roots = [];

  for (let i = 0; i < n; i++) {
    const p = parent[i];
    if (typeof p !== "number" || p < 0 || p >= n || p === i) {
      roots.push(i);
    } else {
      childrenMap[p].push(i);
    }
  }

  // Fallback if cycle exists mid-mutation
  const visited = new Set();
  const trees = [];

  function buildTree(node) {
    if (visited.has(node)) return null;
    visited.add(node);
    const kids = (childrenMap[node] || [])
      .map((c) => buildTree(c))
      .filter(Boolean);
    return { id: node, children: kids };
  }

  roots.forEach((r) => {
    const tree = buildTree(r);
    if (tree) trees.push(tree);
  });

  for (let i = 0; i < n; i++) {
    if (!visited.has(i)) {
      const tree = buildTree(i);
      if (tree) trees.push(tree);
    }
  }

  // Group node IDs per component
  const componentSets = trees.map((t) => {
    const list = [];
    const collect = (node) => {
      list.push(node.id);
      node.children.forEach(collect);
    };
    collect(t);
    return list.sort((a, b) => a - b);
  });

  return { trees, componentSets, roots: new Set(roots) };
}

function layoutForest(trees) {
  const nodes = [];
  const edges = [];
  let cursorX = 0;
  let maxDepth = 0;

  function assign(node, depth, parentId = null) {
    maxDepth = Math.max(maxDepth, depth);
    if (node.children.length === 0) {
      const x = cursorX * 56 + 34;
      cursorX += 1;
      const y = depth * 68 + 38;
      const entry = { id: node.id, x, y, depth, parentId };
      nodes.push(entry);
      return entry;
    }

    const childEntries = node.children.map((c) => assign(c, depth + 1, node.id));
    const minX = childEntries[0].x;
    const maxX = childEntries[childEntries.length - 1].x;
    const x = (minX + maxX) / 2;
    const y = depth * 68 + 38;
    const entry = { id: node.id, x, y, depth, parentId };
    nodes.push(entry);

    childEntries.forEach((ce) => {
      // Directed parent pointer: child -> parent
      edges.push({
        fromId: ce.id,
        toId: node.id,
        x1: ce.x,
        y1: ce.y,
        x2: x,
        y2: y,
      });
    });

    return entry;
  }

  trees.forEach((tree, idx) => {
    if (idx > 0) cursorX += 0.55; // visual spacing between separate components
    assign(tree, 0, null);
  });

  const width = Math.max(380, Math.ceil(cursorX * 56 + 34));
  const height = Math.max(150, (maxDepth + 1) * 68 + 26);
  return { nodes, edges, width, height };
}

function extractDsuOperationContext(events = [], currentStep = 0) {
  const stack = [];
  const limit = Math.min(currentStep, events.length - 1);

  for (let i = 0; i <= limit; i++) {
    const ev = events[i];
    if (!ev) continue;
    if (ev.type === "call" && ev.callId != null) {
      stack.push({
        callId: ev.callId,
        fn: ev.function || "",
        args: ev.arguments || {},
        vars: ev.variables || {},
      });
    } else if (ev.type === "return" && ev.callId != null) {
      for (let j = stack.length - 1; j >= 0; j--) {
        if (stack[j].callId === ev.callId) {
          stack.splice(j, 1);
          break;
        }
      }
    } else if (ev.callId != null) {
      const top = stack.find((f) => f.callId === ev.callId);
      if (top && ev.variables) top.vars = ev.variables;
    }
  }

  const curEv = events[currentStep];
  const dsuStack = stack.filter((f) =>
    /(^|\.)(DSU|find|union|unite|connected|new DSU)$/i.test(f.fn)
  );

  // Extract active find(x) path compression chain from stack
  const findPath = dsuStack
    .filter((f) => /(^|\.)find$/i.test(f.fn) && typeof f.args?.x === "number")
    .map((f) => f.args.x);

  const activeUnion = [...dsuStack].reverse().find((f) => /(^|\.)union|unite$/i.test(f.fn));
  const activeConnected = [...dsuStack].reverse().find((f) => /(^|\.)connected$/i.test(f.fn));
  const activeFind = [...dsuStack].reverse().find((f) => /(^|\.)find$/i.test(f.fn));

  return {
    activeOp: activeUnion || activeConnected || activeFind || dsuStack[dsuStack.length - 1] || null,
    activeUnion,
    activeConnected,
    activeFind,
    findPath: new Set(findPath),
    currentReturn: curEv?.type === "return" ? { fn: curEv.function, value: curEv.returnValue } : null,
  };
}

function DSUVisualizer({ data, events = [], currentStep = 0 }) {
  const curVars = events[currentStep]?.variables || {};
  const prevVars = currentStep > 0 ? (events[currentStep - 1]?.variables || {}) : {};

  const curDsu =
    extractDsuArrays(curVars, data?.name) ||
    data?.dsu || { parent: [], rank: [], rankLabel: "Rank" };
  const prevDsu = extractDsuArrays(prevVars, data?.name);

  const { parent = [], rank = [], rankLabel = "Rank" } = curDsu;
  const prevParent = prevDsu?.parent || [];
  const prevRank = prevDsu?.rank || [];

  const { trees, componentSets, roots } = buildDsuComponents(parent);
  const forest = layoutForest(trees);
  const opCtx = extractDsuOperationContext(events, currentStep);

  const changedParentIdx = new Set();
  const changedRankIdx = new Set();
  parent.forEach((v, i) => {
    if (prevDsu && prevParent[i] !== v) changedParentIdx.add(i);
  });
  rank.forEach((v, i) => {
    if (prevDsu && prevRank[i] !== v) changedRankIdx.add(i);
  });

  const unionVars = opCtx.activeUnion?.vars || {};
  const rootX = unionVars.rootX;
  const rootY = unionVars.rootY;

  return (
    <div className="arrayVisualizer">
      <div className="visualizerHeader">
        <div>
          <h3>Disjoint Set Union (Union-Find)</h3>
          <span className="visualizerVariableName">
            <code>{data?.name || "DSU"}</code> · {parent.length} elements ·{" "}
            <strong>{componentSets.length}</strong> component(s)
          </span>
        </div>

        <div className="arrayMetadata">
          Components: {componentSets.length}
        </div>
      </div>

      {/* Operation Inspector */}
      <div className="dsuOperationBox">
        <div className="dsuOpHeader">
          <strong>Operation Inspector</strong>
          {opCtx.activeOp ? (
            <span className="dsuOpBadge">
              {opCtx.activeOp.fn}(
              {Object.entries(opCtx.activeOp.args || {})
                .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
                .join(", ")}
              )
            </span>
          ) : (
            <span className="dsuOpMuted">Idle / main scope</span>
          )}
        </div>

        <div className="dsuOpDetails">
          {opCtx.activeUnion && (
            <div className="dsuDetailLine">
              <span>
                union({opCtx.activeUnion.args?.x}, {opCtx.activeUnion.args?.y})
              </span>
              {rootX !== undefined && <span>rootX = <strong>{rootX}</strong> (rank {rank[rootX] ?? "?"})</span>}
              {rootY !== undefined && <span>rootY = <strong>{rootY}</strong> (rank {rank[rootY] ?? "?"})</span>}
            </div>
          )}

          {opCtx.findPath.size > 0 && (
            <div className="dsuDetailLine">
              <span>find() compression path:</span>
              <strong>{[...opCtx.findPath].join(" → ")}</strong>
            </div>
          )}

          {changedParentIdx.size > 0 && (
            <div className="dsuDetailLine isHighlight">
              {[...changedParentIdx].map((idx) => (
                <span key={idx}>
                  parent[{idx}]: {prevParent[idx]} → <strong>{parent[idx]}</strong>
                </span>
              ))}
            </div>
          )}

          {changedRankIdx.size > 0 && (
            <div className="dsuDetailLine isRank">
              {[...changedRankIdx].map((idx) => (
                <span key={idx}>
                  {rankLabel.toLowerCase()}[{idx}]: {prevRank[idx]} → <strong>{rank[idx]}</strong>
                </span>
              ))}
            </div>
          )}

          {opCtx.currentReturn && /(connected|find)$/i.test(opCtx.currentReturn.fn) && (
            <div className="dsuDetailLine isReturn">
              <span>
                {opCtx.currentReturn.fn}() returned{" "}
                <strong>{JSON.stringify(opCtx.currentReturn.value)}</strong>
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Component Sets */}
      <div className="dsuComponentsRow">
        {componentSets.map((comp, idx) => (
          <span key={idx} className="dsuCompChip">
            Set {idx + 1}: {"{"}{comp.join(", ")}{"}"}
          </span>
        ))}
      </div>

      {/* Forest Graph View */}
      <div className="svgCanvasScroll" style={{ marginBottom: 12 }}>
        <svg
          width={forest.width}
          height={forest.height}
          viewBox={`0 0 ${forest.width} ${forest.height}`}
          className="dsSvgCanvas"
          role="img"
          aria-label="DSU Forest visualization"
        >
          <defs>
            <marker
              id="dsuParentArrow"
              markerWidth="7"
              markerHeight="7"
              refX="22"
              refY="3"
              orient="auto"
            >
              <path d="M0,0 L0,6 L7,3 z" className="dsSvgArrowFill" />
            </marker>
            <marker
              id="dsuNewArrow"
              markerWidth="7"
              markerHeight="7"
              refX="22"
              refY="3"
              orient="auto"
            >
              <path d="M0,0 L0,6 L7,3 z" className="llMarkerNew" />
            </marker>
          </defs>

          {forest.edges.map((e) => {
            const isUpdatedEdge = changedParentIdx.has(e.fromId);
            const isCompressedPath =
              opCtx.findPath.has(e.fromId) || opCtx.findPath.has(e.toId);
            return (
              <line
                key={`${e.fromId}-${e.toId}`}
                x1={e.x1}
                y1={e.y1}
                x2={e.x2}
                y2={e.y2}
                className={`dsSvgEdge ${
                  isUpdatedEdge
                    ? "dsuEdgeNew"
                    : isCompressedPath
                      ? "dsuEdgePath"
                      : ""
                }`}
                markerEnd={isUpdatedEdge ? "url(#dsuNewArrow)" : "url(#dsuParentArrow)"}
              />
            );
          })}

          {forest.nodes.map((n) => {
            const isRoot = roots.has(n.id);
            const inFindPath = opCtx.findPath.has(n.id);
            const isUpdated = changedParentIdx.has(n.id) || changedRankIdx.has(n.id);
            const isUnionRoot = n.id === rootX || n.id === rootY;

            return (
              <g key={n.id} transform={`translate(${n.x}, ${n.y})`}>
                <circle
                  r={18}
                  className={`dsSvgNode ${isRoot ? "isRoot" : ""} ${
                    inFindPath ? "isFrontier" : ""
                  } ${isUnionRoot ? "isActive" : ""} ${
                    isUpdated ? "dsuNodeUpdated" : ""
                  }`}
                />
                <text y="4" textAnchor="middle" className="dsSvgNodeText">
                  {n.id}
                </text>
                {isRoot && (
                  <text y="-23" textAnchor="middle" className="dsSvgTag">
                    ROOT
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Parent & Rank Arrays */}
      <div className="dsuArraysGrid">
        <div className="dsuArrayBlock">
          <h4>Parent Array</h4>
          <div className="dsuMiniCells">
            {parent.map((val, idx) => (
              <div
                key={idx}
                className={`dsuMiniCell ${
                  changedParentIdx.has(idx) ? "isChanged" : ""
                } ${opCtx.findPath.has(idx) ? "isActive" : ""}`}
              >
                <span className="dsuCellVal">{val}</span>
                <span className="dsuCellIdx">[{idx}]</span>
              </div>
            ))}
          </div>
        </div>

        {rank.length > 0 && (
          <div className="dsuArrayBlock">
            <h4>{rankLabel} Array</h4>
            <div className="dsuMiniCells">
              {rank.map((val, idx) => (
                <div
                  key={idx}
                  className={`dsuMiniCell ${
                    changedRankIdx.has(idx) ? "isRankChanged" : ""
                  }`}
                >
                  <span className="dsuCellVal">{val}</span>
                  <span className="dsuCellIdx">[{idx}]</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default DSUVisualizer;
