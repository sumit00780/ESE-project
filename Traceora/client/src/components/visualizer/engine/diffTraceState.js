function deepEqual(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== typeof b) return false;
  if (typeof a !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k) => deepEqual(a[k], b[k]));
}

export function computeVariableDiffs(prevVariables = {}, currentVariables = {}) {
  const diffs = {};
  for (const [name, value] of Object.entries(currentVariables || {})) {
    const hadPrev = Object.prototype.hasOwnProperty.call(prevVariables || {}, name);
    const prevValue = hadPrev ? prevVariables[name] : undefined;
    diffs[name] = {
      isNew: !hadPrev,
      changed: hadPrev ? !deepEqual(prevValue, value) : true,
      prevValue,
      currentValue: value,
    };
  }
  return diffs;
}

function toListArray(val) {
  if (Array.isArray(val)) return val;
  if (val && typeof val === "object" && Array.isArray(val.values)) return val.values;
  return null;
}

/**
 * Detect exact swaps or positional moves between two consecutive array snapshots.
 */
export function detectArraySwapOrMove(prevArr, curArr) {
  if (!Array.isArray(prevArr) || !Array.isArray(curArr) || prevArr.length !== curArr.length) {
    return { swappedPairs: [], movedIndices: [], changedIndices: [] };
  }

  const changed = [];
  for (let i = 0; i < curArr.length; i++) {
    if (!deepEqual(prevArr[i], curArr[i])) {
      changed.push(i);
    }
  }

  if (changed.length === 0) {
    return { swappedPairs: [], movedIndices: [], changedIndices: [] };
  }

  // Exact 2-element swap
  if (
    changed.length === 2 &&
    deepEqual(prevArr[changed[0]], curArr[changed[1]]) &&
    deepEqual(prevArr[changed[1]], curArr[changed[0]])
  ) {
    return {
      swappedPairs: [[changed[0], changed[1]]],
      movedIndices: changed,
      changedIndices: changed,
    };
  }

  // Multi-index permutation / shift (e.g., insertion sort shift)
  const sortedPrev = [...prevArr].map((v) => JSON.stringify(v)).sort();
  const sortedCur = [...curArr].map((v) => JSON.stringify(v)).sort();
  const isPermutation = sortedPrev.every((v, idx) => v === sortedCur[idx]);

  return {
    swappedPairs: [],
    movedIndices: isPermutation ? changed : [],
    changedIndices: changed,
  };
}

