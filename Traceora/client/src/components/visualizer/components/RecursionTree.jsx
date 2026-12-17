import React, { useState } from "react";

function buildCallForest(events = [], currentStep = 0) {
  const calls = new Map();

  events.forEach((event, index) => {
    if (event.type === "call" && event.callId != null) {
      calls.set(event.callId, {
        callId: event.callId,
        parentCallId: event.parentCallId ?? null,
        functionName: event.function,
        depth: event.depth || 1,
        arguments: event.arguments || {},
        returnValue: undefined,
        returned: false,
        callIndex: index,
        returnIndex: null,
        children: [],
      });
    }

    if (event.type === "return" && event.callId != null) {
      const call = calls.get(event.callId);
      if (call) {
        call.returnValue = event.returnValue;
        call.returned = true;
        call.returnIndex = index;
      }
    }
  });

  const visibleNodes = [...calls.values()].filter(
    (call) => call.callIndex <= currentStep
  );
  const visibleMap = new Map(visibleNodes.map((n) => [n.callId, n]));
  const roots = [];

  visibleNodes.forEach((node) => {
    node.children = [];
  });

  visibleNodes.forEach((node) => {
    const parent = node.parentCallId != null ? visibleMap.get(node.parentCallId) : null;
    if (parent) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  });

  return { roots, visibleNodes, calls };
}

function layoutCallTree(roots) {
  const positioned = [];
  const edges = [];
  let leafX = 0;
  let maxDepth = 0;

  const NODE_W = 178;
  const NODE_H = 62;
  const GAP_X = 20;
  const GAP_Y = 36;

  function assign(node, depth) {
    maxDepth = Math.max(maxDepth, depth);
    if (node.children.length === 0) {
      const x = leafX * (NODE_W + GAP_X) + 12;
      leafX += 1;
      const y = depth * (NODE_H + GAP_Y) + 12;
      const entry = { node, x, y, depth };
      positioned.push(entry);
      return entry;
    }

    const childEntries = node.children.map((c) => assign(c, depth + 1));
    const minX = childEntries[0].x;
    const maxX = childEntries[childEntries.length - 1].x;
    const x = (minX + maxX) / 2;
    const y = depth * (NODE_H + GAP_Y) + 12;
    const entry = { node, x, y, depth };
    positioned.push(entry);

    childEntries.forEach((ce) => {
      edges.push({
        x1: x + NODE_W / 2,
        y1: y + NODE_H,
        x2: ce.x + NODE_W / 2,
        y2: ce.y,
        returned: ce.node.returned,
        returnIndex: ce.node.returnIndex,
      });
    });

    return entry;
  }

  roots.forEach((r) => assign(r, 0));

  const width = Math.max(340, leafX * (NODE_W + GAP_X) + 16);
  const height = Math.max(140, (maxDepth + 1) * (NODE_H + GAP_Y) + 16);

  return { positioned, edges, width, height, NODE_W, NODE_H, maxDepth };
}

