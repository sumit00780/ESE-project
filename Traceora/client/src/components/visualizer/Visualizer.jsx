import React from "react";

import ArrayVisualizer from "./components/ArrayVisualizer";
import LinkedListVisualizer from "./components/LinkedListVisualizer";
import StackVisualizer from "./components/StackVisualizer";
import QueueVisualizer from "./components/QueueVisualizer";
import TreeVisualizer from "./components/TreeVisualizer";
import GraphVisualizer from "./components/GraphVisualizer";
import DSUVisualizer from "./components/DSUVisualizer";
import HashTableVisualizer from "./components/HashTableVisualizer";
import HeapVisualizer from "./components/HeapVisualizer";
import SegmentTreeVisualizer from "./components/SegmentTreeVisualizer";
import { getVisualizableVariables } from "./engine/normalizeData";

function buildGraphStepExplanation({ events = [], currentStep = 0, allVariables = {}, companionHeap, companionDist }) {
  const curEv = events[currentStep];
  if (!curEv) return [];
  const prevVars = currentStep > 0 ? (events[currentStep - 1]?.variables || {}) : {};
  const parts = [];

  const u = allVariables.u ?? allVariables.curr ?? allVariables.current?.node;
  const d = allVariables.d ?? allVariables.current?.distance;
  const v = allVariables.v ?? allVariables.neighbor ?? allVariables.edge?.node;
  const w = allVariables.weight ?? allVariables.edge?.distance ?? allVariables.w;

  if (u !== undefined && u !== null && typeof u !== "object") {
    parts.push({ kind: "move", text: `Processing vertex u=${u}${d !== undefined ? ` (d=${d})` : ""}` });
  }
  if (v !== undefined && v !== null && typeof v !== "object") {
    parts.push({ kind: "move", text: `Examining neighbor v=${v}${w !== undefined ? ` (w=${w})` : ""}` });
  }

  // Distance relaxation check
  if (companionDist && Array.isArray(companionDist.value)) {
    const prevDist = prevVars[companionDist.name];
    if (Array.isArray(prevDist)) {
      companionDist.value.forEach((val, idx) => {
        if (val !== prevDist[idx]) {
          const oldLabel = prevDist[idx] >= 1e9 ? "∞" : prevDist[idx];
          const newLabel = val >= 1e9 ? "∞" : val;
          parts.push({ kind: "connect", text: `Relaxed ${companionDist.name}[${idx}]: ${oldLabel} → ${newLabel}` });
        }
      });
    }
  }

  // Heap / PQ diff
  if (companionHeap) {
    const curVals = companionHeap.heap?.values || [];
    const prevRaw = prevVars[companionHeap.name];
    const prevVals = Array.isArray(prevRaw) ? prevRaw : prevRaw?.values || [];
    if (prevRaw && curVals.length > prevVals.length) {
      const prevJson = new Set(prevVals.map((x) => JSON.stringify(x)));
      const added = curVals.find((x) => !prevJson.has(JSON.stringify(x)));
      if (added) {
        const label = added.node !== undefined ? `(${added.node}, d=${added.distance})` : JSON.stringify(added);
        parts.push({ kind: "new", text: `Enqueued ${label}` });
      }
    } else if (prevRaw && curVals.length < prevVals.length && prevVals[0] !== undefined) {
      const top = prevVals[0];
      const label = top?.node !== undefined ? `(${top.node}, d=${top.distance})` : JSON.stringify(top);
      parts.push({ kind: "move", text: `Polled ${label} from ${companionHeap.name}` });
    }
  }

  // Outdated entry skipped (continue)
  if (
    curEv.source &&
    /\bcontinue\b/.test(curEv.source) &&
    u !== undefined &&
    d !== undefined &&
    companionDist &&
    Array.isArray(companionDist.value) &&
    typeof companionDist.value[Number(u)] === "number" &&
    d > companionDist.value[Number(u)]
  ) {
    parts.push({
      kind: "disconnect",
      text: `Skipped outdated queue entry (${u}, d=${d}) > dist[${u}]=${companionDist.value[Number(u)]}`,
    });
  }

  return parts;
}

