require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });

const assert = require("assert");
const http = require("http");
const path = require("path");
const { pathToFileURL } = require("url");
const mongoose = require("mongoose");

const { connectDB, disconnectDB } = require("../src/config/db");
const { app } = require("../src/server");
const User = require("../src/models/User");
const Session = require("../src/models/Session");
const PasswordResetToken = require("../src/models/PasswordResetToken");
const Project = require("../src/models/Project");
const File = require("../src/models/File");
const {
  detectLanguageFromFilename,
  validateWorkspaceFile,
} = require("../src/config/languageSupport");

function createCookieJarClient(baseUrl) {
  let cookieHeader = "";
  let csrfToken = "";

  return {
    setCsrf(t) {
      csrfToken = t || "";
    },
    getCookie() {
      return cookieHeader;
    },
    clear() {
      cookieHeader = "";
      csrfToken = "";
    },
    async request(method, urlPath, body = null, { includeCsrf = true, customHeaders = {} } = {}) {
      const headers = { ...customHeaders };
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
      if (data?.csrfToken) {
        csrfToken = data.csrfToken;
      }
      return { status: res.status, data, headers: res.headers };
    },
  };
}

(async () => {
  const testDbUri =
    process.env.MONGODB_TEST_URI || "mongodb://127.0.0.1:27017/traceora_test";

  await connectDB(testDbUri);
  await Promise.all([
    User.deleteMany({}),
    Session.deleteMany({}),
    PasswordResetToken.deleteMany({}),
    Project.deleteMany({}),
    File.deleteMany({}),
  ]);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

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

  try {
    console.log("\n=== Traceora Auth, Cloud Workspace & Security Tests ===");

    const clientA = createCookieJarClient(baseUrl);
    const clientB = createCookieJarClient(baseUrl);

    // 1. Signup validation checks
    await runTest("Auth: reject invalid email, weak password, mismatched confirmPassword", async () => {
      const r1 = await clientA.request("POST", "/api/auth/signup", {
        username: "alice",
        email: "not-an-email",
        password: "Password1",
        confirmPassword: "Password1",
      });
      assert.strictEqual(r1.status, 400);

      const r2 = await clientA.request("POST", "/api/auth/signup", {
        username: "alice",
        email: "alice@example.com",
        password: "weak",
        confirmPassword: "weak",
      });
      assert.strictEqual(r2.status, 400);

      const r3 = await clientA.request("POST", "/api/auth/signup", {
        username: "alice",
        email: "alice@example.com",
        password: "Password1",
        confirmPassword: "Password2",
      });
      assert.strictEqual(r3.status, 400);
    });

    // 2. Successful signup + HttpOnly cookie + no passwordHash exposure
    await runTest("Auth: successful signup sets HttpOnly session cookie & hides passwordHash", async () => {
      const res = await clientA.request("POST", "/api/auth/signup", {
        username: "alice_dev",
        email: "alice@example.com",
        password: "Password1",
        confirmPassword: "Password1",
      });
      assert.strictEqual(res.status, 201);
      assert.strictEqual(res.data.user.email, "alice@example.com");
      assert.strictEqual(res.data.user.passwordHash, undefined);
      assert(clientA.getCookie().includes("traceora_sid="), "Expected session cookie");

      const me = await clientA.request("GET", "/api/auth/me");
      assert.strictEqual(me.status, 200);
      assert.strictEqual(me.data.user.username, "alice_dev");
    });

    // 3. Duplicate email rejection
    await runTest("Auth: duplicate email rejected (409)", async () => {
      const tmp = createCookieJarClient(baseUrl);
      const res = await tmp.request("POST", "/api/auth/signup", {
        username: "alice2",
        email: "ALICE@example.com",
        password: "Password1",
        confirmPassword: "Password1",
      });
      assert.strictEqual(res.status, 409);
    });

    // 4. Unauthenticated access blocked
    await runTest("Security: unauthenticated access to private routes returns 401", async () => {
      const anon = createCookieJarClient(baseUrl);
      assert.strictEqual((await anon.request("GET", "/api/auth/me")).status, 401);
      assert.strictEqual((await anon.request("GET", "/api/projects")).status, 401);
      assert.strictEqual(
        (await anon.request("POST", "/api/projects", { projectName: "Hack" })).status,
        401
      );
    });

    // 5. CSRF enforcement
    await runTest("Security: CSRF token required on authenticated mutations (403 without header)", async () => {
      const noCsrf = await clientA.request(
        "POST",
        "/api/projects",
        { projectName: "NoCsrfProj" },
        { includeCsrf: false }
      );
      assert.strictEqual(noCsrf.status, 403);
    });

    // 6. Mass-assignment & Profile update protection
    await runTest("Security: profile update updates whitelisted fields only", async () => {
      const res = await clientA.request("PATCH", "/api/auth/profile", {
        fullName: "Alice Lovelace",
        bio: "Algorithms",
        accountStatus: "suspended",
        tokenVersion: 99,
      });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.data.user.profile.fullName, "Alice Lovelace");
      assert.strictEqual(res.data.user.accountStatus, "active");
    });

    // 7. Cloud Projects CRUD, Nested Folders, Files, Conflict Detection
    let projectAId = null;
    let fileAId = null;
    let fileRev = 1;

    await runTest("Cloud: create project, nested folders, multi-language files, reopen", async () => {
      const created = await clientA.request("POST", "/api/projects", {
        projectName: "Algo-Suite",
        description: "Multi-file test workspace",
        defaultLanguage: "python",
      });
      assert.strictEqual(created.status, 201);
      projectAId = created.data.project.id;
      fileAId = created.data.files[0].id;
      fileRev = created.data.files[0].revision;

      // Create nested folders
      const f1 = await clientA.request("PATCH", `/api/projects/${projectAId}`, {
        folderAction: { type: "create", name: "src", parentPath: "" },
      });
      assert.strictEqual(f1.status, 200);
      const f2 = await clientA.request("PATCH", `/api/projects/${projectAId}`, {
        folderAction: { type: "create", name: "graphs", parentPath: "src" },
      });
      assert.strictEqual(f2.status, 200);

      // Add Python & Java & auxiliary README.md files inside nested folder
      const pyFile = await clientA.request("POST", `/api/projects/${projectAId}/files`, {
        fileName: "bfs.py",
        parentFolder: "src/graphs",
        sourceCode: "print('bfs')\n",
      });
      assert.strictEqual(pyFile.status, 201);
      assert.strictEqual(pyFile.data.file.language, "python");

      const mdFile = await clientA.request("POST", `/api/projects/${projectAId}/files`, {
        fileName: "README.md",
        parentFolder: "",
        sourceCode: "# Notes\n",
      });
      assert.strictEqual(mdFile.status, 201);
      assert.strictEqual(mdFile.data.file.category, "auxiliary");
      assert.strictEqual(mdFile.data.file.executable, false);

      // Reopen project restores all folders & files
      const reopened = await clientA.request("GET", `/api/projects/${projectAId}`);
      assert.strictEqual(reopened.status, 200);
      assert.strictEqual(reopened.data.project.folders.length, 2);
      assert.strictEqual(reopened.data.files.length, 3);
    });

    await runTest("Cloud: optimistic concurrency revision conflict detection (409)", async () => {
      const save1 = await clientA.request("PUT", `/api/projects/${projectAId}/files/${fileAId}`, {
        sourceCode: "print('v2')\n",
        expectedRevision: fileRev,
      });
      assert.strictEqual(save1.status, 200);
      assert.strictEqual(save1.data.file.revision, fileRev + 1);

      // Attempt save with stale revision
      const conflict = await clientA.request("PUT", `/api/projects/${projectAId}/files/${fileAId}`, {
        sourceCode: "print('stale overwrite')\n",
        expectedRevision: fileRev,
      });
      assert.strictEqual(conflict.status, 409);
      assert.strictEqual(conflict.data.conflict, true);
      assert.strictEqual(conflict.data.latestFile.sourceCode, "print('v2')\n");
    });

    await runTest("Cloud: rename folder cascades filePath, duplicate & search project", async () => {
      const renFolder = await clientA.request("PATCH", `/api/projects/${projectAId}`, {
        folderAction: { type: "rename", oldPath: "src/graphs", newName: "trees" },
      });
      assert.strictEqual(renFolder.status, 200);
      assert(renFolder.data.files.some((f) => f.filePath === "src/trees/bfs.py"));

      const dup = await clientA.request("POST", `/api/projects/${projectAId}/duplicate`, {});
      assert.strictEqual(dup.status, 201);
      assert(dup.data.project.projectName.includes("(Copy)"));

      const listSearch = await clientA.request("GET", "/api/projects?q=Copy&sort=projectName");
      assert.strictEqual(listSearch.status, 200);
      assert.strictEqual(listSearch.data.projects.length, 1);

      const delCopy = await clientA.request("DELETE", `/api/projects/${dup.data.project.id}`);
      assert.strictEqual(delCopy.status, 200);
    });

    // 8. Cross-user authorization isolation
    await runTest("Security: User B cannot read, modify, or delete User A projects", async () => {
      const sb = await clientB.request("POST", "/api/auth/signup", {
        username: "bob_dev",
        email: "bob@example.com",
        password: "Password1",
        confirmPassword: "Password1",
      });
      assert.strictEqual(sb.status, 201);

      assert.strictEqual((await clientB.request("GET", `/api/projects/${projectAId}`)).status, 404);
      assert.strictEqual(
        (await clientB.request("PATCH", `/api/projects/${projectAId}`, { projectName: "Stolen" })).status,
        404
      );
      assert.strictEqual(
        (await clientB.request("PUT", `/api/projects/${projectAId}/files/${fileAId}`, { sourceCode: "x=1" })).status,
        404
      );
      assert.strictEqual((await clientB.request("DELETE", `/api/projects/${projectAId}`)).status, 404);
    });

    // 9. Language Extension & File Compatibility Validation (Backend + Shared Frontend Constants)
    await runTest("Compatibility: strict extension rules, reject .c/.exe/.pdf/binary & mismatch", async () => {
      assert.strictEqual(detectLanguageFromFilename("main.py").language, "python");
      assert.strictEqual(detectLanguageFromFilename("App.jsx").language, "javascript");
      assert.strictEqual(detectLanguageFromFilename("Main.java").language, "java");
      assert.strictEqual(detectLanguageFromFilename("sol.cxx").language, "cpp");
      assert.strictEqual(detectLanguageFromFilename("util.hpp").executable, false);
      assert.strictEqual(detectLanguageFromFilename("prog.c").category, "unsupported");
      assert.strictEqual(detectLanguageFromFilename("tool.exe").category, "unsupported");

      // Frontend languageSupport.js mirror parity
      const feMod = await import(
        pathToFileURL(path.join(__dirname, "..", "..", "client", "src", "constants", "languageSupport.js")).href
      );
      assert.strictEqual(feMod.detectLanguageFromFilename("App.jsx").language, "javascript");
      assert.strictEqual(feMod.validateWorkspaceFile("malware.exe", "MZ").ok, false);
      assert.strictEqual(feMod.validateWorkspaceFile("main.c", "int main(){}").ok, false);

      // Cloud upload rejects unsupported files & null bytes
      const badExe = await clientA.request("POST", `/api/projects/${projectAId}/files`, {
        fileName: "run.exe",
        sourceCode: "abc",
      });
      assert.strictEqual(badExe.status, 400);

      const badBinary = await clientA.request("POST", `/api/projects/${projectAId}/files`, {
        fileName: "main2.py",
        sourceCode: "a\u0000b",
      });
      assert.strictEqual(badBinary.status, 400);

      // Execution & trace reject auxiliary/unsupported/mismatched files
      const execAux = await clientA.request("POST", "/api/code/execute", {
        code: "# readme",
        language: "python",
        fileName: "README.md",
      });
      assert.strictEqual(execAux.status, 400);

      const execMismatch = await clientA.request("POST", "/api/code/execute", {
        code: "print(1)",
        language: "python",
        fileName: "Main.java",
      });
      assert.strictEqual(execMismatch.status, 400);

      const traceHeader = await clientA.request("POST", "/api/trace", {
        code: "int f();",
        language: "cpp",
        fileName: "helper.h",
      });
      assert.strictEqual(traceHeader.status, 400);
    });

    // 10. Multi-file Java Execution via Piston
    await runTest("Execution: multi-file Java compilation & execution (Main.java + Helper.java)", async () => {
      const res = await clientA.request("POST", "/api/code/execute", {
        code: "public class Main { public static void main(String[] args) { System.out.println(Helper.sq(7)); } }",
        language: "java",
        fileName: "Main.java",
        files: [
          {
            fileName: "Main.java",
            sourceCode: "public class Main { public static void main(String[] args) { System.out.println(Helper.sq(7)); } }",
          },
          {
            fileName: "Helper.java",
            sourceCode: "public class Helper { public static int sq(int x) { return x * x; } }",
          },
        ],
      });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.data.execution.status, "success");
      assert.strictEqual(res.data.run.stdout.trim(), "49");
    });

    await runTest("Execution: multi-file C++ compilation & execution (main.cpp + helper.h)", async () => {
      const res = await clientA.request("POST", "/api/code/execute", {
        code: '#include <iostream>\n#include "helper.h"\nint main() { std::cout << sq(8) << std::endl; return 0; }',
        language: "cpp",
        fileName: "main.cpp",
        files: [
          {
            fileName: "main.cpp",
            sourceCode: '#include <iostream>\n#include "helper.h"\nint main() { std::cout << sq(8) << std::endl; return 0; }',
          },
          {
            fileName: "helper.h",
            sourceCode: "inline int sq(int x) { return x * x; }",
          },
        ],
      });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.data.execution.status, "success");
      assert.strictEqual(res.data.run.stdout.trim(), "64");
    });

    // 11. Forgot Password, Single-Use Reset Token, Session Invalidation, Login & Rate Limiting
    await runTest("Auth: forgot password privacy, single-use reset, session revocation, logout & login", async () => {
      // Does not reveal email existence
      const fReal = await clientA.request("POST", "/api/auth/forgot-password", { email: "alice@example.com" });
      const fFake = await clientA.request("POST", "/api/auth/forgot-password", { email: "nobody@example.com" });
      assert.strictEqual(fReal.status, 200);
      assert.strictEqual(fFake.status, 200);
      assert.strictEqual(fReal.data.message, fFake.data.message);

      // Generate a reset token via controller path (hashed in DB) cleanly by inspecting reset flow directly
      const crypto = require("crypto");
      const { hashToken } = require("../src/middleware/authMiddleware");
      const aliceDoc = await User.findOne({ email: "alice@example.com" });
      const rawReset = crypto.randomBytes(32).toString("hex");
      await PasswordResetToken.create({
        userId: aliceDoc._id,
        tokenHash: hashToken(rawReset),
        expiresAt: new Date(Date.now() + 60000),
      });

      const resetRes = await clientA.request("POST", "/api/auth/reset-password", {
        token: rawReset,
        newPassword: "NewPassword9",
        confirmNewPassword: "NewPassword9",
      });
      assert.strictEqual(resetRes.status, 200);

      // Prior session of Alice must now be invalidated!
      const oldSessionCheck = await clientA.request("GET", "/api/auth/me");
      assert.strictEqual(oldSessionCheck.status, 401);

      // Token reuse must fail
      const reuseRes = await clientA.request("POST", "/api/auth/reset-password", {
        token: rawReset,
        newPassword: "AnotherPassword9",
        confirmNewPassword: "AnotherPassword9",
      });
      assert.strictEqual(reuseRes.status, 400);

      // Login with wrong vs new password
      const badLogin = await clientA.request("POST", "/api/auth/login", {
        email: "alice@example.com",
        password: "Password1",
      });
      assert.strictEqual(badLogin.status, 401);

      const goodLogin = await clientA.request("POST", "/api/auth/login", {
        email: "alice@example.com",
        password: "NewPassword9",
      });
      assert.strictEqual(goodLogin.status, 200);

      // Logout clears & revokes session
      const out = await clientA.request("POST", "/api/auth/logout", {});
      assert.strictEqual(out.status, 200);
      assert.strictEqual((await clientA.request("GET", "/api/auth/me")).status, 401);
    });

    await runTest("Security: brute-force login attempts trigger rate limiting (429)", async () => {
      const brute = createCookieJarClient(baseUrl);
      let got429 = false;
      for (let i = 0; i < 12; i++) {
        const res = await brute.request("POST", "/api/auth/login", {
          email: "bob@example.com",
          password: "WrongPassword1",
        });
        if (res.status === 429) {
          got429 = true;
          break;
        }
      }
      assert(got429, "Expected HTTP 429 rate limit after repeated failed login attempts");
    });

    console.log(`\nAuth & Cloud Summary: ${passed}/${passed + failed} tests passed.`);
    process.exitCode = failed > 0 ? 1 : 0;
  } finally {
    await Promise.all([
      User.deleteMany({}),
      Session.deleteMany({}),
      PasswordResetToken.deleteMany({}),
      Project.deleteMany({}),
      File.deleteMany({}),
    ]);
    await disconnectDB();
    if (typeof server.closeAllConnections === "function") server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
})();
