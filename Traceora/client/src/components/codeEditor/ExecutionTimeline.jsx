import React from "react";

function ExecutionTimeline({ events = [], currentStep = 0, onSelectStep }) {
  if (events.length === 0) {
    return (
      <div className="emptyStatePanel">
        Run <strong>Trace</strong> to view the chronological execution timeline.
      </div>
    );
  }

  return (
    <div className="timelineList" role="list" aria-label="Execution steps">
      {events.map((ev, idx) => {
        const isCurrent = idx === currentStep;
        const loopIter = ev.metadata?.iteration;
        const condRes = ev.metadata?.conditionResult;

        return (
          <button
            key={ev.step ?? idx}
            type="button"
            role="listitem"
            onClick={() => onSelectStep(idx)}
            className={`timelineRow ${isCurrent ? "isCurrent" : ""} ${ev.type || ""}`}
          >
            <span className="timelineStepIdx">{idx + 1}</span>

            <span className={`eventBadge ${ev.type || ""}`}>
              {ev.type || "line"}
            </span>

            <div className="timelineRowMain">
              <div className="timelineRowTop">
                <span className="timelineFunc">{ev.function || "main"}()</span>
                <span className="timelineLineTag">Ln {ev.line ?? "—"}</span>
                {loopIter != null && (
                  <span className="metaPill loop">iter {loopIter}</span>
                )}
                {condRes !== undefined && (
                  <span className="metaPill branch">{String(condRes)}</span>
                )}
              </div>
              <code className="timelineCode">{ev.source || "—"}</code>
            </div>

            {ev.type === "return" && (
              <span className="timelineRetVal">
                ↳ {JSON.stringify(ev.returnValue ?? null)}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export default ExecutionTimeline;
