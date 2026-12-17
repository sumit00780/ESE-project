export const LANGUAGES = [
  {
    id: "javascript",
    label: "JavaScript",
    monacoLanguage: "javascript",
    judge0Id: 63,
    extension: "js",
    starterCode: `// Write your JavaScript code here

function main() {
    console.log("Hello from Traceora!");
}

main();`
  },
  {
    id: "python",
    label: "Python",
    monacoLanguage: "python",
    judge0Id: 71,
    extension: "py",
    starterCode: `# Write your Python code here

def main():
    print("Hello from Traceora!")

main()`
  },
  {
    id: "java",
    label: "Java",
    monacoLanguage: "java",
    judge0Id: 62,
    extension: "java",
    starterCode: `public class Main {
    public static void main(String[] args) {
        System.out.println("Hello from Traceora!");
    }
}`
  },
  {
    id: "cpp",
    label: "C++",
    monacoLanguage: "cpp",
    judge0Id: 54,
    extension: "cpp",
    starterCode: `#include <iostream>
using namespace std;

int main() {
    cout << "Hello from Traceora!" << endl;
    return 0;
}`
  }
];

export const DEFAULT_LANGUAGE = "javascript";

export const EXAMPLE_SNIPPETS = {
  javascript: [
    {
      id: "bubble_sort",
      label: "Sorting: Bubble Sort",
      code: `let arr = [34, 12, 25, 8, 19];

for (let i = 0; i < arr.length - 1; i++) {
  for (let j = 0; j < arr.length - i - 1; j++) {
    if (arr[j] > arr[j + 1]) {
      let temp = arr[j];
      arr[j] = arr[j + 1];
      arr[j + 1] = temp;
    }
  }
}
console.log("Sorted:", arr);`
    },
    {
      id: "recursion_factorial",
      label: "Recursion: Factorial",
      code: `function factorial(n) {
  if (n <= 1) {
    return 1;
  }
  return n * factorial(n - 1);
}

console.log("4! =", factorial(4));`
    },
    {
      id: "recursion_fib",
      label: "Recursion: Fibonacci Tree",
      code: `function fib(n) {
  if (n <= 1) return n;
  return fib(n - 1) + fib(n - 2);
}

console.log("fib(4) =", fib(4));`
    },
    {
      id: "linked_list",
      label: "Linked List: Build & Traverse",
      code: `class Node {
  constructor(val) {
    this.val = val;
    this.next = null;
  }
}

let head = new Node(10);
head.next = new Node(20);
head.next.next = new Node(30);

let curr = head;
while (curr !== null) {
  console.log(curr.val);
  curr = curr.next;
}`
    },
    {
      id: "graph_bfs",
      label: "Graph: BFS Traversal",
      code: `let graph = {
  A: ["B", "C"],
  B: ["D", "E"],
  C: ["F"],
  D: [],
  E: ["F"],
  F: []
};

let visited = [];
let queue = ["A"];

while (queue.length > 0) {
  let curr = queue.shift();
  if (!visited.includes(curr)) {
    visited.push(curr);
    for (let next of graph[curr]) {
      if (!visited.includes(next)) {
        queue.push(next);
      }
    }
  }
}
console.log("BFS:", visited);`
    },
    {
      id: "binary_tree",
      label: "Binary Tree: Inorder",
      code: `class TreeNode {
  constructor(val) {
    this.val = val;
    this.left = null;
    this.right = null;
  }
}

let root = new TreeNode(10);
root.left = new TreeNode(5);
root.right = new TreeNode(15);
root.left.left = new TreeNode(2);
root.left.right = new TreeNode(7);

let visited = [];
function inorder(node) {
  if (!node) return;
  inorder(node.left);
  visited.push(node.val);
  inorder(node.right);
}
inorder(root);
console.log("Inorder:", visited);`
    }
  ],
  python: [
    {
      id: "bubble_sort",
      label: "Sorting: Bubble Sort",
      code: `arr = [34, 12, 25, 8, 19]

for i in range(len(arr) - 1):
    for j in range(len(arr) - i - 1):
        if arr[j] > arr[j + 1]:
            arr[j], arr[j + 1] = arr[j + 1], arr[j]

print("Sorted:", arr)`
    },
    {
      id: "recursion_factorial",
      label: "Recursion: Factorial",
      code: `def factorial(n):
    if n <= 1:
        return 1
    return n * factorial(n - 1)

print("4! =", factorial(4))`
    },
    {
      id: "recursion_fib",
      label: "Recursion: Fibonacci Tree",
      code: `def fib(n):
    if n <= 1:
        return n
    return fib(n - 1) + fib(n - 2)

print("fib(4) =", fib(4))`
    },
    {
      id: "linked_list",
      label: "Linked List: Build & Traverse",
      code: `class Node:
    def __init__(self, val):
        self.val = val
        self.next = None

head = Node(10)
head.next = Node(20)
head.next.next = Node(30)

curr = head
while curr is not None:
    print(curr.val)
    curr = curr.next`
    },
    {
      id: "graph_bfs",
      label: "Graph: BFS Traversal",
      code: `from collections import deque

graph = {
    "A": ["B", "C"],
    "B": ["D", "E"],
    "C": ["F"],
    "D": [],
    "E": ["F"],
    "F": []
}

visited = []
queue = deque(["A"])

while queue:
    curr = queue.popleft()
    if curr not in visited:
        visited.append(curr)
        for nxt in graph[curr]:
            if nxt not in visited:
                queue.append(nxt)

print("BFS:", visited)`
    },
    {
      id: "binary_tree",
      label: "Binary Tree: Inorder",
      code: `class TreeNode:
    def __init__(self, val):
        self.val = val
        self.left = None
        self.right = None

root = TreeNode(10)
root.left = TreeNode(5)
root.right = TreeNode(15)
root.left.left = TreeNode(2)
root.left.right = TreeNode(7)

visited = []
def inorder(node):
    if node is None:
        return
    inorder(node.left)
    visited.append(node.val)
    inorder(node.right)

inorder(root)
print("Inorder:", visited)`
    },
    {
      id: "trie",
      label: "Trie: Insert & Search",
      code: `class TrieNode:
    def __init__(self):
        self.children = {}
        self.isEnd = False

trie = TrieNode()
words = ["cat", "car", "dog"]
for w in words:
    cur = trie
    for ch in w:
        if ch not in cur.children:
            cur.children[ch] = TrieNode()
        cur = cur.children[ch]
    cur.isEnd = True

query = "car"
cur = trie
found = True
for ch in query:
    if ch not in cur.children:
        found = False
        break
    cur = cur.children[ch]
print("Found", query, ":", found and cur.isEnd)`
    },
    {
      id: "hashtable_twosum",
      label: "Hash Table: Two Sum",
      code: `nums = [2, 7, 11, 15]
target = 9
seen = {}
ans = []
for i in range(len(nums)):
    need = target - nums[i]
    if need in seen:
        ans = [seen[need], i]
        break
    seen[nums[i]] = i
print("Indices:", ans)`
    }
  ],
  java: [
    {
      id: "dijkstra_shortest_path",
      label: "Graph: Dijkstra Shortest Path",
      code: `import java.util.*;

public class Dijkstra {
    static class Pair {
        int node;
        int distance;

        Pair(int node, int distance) {
            this.node = node;
            this.distance = distance;
        }
    }

    static void addEdge(ArrayList<ArrayList<Pair>> adj, int u, int v, int w) {
        adj.get(u).add(new Pair(v, w));
        adj.get(v).add(new Pair(u, w));
    }

    public static void main(String[] args) {
        int V = 5;
        ArrayList<ArrayList<Pair>> adj = new ArrayList<>();
        for (int i = 0; i < V; i++) {
            adj.add(new ArrayList<>());
        }

        addEdge(adj, 0, 1, 2);
        addEdge(adj, 0, 2, 4);
        addEdge(adj, 1, 2, 1);
        addEdge(adj, 2, 4, 3);
        addEdge(adj, 2, 3, 6);
        addEdge(adj, 4, 3, 1);

        int[] dist = new int[V];
        Arrays.fill(dist, Integer.MAX_VALUE);
        dist[0] = 0;

        PriorityQueue<Pair> pq = new PriorityQueue<>((a, b) -> a.distance - b.distance);
        pq.add(new Pair(0, 0));

        while (!pq.isEmpty()) {
            Pair current = pq.poll();
            int u = current.node;
            int d = current.distance;

            if (d > dist[u]) {
                continue;
            }

            for (Pair edge : adj.get(u)) {
                int v = edge.node;
                int weight = edge.distance;
                if (dist[u] + weight < dist[v]) {
                    dist[v] = dist[u] + weight;
                    pq.add(new Pair(v, dist[v]));
                }
            }
        }

        for (int i = 0; i < V; i++) {
            System.out.println("Node " + i + " = " + dist[i]);
        }
    }
}`
    },
    {
      id: "dsu_union_find",
      label: "DSU: Union-Find & Path Compression",
      code: `import java.util.Arrays;

public class DSU {

    int[] parent;
    int[] rank;
    int n;

    public DSU(int n) {
        this.n = n;
        parent = new int[n];
        rank = new int[n];

        for (int i = 0; i < n; i++) {
            parent[i] = i;
            rank[i] = 0;
        }
    }

    public int find(int x) {
        if (parent[x] != x) {
            parent[x] = find(parent[x]);
        }
        return parent[x];
    }

    public void union(int x, int y) {
        int rootX = find(x);
        int rootY = find(y);

        if (rootX == rootY) {
            return;
        }

        if (rank[rootX] < rank[rootY]) {
            parent[rootX] = rootY;
        }
        else if (rank[rootX] > rank[rootY]) {
            parent[rootY] = rootX;
        }
        else {
            parent[rootY] = rootX;
            rank[rootX]++;
        }
    }

    public boolean connected(int x, int y) {
        return find(x) == find(y);
    }

    public void display() {
        System.out.println("Parent: " + Arrays.toString(parent));
        System.out.println("Rank:   " + Arrays.toString(rank));
    }

    public static void main(String[] args) {

        DSU dsu = new DSU(7);

        System.out.println("Initial DSU:");
        dsu.display();

        dsu.union(0, 1);
        dsu.union(1, 2);
        dsu.union(3, 4);
        dsu.union(5, 6);
        dsu.union(4, 5);

        System.out.println("\\nAfter Union Operations:");
        dsu.display();

        System.out.println("\\nConnectivity Checks:");

        System.out.println("0 and 2: " + dsu.connected(0, 2));
        System.out.println("0 and 5: " + dsu.connected(0, 5));
        System.out.println("3 and 6: " + dsu.connected(3, 6));
        System.out.println("1 and 4: " + dsu.connected(1, 4));
    }
}`
    },
    {
      id: "bubble_sort",
      label: "Sorting: Bubble Sort",
      code: `public class Main {
    public static void main(String[] args) {
        int[] arr = {34, 12, 25, 8, 19};
        for (int i = 0; i < arr.length - 1; i++) {
            for (int j = 0; j < arr.length - i - 1; j++) {
                if (arr[j] > arr[j + 1]) {
                    int temp = arr[j];
                    arr[j] = arr[j + 1];
                    arr[j + 1] = temp;
                }
            }
        }
        for (int x : arr) System.out.print(x + " ");
    }
}`
    },
    {
      id: "recursion_factorial",
      label: "Recursion: Factorial",
      code: `public class Main {
    static int factorial(int n) {
        if (n <= 1) return 1;
        return n * factorial(n - 1);
    }

    public static void main(String[] args) {
        System.out.println("4! = " + factorial(4));
    }
}`
    },
    {
      id: "linked_list",
      label: "Linked List: Build & Traverse",
      code: `public class Main {
    static class Node {
        int val;
        Node next;
        Node(int v) { val = v; }
    }

    public static void main(String[] args) {
        Node head = new Node(10);
        head.next = new Node(20);
        head.next.next = new Node(30);

        Node curr = head;
        while (curr != null) {
            System.out.println(curr.val);
            curr = curr.next;
        }
    }
}`
    }
  ],
  cpp: [
    {
      id: "bubble_sort",
      label: "Sorting: Bubble Sort",
      code: `#include <iostream>
#include <vector>
using namespace std;

int main() {
    vector<int> arr = {34, 12, 25, 8, 19};
    for (int i = 0; i < (int)arr.size() - 1; i++) {
        for (int j = 0; j < (int)arr.size() - i - 1; j++) {
            if (arr[j] > arr[j + 1]) {
                int temp = arr[j];
                arr[j] = arr[j + 1];
                arr[j + 1] = temp;
            }
        }
    }
    for (int x : arr) cout << x << " ";
    return 0;
}`
    },
    {
      id: "recursion_factorial",
      label: "Recursion: Factorial",
      code: `#include <iostream>
using namespace std;

int factorial(int n) {
    if (n <= 1) return 1;
    return n * factorial(n - 1);
}

int main() {
    cout << "4! = " << factorial(4) << endl;
    return 0;
}`
    },
    {
      id: "linked_list",
      label: "Linked List: Build & Traverse",
      code: `#include <iostream>
using namespace std;

struct Node {
    int val;
    Node* next;
    Node(int v) : val(v), next(nullptr) {}
};

int main() {
    Node* head = new Node(10);
    head->next = new Node(20);
    head->next->next = new Node(30);

    Node* curr = head;
    while (curr != nullptr) {
        cout << curr->val << endl;
        curr = curr->next;
    }
    return 0;
}`
    }
  ]
};