export function computeLinearStructureHistory(events = [], currentStep = 0, varName = "", kind = "array") {
  const operations = [];
  let prevArr = null;
  let preTempArr = null;
  let pendingWriteIdx = null;
  let lastChangedIndices = [];
  let lastSwappedPairs = [];
  let lastMovedIndices = [];
  let lastRemovedCount = 0;
  let lastActionLabel = "";

  const limit = Math.min(currentStep, events.length - 1);
  for (let i = 0; i <= limit; i++) {
    const vars = events[i]?.variables || {};
    const curArr = toListArray(vars[varName]);
    if (!curArr) {
      prevArr = null;
      preTempArr = null;
      pendingWriteIdx = null;
      continue;
    }

    if (prevArr === null) {
      lastActionLabel = `Initialized (${curArr.length} items)`;
      operations.push({ step: i + 1, action: lastActionLabel });
      lastChangedIndices = curArr.map((_, idx) => idx);
      lastSwappedPairs = [];
      lastMovedIndices = [];
      lastRemovedCount = 0;
      preTempArr = null;
      pendingWriteIdx = null;
    } else if (!deepEqual(prevArr, curArr)) {
      if (curArr.length > prevArr.length) {
        const added = curArr.slice(prevArr.length);
        const label =
          kind === "stack"
            ? `Push ${JSON.stringify(added[added.length - 1])}`
            : kind === "queue"
              ? `Enqueue ${JSON.stringify(added[added.length - 1])}`
              : `Inserted ${added.length} item(s)`;
        lastActionLabel = label;
        operations.push({ step: i + 1, action: label });
        lastChangedIndices = [];
        for (let idx = prevArr.length; idx < curArr.length; idx++) lastChangedIndices.push(idx);
        lastSwappedPairs = [];
        lastMovedIndices = [];
        lastRemovedCount = 0;
        preTempArr = null;
        pendingWriteIdx = null;
      } else if (curArr.length < prevArr.length) {
        const removedItem = kind === "queue" ? prevArr[0] : prevArr[prevArr.length - 1];
        const label =
          kind === "stack"
            ? `Pop ${JSON.stringify(removedItem)}`
            : kind === "queue"
              ? `Dequeue ${JSON.stringify(removedItem)}`
              : `Deleted ${prevArr.length - curArr.length} item(s)`;
        lastActionLabel = label;
        operations.push({ step: i + 1, action: label });
        lastChangedIndices = [];
        lastSwappedPairs = [];
        lastMovedIndices = [];
        lastRemovedCount = prevArr.length - curArr.length;
        preTempArr = null;
        pendingWriteIdx = null;
      } else {
        const moveInfo = detectArraySwapOrMove(prevArr, curArr);

        // Also detect 2-step temp-variable swaps: [A, B] -> [B, B] -> [B, A]
        let multiStepSwap = null;
        if (
          moveInfo.swappedPairs.length === 0 &&
          moveInfo.changedIndices.length === 1 &&
          preTempArr &&
          pendingWriteIdx !== null
        ) {
          const secondIdx = moveInfo.changedIndices[0];
          if (secondIdx !== pendingWriteIdx) {
            const twoStepCheck = detectArraySwapOrMove(preTempArr, curArr);
            if (twoStepCheck.swappedPairs.length === 1) {
              multiStepSwap = twoStepCheck.swappedPairs[0];
            }
          }
        }

        if (multiStepSwap) {
          const [a, b] = multiStepSwap;
          lastChangedIndices = [a, b];
          lastSwappedPairs = [[a, b]];
          lastMovedIndices = [a, b];
          lastRemovedCount = 0;
          lastActionLabel = `Swapped [${a}] ↔ [${b}] (${JSON.stringify(preTempArr[a])} ↔ ${JSON.stringify(preTempArr[b])})`;
          operations.push({ step: i + 1, action: lastActionLabel });
          preTempArr = null;
          pendingWriteIdx = null;
        } else {
          lastChangedIndices = moveInfo.changedIndices;
          lastSwappedPairs = moveInfo.swappedPairs;
          lastMovedIndices = moveInfo.movedIndices;
          lastRemovedCount = 0;

          if (moveInfo.swappedPairs.length === 1) {
            const [a, b] = moveInfo.swappedPairs[0];
            lastActionLabel = `Swapped [${a}] ↔ [${b}] (${JSON.stringify(prevArr[a])} ↔ ${JSON.stringify(prevArr[b])})`;
            operations.push({ step: i + 1, action: lastActionLabel });
            preTempArr = null;
            pendingWriteIdx = null;
          } else if (moveInfo.movedIndices.length > 0) {
            lastActionLabel = `Shifted indices ${moveInfo.movedIndices.join(", ")}`;
            operations.push({ step: i + 1, action: lastActionLabel });
            preTempArr = null;
            pendingWriteIdx = null;
          } else if (moveInfo.changedIndices.length === 1) {
            // Remember state right before first write of a potential temp swap
            preTempArr = prevArr;
            pendingWriteIdx = moveInfo.changedIndices[0];
            lastActionLabel = `Updated index ${moveInfo.changedIndices[0]}`;
            operations.push({ step: i + 1, action: lastActionLabel });
          } else if (moveInfo.changedIndices.length) {
            preTempArr = null;
            pendingWriteIdx = null;
            lastActionLabel = `Updated index ${moveInfo.changedIndices.join(", ")}`;
            operations.push({ step: i + 1, action: lastActionLabel });
          }
        }
      }
    } else if (i === limit) {
      lastChangedIndices = [];
      lastSwappedPairs = [];
      lastMovedIndices = [];
      lastRemovedCount = 0;
    }

    prevArr = curArr;
  }

  return {
    operations: operations.slice(-12),
    changedIndices: lastChangedIndices,
    swappedPairs: lastSwappedPairs,
    movedIndices: lastMovedIndices,
    removedCount: lastRemovedCount,
    lastAction: lastActionLabel,
  };
}

