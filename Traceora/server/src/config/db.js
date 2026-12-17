const mongoose = require("mongoose");

let lastConnectionError = null;
let listenersAttached = false;

function attachConnectionListeners() {
  if (listenersAttached) return;
  listenersAttached = true;

  mongoose.connection.on("connected", () => {
    lastConnectionError = null;
  });

  mongoose.connection.on("error", (err) => {
    lastConnectionError = err?.message || "MongoDB connection error.";
  });

  mongoose.connection.on("disconnected", () => {
    if (!lastConnectionError) {
      lastConnectionError = "MongoDB disconnected.";
    }
  });
}

async function connectDB(uriOverride = null) {
  const uri = uriOverride || process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/traceora";

  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  mongoose.set("strictQuery", true);
  attachConnectionListeners();

  try {
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: Number(process.env.MONGO_TIMEOUT_MS || 5000),
      autoIndex: true,
    });
    lastConnectionError = null;
    return mongoose.connection;
  } catch (err) {
    lastConnectionError = err.message || "MongoDB connection failed.";
    throw err;
  }
}

function getDbHealth() {
  const stateMap = {
    0: "disconnected",
    1: "connected",
    2: "connecting",
    3: "disconnecting",
  };
  const readyState = mongoose.connection.readyState;
  const isProd = process.env.NODE_ENV === "production";
  return {
    ok: readyState === 1,
    state: stateMap[readyState] || "unknown",
    error: readyState === 1 ? null : isProd ? "Database unavailable." : lastConnectionError,
  };
}

async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

module.exports = {
  connectDB,
  getDbHealth,
  disconnectDB,
};
