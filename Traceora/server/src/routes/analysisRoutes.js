const express = require("express");
const { analyze } = require("../controllers/analysisController");

const router = express.Router();

router.post("/", analyze);

module.exports = router;
