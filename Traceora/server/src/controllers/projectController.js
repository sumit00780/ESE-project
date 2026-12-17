const mongoose = require("mongoose");
const Project = require("../models/Project");
const File = require("../models/File");
const { validateWorkspaceFile } = require("../config/languageSupport");
const { sanitizeRegexInput } = require("../middleware/securityMiddleware");

const DEFAULT_STARTER_FILES = {
  python: {
    fileName: "main.py",
    sourceCode: `# Traceora Python Project\n\ndef main():\n    arr = [3, 1, 4, 2]\n    print("Sum:", sum(arr))\n\nmain()\n`,
  },
  javascript: {
    fileName: "main.js",
    sourceCode: `// Traceora JavaScript Project\n\nfunction main() {\n  const arr = [3, 1, 4, 2];\n  console.log("Items:", arr);\n}\n\nmain();\n`,
  },
  java: {
    fileName: "Main.java",
    sourceCode: `public class Main {\n    public static void main(String[] args) {\n        int[] arr = {3, 1, 4, 2};\n        System.out.println("Length: " + arr.length);\n    }\n}\n`,
  },
  cpp: {
    fileName: "main.cpp",
    sourceCode: `#include <iostream>\n#include <vector>\n\nint main() {\n    std::vector<int> arr = {3, 1, 4, 2};\n    std::cout << "Size: " << arr.size() << std::endl;\n    return 0;\n}\n`,
  },
};

function normalizeFolderPath(raw = "") {
  if (typeof raw !== "string") return "";
  return raw
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .replace(/\/+/g, "/");
}

function buildFilePath(parentFolder = "", fileName = "") {
  const folder = normalizeFolderPath(parentFolder);
  return folder ? `${folder}/${fileName.trim()}` : fileName.trim();
}

function isValidFolderName(name = "") {
  return (
    typeof name === "string" &&
    name.trim().length >= 1 &&
    name.trim().length <= 100 &&
    name.trim() !== "." &&
    name.trim() !== ".." &&
    !/[\\/:*?"<>|]/.test(name)
  );
}

function isValidFolderPath(normPath = "") {
  if (!normPath) return true;
  if (normPath.length > 300) return false;
  const parts = normPath.split("/");
  return parts.every((part) => isValidFolderName(part));
}

function ensureFolderHierarchy(project, normFolderPath = "") {
  if (!normFolderPath) return false;
  const parts = normFolderPath.split("/");
  let acc = "";
  let changed = false;
  for (const part of parts) {
    const prev = acc;
    acc = acc ? `${acc}/${part}` : part;
    if (!project.folders.some((f) => f.path === acc)) {
      project.folders.push({ name: part, path: acc, parentPath: prev });
      changed = true;
    }
  }
  return changed;
}

function rewritePathPrefix(targetPath, oldPrefix, newPrefix) {
  if (typeof targetPath !== "string" || !targetPath) return targetPath;
  if (targetPath === oldPrefix) return newPrefix;
  if (targetPath.startsWith(`${oldPrefix}/`)) {
    return `${newPrefix}${targetPath.slice(oldPrefix.length)}`;
  }
  return targetPath;
}

async function listProjects(req, res) {
  const { q = "", sort = "updatedAt", status, page = "1", limit = "50" } = req.query ?? {};
  const filter = { userId: req.user._id };

  if (status !== undefined && ["active", "archived"].includes(status)) {
    filter.status = status;
  }

  if (typeof q === "string" && q.trim()) {
    const safePattern = new RegExp(sanitizeRegexInput(q.trim()), "i");
    filter.$or = [{ projectName: safePattern }, { description: safePattern }];
  }

  const parsedPage = Math.max(1, Number.parseInt(page, 10) || 1);
  const parsedLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 50));
  const skip = (parsedPage - 1) * parsedLimit;

  const sortOrder = sort === "projectName" ? { projectNameLower: 1 } : { updatedAt: -1 };
  const [projects, total] = await Promise.all([
    Project.find(filter).sort(sortOrder).skip(skip).limit(parsedLimit).lean(),
    Project.countDocuments(filter),
  ]);

  const projectIds = projects.map((p) => p._id);
  let countMap = new Map();
  if (projectIds.length > 0) {
    const counts = await File.aggregate([
      { $match: { userId: req.user._id, projectId: { $in: projectIds } } },
      { $group: { _id: "$projectId", fileCount: { $sum: 1 } } },
    ]);
    countMap = new Map(counts.map((c) => [String(c._id), c.fileCount]));
  }

  return res.json({
    projects: projects.map((p) => ({
      ...p,
      id: String(p._id),
      fileCount: countMap.get(String(p._id)) || 0,
    })),
    pagination: {
      page: parsedPage,
      limit: parsedLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / parsedLimit)),
    },
  });
}

