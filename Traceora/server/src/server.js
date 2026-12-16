
require("dotenv").config();

const express = require("express");

const codeRoutes = require("./routes/codeRoutes");
const traceRoutes = require("./routes/traceRoutes");

const errorMiddleware = require("./middleware/errorMiddleware");

const app = express();

app.use(express.json({ limit: "1mb" }));

app.get("/", (req, res) => {
    res.send("Hello World!");
});

// Existing Piston execution route
app.use("/api/code", codeRoutes);

// New Python tracing route
app.use("/api/trace", traceRoutes);

app.use(errorMiddleware);

const port = Number(process.env.PORT) || 3000;

app.listen(port, () => {
    console.log(`Traceora server listening on port ${port}`);
});
