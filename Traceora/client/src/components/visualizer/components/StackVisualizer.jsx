import React from "react";
import "../styles/visualizer.css";
import { computeLinearStructureHistory } from "../engine/diffTraceState";

function formatVal(val) {
  if (val === null) return "null";
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
}

function StackVisualizer({ data, events = [], currentStep = 0 }) {
  if (!data) {
    return <div className="visualizerEmpty">No stack data available.</div>;
  }

  const elements = data.elements || [];
  const history = computeLinearStructureHistory(
    events,
    currentStep,
    data.name,
    "stack"
  );
  const topElement = elements.length ? elements[elements.length - 1] : null;

  return (
    <div className="arrayVisualizer">
      <div className="visualizerHeader">
        <div>
          <h3>Stack Visualizer (LIFO)</h3>
          <span className="visualizerVariableName">
            Variable: <code>{data.name}</code>
            {history.lastAction ? ` — ${history.lastAction}` : ""}
          </span>
        </div>

        <div className="arrayMetadata">
          Size: {elements.length} {topElement ? `| Peek: ${formatVal(topElement.value)}` : ""}
        </div>
      </div>

      <div className="stackQueueLayout">
        <div className="stackContainer">
          {elements.length === 0 ? (
            <div className="visualizerEmpty">Stack is empty</div>
          ) : (
            [...elements].reverse().map((el, revIdx) => {
              const isTop = revIdx === 0;
              const isChanged = history.changedIndices.includes(el.index);
              return (
                <div
                  key={el.index}
                  className={`stackItem ${isTop ? "stackItemTop" : ""} ${isChanged ? "arrayElementChanged" : ""}`}
                >
                  <span className="stackItemValue">{formatVal(el.value)}</span>
                  <span className="stackItemMeta">
                    {isTop ? "TOP" : `[${el.index}]`}
                  </span>
                </div>
              );
            })
          )}
        </div>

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

export default StackVisualizer;