async function createProject(req, res) {
  const { projectName, description = "", defaultLanguage = "javascript", initialFiles = null } = req.body ?? {};
  const cleanName = typeof projectName === "string" ? projectName.trim() : "";

  if (!cleanName || cleanName.length > 80) {
    return res.status(400).json({ error: "Project name must be 1–80 characters." });
  }
  if (!["python", "javascript", "java", "cpp"].includes(defaultLanguage)) {
    return res.status(400).json({ error: "Unsupported default language." });
  }

  const duplicate = await Project.findOne({
    userId: req.user._id,
    projectNameLower: cleanName.toLowerCase(),
  });
  if (duplicate) {
    return res.status(409).json({ error: "A project with this name already exists in your account." });
  }

  // Validate initialFiles if supplied (e.g. from Save Local Workspace to Cloud)
  const filesToInsert = [];
  const foldersSet = new Set();

  if (Array.isArray(initialFiles) && initialFiles.length > 0) {
    if (initialFiles.length > 100) {
      return res.status(400).json({ error: "Too many initial files (max 100 per project)." });
    }
    const seenPaths = new Set();
    for (const f of initialFiles) {
      const parentFolder = normalizeFolderPath(f.parentFolder || "");
      if (!isValidFolderPath(parentFolder)) {
        return res.status(400).json({ error: "Invalid folder path." });
      }
      const fileName = typeof f.fileName === "string" ? f.fileName.trim() : "";
      if (/[\\/]/.test(fileName)) {
        return res.status(400).json({ error: "File name cannot contain path separators." });
      }
      const sourceCode = typeof f.sourceCode === "string" ? f.sourceCode : "";
      const validation = validateWorkspaceFile({
        fileName,
        sourceCode,
        declaredLanguage: f.language || null,
      });
      if (!validation.ok) {
        return res.status(validation.status).json({ error: validation.error });
      }
      const filePath = buildFilePath(parentFolder, fileName);
      if (seenPaths.has(filePath)) continue;
      seenPaths.add(filePath);

      if (parentFolder) {
        const parts = parentFolder.split("/");
        let acc = "";
        for (const part of parts) {
          const prev = acc;
          acc = acc ? `${acc}/${part}` : part;
          if (!foldersSet.has(acc)) {
            foldersSet.add(JSON.stringify({ name: part, path: acc, parentPath: prev }));
          }
        }
      }

      filesToInsert.push({
        fileName,
        filePath,
        parentFolder,
        language: validation.language,
        category: validation.category,
        executable: validation.executable,
        sourceCode,
      });
    }
  } else {
    const starter = DEFAULT_STARTER_FILES[defaultLanguage];
    filesToInsert.push({
      fileName: starter.fileName,
      filePath: starter.fileName,
      parentFolder: "",
      language: defaultLanguage,
      category: "source",
      executable: true,
      sourceCode: starter.sourceCode,
    });
  }

  const folders = [...foldersSet].map((s) => JSON.parse(s));
  const entry = filesToInsert.find((f) => f.executable) || filesToInsert[0];

  const project = await Project.create({
    userId: req.user._id,
    projectName: cleanName,
    projectNameLower: cleanName.toLowerCase(),
    description: typeof description === "string" ? description.trim().slice(0, 500) : "",
    defaultLanguage,
    folders,
    entryFilePath: entry?.filePath || "",
    lastOpenedFilePath: entry?.filePath || "",
  });

  const createdFiles = await File.insertMany(
    filesToInsert.map((f) => ({
      ...f,
      projectId: project._id,
      userId: req.user._id,
    }))
  );

  return res.status(201).json({
    project: { ...project.toObject(), id: String(project._id) },
    files: createdFiles.map((f) => ({ ...f.toObject(), id: String(f._id) })),
  });
}