export function extractIndexPointers(variables = {}, arrayLength = 0) {
  const pointers = {};
  const candidateNames = /^(i|j|k|idx|index|pos|left|right|low|high|mid|min|min_idx|minIdx|max|pivot|start|end|front|rear|top|ptr)$/i;
  for (const [name, val] of Object.entries(variables || {})) {
    if (typeof val === "number" && Number.isInteger(val) && val >= 0 && val < arrayLength) {
      if (candidateNames.test(name) || name.length <= 3) {
        if (!pointers[val]) pointers[val] = [];
        pointers[val].push(name);
      }
    }
  }
  return pointers;
}

export function extractVisitedAndCurrent(variables = {}) {
  const visited = new Set();
  const frontier = new Set();
  const active = new Set();
  const pointerLabelsByValue = {};

  for (const [name, val] of Object.entries(variables || {})) {
    if (/visited|seen|closed/i.test(name)) {
      const list = Array.isArray(val)
        ? val
        : val && typeof val === "object" && Array.isArray(val.values)
          ? val.values
          : val && typeof val === "object"
            ? Object.keys(val).filter((k) => val[k] === true)
            : [];
      list.forEach((v) => visited.add(String(v)));
    }
    if (/queue|que|stack|stk|frontier|bfs|^pq$|heap/i.test(name) || val?.__type__ === "heap") {
      const list = Array.isArray(val)
        ? val
        : val && typeof val === "object" && Array.isArray(val.values)
          ? val.values
          : [];
      list.forEach((v) => {
        if (v && typeof v === "object") {
          const itemKey = v.node ?? v.to ?? v.v ?? v.vertex ?? v.id ?? v.val;
          if (itemKey !== undefined) frontier.add(String(itemKey));
        } else {
          frontier.add(String(v));
        }
      });
    }
    if (/^(curr|current|node|u|v|vertex|root|head|prev|slow|fast|temp|target)$/i.test(name)) {
      if (typeof val === "string" || typeof val === "number") {
        const key = String(val);
        active.add(key);
        if (!pointerLabelsByValue[key]) pointerLabelsByValue[key] = [];
        pointerLabelsByValue[key].push(name);
      } else if (val && typeof val === "object") {
        const nodeVal = val.val ?? val.value ?? val.data ?? val.id ?? val.key ?? val.node;
        if (nodeVal !== undefined && typeof nodeVal !== "object") {
          const key = String(nodeVal);
          active.add(key);
          if (!pointerLabelsByValue[key]) pointerLabelsByValue[key] = [];
          pointerLabelsByValue[key].push(name);
        }
      }
    }
  }

  return { visited, frontier, active, pointerLabelsByValue };
}

export function computeLinkedListDiff(prevListObj, curNodes = []) {
  if (!prevListObj || typeof prevListObj !== "object") {
    return { newIndices: curNodes.map((_, i) => i), changedIndices: [], summary: "Created list" };
  }
  const prevNodes = [];
  let cur = prevListObj;
  let guard = 0;
  while (cur && typeof cur === "object" && cur !== "<circular>" && guard++ < 40) {
    const val = cur.val ?? cur.value ?? cur.data ?? cur.item ?? cur.key;
    prevNodes.push(val);
    cur = cur.next;
  }

  const newIndices = [];
  const changedIndices = [];
  let summary = "";

  curNodes.forEach((node, idx) => {
    if (idx >= prevNodes.length) {
      newIndices.push(idx);
    } else if (!deepEqual(prevNodes[idx], node.value)) {
      changedIndices.push(idx);
    }
  });

  if (curNodes.length > prevNodes.length) {
    summary = `Inserted ${curNodes.length - prevNodes.length} node(s)`;
  } else if (curNodes.length < prevNodes.length) {
    summary = `Removed ${prevNodes.length - curNodes.length} node(s)`;
  } else if (changedIndices.length > 0) {
    summary = `Updated node(s) at position ${changedIndices.join(", ")}`;
  }

  return { newIndices, changedIndices, summary };
}


function getLLNodeValue(node) {
  if (!node || typeof node !== "object") return node;
  for (const key of ["val", "value", "data", "item", "key", "name", "id"]) {
    if (Object.prototype.hasOwnProperty.call(node, key)) return node[key];
  }
  const rest = Object.entries(node).filter(
    ([k]) => !["next", "prev", "left", "right", "children", "__class__", "__id__"].includes(k)
  );
  return rest.length ? rest[0][1] : "?";
}

