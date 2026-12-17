import React from "react";
import { Layers } from "lucide-react";

function CallStackPanel({ events = [], currentStep = 0 }) {
  const stack = [];
  const limit = Math.min(currentStep, events.length - 1);

  for (let i = 0; i <= limit; i++) {
    const ev = events[i];
    if (!ev) continue;

    if (ev.type === "call" && ev.callId != null) {
      stack.push({
        callId: ev.callId,
        functionName: ev.function || "anonymous",
        line: ev.line,
        arguments: ev.arguments || {},
        depth: ev.depth || stack.length + 1,
      });
    } else if (ev.type === "return" && ev.callId != null) {
      for (let j = stack.length - 1; j >= 0; j--) {
        if (stack[j].callId === ev.callId) {
          stack.splice(j, 1);
          break;
        }
      }
    }
  }

  const activeCallId = events[currentStep]?.callId ?? null;

  return (
    <div className="traceCard callStackCard">
      <div className="traceCardHeader">
        <h4 className="inlineTitle">
          <Layers size={14} /> Call Stack
        </h4>
        <span className="variableCount">{stack.length} active frame(s)</span>
      </div>

      {stack.length === 0 ? (
        <div className="emptyVariables">
          Top-level script frame (no active function call).
        </div>
      ) : (
        <div className="callStackList">
          {[...stack].reverse().map((frame, idx) => {
            const isTop = idx === 0 || frame.callId === activeCallId;
            return (
              <div
                key={frame.callId}
                className={`callStackFrame ${isTop ? "callStackFrameTop" : ""}`}
              >
                <div className="callStackFrameHeader">
                  <strong>
                    {frame.functionName}()
                    <small> #{frame.callId}</small>
                  </strong>
                  <span>Line {frame.line}</span>
                </div>
                {Object.keys(frame.arguments).length > 0 && (
                  <div className="callStackArgs">
                    {Object.entries(frame.arguments).map(([k, v]) => (
                      <code key={k}>
                        {k}={JSON.stringify(v)}
                      </code>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default CallStackPanel;