async function getProjectById(req, res) {
  const { projectId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(projectId)) {
    return res.status(400).json({ error: "Invalid project ID." });
  }

  const project = await Project.findOne({ _id: projectId, userId: req.user._id }).lean();
  if (!project) {
    return res.status(404).json({ error: "Project not found." });
  }

  const files = await File.find({ projectId: project._id, userId: req.user._id })
    .sort({ filePath: 1 })
    .lean();

  return res.json({
    project: { ...project, id: String(project._id) },
    files: files.map((f) => ({ ...f, id: String(f._id) })),
  });
}

async function updateProject(req, res) {
  const { projectId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(projectId)) {
    return res.status(400).json({ error: "Invalid project ID." });
  }

  const project = await Project.findOne({ _id: projectId, userId: req.user._id });
  if (!project) {
    return res.status(404).json({ error: "Project not found." });
  }

  const {
    projectName,
    description,
    defaultLanguage,
    status,
    entryFilePath,
    lastOpenedFilePath,
    expectedRevision,
    folderAction,
  } = req.body ?? {};

  if (expectedRevision !== undefined && Number(expectedRevision) !== project.revision) {
    return res.status(409).json({
      error: "Project metadata changed in another session.",
      conflict: true,
      latestProject: { ...project.toObject(), id: String(project._id) },
    });
  }

  if (projectName !== undefined) {
    const cleanName = typeof projectName === "string" ? projectName.trim() : "";
    if (!cleanName || cleanName.length > 80) {
      return res.status(400).json({ error: "Project name must be 1–80 characters." });
    }
    const existing = await Project.findOne({
      userId: req.user._id,
      projectNameLower: cleanName.toLowerCase(),
      _id: { $ne: project._id },
    });
    if (existing) {
      return res.status(409).json({ error: "Another project with this name already exists." });
    }
    project.projectName = cleanName;
    project.projectNameLower = cleanName.toLowerCase();
  }

  if (description !== undefined) {
    project.description = typeof description === "string" ? description.trim().slice(0, 500) : "";
  }
  if (defaultLanguage !== undefined && ["python", "javascript", "java", "cpp"].includes(defaultLanguage)) {
    project.defaultLanguage = defaultLanguage;
  }
  if (status !== undefined) {
    if (!["active", "archived"].includes(status)) {
      return res.status(400).json({ error: "Invalid project status." });
    }
    project.status = status;
  }
  if (typeof entryFilePath === "string") project.entryFilePath = entryFilePath.trim();
  if (typeof lastOpenedFilePath === "string") project.lastOpenedFilePath = lastOpenedFilePath.trim();

  if (folderAction && typeof folderAction === "object") {
    const { type, name, parentPath = "", oldPath, newName } = folderAction;
    const normParent = normalizeFolderPath(parentPath);

    if (type === "create") {
      if (!isValidFolderName(name) || !isValidFolderPath(normParent)) {
        return res.status(400).json({ error: "Invalid folder name or parent path." });
      }
      ensureFolderHierarchy(project, normParent);
      const newPath = buildFilePath(normParent, name.trim());
      if (project.folders.some((f) => f.path === newPath)) {
        return res.status(409).json({ error: "Folder already exists." });
      }
      project.folders.push({ name: name.trim(), path: newPath, parentPath: normParent });
    } else if (type === "rename") {
      const cleanOld = normalizeFolderPath(oldPath);
      if (!cleanOld || !isValidFolderPath(cleanOld) || !isValidFolderName(newName)) {
        return res.status(400).json({ error: "Invalid folder rename parameters." });
      }
      const idx = project.folders.findIndex((f) => f.path === cleanOld);
      if (idx === -1) {
        return res.status(404).json({ error: "Folder not found." });
      }
      const targetParent = project.folders[idx].parentPath;
      const newFullPath = buildFilePath(targetParent, newName.trim());
      if (newFullPath !== cleanOld && project.folders.some((f) => f.path === newFullPath)) {
        return res.status(409).json({ error: "Target folder name already exists." });
      }

      // Rename folder and all nested subfolders & files atomically
      project.folders = project.folders.map((f) => {
        if (f.path === cleanOld) {
          return { name: newName.trim(), path: newFullPath, parentPath: targetParent };
        }
        if (f.path.startsWith(`${cleanOld}/`)) {
          return {
            name: f.name,
            path: `${newFullPath}${f.path.slice(cleanOld.length)}`,
            parentPath: `${newFullPath}${f.parentPath.slice(cleanOld.length)}`,
          };
        }
        return f;
      });

      const affectedFiles = await File.find({
        projectId: project._id,
        userId: req.user._id,
        $or: [{ parentFolder: cleanOld }, { parentFolder: { $regex: `^${sanitizeRegexInput(cleanOld)}/` } }],
      });

      for (const file of affectedFiles) {
        file.parentFolder = `${newFullPath}${file.parentFolder.slice(cleanOld.length)}`;
        file.filePath = buildFilePath(file.parentFolder, file.fileName);
        file.revision += 1;
        await file.save();
      }

      project.entryFilePath = rewritePathPrefix(project.entryFilePath, cleanOld, newFullPath);
      project.lastOpenedFilePath = rewritePathPrefix(project.lastOpenedFilePath, cleanOld, newFullPath);
    } else if (type === "delete") {
      const cleanOld = normalizeFolderPath(oldPath);
      if (!cleanOld || !isValidFolderPath(cleanOld)) {
        return res.status(400).json({ error: "Folder path is required." });
      }

      project.folders = project.folders.filter(
        (f) => f.path !== cleanOld && !f.path.startsWith(`${cleanOld}/`)
      );
      await File.deleteMany({
        projectId: project._id,
        userId: req.user._id,
        $or: [{ parentFolder: cleanOld }, { parentFolder: { $regex: `^${sanitizeRegexInput(cleanOld)}/` } }],
      });

      if (project.entryFilePath && project.entryFilePath.startsWith(`${cleanOld}/`)) {
        project.entryFilePath = "";
      }
      if (project.lastOpenedFilePath && project.lastOpenedFilePath.startsWith(`${cleanOld}/`)) {
        project.lastOpenedFilePath = "";
      }
    }
  }

  project.revision += 1;
  await project.save();
  const files = await File.find({ projectId: project._id, userId: req.user._id }).sort({ filePath: 1 }).lean();

  return res.json({
    project: { ...project.toObject(), id: String(project._id) },
    files: files.map((f) => ({ ...f, id: String(f._id) })),
  });
}