function RecursionTree({ events = [], currentStep = 0, onSelectStep }) {
  const [viewMode, setViewMode] = useState("tree"); // "tree" | "diagram"
  const { roots, visibleNodes, calls } = buildCallForest(events, currentStep);

  if (visibleNodes.length === 0) {
    return (
      <div className="recursionEmpty">
        No function calls recorded up to this step. Run Trace on a function or recursive algorithm to inspect its call tree.
      </div>
    );
  }

  const activeCallId = events[currentStep]?.callId ?? null;
  const maxDepth = visibleNodes.reduce((m, n) => Math.max(m, n.depth || 1), 1);

  const renderIndentedNode = (node, depth = 0) => {
    const isActive = activeCallId === node.callId;
    const hasReturned = node.returned && node.returnIndex <= currentStep;
    const parent = node.parentCallId != null ? calls.get(node.parentCallId) : null;
    const isRecursive = parent && parent.functionName === node.functionName;
    const argPairs = Object.entries(node.arguments || {});
    const argStr = argPairs.map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join(", ");

    return (
      <div className="recBranch" key={node.callId}>
        <button
          type="button"
          onClick={() => onSelectStep && onSelectStep(node.callIndex)}
          className={`recRowCard ${isActive ? "isActive" : ""} ${
            hasReturned ? "isReturned" : "isWaiting"
          }`}
          title={`Jump to Call #${node.callId} (Step ${node.callIndex + 1})`}
        >
          <div className="recRowLeft">
            <span className="recCallId">#{node.callId}</span>
            <code className="recSignature">
              {node.functionName}({argStr})
            </code>
            {isRecursive && <span className="recTag">recursive</span>}
          </div>

          <div className="recRowRight">
            {hasReturned && (
              <span className="recReturnValue">
                → {JSON.stringify(node.returnValue ?? null)}
              </span>
            )}
            <span
              className={`recursionStatusPill ${
                hasReturned ? "returned" : isActive ? "active" : "waiting"
              }`}
            >
              {hasReturned ? "Returned" : isActive ? "Active" : "Waiting"}
            </span>
          </div>
        </button>

        {node.children.length > 0 && (
          <div className="recChildrenGroup">
            {node.children.map((child) => renderIndentedNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const diagram = viewMode === "diagram" ? layoutCallTree(roots) : null;

  return (
    <div className="recursionTree">
      <div className="recursionSummaryBar">
        <div className="recursionMetrics">
          <span>Calls: <strong>{visibleNodes.length}</strong></span>
          <span>Max Depth: <strong>{maxDepth}</strong></span>
        </div>

        <div className="recModeSwitch" role="group" aria-label="Recursion view mode">
          <button
            type="button"
            className={viewMode === "tree" ? "active" : ""}
            onClick={() => setViewMode("tree")}
          >
            Indented Tree
          </button>
          <button
            type="button"
            className={viewMode === "diagram" ? "active" : ""}
            onClick={() => setViewMode("diagram")}
          >
            Diagram
          </button>
        </div>
      </div>

      {viewMode === "tree" ? (
        <div className="recIndentedScroll">
          {roots.map((root) => renderIndentedNode(root, 0))}
        </div>
      ) : (
        <div className="recursionGraphScroll">
          <div
            className="recursionGraphStage"
            style={{ width: diagram.width, height: diagram.height }}
          >
            <svg
              width={diagram.width}
              height={diagram.height}
              className="recursionEdgesSvg"
              aria-hidden="true"
            >
              {diagram.edges.map((e, idx) => {
                const isReturned = e.returned && e.returnIndex <= currentStep;
                const midY = (e.y1 + e.y2) / 2;
                return (
                  <path
                    key={idx}
                    d={`M ${e.x1} ${e.y1} C ${e.x1} ${midY}, ${e.x2} ${midY}, ${e.x2} ${e.y2}`}
                    fill="none"
                    className={`recursionEdgePath ${isReturned ? "returned" : ""}`}
                  />
                );
              })}
            </svg>

            {diagram.positioned.map(({ node, x, y }) => {
              const isActive = activeCallId === node.callId;
              const hasReturned = node.returned && node.returnIndex <= currentStep;
              const parent = node.parentCallId != null ? calls.get(node.parentCallId) : null;
              const isRecursive = parent && parent.functionName === node.functionName;
              const argPairs = Object.entries(node.arguments || {});
              const argStr = argPairs.map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(", ");

              return (
                <button
                  key={node.callId}
                  type="button"
                  onClick={() => onSelectStep && onSelectStep(node.callIndex)}
                  className={`recursionTreeCard ${isActive ? "isActive" : ""} ${
                    hasReturned ? "isReturned" : ""
                  }`}
                  style={{
                    left: x,
                    top: y,
                    width: diagram.NODE_W,
                    minHeight: diagram.NODE_H,
                  }}
                  title={`Jump to ${node.functionName}(${argStr}) — Step ${node.callIndex + 1}`}
                >
                  <div className="recursionTreeCardTop">
                    <strong>{node.functionName}({argStr})</strong>
                    <span
                      className={`recursionStatusPill ${
                        hasReturned ? "returned" : isActive ? "active" : "waiting"
                      }`}
                    >
                      {hasReturned ? "Done" : isActive ? "Active" : "Wait"}
                    </span>
                  </div>
                  <div className="recursionTreeCardSub">
                    <span>#{node.callId}{isRecursive ? " · rec" : ""}</span>
                    {hasReturned && (
                      <span className="recursionReturnInline">
                        ↳ {JSON.stringify(node.returnValue ?? null)}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export default RecursionTree;
