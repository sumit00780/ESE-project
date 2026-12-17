import React from "react";
import "../styles/visualizer.css";
import { extractVisitedAndCurrent } from "../engine/diffTraceState";

function GraphVisualizer({ data, allVariables = {}, events = [], currentStep = 0 }) {
  const graph = data?.graph;
  if (!data || !graph || graph.vertices.length === 0) {
    return (
      <div className="visualizerEmpty">
        No graph vertices detected.
      </div>
    );
  }

  const { vertices, edges, directed, weighted } = graph;
  const { visited, frontier, active } = extractVisitedAndCurrent(allVariables);

  const prevVars = currentStep > 0 ? (events[currentStep - 1]?.variables || {}) : {};
  const distSource =
    allVariables?.dist || allVariables?.distances || allVariables?.d || null;
  const prevDistSource =
    prevVars?.dist || prevVars?.distances || prevVars?.d || null;
  const predSource =
    allVariables?.pred || allVariables?.parent || allVariables?.prev || null;

  const activeEdgeFrom =
    allVariables?.u ?? allVariables?.curr ?? allVariables?.current?.node ?? null;
  const activeEdgeTo =
    allVariables?.v ?? allVariables?.neighbor ?? allVariables?.edge?.node ?? null;

  const relaxedVertices = new Set();
  if (Array.isArray(distSource) && Array.isArray(prevDistSource)) {
    distSource.forEach((val, idx) => {
      if (typeof val === "number" && typeof prevDistSource[idx] === "number" && val < prevDistSource[idx]) {
        relaxedVertices.add(String(idx));
      }
    });
  }

  const getDistanceLabel = (vertex) => {
    if (!distSource || typeof distSource !== "object") return null;
    const raw = Array.isArray(distSource)
      ? distSource[Number(vertex)]
      : distSource[vertex];
    if (raw === undefined || raw === null) return null;
    if (typeof raw === "number" && (raw >= 1e9 || !Number.isFinite(raw))) return "∞";
    return String(raw);
  };

  const getPredLabel = (vertex) => {
    if (!predSource || typeof predSource !== "object") return null;
    const raw = Array.isArray(predSource) ? predSource[Number(vertex)] : predSource[vertex];
    if (raw === undefined || raw === null || raw === -1) return null;
    return String(raw);
  };

  const width = 460;
  const height = 290;
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width, height) * 0.35;

  const positions = {};
  vertices.forEach((v, idx) => {
    const angle = (2 * Math.PI * idx) / vertices.length - Math.PI / 2;
    positions[v] = {
      x: cx + radius * Math.cos(angle),
      y: cy + radius * Math.sin(angle),
    };
  });

  const edgeSet = new Set(edges.map((e) => `${e.from}->${e.to}`));
  const renderedEdges = [];
  const seenUndirected = new Set();

  edges.forEach((e) => {
    if (!directed) {
      const pair = [e.from, e.to].sort().join("--");
      if (seenUndirected.has(pair)) return;
      seenUndirected.add(pair);
    }
    const hasReverse = directed && edgeSet.has(`${e.to}->${e.from}`);
    renderedEdges.push({ ...e, curved: hasReverse });
  });

  return (
    <div className="arrayVisualizer">
      <div className="visualizerHeader">
        <div>
          <h3>Graph Visualizer</h3>
          <span className="visualizerVariableName">
            Variable: <code>{data.name}</code> ({directed ? "Directed" : "Undirected"}
            {weighted ? ", Weighted" : ""})
          </span>
        </div>

        <div className="arrayMetadata">
          V: {vertices.length} | E: {renderedEdges.length}
        </div>
      </div>

      <div className="graphLegend">
        <span className="legendItem"><i className="dot default" /> Unvisited</span>
        <span className="legendItem"><i className="dot frontier" /> Frontier (Queue/Stack)</span>
        <span className="legendItem"><i className="dot active" /> Current</span>
        <span className="legendItem"><i className="dot visited" /> Visited</span>
      </div>

      <div className="svgCanvasScroll">
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="dsSvgCanvas"
          role="img"
          aria-label="Graph visualization"
        >
          <defs>
            <marker
              id="graphArrow"
              markerWidth="8"
              markerHeight="8"
              refX="23"
              refY="3"
              orient="auto"
            >
              <path d="M0,0 L0,6 L7,3 z" className="dsSvgArrowFill" />
            </marker>
          </defs>

          {renderedEdges.map((e, idx) => {
            const p1 = positions[e.from];
            const p2 = positions[e.to];
            if (!p1 || !p2) return null;
            const matchesUndirectedPair =
              activeEdgeFrom != null &&
              activeEdgeTo != null &&
              ((String(activeEdgeFrom) === e.from && String(activeEdgeTo) === e.to) ||
                (!directed && String(activeEdgeFrom) === e.to && String(activeEdgeTo) === e.from));
            const isRelaxedEdge =
              matchesUndirectedPair &&
              (relaxedVertices.has(e.to) || (!directed && relaxedVertices.has(e.from)));
            const isTraversed =
              (visited.has(e.from) || active.has(e.from)) &&
              (visited.has(e.to) || active.has(e.to));

            const mx = (p1.x + p2.x) / 2;
            const my = (p1.y + p2.y) / 2;
            const dx = p2.x - p1.x;
            const dy = p2.y - p1.y;
            const len = Math.hypot(dx, dy) || 1;
            const offset = e.curved ? 20 : 0;
            const cxCtrl = mx - (dy / len) * offset;
            const cyCtrl = my + (dx / len) * offset;

            const edgeClass = `dsSvgEdge ${isTraversed ? "isTraversed" : ""} ${
              matchesUndirectedPair ? "isCurrentEdge" : ""
            } ${isRelaxedEdge ? "isRelaxedEdge" : ""}`;

            return (
              <g key={idx}>
                {e.curved ? (
                  <path
                    d={`M ${p1.x} ${p1.y} Q ${cxCtrl} ${cyCtrl} ${p2.x} ${p2.y}`}
                    fill="none"
                    className={edgeClass}
                    markerEnd={directed ? "url(#graphArrow)" : undefined}
                  />
                ) : (
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    className={edgeClass}
                    markerEnd={directed ? "url(#graphArrow)" : undefined}
                  />
                )}
                {e.weight != null && (
                  <text
                    x={e.curved ? cxCtrl : mx}
                    y={(e.curved ? cyCtrl : my) - 6}
                    textAnchor="middle"
                    className="dsSvgEdgeLabel"
                  >
                    {String(e.weight)}
                  </text>
                )}
              </g>
            );
          })}

          {vertices.map((v) => {
            const p = positions[v];
            const isActive = active.has(v);
            const isVisited = visited.has(v);
            const isFrontier = frontier.has(v);
            const isRelaxed = relaxedVertices.has(v);
            const distLabel = getDistanceLabel(v);
            const predLabel = getPredLabel(v);
            return (
              <g key={v} transform={`translate(${p.x}, ${p.y})`}>
                <circle
                  r={21}
                  className={`dsSvgNode ${isVisited ? "isVisited" : ""} ${
                    isFrontier ? "isFrontier" : ""
                  } ${isActive ? "isActive" : ""} ${isRelaxed ? "dsuNodeUpdated" : ""}`}
                />
                <text y="4" textAnchor="middle" className="dsSvgNodeText">
                  {v.length > 6 ? `${v.slice(0, 5)}…` : v}
                </text>
                {(distLabel !== null || predLabel !== null) && (
                  <text y="33" textAnchor="middle" className="dsSvgTag">
                    {distLabel !== null ? `d=${distLabel}` : ""}
                    {predLabel !== null ? ` ←${predLabel}` : ""}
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

export default GraphVisualizer;