async function duplicateProject(req, res) {
  const { projectId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(projectId)) {
    return res.status(400).json({ error: "Invalid project ID." });
  }

  const srcProject = await Project.findOne({ _id: projectId, userId: req.user._id }).lean();
  if (!srcProject) {
    return res.status(404).json({ error: "Project not found." });
  }

  let candidateName = `${srcProject.projectName} (Copy)`.slice(0, 80);
  let suffix = 2;
  while (
    await Project.exists({ userId: req.user._id, projectNameLower: candidateName.toLowerCase() })
  ) {
    candidateName = `${srcProject.projectName.slice(0, 68)} (Copy ${suffix++})`;
  }

  const clone = await Project.create({
    userId: req.user._id,
    projectName: candidateName,
    projectNameLower: candidateName.toLowerCase(),
    description: srcProject.description,
    defaultLanguage: srcProject.defaultLanguage,
    folders: srcProject.folders || [],
    entryFilePath: srcProject.entryFilePath || "",
    lastOpenedFilePath: srcProject.lastOpenedFilePath || "",
  });

  const srcFiles = await File.find({ projectId: srcProject._id, userId: req.user._id }).lean();
  if (srcFiles.length > 0) {
    await File.insertMany(
      srcFiles.map((f) => ({
        projectId: clone._id,
        userId: req.user._id,
        fileName: f.fileName,
        filePath: f.filePath,
        parentFolder: f.parentFolder,
        language: f.language,
        category: f.category,
        executable: f.executable,
        sourceCode: f.sourceCode,
        revision: 1,
      }))
    );
  }

  return res.status(201).json({
    project: { ...clone.toObject(), id: String(clone._id), fileCount: srcFiles.length },
  });
}

