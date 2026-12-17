import {
  detectDataStructure,
  isAdjacencyMatrix,
  isAdjacencyListArray,
} from "./detectDataStructure.js";

function getNodeValue(node) {
  if (!node || typeof node !== "object") return node;
  for (const key of ["val", "value", "data", "item", "key", "name", "id"]) {
    if (Object.prototype.hasOwnProperty.call(node, key)) {
      return node[key];
    }
  }
  const rest = Object.entries(node).filter(
    ([k]) => !["next", "prev", "left", "right", "children", "__class__", "__id__"].includes(k)
  );
  if (rest.length === 1) return rest[0][1];
  return rest.length ? Object.fromEntries(rest) : "{}";
}

function isTruncationMarker(val) {
  return typeof val === "string" && /^<.+>$/.test(val) && val !== "<circular>";
}

function normalizeLinkedList(head) {
  const nodes = [];
  let cur = head;
  let count = 0;
  let hasCycle = false;
  let isTruncated = false;
  let isDoubly = false;

  while (cur && typeof cur === "object" && count < 40) {
    if (cur === "<circular>") {
      hasCycle = true;
      break;
    }
    const nodeVal = getNodeValue(cur);
    if (isTruncationMarker(nodeVal) && isTruncationMarker(cur.next)) {
      isTruncated = true;
      break;
    }
    if (Object.prototype.hasOwnProperty.call(cur, "prev")) {
      isDoubly = true;
    }
    nodes.push({
      index: count,
      value: nodeVal,
      hasPrev: Object.prototype.hasOwnProperty.call(cur, "prev"),
      prevSet: cur.prev !== null && cur.prev !== undefined,
      raw: cur,
    });
    if (cur.next === "<circular>") {
      hasCycle = true;
      break;
    }
    if (isTruncationMarker(cur.next)) {
      isTruncated = true;
      break;
    }
    cur = cur.next;
    count++;
  }

  return { nodes, hasCycle, isTruncated, isDoubly };
}

function normalizeArrayTree(arr, name = "") {
  if (!Array.isArray(arr) || arr.length === 0) return null;
  const isOneIndexed = /seg(ment)?_?tree|fenwick/i.test(name) || (arr.length > 1 && arr[0] === 0 && /tree/i.test(name));
  let nextId = 1;

  function buildFromIndex(idx, depth = 0, side = null) {
    if (idx >= arr.length || depth > 6) return null;
    if (isOneIndexed && idx === 0) return null;
    const val = arr[idx];
    if (val === null || val === undefined) return null;
    const id = nextId++;
    const leftIdx = isOneIndexed ? idx * 2 : idx * 2 + 1;
    const rightIdx = isOneIndexed ? idx * 2 + 1 : idx * 2 + 2;
    const children = [];
    const leftChild = buildFromIndex(leftIdx, depth + 1, "L");
    const rightChild = buildFromIndex(rightIdx, depth + 1, "R");
    if (leftChild) children.push(leftChild);
    if (rightChild) children.push(rightChild);
    return {
      id,
      label: val,
      edgeLabel: `[${idx}]`,
      side,
      children,
      isLeaf: children.length === 0,
    };
  }

  return buildFromIndex(isOneIndexed ? 1 : 0, 0, null);
}

function normalizeTree(root, name = "") {
  if (Array.isArray(root)) {
    return normalizeArrayTree(root, name);
  }
  let nextId = 1;
  function build(node, depth = 0, edgeLabel = null, isRoot = false) {
    if (!node || typeof node !== "object" || node === "<circular>" || depth > 14) {
      return null;
    }
    const rawLabel = getNodeValue(node);
    if (isTruncationMarker(rawLabel) && isTruncationMarker(node.left)) {
      return null;
    }
    const isEnd = Boolean(
      node.isEnd ?? node.is_end ?? node.isWord ?? node.is_word ?? node.endOfWord ?? node.end
    );
    const hasDictChildren =
      node.children && typeof node.children === "object" && !Array.isArray(node.children);
    const label =
      edgeLabel != null && (rawLabel === "{}" || rawLabel === undefined || hasDictChildren)
        ? edgeLabel
        : isRoot && hasDictChildren && rawLabel === "{}"
          ? "root"
          : rawLabel;

    const id = nextId++;
    const children = [];

    if (Array.isArray(node.children)) {
      node.children.forEach((child) => {
        const built = build(child, depth + 1);
        if (built) children.push(built);
      });
    } else if (hasDictChildren) {
      Object.entries(node.children).forEach(([ch, child]) => {
        if (ch.startsWith("__") || ch === "<truncated>") return;
        const built = build(child, depth + 1, ch, false);
        if (built) {
          children.push({ ...built, edgeLabel: ch });
        }
      });
    } else {
      const hasLeft = Object.prototype.hasOwnProperty.call(node, "left");
      const hasRight = Object.prototype.hasOwnProperty.call(node, "right");
      if (hasLeft || hasRight) {
        const leftBuilt = node.left && typeof node.left === "object" ? build(node.left, depth + 1) : null;
        const rightBuilt = node.right && typeof node.right === "object" ? build(node.right, depth + 1) : null;
        if (leftBuilt) children.push({ ...leftBuilt, side: "L" });
        if (rightBuilt) children.push({ ...rightBuilt, side: "R" });
      }
    }

    return {
      id,
      label,
      edgeLabel,
      isEnd,
      children,
      isLeaf: children.length === 0,
    };
  }

  return build(root, 0, null, true);
}

