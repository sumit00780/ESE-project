import React from "react";
import "../styles/visualizer.css";
import { computeLinearStructureHistory } from "../engine/diffTraceState";

function formatVal(val) {
  if (val === null) return "null";
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
}

function QueueVisualizer({ data, events = [], currentStep = 0 }) {
  if (!data) {
    return <div className="visualizerEmpty">No queue data available.</div>;
  }

  const elements = data.elements || [];
  const history = computeLinearStructureHistory(
    events,
    currentStep,
    data.name,
    "queue"
  );

  return (
    <div className="arrayVisualizer">
      <div className="visualizerHeader">
        <div>
          <h3>Queue Visualizer (FIFO)</h3>
          <span className="visualizerVariableName">
            Variable: <code>{data.name}</code>
            {history.lastAction ? ` — ${history.lastAction}` : ""}
          </span>
        </div>

        <div className="arrayMetadata">
          Size: {elements.length}
        </div>
      </div>

      <div className="stackQueueLayout">
        {elements.length === 0 ? (
          <div className="visualizerEmpty">Queue is empty</div>
        ) : (
          <div className="queueLane">
            {elements.map((el, idx) => {
              const isFront = idx === 0;
              const isRear = idx === elements.length - 1;
              const isChanged = history.changedIndices.includes(el.index);
              return (
                <div
                  key={el.index}
                  className={`queueItem ${isFront ? "queueFront" : ""} ${isRear ? "queueRear" : ""} ${isChanged ? "arrayElementChanged" : ""}`}
                >
                  <div className="queueBadges">
                    {isFront && <span className="dsBadge head">FRONT</span>}
                    {isRear && <span className="dsBadge tail">REAR</span>}
                  </div>
                  <div className="arrayElementValue">{formatVal(el.value)}</div>
                  <div className="arrayElementIndex">Pos {idx}</div>
                </div>
              );
            })}
          </div>
        )}

        {history.operations.length > 0 && (
          <div className="dsHistoryBox">
            <h4>Operation History</h4>
            <ul>
              {history.operations.map((op, i) => (
                <li key={i}>
                  <span className="opStep">Step {op.step}</span>
                  <span>{op.action}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

export default QueueVisualizer;
