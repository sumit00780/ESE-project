
import React from "react";

function RecursionTree({ events = [], currentStep = 0 }) {
  const calls = new Map();

  events.forEach((event, index) => {
    if (event.type === "call" && event.callId != null) {
      calls.set(event.callId, {
        callId: event.callId,
        parentCallId: event.parentCallId,
        functionName: event.function,
        arguments: event.arguments || {},
        returnValue: undefined,
        returned: false,
        callIndex: index,
        returnIndex: null,
      });
    }

    if (event.type === "return" && event.callId != null) {
      const call = calls.get(event.callId);

      if (call) {
        call.returnValue = event.returnValue;
        call.returned = true;
        call.returnIndex = index;
      }
    }
  });

  const nodes = [...calls.values()].filter(
    (call) => call.callIndex <= currentStep
  );

  if (nodes.length === 0) {
    return (
      <div className="recursionEmpty">
        No recursive function calls detected yet.
      </div>
    );
  }

  const activeCallId =
    events[currentStep]?.callId ?? null;

  const renderNode = (node, depth = 0) => {
    const children = nodes.filter(
      (child) => child.parentCallId === node.callId
    );

    const isActive = activeCallId === node.callId;

    const hasReturned =
      node.returned &&
      node.returnIndex <= currentStep;

    return (
      <div className="recursionNodeWrapper" key={node.callId}>
        <div
          className={`recursionNode ${
            isActive ? "recursionNodeActive" : ""
          } ${hasReturned ? "recursionNodeReturned" : ""}`}
          style={{ marginLeft: depth * 24 }}
        >
          <div className="recursionNodeHeader">
            <strong>
              {node.functionName}() — Call #{node.callId}
            </strong>

            <span>
              {hasReturned
                ? "Returned"
                : isActive
                  ? "Active"
                  : "Waiting"}
            </span>
          </div>

          <div className="recursionArguments">
            {Object.entries(node.arguments).map(
              ([name, value]) => (
                <span key={name}>
                  {name} = {JSON.stringify(value)}
                </span>
              )
            )}
          </div>

          {hasReturned && (
            <div className="recursionReturn">
              Return: {JSON.stringify(node.returnValue)}
            </div>
          )}
        </div>

        {children.map((child) =>
          renderNode(child, depth + 1)
        )}
      </div>
    );
  };

  const roots = nodes.filter(
    (node) => node.parentCallId == null
  );

  return (
    <div className="recursionTree">
      {roots.map((root) => renderNode(root))}
    </div>
  );
}

export default RecursionTree;
