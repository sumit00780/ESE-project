import React from "react";

function InputPanel({ input, onChange, disabled }) {
  return (
    <div className="panel">
      <h3>Custom Input (stdin)</h3>

      <textarea
        value={input}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Enter your input here..."
        disabled={disabled}
      />
    </div>
  );
}

export default InputPanel;
