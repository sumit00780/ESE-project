
import { useState } from "react";

import Visualizer from "./Visualizer";
import { normalizeVariables } from "./engine/normalizeData";

function VisualizerTest() {
  const [array, setArray] = useState([
    10, 20, 30, 40
  ]);

  const [selectedIndex, setSelectedIndex] = useState(0);

  const variables = normalizeVariables({
    arr: array,
  });

  const addElement = () => {
    setArray((current) => [
      ...current,
      Math.floor(Math.random() * 100),
    ]);
  };

  const removeElement = () => {
    setArray((current) => current.slice(0, -1));
    setSelectedIndex((current) =>
      Math.min(current, Math.max(0, array.length - 2))
    );
  };

  const updateElement = () => {
    if (array.length === 0) return;

    setArray((current) =>
      current.map((value, index) =>
        index === selectedIndex ? value + 10 : value
      )
    );
  };

  return (
    <div style={{ padding: "30px" }}>
      <h2>Traceora Visualizer Test</h2>

      <div style={{
        display: "flex",
        gap: "10px",
        flexWrap: "wrap",
        marginBottom: "20px"
      }}>
        <button onClick={addElement}>
          Add Element
        </button>

        <button
          onClick={removeElement}
          disabled={array.length === 0}
        >
          Remove Last
        </button>

        <button
          onClick={updateElement}
          disabled={array.length === 0}
        >
          Update Selected
        </button>

        <button
          onClick={() => setSelectedIndex(0)}
          disabled={array.length === 0}
        >
          Select First
        </button>

        <button
          onClick={() =>
            setSelectedIndex(
              Math.min(selectedIndex + 1, array.length - 1)
            )
          }
          disabled={array.length === 0}
        >
          Select Next
        </button>
      </div>

      <Visualizer
        variables={variables}
        selectedVariable="arr"
        selectedIndex={selectedIndex}
      />
    </div>
  );
}

export default VisualizerTest;