async function deleteProject(req, res) {
  const { projectId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(projectId)) {
    return res.status(400).json({ error: "Invalid project ID." });
  }

  const deleted = await Project.findOneAndDelete({ _id: projectId, userId: req.user._id });
  if (!deleted) {
    return res.status(404).json({ error: "Project not found." });
  }

  return res.json({ ok: true });
}

async function createFile(req, res) {
  const { projectId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(projectId)) {
    return res.status(400).json({ error: "Invalid project ID." });
  }

  const project = await Project.findOne({ _id: projectId, userId: req.user._id });
  if (!project) {
    return res.status(404).json({ error: "Project not found." });
  }

  const { fileName, parentFolder = "", sourceCode = "", language = null } = req.body ?? {};
  if (typeof fileName !== "string" || /[\\/]/.test(fileName)) {
    return res.status(400).json({ error: "A valid file name without path separators is required." });
  }
  if (typeof parentFolder !== "string") {
    return res.status(400).json({ error: "Parent folder must be a string." });
  }

  const validation = validateWorkspaceFile({
    fileName,
    sourceCode,
    declaredLanguage: language,
  });
  if (!validation.ok) {
    return res.status(validation.status).json({ error: validation.error });
  }

  const cleanFolder = normalizeFolderPath(parentFolder);
  if (!isValidFolderPath(cleanFolder)) {
    return res.status(400).json({ error: "Invalid parent folder path." });
  }
  const filePath = buildFilePath(cleanFolder, fileName.trim());

  const existing = await File.findOne({ projectId: project._id, filePath });
  if (existing) {
    return res.status(409).json({ error: `A file already exists at '${filePath}'.` });
  }

  // Ensure nested folder entries exist if uploaded into a folder
  const foldersChanged = ensureFolderHierarchy(project, cleanFolder);
  if (foldersChanged) {
    project.revision += 1;
    await project.save();
  } else {
    await Project.updateOne({ _id: project._id }, { $currentDate: { updatedAt: true } });
  }

  const created = await File.create({
    projectId: project._id,
    userId: req.user._id,
    fileName: fileName.trim(),
    filePath,
    parentFolder: cleanFolder,
    language: validation.language,
    category: validation.category,
    executable: validation.executable,
    sourceCode,
    revision: 1,
  });

  return res.status(201).json({
    file: { ...created.toObject(), id: String(created._id) },
    projectRevision: project.revision,
  });
}

