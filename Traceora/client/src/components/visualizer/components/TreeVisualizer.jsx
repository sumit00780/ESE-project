import React from "react";
import "../styles/visualizer.css";
import { extractVisitedAndCurrent } from "../engine/diffTraceState";

function layoutTree(root) {
  if (!root) return { nodes: [], edges: [], width: 320, height: 180 };

  const nodes = [];
  const edges = [];
  let leafX = 0;
  let maxDepth = 0;

  function assign(node, depth) {
    maxDepth = Math.max(maxDepth, depth);
    if (!node.children || node.children.length === 0) {
      const x = leafX * 88 + 56;
      leafX += 1;
      const y = depth * 82 + 44;
      const entry = { ...node, x, y, depth };
      nodes.push(entry);
      return entry;
    }

    const childEntries = node.children.map((c) => assign(c, depth + 1));
    const minX = childEntries[0].x;
    const maxX = childEntries[childEntries.length - 1].x;
    const x = (minX + maxX) / 2;
    const y = depth * 82 + 44;
    const entry = { ...node, x, y, depth };
    nodes.push(entry);

    childEntries.forEach((child) => {
      edges.push({
        fromX: x,
        fromY: y,
        toX: child.x,
        toY: child.y,
        side: child.side || "",
        edgeLabel: child.edgeLabel || "",
      });
    });

    return entry;
  }

  assign(root, 0);
  const width = Math.max(340, leafX * 88 + 40);
  const height = Math.max(180, (maxDepth + 1) * 82 + 24);
  return { nodes, edges, width, height };
}

function formatLabel(label) {
  if (label === null || label === undefined) return "null";
  if (typeof label === "object") return JSON.stringify(label);
  return String(label);
}

function TreeVisualizer({ data, allVariables = {} }) {
  const treeRoot = data?.tree;
  if (!data || !treeRoot) {
    return (
      <div className="visualizerEmpty">
        Tree is empty (null).
      </div>
    );
  }

  const { nodes, edges, width, height } = layoutTree(treeRoot);
  const { visited, active } = extractVisitedAndCurrent(allVariables);

  return (
    <div className="arrayVisualizer">
      <div className="visualizerHeader">
        <div>
          <h3>Tree Visualizer</h3>
          <span className="visualizerVariableName">
            Variable: <code>{data.name}</code> — Root &amp; Leaf Structure
          </span>
        </div>

        <div className="arrayMetadata">
          Nodes: {nodes.length}
        </div>
      </div>

      <div className="svgCanvasScroll">
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="dsSvgCanvas"
          role="img"
          aria-label="Tree visualization"
        >
          {edges.map((e, idx) => (
            <g key={idx}>
              <line
                x1={e.fromX}
                y1={e.fromY}
                x2={e.toX}
                y2={e.toY}
                className="dsSvgEdge"
              />
              {(e.side || e.edgeLabel) && (
                <text
                  x={(e.fromX + e.toX) / 2 + (e.side === "L" ? -10 : 8)}
                  y={(e.fromY + e.toY) / 2}
                  className="dsSvgEdgeLabel"
                >
                  {e.side || e.edgeLabel}
                </text>
              )}
            </g>
          ))}

          {nodes.map((node) => {
            const label = formatLabel(node.label);
            const isActive = active.has(label);
            const isVisited = visited.has(label);
            const isRoot = node.depth === 0;

            return (
              <g key={node.id} transform={`translate(${node.x}, ${node.y})`}>
                <circle
                  r={22}
                  className={`dsSvgNode ${isRoot ? "isRoot" : ""} ${
                    node.isLeaf ? "isLeaf" : ""
                  } ${node.isEnd ? "isTrieEnd" : ""} ${isVisited ? "isVisited" : ""} ${
                    isActive ? "isActive" : ""
                  }`}
                />
                <text y="4" textAnchor="middle" className="dsSvgNodeText">
                  {label.length > 7 ? `${label.slice(0, 6)}…` : label}
                </text>
                {isRoot && (
                  <text y="-28" textAnchor="middle" className="dsSvgTag">
                    ROOT
                  </text>
                )}
                {node.isEnd && (
                  <text y="34" textAnchor="middle" className="dsSvgTag">
                    END
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export default TreeVisualizer;
