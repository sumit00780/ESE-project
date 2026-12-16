
import React from "react";
import "../styles/visualizer.css";

function formatValue(value) {
  if (value === null) return "null";

  if (typeof value === "object") {
    return JSON.stringify(value);
  }

  return String(value);
}

function ArrayVisualizer({
  data,
  selectedIndex = -1,
}) {
  if (!data || data.type !== "array") {
    return (
      <div className="visualizerEmpty">
        No array data available.
      </div>
    );
  }

  const elements = data.elements || [];

  return (
    <div className="arrayVisualizer">
      <div className="visualizerHeader">
        <div>
          <h3>Array Visualizer</h3>
          <span className="visualizerVariableName">
            Variable: {data.name}
          </span>
        </div>

        <div className="arrayMetadata">
          Length: {elements.length}
        </div>
      </div>

      {elements.length === 0 ? (
        <div className="visualizerEmpty">
          This array is empty.
        </div>
      ) : (
        <div className="arrayElements">
          {elements.map((element) => (
            <div
              key={element.index}
              className={`arrayElement ${
                selectedIndex === element.index
                  ? "arrayElementActive"
                  : ""
              }`}
            >
              <div className="arrayElementValue">
                {formatValue(element.value)}
              </div>

              <div className="arrayElementIndex">
                Index {element.index}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default ArrayVisualizer;
