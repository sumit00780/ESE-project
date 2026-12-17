import React from "react";
import { computeVariableDiffs } from "../visualizer/engine/diffTraceState";
import { detectDataStructure } from "../visualizer/engine/detectDataStructure";

function formatShort(val) {
  if (val === undefined) return "—";
  if (val === null) return "null";
  if (typeof val === "string") return JSON.stringify(val);
  if (Array.isArray(val)) {
    if (val.length <= 6 && val.every((x) => x === null || typeof x !== "object")) {
      return `[${val.map((x) => JSON.stringify(x)).join(", ")}]`;
    }
    return `Array(${val.length})`;
  }
  if (typeof val === "object") {
    if (val.__type__ === "deque") {
      return `Queue(${val.values?.length ?? 0})`;
    }
    if (val.__type__ === "Set" || val.__type__ === "set") {
      return `Set(${val.values?.length ?? 0})`;
    }
    if (val.__class__) {
      const primary = val.val ?? val.value ?? val.data ?? val.id ?? val.key;
      if (primary !== undefined && typeof primary !== "object") {
        return `${val.__class__}(${JSON.stringify(primary)})`;
      }
      return `${val.__class__}{…}`;
    }
    const keys = Object.keys(val).filter((k) => k !== "__id__");
    if (keys.length <= 3) {
      return `{${keys.map((k) => `${k}: ${formatShort(val[k])}`).join(", ")}}`;
    }
    return `Object(${keys.length} keys)`;
  }
  return String(val);
}

function VariableInspector({ currentEvent, previousEvent }) {
  const rawVariables = currentEvent?.variables || {};
  const variables = Object.fromEntries(
    Object.entries(rawVariables).filter(([, v]) => v !== "<function>")
  );
  const prevVariables = previousEvent?.variables || {};
  const types = currentEvent?.types || {};
  const localScope = currentEvent?.scopes?.local || {};
  const globalScope = currentEvent?.scopes?.global || {};
  const hasScopes =
    Object.keys(localScope).length > 0 || Object.keys(globalScope).length > 0;

  const diffs = computeVariableDiffs(prevVariables, variables);
  const entries = Object.entries(variables);

  return (
    <div className="traceCard variablesCard">
      <div className="traceCardHeader">
        <h4>Variable Inspector</h4>
        <span className="variableCount">{entries.length} variables</span>
      </div>

      {entries.length > 0 ? (
        <div className="variableTable">
          <div className="variableTableHeader variableTableHeaderRich">
            <span>NAME / SCOPE</span>
            <span>TYPE</span>
            <span>VALUE</span>
            <span>PREVIOUS</span>
          </div>

          {entries.map(([name, value]) => {
            const diff = diffs[name] || {};
            const inferredType =
              types[name] || detectDataStructure(value, name);
            const isLocal = Object.prototype.hasOwnProperty.call(localScope, name);
            const isGlobal = Object.prototype.hasOwnProperty.call(globalScope, name);
            const scopeLabel = hasScopes
              ? isLocal
                ? "local"
                : isGlobal
                  ? "global"
                  : ""
              : "";

            const fullJson = JSON.stringify(value);

            return (
              <div
                className={`variableTableRow variableTableRowRich ${
                  diff.isNew
                    ? "variableRowNew"
                    : diff.changed
                      ? "variableRowChanged"
                      : ""
                }`}
                key={name}
              >
                <span className="variableName">
                  {name}
                  {scopeLabel && (
                    <span className={`scopeTag ${scopeLabel}`}>{scopeLabel}</span>
                  )}
                </span>

                <span className="variableTypeBadge">{inferredType}</span>

                <code className="variableValue" title={fullJson}>
                  {formatShort(value)}
                </code>

                <code className="variablePrevValue" title={JSON.stringify(diff.prevValue)}>
                  {diff.isNew
                    ? "new"
                    : diff.changed
                      ? formatShort(diff.prevValue)
                      : "—"}
                </code>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="emptyVariables">
          No variables in scope at this step.
        </div>
      )}
    </div>
  );
}

export default VariableInspector;
