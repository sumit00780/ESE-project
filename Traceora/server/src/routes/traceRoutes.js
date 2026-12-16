const express = require("express");
const { traceCode } = require("../controllers/traceController");

const router = express.Router();

router.post("/", traceCode);

module.exports = router;
