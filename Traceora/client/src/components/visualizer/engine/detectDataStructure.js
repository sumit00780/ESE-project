function hasAnyKey(obj, keys) {
  return keys.some((k) => Object.prototype.hasOwnProperty.call(obj, k));
}

export function isLinkedListObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (hasAnyKey(value, ["left", "right", "children"])) return false;
  return Object.prototype.hasOwnProperty.call(value, "next");
}

export function isTreeObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return hasAnyKey(value, ["left", "right", "children"]);
}

export function isGraphObject(value, name = "") {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (value.__type__ || value.__class__) return false;
  const entries = Object.entries(value);
  if (entries.length === 0) return false;
  const allArrays = entries.every(([, v]) => Array.isArray(v));
  if (allArrays && (entries.length >= 2 || /graph|adj|edges|network/i.test(name))) {
    return true;
  }
  return false;
}

export function isDsuObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const parentKey = ["parent", "parents", "par", "p"].find(
    (k) => Array.isArray(value[k]) && value[k].length >= 2
  );
  if (!parentKey) return false;
  const pArr = value[parentKey];
  const validParents = pArr.every(
    (v) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v < pArr.length
  );
  if (!validParents) return false;

  const hasRankOrSize = ["rank", "ranks", "size", "sz"].some(
    (k) => Array.isArray(value[k]) && value[k].length === pArr.length
  );
  const className = typeof value.__class__ === "string" ? value.__class__ : "";
  return hasRankOrSize || /dsu|unionfind|disjoint/i.test(className);
}

export function isHashTableObject(value, name = "") {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (value.__type__ === "Map" || value.__type__ === "map" || value.__type__ === "HashMap") {
    return true;
  }
  const className = typeof value.__class__ === "string" ? value.__class__ : "";
  if (
    className &&
    /hash|map|dict/i.test(className) &&
    (Array.isArray(value.buckets) || Array.isArray(value.table) || Array.isArray(value.entries))
  ) {
    return true;
  }
  if (value.__type__ || className) return false;
  if (isTreeObject(value) || isLinkedListObject(value) || isGraphObject(value, name)) {
    return false;
  }
  const entries = Object.entries(value);
  if (entries.length === 0) return false;
  return (
    entries.length >= 2 ||
    /map|hash|dict|freq|count|seen|lookup|cache|memo|mp|hm|table/i.test(name)
  );
}

export function isAdjacencyMatrix(value, name = "") {
  if (!Array.isArray(value) || value.length < 2) return false;
  const n = value.length;
  const isSquare = value.every(
    (row) =>
      Array.isArray(row) &&
      row.length === n &&
      row.every((cell) => typeof cell === "number" || typeof cell === "boolean")
  );
  return isSquare && /graph|adj|matrix/i.test(name);
}

function isWeightedEdgeObject(cell, n) {
  if (!cell || typeof cell !== "object" || Array.isArray(cell)) return false;
  const target = cell.node ?? cell.to ?? cell.target ?? cell.v ?? cell.vertex ?? cell.neighbor ?? cell.dest;
  if (typeof target !== "number" || !Number.isInteger(target) || target < 0 || target >= n) {
    return false;
  }
  const weightKeys = ["distance", "dist", "weight", "w", "cost", "val"];
  return weightKeys.some((k) => typeof cell[k] === "number") || Object.keys(cell).length <= 4;
}

export function isAdjacencyListArray(value, name = "") {
  if (!Array.isArray(value) || value.length < 2) return false;
  if (!value.every((row) => Array.isArray(row))) return false;
  const n = value.length;
  const hasAnyEdge = value.some((row) => row.length > 0);

  // Structural detection: nested collection of Pair / Edge objects (e.g., ArrayList<ArrayList<Pair>>)
  if (
    hasAnyEdge &&
    value.every((row) => row.every((cell) => isWeightedEdgeObject(cell, n)))
  ) {
    return true;
  }

  // Named or weighted-tuple adjacency lists
  const hasGraphName = /graph|adj|edges|network|^g$/i.test(name);
  const allTuples =
    hasAnyEdge &&
    value.every((row) =>
      row.every(
        (cell) =>
          Array.isArray(cell) &&
          cell.length === 2 &&
          typeof cell[0] === "number" &&
          Number.isInteger(cell[0]) &&
          cell[0] >= 0 &&
          cell[0] < n &&
          typeof cell[1] === "number"
      )
    );
  if (allTuples && (hasGraphName || n >= 3)) return true;

  if (!hasGraphName) return false;
  return value.every((row) =>
    row.every(
      (cell) =>
        (typeof cell === "number" && Number.isInteger(cell) && cell >= 0 && cell < n) ||
        (Array.isArray(cell) && cell.length >= 2 && typeof cell[0] === "number") ||
        isWeightedEdgeObject(cell, n)
    )
  );
}

export function isSegTreeObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const cls = typeof value.__class__ === "string" ? value.__class__ : "";
  if (
    /seg(ment)?_?tree|fenwick|^bit$/i.test(cls) &&
    ["tree", "st", "seg", "segTree", "nodes", "bit"].some((k) => Array.isArray(value[k]))
  ) {
    return true;
  }
  return Array.isArray(value.tree) && Array.isArray(value.lazy) && value.tree.length >= 2;
}

export function isHeapObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (value.__type__ === "heap" || value.__type__ === "priority_queue") return true;
  const cls = typeof value.__class__ === "string" ? value.__class__ : "";
  return (
    /heap|priority_?queue/i.test(cls) &&
    ["heap", "arr", "data", "items", "elements", "values"].some((k) => Array.isArray(value[k]))
  );
}

export function detectDataStructure(value, name = "") {
  if (value === null) return "null";
  if (value === undefined || value === "undefined") return "undefined";

  if (typeof value === "object" && !Array.isArray(value)) {
    if (isHeapObject(value)) return "heap";
    if (value.__type__ === "stack") return "stack";
    if (value.__type__ === "queue") return "queue";
    if (value.__type__ === "deque") {
      return /^(st|stk)$/i.test(name) || /stack|stk/i.test(name) ? "stack" : "queue";
    }
    if (value.__type__ === "Set" || value.__type__ === "set") {
      return "set";
    }
    if (isDsuObject(value)) return "dsu";
    if (isSegTreeObject(value)) return "segtree";
    if (isTreeObject(value)) return "tree";
    if (isLinkedListObject(value)) return "linkedlist";
    if (isGraphObject(value, name)) return "graph";
    if (isHashTableObject(value, name)) return "hashtable";
    if (value.__type__ === "Map" || value.__type__ === "map") {
      return "hashtable";
    }
    return "object";
  }

  if (Array.isArray(value)) {
    if (isAdjacencyMatrix(value, name) || isAdjacencyListArray(value, name)) return "graph";
    if (/^(st|stk|mono_?stack)$/i.test(name) || /stack|stk/i.test(name)) return "stack";
    if (/^(q|que|mono_?queue)$/i.test(name) || /queue|que|bfs/i.test(name)) return "queue";
    if (/^(min|max)?_?heap$/i.test(name) || /^(pq|priority_?queue)$/i.test(name)) return "heap";
    if (value.length >= 2 && /seg(ment)?_?tree|fenwick|^bit$/i.test(name)) {
      return "segtree";
    }
    return "array";
  }

  if (typeof value === "number") return "number";
  if (typeof value === "string") return "string";
  if (typeof value === "boolean") return "boolean";

  return "unknown";
}