function isTruncMarker(val) {
  return typeof val === "string" && /^<.+>$/.test(val) && val !== "<circular>";
}

function getLLNodeKey(node, fallbackIdx = 0) {
  if (!node || typeof node !== "object") return null;
  if (node.__id__ != null) return `id:${node.__id__}`;
  return `val:${JSON.stringify(getLLNodeValue(node))}#${fallbackIdx}`;
}

export function collectLinkedListSnapshot(variables = {}) {
  const nodeMap = new Map();
  const pointers = {};
  const listChains = {};

  for (const [varName, val] of Object.entries(variables || {})) {
    if (val === null) {
      pointers[varName] = null;
      continue;
    }
    if (!val || typeof val !== "object" || Array.isArray(val)) continue;
    if (!Object.prototype.hasOwnProperty.call(val, "next")) continue;
    if ("left" in val || "right" in val || "children" in val) continue;

    const chainKeys = [];
    let cur = val;
    let guard = 0;
    const localVisited = new Set();

    while (cur && typeof cur === "object" && guard < 40) {
      const valPreview = getLLNodeValue(cur);
      if (isTruncMarker(valPreview) && isTruncMarker(cur.next)) break;

      const key = getLLNodeKey(cur, guard);
      if (!key || localVisited.has(key)) break;
      localVisited.add(key);

      if (guard === 0) {
        pointers[varName] = key;
      }
      chainKeys.push(key);

      let nextKey = null;
      let nextTruncated = false;
      if (cur.next && typeof cur.next === "object") {
        const nextVal = getLLNodeValue(cur.next);
        if (isTruncMarker(nextVal) && isTruncMarker(cur.next.next)) {
          nextTruncated = true;
        } else {
          nextKey = getLLNodeKey(cur.next, guard + 1);
        }
      } else if (cur.next === "<circular>") {
        nextKey = chainKeys[0] || key;
      } else if (isTruncMarker(cur.next)) {
        nextTruncated = true;
      }

      if (!nodeMap.has(key)) {
        nodeMap.set(key, {
          key,
          id: cur.__id__ ?? null,
          value: valPreview,
          nextKey,
          nextTruncated,
        });
      }

      if (!cur.next || typeof cur.next !== "object") break;
      cur = cur.next;
      guard++;
    }

    listChains[varName] = chainKeys;
  }

  return { nodeMap, pointers, listChains };
}

/**
 * Build a complete live view-model for linked list operations (create, insert, delete, reverse)
 * keeping all active nodes stably positioned so broken & newly created links are clearly visible.
 */
