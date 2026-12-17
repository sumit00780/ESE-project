import {
  ALL_SUPPORTED_EXTENSIONS,
  SOURCE_FILE_ACCEPT,
  WORKSPACE_FILE_ACCEPT,
  validateWorkspaceFile,
  detectLanguageFromFilename,
} from "../constants/languageSupport";

const IGNORED_DIRS = new Set([".git", "node_modules", "dist", "build", ".next", "__pycache__", ".idea", ".vscode"]);
const MAX_LOCAL_FOLDER_FILES = 150;

export function supportsFileSystemAccess() {
  return (
    typeof window !== "undefined" &&
    typeof window.showOpenFilePicker === "function" &&
    typeof window.showDirectoryPicker === "function"
  );
}

function normalizePath(p = "") {
  return String(p).replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}

function buildLocalFileRecord({ fileName, filePath, parentFolder, sourceCode, handle = null }) {
  const check = validateWorkspaceFile(fileName, sourceCode);
  return {
    id: `local:${filePath}`,
    fileName,
    filePath,
    parentFolder,
    language: check.language || "unsupported",
    category: check.category,
    executable: check.executable,
    isHeader: check.isHeader,
    sourceCode: check.ok ? sourceCode : "",
    unsupportedReason: check.ok ? null : check.error,
    dirty: false,
    handle,
    lastSavedAt: null,
  };
}

function selectFilesViaInput({ directory = false } = {}) {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    if (directory) {
      input.setAttribute("webkitdirectory", "");
      input.setAttribute("directory", "");
    } else {
      input.accept = WORKSPACE_FILE_ACCEPT || SOURCE_FILE_ACCEPT;
    }
    input.style.display = "none";

    let resolved = false;
    const finish = (list) => {
      if (resolved) return;
      resolved = true;
      input.remove();
      resolve(list);
    };

    input.addEventListener("change", () => {
      finish(Array.from(input.files || []));
    });
    window.addEventListener(
      "focus",
      () => {
        setTimeout(() => finish(Array.from(input.files || [])), 350);
      },
      { once: true }
    );

    document.body.appendChild(input);
    input.click();
  });
}

export async function openLocalFiles() {
  const opened = [];
  const rejected = [];

  if (typeof window !== "undefined" && typeof window.showOpenFilePicker === "function") {
    const handles = await window.showOpenFilePicker({
      multiple: true,
      types: [
        {
          description: "Traceora Supported Source & Resource Files",
          accept: {
            "text/plain": ALL_SUPPORTED_EXTENSIONS,
          },
        },
      ],
    });

    for (const handle of handles) {
      const file = await handle.getFile();
      const text = await file.text();
      const check = validateWorkspaceFile(file.name, text);
      if (!check.ok) {
        rejected.push({ fileName: file.name, reason: check.error });
        continue;
      }
      opened.push(
        buildLocalFileRecord({
          fileName: file.name,
          filePath: file.name,
          parentFolder: "",
          sourceCode: text,
          handle,
        })
      );
    }
    return { files: opened, folders: [], rootLabel: opened[0]?.fileName || "Local Files", rejected };
  }

  // Fallback for browsers without File System Access API
  const rawFiles = await selectFilesViaInput({ directory: false });
  for (const file of rawFiles) {
    const text = await file.text();
    const check = validateWorkspaceFile(file.name, text);
    if (!check.ok) {
      rejected.push({ fileName: file.name, reason: check.error });
      continue;
    }
    opened.push(
      buildLocalFileRecord({
        fileName: file.name,
        filePath: file.name,
        parentFolder: "",
        sourceCode: text,
        handle: null,
      })
    );
  }
  return { files: opened, folders: [], rootLabel: opened[0]?.fileName || "Local Files", rejected };
}

async function scanDirectoryHandle(dirHandle, parentPath, state) {
  for await (const entry of dirHandle.values()) {
    if (state.files.length >= MAX_LOCAL_FOLDER_FILES) break;

    if (entry.kind === "directory") {
      if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
      const folderPath = parentPath ? `${parentPath}/${entry.name}` : entry.name;
      state.folders.push({ name: entry.name, path: folderPath, parentPath });
      state.dirHandles.set(folderPath, entry);
      await scanDirectoryHandle(entry, folderPath, state);
    } else if (entry.kind === "file") {
      const filePath = parentPath ? `${parentPath}/${entry.name}` : entry.name;
      const detected = detectLanguageFromFilename(entry.name);
      if (detected.category === "unsupported") {
        state.ignoredUnsupported.push({ fileName: entry.name, filePath, extension: detected.extension });
        continue;
      }
      try {
        const file = await entry.getFile();
        const text = await file.text();
        const rec = buildLocalFileRecord({
          fileName: entry.name,
          filePath,
          parentFolder: parentPath,
          sourceCode: text,
          handle: entry,
        });
        if (rec.unsupportedReason) {
          state.ignoredUnsupported.push({ fileName: entry.name, filePath, reason: rec.unsupportedReason });
        } else {
          state.files.push(rec);
        }
      } catch (err) {
        state.ignoredUnsupported.push({ fileName: entry.name, filePath, reason: err.message });
      }
    }
  }
}