async function updateFile(req, res) {
  const { projectId, fileId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(projectId) || !mongoose.Types.ObjectId.isValid(fileId)) {
    return res.status(400).json({ error: "Invalid project or file ID." });
  }

  const project = await Project.findOne({ _id: projectId, userId: req.user._id });
  if (!project) {
    return res.status(404).json({ error: "Project not found." });
  }

  const file = await File.findOne({ _id: fileId, projectId: project._id, userId: req.user._id });
  if (!file) {
    return res.status(404).json({ error: "File not found." });
  }

  const {
    fileName,
    parentFolder,
    sourceCode,
    language,
    expectedRevision,
    forceOverwrite = false,
  } = req.body ?? {};

  if (!forceOverwrite && expectedRevision !== undefined && Number(expectedRevision) !== file.revision) {
    return res.status(409).json({
      error: "Cloud file has a newer revision saved elsewhere.",
      conflict: true,
      latestFile: { ...file.toObject(), id: String(file._id) },
    });
  }

  if (fileName !== undefined && (typeof fileName !== "string" || /[\\/]/.test(fileName))) {
    return res.status(400).json({ error: "Invalid file name." });
  }
  if (parentFolder !== undefined && typeof parentFolder !== "string") {
    return res.status(400).json({ error: "Invalid parent folder." });
  }

  const nextName = fileName !== undefined ? fileName.trim() : file.fileName;
  const nextFolder = parentFolder !== undefined ? normalizeFolderPath(parentFolder) : file.parentFolder;
  if (!isValidFolderPath(nextFolder)) {
    return res.status(400).json({ error: "Invalid parent folder path." });
  }
  const nextCode = sourceCode !== undefined ? sourceCode : file.sourceCode;

  const validation = validateWorkspaceFile({
    fileName: nextName,
    sourceCode: nextCode,
    declaredLanguage: language || null,
  });
  if (!validation.ok) {
    return res.status(validation.status).json({ error: validation.error });
  }

  const oldPath = file.filePath;
  const nextPath = buildFilePath(nextFolder, nextName);
  if (nextPath !== oldPath) {
    const dup = await File.findOne({ projectId: project._id, filePath: nextPath, _id: { $ne: file._id } });
    if (dup) {
      return res.status(409).json({ error: `A file already exists at '${nextPath}'.` });
    }
  }

  file.fileName = nextName;
  file.parentFolder = nextFolder;
  file.filePath = nextPath;
  file.language = validation.language;
  file.category = validation.category;
  file.executable = validation.executable;
  file.sourceCode = nextCode;
  file.revision += 1;
  await file.save();

  const foldersChanged = ensureFolderHierarchy(project, nextFolder);
  let refsChanged = false;
  if (nextPath !== oldPath) {
    if (project.entryFilePath === oldPath) {
      project.entryFilePath = nextPath;
      refsChanged = true;
    }
    if (project.lastOpenedFilePath === oldPath) {
      project.lastOpenedFilePath = nextPath;
      refsChanged = true;
    }
  }

  if (foldersChanged || refsChanged) {
    project.revision += 1;
    await project.save();
  } else {
    await Project.updateOne({ _id: project._id }, { $currentDate: { updatedAt: true } });
  }

  return res.json({
    file: { ...file.toObject(), id: String(file._id) },
  });
}

async function deleteFile(req, res) {
  const { projectId, fileId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(projectId) || !mongoose.Types.ObjectId.isValid(fileId)) {
    return res.status(400).json({ error: "Invalid project or file ID." });
  }

  const project = await Project.findOne({ _id: projectId, userId: req.user._id });
  if (!project) {
    return res.status(404).json({ error: "Project not found." });
  }

  const deleted = await File.findOneAndDelete({
    _id: fileId,
    projectId: project._id,
    userId: req.user._id,
  });
  if (!deleted) {
    return res.status(404).json({ error: "File not found." });
  }

  if (project.entryFilePath === deleted.filePath) project.entryFilePath = "";
  if (project.lastOpenedFilePath === deleted.filePath) project.lastOpenedFilePath = "";
  project.revision += 1;
  await project.save();

  return res.json({ ok: true });
}

module.exports = {
  listProjects,
  createProject,
  getProjectById,
  updateProject,
  duplicateProject,
  deleteProject,
  createFile,
  updateFile,
  deleteFile,
};
