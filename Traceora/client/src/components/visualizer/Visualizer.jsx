
import React from "react";

import ArrayVisualizer from "./components/ArrayVisualizer";

function Visualizer({
  variables = [],
  selectedVariable = null,
  selectedIndex = -1,
}) {
  const activeVariable =
    variables.find(
      (variable) => variable.name === selectedVariable
    ) || variables.find(
      (variable) => variable.type === "array"
    );

  if (!activeVariable) {
    return (
      <div className="visualizerEmpty">
        No visualizable data structure found.
      </div>
    );
  }

  switch (activeVariable.type) {
    case "array":
      return (
        <ArrayVisualizer
          data={activeVariable}
          selectedIndex={selectedIndex}
        />
      );

    default:
      return (
        <div className="visualizerEmpty">
          Visualization for {activeVariable.type} is coming soon.
        </div>
      );
  }
}

export default Visualizer;