export async function openLocalFolder() {
  if (typeof window !== "undefined" && typeof window.showDirectoryPicker === "function") {
    const rootHandle = await window.showDirectoryPicker({ mode: "readwrite" }).catch(() =>
      window.showDirectoryPicker({ mode: "read" })
    );
    const state = {
      files: [],
      folders: [],
      dirHandles: new Map([["", rootHandle]]),
      ignoredUnsupported: [],
    };
    await scanDirectoryHandle(rootHandle, "", state);
    state.files.sort((a, b) => a.filePath.localeCompare(b.filePath));
    return {
      rootLabel: rootHandle.name,
      rootHandle,
      dirHandles: state.dirHandles,
      folders: state.folders,
      files: state.files,
      ignoredUnsupported: state.ignoredUnsupported,
      canWriteDirectly: true,
    };
  }

  // Fallback for Firefox / Safari / non-FSA browsers using <input webkitdirectory>
  const rawFiles = await selectFilesViaInput({ directory: true });
  const files = [];
  const folderMap = new Map();
  const ignoredUnsupported = [];
  let rootLabel = "Local Folder";

  for (const file of rawFiles) {
    if (files.length >= MAX_LOCAL_FOLDER_FILES) break;
    const rel = normalizePath(file.webkitRelativePath || file.name);
    const segments = rel.split("/");
    if (segments.length > 1) {
      rootLabel = segments[0];
    }
    const insidePath = segments.length > 1 ? segments.slice(1).join("/") : file.name;
    const parts = insidePath.split("/");
    const fileName = parts.pop();
    if (parts.some((p) => IGNORED_DIRS.has(p) || p.startsWith("."))) continue;

    const parentFolder = parts.join("/");
    let acc = "";
    for (const part of parts) {
      const prev = acc;
      acc = acc ? `${acc}/${part}` : part;
      if (!folderMap.has(acc)) {
        folderMap.set(acc, { name: part, path: acc, parentPath: prev });
      }
    }

    const detected = detectLanguageFromFilename(fileName);
    if (detected.category === "unsupported") {
      ignoredUnsupported.push({ fileName, filePath: insidePath, extension: detected.extension });
      continue;
    }

    const text = await file.text();
    const rec = buildLocalFileRecord({
      fileName,
      filePath: insidePath,
      parentFolder,
      sourceCode: text,
      handle: null,
    });
    if (rec.unsupportedReason) {
      ignoredUnsupported.push({ fileName, filePath: insidePath, reason: rec.unsupportedReason });
    } else {
      files.push(rec);
    }
  }

  files.sort((a, b) => a.filePath.localeCompare(b.filePath));
  return {
    rootLabel,
    rootHandle: null,
    dirHandles: new Map(),
    folders: [...folderMap.values()],
    files,
    ignoredUnsupported,
    canWriteDirectly: false,
  };
}

export async function saveLocalFileToDisk(localFile, content) {
  if (localFile?.handle) {
    if (typeof localFile.handle.queryPermission === "function") {
      let perm = await localFile.handle.queryPermission({ mode: "readwrite" });
      if (perm !== "granted" && typeof localFile.handle.requestPermission === "function") {
        perm = await localFile.handle.requestPermission({ mode: "readwrite" });
      }
      if (perm !== "granted") {
        throw new Error("Write permission to this local file was denied by the browser.");
      }
    }
    const writable = await localFile.handle.createWritable();
    await writable.write(content);
    await writable.close();
    return { method: "fsa", savedAt: new Date().toISOString() };
  }

  // Fallback: trigger clean browser file download
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = localFile?.fileName || "code.txt";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { method: "download", savedAt: new Date().toISOString() };
}

export async function createFileInLocalFolder(dirHandles, parentFolder, fileName, initialCode = "") {
  const validation = validateWorkspaceFile(fileName, initialCode);
  if (!validation.ok) {
    throw new Error(validation.error);
  }
  const cleanParent = normalizePath(parentFolder);
  const filePath = cleanParent ? `${cleanParent}/${fileName}` : fileName;
  const dirHandle = dirHandles?.get(cleanParent);
  let fileHandle = null;

  if (dirHandle && typeof dirHandle.getFileHandle === "function") {
    if (typeof dirHandle.requestPermission === "function") {
      const perm = await dirHandle.requestPermission({ mode: "readwrite" });
      if (perm !== "granted") {
        throw new Error("Folder write permission denied.");
      }
    }
    fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(initialCode);
    await writable.close();
  }

  return buildLocalFileRecord({
    fileName,
    filePath,
    parentFolder: cleanParent,
    sourceCode: initialCode,
    handle: fileHandle,
  });
}