function Visualizer({
  variables = [],
  selectedVariable = null,
  selectedIndex = -1,
  events = [],
  currentStep = 0,
  allVariables = {},
}) {
  const visualizable = getVisualizableVariables(variables);
  const activeVariable =
    visualizable.find((v) => v.name === selectedVariable) || visualizable[0];

  if (!activeVariable) {
    return (
      <div className="visualizerEmpty">
        No visualizable data structure detected in this step (arrays, sorting arrays, stacks, queues, linked lists, trees, graphs, hash tables, or DSU appear automatically).
      </div>
    );
  }

  switch (activeVariable.type) {
    case "array":
    case "set":
      return (
        <ArrayVisualizer
          data={activeVariable}
          selectedIndex={selectedIndex}
          events={events}
          currentStep={currentStep}
          allVariables={allVariables}
        />
      );

    case "linkedlist":
      return (
        <LinkedListVisualizer
          data={activeVariable}
          events={events}
          currentStep={currentStep}
        />
      );

    case "stack":
      return (
        <StackVisualizer
          data={activeVariable}
          events={events}
          currentStep={currentStep}
        />
      );

    case "queue":
      return (
        <QueueVisualizer
          data={activeVariable}
          events={events}
          currentStep={currentStep}
        />
      );

    case "tree":
      return (
        <TreeVisualizer
          data={activeVariable}
          allVariables={allVariables}
        />
      );

    case "graph": {
      const companionHeap = visualizable.find((v) => v.name !== activeVariable.name && v.type === "heap");
      const companionQueue = !companionHeap
        ? visualizable.find((v) => v.name !== activeVariable.name && (v.type === "queue" || v.type === "stack"))
        : null;
      const companionDist = visualizable.find(
        (v) =>
          v.name !== activeVariable.name &&
          v.type === "array" &&
          /dist|distances|parent|pred|prev|visited/i.test(v.name)
      );
      const explanations = buildGraphStepExplanation({
        events,
        currentStep,
        allVariables,
        companionHeap,
        companionDist,
      });

      return (
        <div className="multiDsStack">
          {explanations.length > 0 && (
            <div className="dsuOperationBox">
              <div className="dsuOpHeader">
                <strong>Step Execution Explanation</strong>
                <span className="dsuOpMuted">Synchronized with Step {currentStep + 1}</span>
              </div>
              <div className="dsuOpDetails">
                {explanations.map((ex, idx) => (
                  <span key={idx} className={`llActionPill ${ex.kind}`}>
                    {ex.text}
                  </span>
                ))}
              </div>
            </div>
          )}

          <GraphVisualizer
            data={activeVariable}
            allVariables={allVariables}
            events={events}
            currentStep={currentStep}
          />

          {companionHeap && (
            <div className="multiDsCompanion">
              <HeapVisualizer
                data={companionHeap}
                events={events}
                currentStep={currentStep}
                allVariables={allVariables}
              />
            </div>
          )}

          {companionQueue && (
            <div className="multiDsCompanion">
              {companionQueue.type === "queue" ? (
                <QueueVisualizer
                  data={companionQueue}
                  events={events}
                  currentStep={currentStep}
                />
              ) : (
                <StackVisualizer
                  data={companionQueue}
                  events={events}
                  currentStep={currentStep}
                />
              )}
            </div>
          )}

          {companionDist && (
            <div className="multiDsCompanion">
              <ArrayVisualizer
                data={companionDist}
                selectedIndex={selectedIndex}
                events={events}
                currentStep={currentStep}
                allVariables={allVariables}
              />
            </div>
          )}
        </div>
      );
    }

    case "heap":
      return (
        <HeapVisualizer
          data={activeVariable}
          events={events}
          currentStep={currentStep}
          allVariables={allVariables}
        />
      );

    case "segtree":
      return (
        <SegmentTreeVisualizer
          data={activeVariable}
          events={events}
          currentStep={currentStep}
          allVariables={allVariables}
        />
      );

    case "dsu":
      return (
        <DSUVisualizer
          data={activeVariable}
          events={events}
          currentStep={currentStep}
        />
      );

    case "hashtable":
      return (
        <HashTableVisualizer
          data={activeVariable}
          allVariables={allVariables}
          events={events}
          currentStep={currentStep}
        />
      );

    default:
      return (
        <div className="visualizerEmpty">
          Visualization for {activeVariable.type} is not available.
        </div>
      );
  }
}

export default Visualizer;
