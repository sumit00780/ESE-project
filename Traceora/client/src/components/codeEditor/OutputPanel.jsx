import React from "react";
import { Clock, Cpu, MemoryStick, Copy, CheckCircle2, AlertCircle } from "lucide-react";

function formatMemory(bytes) {
  if (bytes === null || bytes === undefined) return "N/A";
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTime(value) {
  if (value === null || value === undefined) return "N/A";
  return `${value} ms`;
}

function OutputPanel({
  activeTab,
  onTabChange,
  output,
  errorOutput,
  execution,
  traceSummary,
}) {
  const status = execution?.status;
  const statusConfig = {
    success: { label: "Successful", color: "var(--green)", icon: CheckCircle2 },
    compile_error: { label: "Compilation Error", color: "var(--red)", icon: AlertCircle },
    runtime_error: { label: "Runtime Error", color: "var(--red)", icon: AlertCircle },
    error: { label: "Execution Error", color: "var(--red)", icon: AlertCircle },
  };
  const currentStatus = statusConfig[status];
  const StatusIcon = currentStatus?.icon;

  return (
    <div className="panel outputPanel">
      <div className="outputHeader">
        <h3>Console</h3>

        <div className="outputTabs">
          <button
            className={activeTab === "output" ? "activeTab" : ""}
            onClick={() => onTabChange("output")}
            type="button"
          >
            Output
          </button>

          <button
            className={activeTab === "errors" ? "activeTab" : ""}
            onClick={() => onTabChange("errors")}
            type="button"
          >
            Errors
            {errorOutput ? <span className="errDot" aria-label="Has errors" /> : null}
          </button>

          <button
            className={activeTab === "summary" ? "activeTab" : ""}
            onClick={() => onTabChange("summary")}
            type="button"
          >
            Summary
          </button>
        </div>
      </div>

      {activeTab === "output" && (
        <pre className="executionOutput">
          {output || "Run or Trace your code to inspect output here."}
        </pre>
      )}

      {activeTab === "errors" && (
        <pre className={`executionOutput ${errorOutput ? "hasErrors" : ""}`}>
          {errorOutput || "No errors reported."}
        </pre>
      )}

      {activeTab === "summary" && (
        <div className="summaryTabBody">
          {execution ? (
            <>
              <div className="summaryStatusRow">
                {currentStatus && (
                  <span
                    className="executionStatus"
                    style={{ color: currentStatus.color }}
                  >
                    {StatusIcon && <StatusIcon size={15} />}
                    {currentStatus.label}
                  </span>
                )}
                {execution.id && (
                  <button
                    className="copyIdBtn"
                    title="Copy execution ID"
                    type="button"
                    onClick={() => {
                      if (navigator.clipboard) {
                        navigator.clipboard.writeText(execution.id);
                      }
                    }}
                  >
                    <Copy size={12} />
                    <span>{execution.id.slice(0, 8)}</span>
                  </button>
                )}
              </div>

              <div className="executionMetrics">
                <div className="executionMetric">
                  <Clock size={14} className="metricIcon" />
                  <div>
                    <span className="metricLabel">Duration</span>
                    <strong className="metricValue">{formatTime(execution.durationMs)}</strong>
                  </div>
                </div>
                <div className="executionMetric">
                  <Cpu size={14} className="metricIcon" />
                  <div>
                    <span className="metricLabel">CPU</span>
                    <strong className="metricValue">
                      {formatTime(execution.metrics?.cpuTimeMs)}
                    </strong>
                  </div>
                </div>
                <div className="executionMetric">
                  <MemoryStick size={14} className="metricIcon" />
                  <div>
                    <span className="metricLabel">Memory</span>
                    <strong className="metricValue">
                      {formatMemory(execution.metrics?.memoryBytes)}
                    </strong>
                  </div>
                </div>
              </div>
            </>
          ) : traceSummary ? (
            <div className="traceSummaryCompact">
              <span>Status: <strong>{traceSummary.status}</strong></span>
              <span>Events: <strong>{traceSummary.eventCount}</strong></span>
              {traceSummary.truncated && <span>(Truncated at limit)</span>}
            </div>
          ) : (
            <div className="emptyVariables">
              No execution summary yet. Run or Trace code first.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default OutputPanel;