function normalizeDsu(value) {
  if (!value || typeof value !== "object") return null;
  const parent =
    value.parent || value.parents || value.par || value.p || [];
  let rank = null;
  let rankLabel = "rank";
  if (Array.isArray(value.rank)) {
    rank = value.rank;
    rankLabel = "rank";
  } else if (Array.isArray(value.ranks)) {
    rank = value.ranks;
    rankLabel = "ranks";
  } else if (Array.isArray(value.size)) {
    rank = value.size;
    rankLabel = "size";
  } else if (Array.isArray(value.sz)) {
    rank = value.sz;
    rankLabel = "size";
  }
  return {
    parent: Array.isArray(parent) ? [...parent] : [],
    rank: Array.isArray(rank) ? [...rank] : null,
    rankLabel,
  };
}

function normalizeHashTable(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { entries: [] };
  }
  if (Array.isArray(value.entries)) {
    return {
      entries: value.entries.map((item, idx) =>
        Array.isArray(item)
          ? { key: item[0], value: item[1] }
          : { key: item?.key ?? idx, value: item?.value ?? item }
      ),
    };
  }
  if (value.entries && typeof value.entries === "object" && !Array.isArray(value.entries)) {
    return {
      entries: Object.entries(value.entries).map(([k, v]) => ({ key: k, value: v })),
    };
  }
  if (Array.isArray(value.buckets) || Array.isArray(value.table)) {
    const rawBuckets = value.buckets || value.table;
    const entries = [];
    rawBuckets.forEach((bucket, bIdx) => {
      if (bucket == null) return;
      if (Array.isArray(bucket)) {
        bucket.forEach((pair) => {
          if (Array.isArray(pair)) entries.push({ key: pair[0], value: pair[1], bucket: bIdx });
          else if (pair && typeof pair === "object") entries.push({ key: pair.key ?? pair.k ?? bIdx, value: pair.value ?? pair.val ?? pair.v ?? pair, bucket: bIdx });
        });
      } else {
        entries.push({ key: bIdx, value: bucket, bucket: bIdx });
      }
    });
    return { entries };
  }
  const entries = Object.entries(value)
    .filter(([k]) => !k.startsWith("__"))
    .map(([k, v]) => ({ key: k, value: v }));
  return { entries };
}

function extractEdgeEndpoint(item) {
  if (Array.isArray(item) && item.length >= 2) {
    return { v: String(item[0]), weight: item[1], weighted: true };
  }
  if (item && typeof item === "object") {
    const rawTarget =
      item.node ?? item.to ?? item.target ?? item.v ?? item.vertex ?? item.neighbor ?? item.dest ?? "";
    const v = rawTarget !== "" ? String(rawTarget) : "";
    const rawWeight =
      item.distance ?? item.dist ?? item.weight ?? item.w ?? item.cost ?? item.val ?? null;
    return { v, weight: rawWeight, weighted: rawWeight != null };
  }
  return { v: String(item), weight: null, weighted: false };
}

function normalizeHeap(value, name = "") {
  let values = [];
  let hasComparator = false;
  if (Array.isArray(value)) {
    values = [...value];
  } else if (value && typeof value === "object") {
    hasComparator = Boolean(value.hasComparator);
    const candidate =
      value.values || value.heap || value.arr || value.data || value.items || value.elements || [];
    if (Array.isArray(candidate)) values = [...candidate];
  }
  const mode = /max/i.test(name) ? "max" : "min";
  return { values, hasComparator, mode };
}

function normalizeSegTree(value, variables = {}, name = "") {
  let tree = [];
  let lazy = null;
  let kind = /fenwick|^bit$/i.test(name) ? "fenwick" : "segtree";

  if (Array.isArray(value)) {
    tree = [...value];
    if (Array.isArray(variables?.lazy)) lazy = [...variables.lazy];
    else if (Array.isArray(variables?.lz)) lazy = [...variables.lz];
  } else if (value && typeof value === "object") {
    const cls = typeof value.__class__ === "string" ? value.__class__ : "";
    if (/fenwick|^bit$/i.test(cls)) kind = "fenwick";
    const arrKey = ["tree", "st", "seg", "segTree", "nodes", "bit"].find((k) =>
      Array.isArray(value[k])
    );
    if (arrKey) tree = [...value[arrKey]];
    if (arrKey === "bit") kind = "fenwick";
    const lazyKey = ["lazy", "lz"].find((k) => Array.isArray(value[k]));
    if (lazyKey) lazy = [...value[lazyKey]];
  }

  return { kind, tree, lazy, oneIndexed: true };
}

