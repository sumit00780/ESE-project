import React from "react";
import { Play, RotateCcw, Bug, Sparkles } from "lucide-react";
import LanguageSelector from "./LanguageSelector";
import { EXAMPLE_SNIPPETS } from "../../constants/editorConfig";

function EditorActions({
  language,
  onLanguageChange,
  onLoadExample,
  onReset,
  onRun,
  onTrace,
  onAnalyze,
  loading,
  tracing,
  analyzing,
}) {
  const busy = loading || tracing;
  const examples = EXAMPLE_SNIPPETS[language] || [];

  return (
    <div className="actions">
      <LanguageSelector
        language={language}
        onChange={onLanguageChange}
        disabled={busy}
      />

      {examples.length > 0 && (
        <select
          value=""
          onChange={(e) => {
            if (e.target.value && onLoadExample) {
              onLoadExample(e.target.value);
            }
          }}
          disabled={busy}
          aria-label="Load example program"
          className="exampleSelect"
        >
          <option value="" disabled>
            Examples...
          </option>
          {examples.map((ex) => (
            <option key={ex.id} value={ex.id}>
              {ex.label}
            </option>
          ))}
        </select>
      )}

      <button
        onClick={onReset}
        className="resetButton"
        disabled={busy}
        type="button"
        title="Reset to starter code"
      >
        <RotateCcw size={14} />
        <span>Reset</span>
      </button>

      <button
        onClick={onRun}
        className="runButton"
        disabled={busy}
        type="button"
        title="Run code (Ctrl/Cmd + Enter)"
      >
        <Play size={14} />
        <span>{loading ? "Running..." : "Run"}</span>
      </button>

      <button
        onClick={onTrace}
        className="traceButton"
        disabled={busy}
        type="button"
        title="Trace step-by-step execution"
      >
        <Bug size={14} />
        <span>{tracing ? "Tracing..." : "Trace"}</span>
      </button>

      {onAnalyze && (
        <button
          onClick={onAnalyze}
          className="analyzeButton"
          disabled={analyzing}
          type="button"
          title="Analyze complexity and explain code"
        >
          <Sparkles size={14} />
          <span>{analyzing ? "Analyzing..." : "Analyze"}</span>
        </button>
      )}
    </div>
  );
}

export default EditorActions;
