const express = require("express");
const projectController = require("../controllers/projectController");
const { requireAuth, requireCsrf } = require("../middleware/authMiddleware");

const router = express.Router();

router.use(requireAuth);

router.get("/", projectController.listProjects);
router.post("/", requireCsrf, projectController.createProject);
router.get("/:projectId", projectController.getProjectById);
router.patch("/:projectId", requireCsrf, projectController.updateProject);
router.post("/:projectId/duplicate", requireCsrf, projectController.duplicateProject);
router.delete("/:projectId", requireCsrf, projectController.deleteProject);

router.post("/:projectId/files", requireCsrf, projectController.createFile);
router.put("/:projectId/files/:fileId", requireCsrf, projectController.updateFile);
router.delete("/:projectId/files/:fileId", requireCsrf, projectController.deleteFile);

module.exports = router;
