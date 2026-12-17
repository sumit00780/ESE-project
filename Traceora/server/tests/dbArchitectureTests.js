require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });

const assert = require("assert");
const http = require("http");
const path = require("path");
const { spawn } = require("child_process");
const mongoose = require("mongoose");

const { connectDB, getDbHealth, disconnectDB } = require("../src/config/db");
const { app } = require("../src/server");
const User = require("../src/models/User");
const Session = require("../src/models/Session");
const PasswordResetToken = require("../src/models/PasswordResetToken");
const Project = require("../src/models/Project");
const File = require("../src/models/File");

function createClient(baseUrl) {
  let cookieHeader = "";
  let csrfToken = "";

  return {
    async request(method, urlPath, body = null, { includeCsrf = true } = {}) {
      const headers = {};
      if (cookieHeader) headers.Cookie = cookieHeader;
      if (body !== null) headers["Content-Type"] = "application/json";
      if (includeCsrf && csrfToken && ["POST", "PUT", "PATCH", "DELETE"].includes(method.toUpperCase())) {
        headers["X-CSRF-Token"] = csrfToken;
      }

      const res = await fetch(`${baseUrl}${urlPath}`, {
        method,
        headers,
        body: body !== null ? JSON.stringify(body) : undefined,
      });

      const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
      for (const raw of setCookies) {
        const kv = raw.split(";")[0];
        const [name, val] = kv.split("=");
        if (!val || raw.includes("Max-Age=0") || raw.includes("Expires=Thu, 01 Jan 1970")) {
          if (cookieHeader.startsWith(`${name}=`)) cookieHeader = "";
        } else {
          cookieHeader = kv;
        }
      }

      let data = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }
      if (data?.csrfToken) csrfToken = data.csrfToken;
      return { status: res.status, data };
    },
  };
}

async function clearTestDb() {
  await Promise.all([
    User.deleteMany({}),
    Session.deleteMany({}),
    PasswordResetToken.deleteMany({}),
    Project.deleteMany({}),
    File.deleteMany({}),
  ]);
}

async function startChildServer(port, testDbUri) {
  const serverEntry = path.join(__dirname, "..", "src", "server.js");
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [serverEntry], {
      env: {
        ...process.env,
        PORT: String(port),
        MONGODB_URI: testDbUri,
        NODE_ENV: "test",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    let settled = false;
    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill();
        reject(new Error("Child server startup timed out"));
      }
    }, 8000);

    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk.toString();
      if (!settled && output.includes("listening on port")) {
        settled = true;
        clearTimeout(timeout);
        resolve(child);
      }
    });
    child.stderr.on("data", (chunk) => {
      output += chunk.toString();
    });
    child.on("exit", (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        reject(new Error(`Child server exited early (${code}): ${output}`));
      }
    });
  });
}

async function stopChildServer(child) {
  if (!child || child.killed) return;
  await new Promise((resolve) => {
    child.once("exit", resolve);
    child.kill();
    setTimeout(resolve, 1500);
  });
}