function normalizeGraph(value, name = "") {
  const vertices = new Set();
  const edges = [];
  let directed = false;
  let weighted = false;

  if (Array.isArray(value)) {
    if (isAdjacencyMatrix(value, name || "adj")) {
      for (let i = 0; i < value.length; i++) {
        vertices.add(String(i));
        for (let j = 0; j < value[i].length; j++) {
          const cell = value[i][j];
          const active = typeof cell === "boolean" ? cell : cell !== 0;
          if (active) {
            if (typeof cell === "number" && cell !== 1) weighted = true;
            edges.push({
              from: String(i),
              to: String(j),
              weight: typeof cell === "number" && cell !== 1 ? cell : null,
            });
            if (value[j]?.[i] !== cell) directed = true;
          }
        }
      }
    } else if (isAdjacencyListArray(value, name || "graph")) {
      const edgeSet = new Set();
      for (let u = 0; u < value.length; u++) {
        vertices.add(String(u));
        for (const item of value[u]) {
          const parsed = extractEdgeEndpoint(item);
          if (!parsed.v) continue;
          if (parsed.weighted) weighted = true;
          vertices.add(parsed.v);
          edges.push({ from: String(u), to: parsed.v, weight: parsed.weight });
          edgeSet.add(`${u}->${parsed.v}`);
        }
      }
      directed = edges.some((e) => !edgeSet.has(`${e.to}->${e.from}`));
    }
  } else if (value && typeof value === "object") {
    const edgeSet = new Set();
    for (const [u, neighbors] of Object.entries(value)) {
      vertices.add(String(u));
      if (!Array.isArray(neighbors)) continue;
      for (const item of neighbors) {
        const parsed = extractEdgeEndpoint(item);
        if (!parsed.v) continue;
        if (parsed.weighted) weighted = true;
        vertices.add(parsed.v);
        edges.push({ from: String(u), to: parsed.v, weight: parsed.weight });
        edgeSet.add(`${u}->${parsed.v}`);
      }
    }
    directed = edges.some((e) => !edgeSet.has(`${e.to}->${e.from}`));
  }

  return {
    vertices: [...vertices],
    edges,
    directed,
    weighted,
  };
}

export function normalizeVariables(variables = {}, overrides = {}) {
  if (!variables || typeof variables !== "object" || Array.isArray(variables)) {
    return [];
  }

  const normalized = Object.entries(variables).map(([name, value]) => {
    const detected = detectDataStructure(value, name);
    const type = overrides[name] || detected;

    const listValues = Array.isArray(value)
      ? value
      : value && typeof value === "object" && Array.isArray(value.values)
        ? value.values
        : null;

    return {
      id: name,
      name,
      type,
      detectedType: detected,
      value,
      elements: listValues
        ? listValues.map((item, index) => ({ index, value: item }))
        : [],
      linkedList: type === "linkedlist" ? normalizeLinkedList(value) : null,
      tree: type === "tree" ? normalizeTree(value, name) : null,
      graph: type === "graph" ? normalizeGraph(value, name) : null,
      dsu: type === "dsu" ? normalizeDsu(value) : null,
      hashTable: type === "hashtable" ? normalizeHashTable(value) : null,
      heap: type === "heap" ? normalizeHeap(value, name) : null,
      segTree: type === "segtree" ? normalizeSegTree(value, variables, name) : null,
    };
  });

  // Scope-level DSU synthesis (e.g., standalone parent[] + rank[] arrays in Python/C++/JS)
  const hasDsuAlready = normalized.some((v) => v.type === "dsu");
  if (!hasDsuAlready) {
    const pName = ["parent", "parents", "par"].find(
      (k) =>
        Array.isArray(variables[k]) &&
        variables[k].length >= 2 &&
        variables[k].every((x) => typeof x === "number" && Number.isInteger(x) && x >= 0 && x < variables[k].length)
    );
    if (pName) {
      const pArr = variables[pName];
      const rKey = ["rank", "ranks", "size", "sz"].find(
        (k) => Array.isArray(variables[k]) && variables[k].length === pArr.length
      );
      if (rKey) {
        const rankLabel = rKey.startsWith("sz") || rKey === "size" ? "size" : "rank";
        normalized.unshift({
          id: "__scope_dsu__",
          name: `DSU (${pName}, ${rKey})`,
          type: "dsu",
          detectedType: "dsu",
          value: { parent: pArr, [rankLabel]: variables[rKey] },
          elements: [],
          linkedList: null,
          tree: null,
          graph: null,
          dsu: { parent: [...pArr], rank: [...variables[rKey]], rankLabel },
          hashTable: null,
        });
      }
    }
  }

  return normalized;
}

const VISUALIZABLE_TYPES = new Set([
  "array",
  "linkedlist",
  "stack",
  "queue",
  "tree",
  "graph",
  "set",
  "dsu",
  "hashtable",
  "heap",
  "segtree",
]);

export function getVisualizableVariables(variables = []) {
  return variables.filter((v) => VISUALIZABLE_TYPES.has(v.type));
}
