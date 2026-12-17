import React from "react";
import "../styles/visualizer.css";
import { buildLinkedListViewModel } from "../engine/diffTraceState";

function formatVal(val) {
  if (val === null || val === undefined) return "null";
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
}

function LinkedListVisualizer({
  data,
  events = [],
  currentStep = 0,
}) {
  if (!data) {
    return (
      <div className="visualizerEmpty">
        No linked list data available.
      </div>
    );
  }

  const vm =
    events.length > 0
      ? buildLinkedListViewModel(events, currentStep, data.name)
      : {
          nodes: (data.linkedList?.nodes || []).map((n, i, arr) => ({
            key: `idx:${i}`,
            value: n.value,
            index: i,
            nextKey: i < arr.length - 1 ? `idx:${i + 1}` : null,
            isNewNode: false,
            valueChanged: false,
            linkChanged: false,
            brokeLinkTo: null,
            createdLinkTo: null,
            brokeToNull: false,
            nextTruncated: false,
          })),
          pointersByNode: {},
          nullPointers: [],
          actions: [],
        };

  const { nodes, pointersByNode, nullPointers, actions } = vm;
  const indexByKey = new Map(nodes.map((n, idx) => [n.key, idx]));

  const NODE_W = 86;
  const NODE_H = 50;
  const GAP_X = 44;
  const STEP_X = NODE_W + GAP_X;
  const PAD_X = 16;
  const NODE_TOP = 36;

  // Compute max arc drop below nodes for non-adjacent / reversed links
  let maxArcDrop = 16;
  nodes.forEach((n, fromIdx) => {
    const checkTarget = (tKey) => {
      if (!tKey || !indexByKey.has(tKey)) return;
      const toIdx = indexByKey.get(tKey);
      if (toIdx !== fromIdx + 1) {
        const span = Math.abs(toIdx - fromIdx);
        maxArcDrop = Math.max(maxArcDrop, 28 + Math.min(span, 6) * 8);
      }
    };
    checkTarget(n.nextKey);
    checkTarget(n.brokeLinkTo);
  });

  const stageWidth = Math.max(320, PAD_X * 2 + nodes.length * STEP_X - GAP_X + 20);
  const stageHeight = NODE_TOP + NODE_H + maxArcDrop + 24;

  const getNodeX = (idx) => PAD_X + idx * STEP_X;

  return (
    <div className="arrayVisualizer">
      <div className="visualizerHeader">
        <div>
          <h3>Linked List &amp; Pointer Visualizer</h3>
          <span className="visualizerVariableName">
            Primary: <code>{data.name}</code>
          </span>
        </div>

        <div className="arrayMetadata">
          Active Nodes: {nodes.length}
          {data.linkedList?.isDoubly ? " · Doubly" : ""}
          {data.linkedList?.hasCycle ? " · Circular" : ""}
        </div>
      </div>

      {actions.length > 0 && (
        <div className="llActionStrip">
          {actions.slice(0, 4).map((act, idx) => (
            <span key={idx} className={`llActionPill ${act.kind}`}>
              {act.kind === "disconnect" && "✂ "}
              {act.kind === "connect" && "🔗 "}
              {act.kind === "move" && "➡ "}
              {act.kind === "new" && "+ "}
              {act.text}
            </span>
          ))}
        </div>
      )}

      {nodes.length === 0 ? (
        <div className="visualizerEmpty">Linked list is currently NULL.</div>
      ) : (
        <div className="llStageScroll">
          <div
            className="llStage"
            style={{ width: stageWidth, height: stageHeight }}
          >
            {/* SVG Connections & Disconnections Layer */}
            <svg
              width={stageWidth}
              height={stageHeight}
              className="llEdgesSvg"
              aria-hidden="true"
            >
              <defs>
                <marker
                  id="llArrowNormal"
                  markerWidth="8"
                  markerHeight="8"
                  refX="7"
                  refY="3"
                  orient="auto"
                >
                  <path d="M0,0 L0,6 L7,3 z" className="llMarkerNormal" />
                </marker>
                <marker
                  id="llArrowNew"
                  markerWidth="8"
                  markerHeight="8"
                  refX="7"
                  refY="3"
                  orient="auto"
                >
                  <path d="M0,0 L0,6 L7,3 z" className="llMarkerNew" />
                </marker>
              </defs>

              {/* Broken / Disconnected links from previous step */}
              {nodes.map((n) => {
                if (!n.brokeLinkTo || !indexByKey.has(n.brokeLinkTo)) return null;
                const fromIdx = n.index;
                const toIdx = indexByKey.get(n.brokeLinkTo);
                const x1 =
                  toIdx === fromIdx + 1
                    ? getNodeX(fromIdx) + NODE_W
                    : getNodeX(fromIdx) + NODE_W / 2;
                const y1 =
                  toIdx === fromIdx + 1
                    ? NODE_TOP + NODE_H / 2
                    : NODE_TOP + NODE_H;
                const x2 =
                  toIdx === fromIdx + 1
                    ? getNodeX(toIdx)
                    : getNodeX(toIdx) + NODE_W / 2;
                const y2 = y1;

                if (toIdx === fromIdx + 1) {
                  const midX = (x1 + x2) / 2;
                  const midY = y1;
                  return (
                    <g key={`cut-${n.key}`}>
                      <line
                        x1={x1 + 2}
                        y1={y1}
                        x2={x2 - 2}
                        y2={y2}
                        className="llEdgeBroken"
                      />
                      <circle cx={midX} cy={midY} r={8} className="llCutBadgeBg" />
                      <text
                        x={midX}
                        y={midY + 3.5}
                        textAnchor="middle"
                        className="llCutBadgeText"
                      >
                        ✕
                      </text>
                    </g>
                  );
                }

                const span = Math.abs(toIdx - fromIdx);
                const drop = 24 + Math.min(span, 6) * 8;
                const midX = (x1 + x2) / 2;
                const ctrlY = NODE_TOP + NODE_H + drop;
                return (
                  <g key={`cut-${n.key}`}>
                    <path
                      d={`M ${x1} ${y1} Q ${midX} ${ctrlY} ${x2} ${y2}`}
                      fill="none"
                      className="llEdgeBroken"
                    />
                    <circle cx={midX} cy={(y1 + ctrlY) / 2} r={8} className="llCutBadgeBg" />
                    <text
                      x={midX}
                      y={(y1 + ctrlY) / 2 + 3.5}
                      textAnchor="middle"
                      className="llCutBadgeText"
                    >
                      ✕
                    </text>
                  </g>
                );
              })}

              {/* Active runtime next links */}
              {nodes.map((n) => {
                if (!n.nextKey || !indexByKey.has(n.nextKey)) return null;
                const fromIdx = n.index;
                const toIdx = indexByKey.get(n.nextKey);
                const isNew = Boolean(n.createdLinkTo);

                if (toIdx === fromIdx + 1) {
                  const x1 = getNodeX(fromIdx) + NODE_W;
                  const x2 = getNodeX(toIdx) - 2;
                  const y = NODE_TOP + NODE_H / 2;
                  return (
                    <line
                      key={`edge-${n.key}`}
                      x1={x1}
                      y1={y}
                      x2={x2}
                      y2={y}
                      className={`llEdgeLine ${isNew ? "isNew" : ""}`}
                      markerEnd={isNew ? "url(#llArrowNew)" : "url(#llArrowNormal)"}
                    />
                  );
                }

                // Reversed / jump pointer arc below the row
                const x1 = getNodeX(fromIdx) + NODE_W * 0.65;
                const x2 = getNodeX(toIdx) + NODE_W * 0.35;
                const yEdge = NODE_TOP + NODE_H;
                const span = Math.abs(toIdx - fromIdx);
                const drop = 28 + Math.min(span, 6) * 8;
                const ctrlY = yEdge + drop;
                const midX = (x1 + x2) / 2;

                return (
                  <path
                    key={`edge-${n.key}`}
                    d={`M ${x1} ${yEdge} Q ${midX} ${ctrlY} ${x2} ${yEdge + 3}`}
                    fill="none"
                    className={`llEdgeLine isReversed ${isNew ? "isNew" : ""}`}
                    markerEnd={isNew ? "url(#llArrowNew)" : "url(#llArrowNormal)"}
                  />
                );
              })}
            </svg>

            {/* Node Cards & Pointer Tags */}
            {nodes.map((node) => {
              const x = getNodeX(node.index);
              const ptrs = pointersByNode[node.key] || [];
              const hasActiveMovedPtr = ptrs.some((p) => p.moved);

              return (
                <div
                  key={node.key}
                  className="llNodeSlot"
                  style={{ left: x, top: 0, width: NODE_W }}
                >
                  <div className="llPointerStack">
                    {ptrs.map((p) => (
                      <span
                        key={p.name}
                        className={`llPtrPill ${p.name === data.name ? "isPrimary" : ""} ${
                          p.moved ? "isMoved" : ""
                        }`}
                      >
                        {p.name}
                      </span>
                    ))}
                  </div>

                  <div
                    className={`llNodeCardStage ${
                      node.isNewNode
                        ? "isNew"
                        : node.createdLinkTo || node.brokeToNull
                          ? "isRewired"
                          : hasActiveMovedPtr
                            ? "isActive"
                            : ""
                    }`}
                    style={{ height: NODE_H }}
                  >
                    <div className="llNodeData">{formatVal(node.value)}</div>
                    <div className={`llNodeNextSlot ${node.nextKey === null ? "isNull" : ""}`}>
                      {node.nextKey === null
                        ? node.nextTruncated
                          ? "…"
                          : "∅"
                        : "•"}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {nullPointers.length > 0 && (
        <div className="llNullPointersBar">
          <span>NULL pointers:</span>
          {nullPointers.map((p) => (
            <span
              key={p.name}
              className={`llPtrPill isNull ${p.moved ? "isMoved" : ""}`}
            >
              {p.name} = NULL
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export default LinkedListVisualizer;
