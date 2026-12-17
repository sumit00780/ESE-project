import React from "react";
import { Sparkles, AlertTriangle, CheckCircle2, Info, Gauge } from "lucide-react";

function AiAssistantPanel({ analysis, loading, error }) {
  if (!loading && !analysis && !error) {
    return null;
  }

  const getDiagIcon = (severity) => {
    if (severity === "error" || severity === "warning") {
      return <AlertTriangle size={15} />;
    }
    if (severity === "ok") {
      return <CheckCircle2 size={15} />;
    }
    return <Info size={15} />;
  };

  return (
    <div className="tracePanel analysisPanel">
      <div className="traceTopBar">
        <div>
          <div className="traceTitle">
            <Sparkles size={19} />
            <h3>Code Explanation, Debugging &amp; Complexity</h3>
          </div>
          <p className="traceSubtitle">
            Static + trace-backed analysis of execution flow, potential issues, and complexity
          </p>
        </div>

        <span className="traceStatus">
          {loading ? "ANALYZING" : error ? "ERROR" : "READY"}
        </span>
      </div>

      {error && (
        <div className="traceError">
          <AlertTriangle size={18} />
          <div>
            <strong>Analysis Failed</strong>
            <pre>{error}</pre>
          </div>
        </div>
      )}

      {analysis && (
        <div className="traceMainGrid">
          <div className="traceCard">
            <div className="traceCardHeader">
              <h4>Program Explanation</h4>
              <span className="variableCount">{analysis.language}</span>
            </div>
            <p className="analysisSummary">{analysis.summary}</p>
            <ul className="analysisList">
              {(analysis.walkthrough || []).map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>

          <div className="traceCard">
            <div className="traceCardHeader">
              <h4 className="inlineTitle">
                <Gauge size={14} /> Complexity Analysis
              </h4>
              <span className="variableCount">
                Confidence: {analysis.complexity?.confidence || "n/a"}
              </span>
            </div>

            <div className="traceDetailRow">
              <span>Time Complexity</span>
              <strong>{analysis.complexity?.time || "Indeterminate"}</strong>
            </div>
            <div className="traceDetailRow">
              <span>Space Complexity</span>
              <strong>{analysis.complexity?.space || "Indeterminate"}</strong>
            </div>

            <p className="analysisSummary" style={{ marginTop: 10 }}>
              {analysis.complexity?.explanation}
            </p>

            {analysis.complexity?.observed && analysis.complexity.observed.steps > 0 && (
              <div className="observedMetricsRow">
                <span>Observed Steps: {analysis.complexity.observed.steps}</span>
                <span>Calls: {analysis.complexity.observed.calls}</span>
                <span>Max Depth: {analysis.complexity.observed.maxCallDepth}</span>
              </div>
            )}
          </div>

          <div className="traceCard analysisFullCard">
            <div className="traceCardHeader">
              <h4>Debugging Diagnostics</h4>
              <span className="variableCount">
                {(analysis.diagnostics || []).length} note(s)
              </span>
            </div>

            <div className="diagnosticsList">
              {(analysis.diagnostics || []).map((diag, idx) => (
                <div key={idx} className={`diagnosticItem ${diag.severity}`}>
                  <div className="diagnosticTitle">
                    {getDiagIcon(diag.severity)}
                    <strong>{diag.title}</strong>
                  </div>
                  <p>{diag.message}</p>
                  {diag.suggestion && (
                    <small className="diagnosticHint">Tip: {diag.suggestion}</small>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AiAssistantPanel;
