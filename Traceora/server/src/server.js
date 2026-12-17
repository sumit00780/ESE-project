require("dotenv").config();

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const axios = require("axios");
const { execFile } = require("child_process");

const { connectDB, getDbHealth } = require("./config/db");
const { buildCorsOptions } = require("./middleware/securityMiddleware");
const authRoutes = require("./routes/authRoutes");
const projectRoutes = require("./routes/projectRoutes");
const codeRoutes = require("./routes/codeRoutes");
const traceRoutes = require("./routes/traceRoutes");
const analysisRoutes = require("./routes/analysisRoutes");
const errorMiddleware = require("./middleware/errorMiddleware");

const app = express();

app.set("trust proxy", 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "same-site" },
  })
);
app.use(cors(buildCorsOptions()));
app.use(cookieParser());
app.use(express.json({ limit: "1mb" }));

app.get("/", (req, res) => {
  res.send("Traceora API Server");
});

app.get("/api/health", async (req, res) => {
  const pistonUrl = (process.env.PISTON_BASE_URL || "http://127.0.0.1:2000/api/v2").replace(/\/+$/, "");

  const checkPiston = axios
    .get(`${pistonUrl}/runtimes`, { timeout: 2500 })
    .then((response) => ({
      ok: true,
      runtimeCount: Array.isArray(response.data) ? response.data.length : 0,
    }))
    .catch(() => ({ ok: false }));

  const checkDocker = new Promise((resolve) => {
    execFile(
      "docker",
      ["info", "--format", "{{.ServerVersion}}"],
      { windowsHide: true, timeout: 3000 },
      (err, stdout) => {
        if (err) {
          resolve({ ok: false });
        } else {
          resolve({ ok: true, version: stdout.trim() });
        }
      }
    );
  });

  const [piston, docker] = await Promise.all([checkPiston, checkDocker]);

  res.json({
    status: "ok",
    db: getDbHealth(),
    piston,
    docker,
  });
});

// Authentication & Cloud Workspace routes
app.use("/api/auth", authRoutes);
app.use("/api/projects", projectRoutes);

// Piston execution & Docker tracing routes
app.use("/api/code", codeRoutes);
app.use("/api/trace", traceRoutes);

// Static + trace-aware analysis route
app.use("/api/analyze", analysisRoutes);

app.use(errorMiddleware);

const port = Number(process.env.PORT) || 3000;

async function startServer() {
  try {
    await connectDB();
    console.log("Connected to MongoDB.");
  } catch (err) {
    console.error("MongoDB connection warning:", err.message);
  }

  app.listen(port, () => {
    console.log(`Traceora server listening on port ${port}`);
  });
}

if (require.main === module) {
  startServer();
}

module.exports = { app, startServer };