export function buildLinkedListViewModel(events = [], currentStep = 0, primaryVarName = "head") {
  const curVars = events[currentStep]?.variables || {};
  const prevVars = currentStep > 0 ? (events[currentStep - 1]?.variables || {}) : {};

  const curSnap = collectLinkedListSnapshot(curVars);
  const prevSnap = collectLinkedListSnapshot(prevVars);

  const curPrimaryChain = curSnap.listChains[primaryVarName] || [];
  const allCurKeys = [...curSnap.nodeMap.keys()];

  // Check if primary chain covers every node currently alive in scope
  const primaryCoversAll =
    allCurKeys.length > 0 &&
    curPrimaryChain.length === allCurKeys.length &&
    allCurKeys.every((k) => curPrimaryChain.includes(k));

  let orderedKeys = [];
  if (primaryCoversAll) {
    orderedKeys = [...curPrimaryChain];
  } else {
    // Search backward in the current call (or overall) for the most recent single chain
    // containing these nodes so nodes don't jump or vanish mid-reversal.
    const curCallId = events[currentStep]?.callId ?? null;
    let bestAnchor = [];

    for (let i = currentStep; i >= 0; i--) {
      const ev = events[i];
      if (!ev) continue;
      if (i < currentStep && ev.callId !== curCallId && bestAnchor.length > 0) break;

      const snap = collectLinkedListSnapshot(ev.variables || {});
      for (const chain of Object.values(snap.listChains)) {
        const overlap = chain.filter((k) => curSnap.nodeMap.has(k)).length;
        if (overlap > bestAnchor.filter((k) => curSnap.nodeMap.has(k)).length) {
          bestAnchor = chain;
        }
      }
      if (bestAnchor.length >= allCurKeys.length && allCurKeys.every((k) => bestAnchor.includes(k))) {
        break;
      }
    }

    const seenOrder = new Set();
    bestAnchor.forEach((k) => {
      if (curSnap.nodeMap.has(k) && !seenOrder.has(k)) {
        seenOrder.add(k);
        orderedKeys.push(k);
      }
    });
    // Append any newly created nodes (e.g. newNode during createList)
    allCurKeys.forEach((k) => {
      if (!seenOrder.has(k)) {
        seenOrder.add(k);
        orderedKeys.push(k);
      }
    });
  }

  const nodes = orderedKeys.map((key, idx) => {
    const curNode = curSnap.nodeMap.get(key);
    const prevNode = prevSnap.nodeMap.get(key);
    const isNewNode = !prevSnap.nodeMap.has(key);
    const valueChanged = prevNode && !deepEqual(prevNode.value, curNode.value);
    const linkChanged = prevNode && prevNode.nextKey !== curNode.nextKey;
    const brokeLinkTo =
      prevNode && prevNode.nextKey && prevNode.nextKey !== curNode.nextKey
        ? prevNode.nextKey
        : null;
    const createdLinkTo =
      curNode.nextKey && (!prevNode || prevNode.nextKey !== curNode.nextKey)
        ? curNode.nextKey
        : null;
    const brokeToNull = Boolean(prevNode && prevNode.nextKey && curNode.nextKey === null);

    return {
      ...curNode,
      index: idx,
      isNewNode,
      valueChanged,
      linkChanged,
      brokeLinkTo,
      createdLinkTo,
      brokeToNull,
    };
  });

  // Group pointer variable names by target node key (filtering out null pointers into nullPointers)
  const pointersByNode = {};
  const nullPointers = [];
  const movedPointers = [];

  for (const [varName, targetKey] of Object.entries(curSnap.pointers)) {
    const prevTarget = prevSnap.pointers[varName];
    const moved =
      currentStep > 0 &&
      Object.prototype.hasOwnProperty.call(prevSnap.pointers, varName) &&
      prevTarget !== targetKey;

    if (targetKey === null) {
      nullPointers.push({ name: varName, moved });
      if (moved) movedPointers.push(`${varName} → NULL`);
    } else if (curSnap.nodeMap.has(targetKey)) {
      if (!pointersByNode[targetKey]) pointersByNode[targetKey] = [];
      pointersByNode[targetKey].push({ name: varName, moved });
      if (moved) {
        const val = curSnap.nodeMap.get(targetKey).value;
        movedPointers.push(`${varName} → ${JSON.stringify(val)}`);
      }
    }
  }

  // Human-readable action summary for this step
  const actions = [];
  nodes.forEach((n) => {
    if (n.brokeLinkTo) {
      const oldTarget =
        curSnap.nodeMap.get(n.brokeLinkTo)?.value ??
        prevSnap.nodeMap.get(n.brokeLinkTo)?.value ??
        "?";
      actions.push({
        kind: "disconnect",
        text: `Disconnected ${JSON.stringify(n.value)} ✕ ${JSON.stringify(oldTarget)}`,
      });
    }
    if (n.brokeToNull) {
      actions.push({
        kind: "connect",
        text: `Set ${JSON.stringify(n.value)}.next → NULL`,
      });
    } else if (n.createdLinkTo) {
      const newTarget = curSnap.nodeMap.get(n.createdLinkTo)?.value ?? "?";
      actions.push({
        kind: "connect",
        text: `Connected ${JSON.stringify(n.value)}.next → ${JSON.stringify(newTarget)}`,
      });
    } else if (n.isNewNode) {
      actions.push({
        kind: "new",
        text: `Created Node(${JSON.stringify(n.value)})`,
      });
    }
  });

  if (actions.length === 0 && movedPointers.length > 0) {
    movedPointers.forEach((m) => actions.push({ kind: "move", text: `Pointer ${m}` }));
  }

  return {
    nodes,
    pointersByNode,
    nullPointers,
    actions,
  };
}