(async () => {
  const testDbUri = process.env.MONGODB_TEST_URI || "mongodb://127.0.0.1:27017/traceora_test";

  let passed = 0;
  let failed = 0;

  async function runTest(name, fn) {
    try {
      await fn();
      passed++;
      console.log(`  [PASS] ${name}`);
    } catch (err) {
      failed++;
      console.error(`  [FAIL] ${name} -> ${err.message}`);
    }
  }

  console.log("\n=== Traceora Phase 6 Real MongoDB Architecture Tests ===");

  // 1. Database connection & failure handling
  await runTest("1. Database connection failure handling (bad URI -> disconnected + 503)", async () => {
    let threw = false;
    try {
      await connectDB("mongodb://127.0.0.1:27099/traceora_unreachable");
    } catch {
      threw = true;
    }
    assert(threw, "Expected connection failure on unreachable port");
    const health = getDbHealth();
    assert.strictEqual(health.ok, false);

    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const url = `http://127.0.0.1:${server.address().port}`;
    try {
      const c = createClient(url);
      const loginRes = await c.request("POST", "/api/auth/login", {
        email: "x@example.com",
        password: "Password1",
      });
      assert.strictEqual(loginRes.status, 503);

      const healthRes = await c.request("GET", "/api/health");
      assert.strictEqual(healthRes.status, 200);
      assert.strictEqual(healthRes.data.db.ok, false);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });

  // Connect to real test database
  await connectDB(testDbUri);
  await Promise.all([
    User.syncIndexes(),
    Project.syncIndexes(),
    File.syncIndexes(),
    Session.syncIndexes(),
    PasswordResetToken.syncIndexes(),
  ]);
  await clearTestDb();

  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const clientA = createClient(baseUrl);
    const clientB = createClient(baseUrl);
    let userAId = null;

    await runTest("2. Database connection & health endpoint report connected", async () => {
      assert.strictEqual(getDbHealth().ok, true);
      const h = await clientA.request("GET", "/api/health");
      assert.strictEqual(h.status, 200);
      assert.strictEqual(h.data.db.ok, true);
      assert.strictEqual(h.data.db.state, "connected");
    });

    await runTest("3. User creation, password hash storage & sensitive field exclusion", async () => {
      const res = await clientA.request("POST", "/api/auth/signup", {
        username: "db_tester",
        email: "dbtester@example.com",
        password: "Password1",
        confirmPassword: "Password1",
      });
      assert.strictEqual(res.status, 201);
      userAId = res.data.user.id;
      assert.strictEqual(res.data.user.passwordHash, undefined);
      assert.strictEqual(res.data.user.tokenVersion, undefined);

      const rawUser = await User.findById(userAId).select("+passwordHash").lean();
      assert(rawUser.passwordHash.startsWith("$2"), "Expected bcrypt hash");
      assert.notStrictEqual(rawUser.passwordHash, "Password1");

      const serialized = (await User.findById(userAId)).toJSON();
      assert.strictEqual(serialized.passwordHash, undefined);
      assert.strictEqual(serialized.tokenVersion, undefined);
    });

    await runTest("4. Duplicate email rejection (API 409 & MongoDB unique index E11000)", async () => {
      const dupApi = await createClient(baseUrl).request("POST", "/api/auth/signup", {
        username: "db_tester2",
        email: "DBTESTER@example.com",
        password: "Password1",
        confirmPassword: "Password1",
      });
      assert.strictEqual(dupApi.status, 409);

      await assert.rejects(
        () =>
          User.create({
            username: "direct_dup",
            email: "dbtester@example.com",
            passwordHash: "$2b$12$abcdefghijklmnopqrstuvwxyz0123456789012345678901",
          }),
        (err) => err.code === 11000
      );
    });

    await runTest("5. User retrieval (/api/auth/me)", async () => {
      const me = await clientA.request("GET", "/api/auth/me");
      assert.strictEqual(me.status, 200);
      assert.strictEqual(me.data.user.id, userAId);
      assert.strictEqual(me.data.user.email, "dbtester@example.com");
    });

    let proj1Id = null;
    let proj2Id = null;
    let proj3Id = null;

    await runTest("6. Multiple projects per user, status field & bounded pagination", async () => {
      const p1 = await clientA.request("POST", "/api/projects", {
        projectName: "Alpha",
        description: "First",
        defaultLanguage: "python",
      });
      const p2 = await clientA.request("POST", "/api/projects", {
        projectName: "Beta",
        description: "Second",
        defaultLanguage: "javascript",
      });
      const p3 = await clientA.request("POST", "/api/projects", {
        projectName: "Gamma",
        description: "Third",
        defaultLanguage: "cpp",
      });
      assert.strictEqual(p1.status, 201);
      assert.strictEqual(p2.status, 201);
      assert.strictEqual(p3.status, 201);
      assert.strictEqual(p1.data.project.status, "active");

      proj1Id = p1.data.project.id;
      proj2Id = p2.data.project.id;
      proj3Id = p3.data.project.id;

      const arch = await clientA.request("PATCH", `/api/projects/${proj3Id}`, {
        status: "archived",
      });
      assert.strictEqual(arch.status, 200);
      assert.strictEqual(arch.data.project.status, "archived");

      const page1 = await clientA.request("GET", "/api/projects?sort=projectName&page=1&limit=2");
      assert.strictEqual(page1.status, 200);
      assert.strictEqual(page1.data.projects.length, 2);
      assert.strictEqual(page1.data.pagination.total, 3);
      assert.strictEqual(page1.data.pagination.totalPages, 2);

      const page2 = await clientA.request("GET", "/api/projects?sort=projectName&page=2&limit=2");
      assert.strictEqual(page2.data.projects.length, 1);

      const archivedOnly = await clientA.request("GET", "/api/projects?status=archived");
      assert.strictEqual(archivedOnly.data.projects.length, 1);
      assert.strictEqual(archivedOnly.data.projects[0].id, proj3Id);
    });

    await runTest("7. Multiple files, nested folders, folder/file rename, move & entryFilePath sync", async () => {
      // Create nested folder without pre-creating parent (auto-creates ancestor)
      const mkFolder = await clientA.request("PATCH", `/api/projects/${proj1Id}`, {
        folderAction: { type: "create", name: "trees", parentPath: "src/dsa" },
      });
      assert.strictEqual(mkFolder.status, 200);
      assert(mkFolder.data.project.folders.some((f) => f.path === "src"));
      assert(mkFolder.data.project.folders.some((f) => f.path === "src/dsa"));
      assert(mkFolder.data.project.folders.some((f) => f.path === "src/dsa/trees"));

      // Create multiple files
      const f1 = await clientA.request("POST", `/api/projects/${proj1Id}/files`, {
        fileName: "bst.py",
        parentFolder: "src/dsa/trees",
        sourceCode: "class Node: pass\n",
      });
      const f2 = await clientA.request("POST", `/api/projects/${proj1Id}/files`, {
        fileName: "notes.txt",
        parentFolder: "src",
        sourceCode: "hello\n",
      });
      assert.strictEqual(f1.status, 201);
      assert.strictEqual(f2.status, 201);
      const bstId = f1.data.file.id;

      // Set entryFilePath to nested file
      await clientA.request("PATCH", `/api/projects/${proj1Id}`, {
        entryFilePath: "src/dsa/trees/bst.py",
      });

      // Rename parent folder 'src/dsa' -> 'src/algo' and check entryFilePath cascades
      const renFolder = await clientA.request("PATCH", `/api/projects/${proj1Id}`, {
        folderAction: { type: "rename", oldPath: "src/dsa", newName: "algo" },
      });
      assert.strictEqual(renFolder.status, 200);
      assert.strictEqual(renFolder.data.project.entryFilePath, "src/algo/trees/bst.py");
      assert(renFolder.data.files.some((f) => f.filePath === "src/algo/trees/bst.py"));

      // Rename & move file to new folder 'lib/core'
      const moveFile = await clientA.request("PUT", `/api/projects/${proj1Id}/files/${bstId}`, {
        fileName: "avl.py",
        parentFolder: "lib/core",
        sourceCode: "class AVL: pass\n",
      });
      assert.strictEqual(moveFile.status, 200);
      assert.strictEqual(moveFile.data.file.filePath, "lib/core/avl.py");

      const reopened = await clientA.request("GET", `/api/projects/${proj1Id}`);
      assert.strictEqual(reopened.data.project.entryFilePath, "lib/core/avl.py");
      assert(reopened.data.project.folders.some((f) => f.path === "lib/core"));

      // Delete file
      const delFile = await clientA.request("DELETE", `/api/projects/${proj1Id}/files/${f2.data.file.id}`);
      assert.strictEqual(delFile.status, 200);
      const remaining = await File.countDocuments({ projectId: proj1Id });
      assert.strictEqual(remaining, 2); // starter main.py + avl.py
    });

    await runTest("8. Project deletion removes all files (no orphaned files)", async () => {
      const beforeCount = await File.countDocuments({ projectId: proj1Id });
      assert(beforeCount > 0);
      const del = await clientA.request("DELETE", `/api/projects/${proj1Id}`);
      assert.strictEqual(del.status, 200);
      const afterCount = await File.countDocuments({ projectId: proj1Id });
      assert.strictEqual(afterCount, 0);
    });

    await runTest("9. User ownership restrictions across users", async () => {
      const sb = await clientB.request("POST", "/api/auth/signup", {
        username: "other_user",
        email: "other@example.com",
        password: "Password1",
        confirmPassword: "Password1",
      });
      assert.strictEqual(sb.status, 201);

      assert.strictEqual((await clientB.request("GET", `/api/projects/${proj2Id}`)).status, 404);
      assert.strictEqual(
        (await clientB.request("PATCH", `/api/projects/${proj2Id}`, { projectName: "Hijack" })).status,
        404
      );
      assert.strictEqual((await clientB.request("DELETE", `/api/projects/${proj2Id}`)).status, 404);
    });

    await runTest("10. Database indexes verified on all 5 collections", async () => {
      const db = mongoose.connection.db;
      const userIdx = await db.collection("users").indexes();
      const projIdx = await db.collection("projects").indexes();
      const fileIdx = await db.collection("files").indexes();
      const sessIdx = await db.collection("sessions").indexes();
      const resetIdx = await db.collection("passwordresettokens").indexes();

      assert(userIdx.some((i) => i.key.email === 1 && i.unique === true), "Missing unique email index");
      assert(projIdx.some((i) => i.key.userId === 1 && i.key.projectNameLower === 1 && i.unique === true));
      assert(projIdx.some((i) => i.key.userId === 1 && i.key.updatedAt === -1));
      assert(fileIdx.some((i) => i.key.projectId === 1 && i.key.filePath === 1 && i.unique === true));
      assert(sessIdx.some((i) => i.key.expiresAt === 1 && i.expireAfterSeconds === 0));
      assert(resetIdx.some((i) => i.key.expiresAt === 1 && i.expireAfterSeconds === 0));
    });

    await runTest("11. Invalid schema data rejection at Mongoose & API levels", async () => {
      await assert.rejects(() =>
        User.create({
          username: "bad_email_user",
          email: "not-an-email",
          passwordHash: "$2b$12$abcdefghijklmnopqrstuvwxyz0123456789012345678901",
        })
      );
      await assert.rejects(() =>
        Project.create({
          userId: userAId,
          projectName: "BadStatus",
          projectNameLower: "badstatus",
          status: "deleted_invalid",
        })
      );
      await assert.rejects(() =>
        File.create({
          projectId: proj2Id,
          userId: userAId,
          fileName: "test.rb",
          filePath: "test.rb",
          language: "ruby",
        })
      );
      const badFolder = await clientA.request("PATCH", `/api/projects/${proj2Id}`, {
        folderAction: { type: "create", name: "evil", parentPath: "../escape" },
      });
      assert.strictEqual(badFolder.status, 400);
    });

    await runTest("12. User deletion cascade removes projects, files, sessions & reset tokens", async () => {
      const targetUser = await User.findById(userAId);
      await PasswordResetToken.create({
        userId: targetUser._id,
        tokenHash: "abc123hash",
        expiresAt: new Date(Date.now() + 60000),
      });
      await User.findOneAndDelete({ _id: targetUser._id });

      assert.strictEqual(await Project.countDocuments({ userId: targetUser._id }), 0);
      assert.strictEqual(await File.countDocuments({ userId: targetUser._id }), 0);
      assert.strictEqual(await Session.countDocuments({ userId: targetUser._id }), 0);
      assert.strictEqual(await PasswordResetToken.countDocuments({ userId: targetUser._id }), 0);
    });
  } finally {
    await clearTestDb();
    await disconnectDB();
    if (typeof server.closeAllConnections === "function") server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }

  // 13. Data persistence across actual backend process restart
  await runTest("13. Data persists across full backend server process restart", async () => {
    const port1 = 3981;
    const port2 = 3982;
    let proc1 = null;
    let proc2 = null;

    try {
      proc1 = await startChildServer(port1, testDbUri);
      const c1 = createClient(`http://127.0.0.1:${port1}`);
      const signup = await c1.request("POST", "/api/auth/signup", {
        username: "persist_user",
        email: "persist@example.com",
        password: "Password1",
        confirmPassword: "Password1",
      });
      assert.strictEqual(signup.status, 201);

      const created = await c1.request("POST", "/api/projects", {
        projectName: "PersistentApp",
        defaultLanguage: "python",
      });
      assert.strictEqual(created.status, 201);
      const pid = created.data.project.id;

      await c1.request("POST", `/api/projects/${pid}/files`, {
        fileName: "algo.py",
        parentFolder: "core/math",
        sourceCode: "print(42)\n",
      });

      // Completely terminate backend process 1
      await stopChildServer(proc1);
      proc1 = null;

      // Start fresh backend process 2
      proc2 = await startChildServer(port2, testDbUri);
      const c2 = createClient(`http://127.0.0.1:${port2}`);
      const login = await c2.request("POST", "/api/auth/login", {
        email: "persist@example.com",
        password: "Password1",
      });
      assert.strictEqual(login.status, 200);

      const proj = await c2.request("GET", `/api/projects/${pid}`);
      assert.strictEqual(proj.status, 200);
      assert.strictEqual(proj.data.project.projectName, "PersistentApp");
      assert(proj.data.project.folders.some((f) => f.path === "core/math"));
      assert(proj.data.files.some((f) => f.filePath === "core/math/algo.py" && f.sourceCode === "print(42)\n"));
    } finally {
      await stopChildServer(proc1);
      await stopChildServer(proc2);
      await connectDB(testDbUri);
      await clearTestDb();
      await disconnectDB();
    }
  });

  console.log(`\nDB Architecture Summary: ${passed}/${passed + failed} tests passed.`);
  process.exitCode = failed > 0 ? 1 : 0;
})();
