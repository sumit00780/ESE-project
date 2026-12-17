import { useState } from "react";
import {
  ChevronRight,
  ChevronDown,
  Folder,
  FolderOpen,
  FilePlus,
  FolderPlus,
  Pencil,
  Trash2,
  HardDrive,
  Cloud,
  UploadCloud,
  Save,
  AlertTriangle,
} from "lucide-react";
import { getExtensionBadgeLabel } from "../../constants/languageSupport";

function buildTreeNodes(folders = [], files = []) {
  const folderSet = new Map();
  folders.forEach((f) => {
    folderSet.set(f.path, { ...f, childFolders: [], childFiles: [] });
  });

  // Ensure intermediate paths exist even if not explicitly listed
  files.forEach((file) => {
    if (file.parentFolder && !folderSet.has(file.parentFolder)) {
      const parts = file.parentFolder.split("/");
      let acc = "";
      for (const part of parts) {
        const prev = acc;
        acc = acc ? `${acc}/${part}` : part;
        if (!folderSet.has(acc)) {
          folderSet.set(acc, { name: part, path: acc, parentPath: prev, childFolders: [], childFiles: [] });
        }
      }
    }
  });

  const rootFolders = [];
  const rootFiles = [];

  folderSet.forEach((node) => {
    if (node.parentPath && folderSet.has(node.parentPath)) {
      folderSet.get(node.parentPath).childFolders.push(node);
    } else {
      rootFolders.push(node);
    }
  });

  files.forEach((file) => {
    if (file.parentFolder && folderSet.has(file.parentFolder)) {
      folderSet.get(file.parentFolder).childFiles.push(file);
    } else {
      rootFiles.push(file);
    }
  });

  const sortFolders = (arr) => {
    arr.sort((a, b) => a.name.localeCompare(b.name));
    arr.forEach((f) => {
      sortFolders(f.childFolders);
      f.childFiles.sort((a, b) => a.fileName.localeCompare(b.fileName));
    });
  };
  sortFolders(rootFolders);
  rootFiles.sort((a, b) => a.fileName.localeCompare(b.fileName));

  return { rootFolders, rootFiles };
}

function AdvancedFileExplorer({
  workspaceMode, // "scratch" | "cloud" | "local"
  workspaceTitle,
  folders = [],
  files = [],
  activeFileId,
  entryFilePath,
  saveState, // "idle" | "saving" | "saved" | "dirty" | "conflict" | "error"
  ignoredUnsupportedCount = 0,
  examples = [],
  currentLanguage,
  disabled = false,
  onSelectFile,
  onCreateFile,
  onCreateFolder,
  onRenameFile,
  onDeleteFile,
  onRenameFolder,
  onDeleteFolder,
  onSaveActiveFile,
  onOpenLocalFiles,
  onOpenLocalFolder,
  onUploadLocalToCloud,
  onLoadExample,
}) {
  const [expanded, setExpanded] = useState(() => new Set([""]));
  const [promptBox, setPromptBox] = useState(null); // { mode, parentFolder?, target? }
  const [promptInput, setPromptInput] = useState("");

  const { rootFolders, rootFiles } = buildTreeNodes(folders, files);

  const toggleFolder = (path) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const openPrompt = (config, defaultValue = "") => {
    setPromptBox(config);
    setPromptInput(defaultValue);
  };

  const handlePromptSubmit = async (e) => {
    e.preventDefault();
    const val = promptInput.trim();
    if (!val || !promptBox) {
      setPromptBox(null);
      return;
    }
    const cfg = promptBox;
    setPromptBox(null);
    if (cfg.mode === "newFile") {
      await onCreateFile?.(cfg.parentFolder || "", val);
      if (cfg.parentFolder) {
        setExpanded((prev) => new Set([...prev, cfg.parentFolder]));
      }
    } else if (cfg.mode === "newFolder") {
      await onCreateFolder?.(cfg.parentFolder || "", val);
      if (cfg.parentFolder) {
        setExpanded((prev) => new Set([...prev, cfg.parentFolder]));
      }
    } else if (cfg.mode === "renameFile") {
      await onRenameFile?.(cfg.target, val);
    } else if (cfg.mode === "renameFolder") {
      await onRenameFolder?.(cfg.target, val);
    }
  };

  const renderFileRow = (file, depth = 0) => {
    const isActive = file.id === activeFileId;
    const badge = getExtensionBadgeLabel(file.fileName);
    const isEntry = entryFilePath && file.filePath === entryFilePath;

    return (
      <div
        key={file.id}
        className={`explorerTreeFile ${isActive ? "activeFile" : ""} ${
          file.category === "auxiliary" ? "isAuxFile" : ""
        }`}
        style={{ paddingLeft: 10 + depth * 12 }}
      >
        <button
          type="button"
          className="explorerTreeFileBtn"
          onClick={() => onSelectFile(file.id)}
          title={`${file.filePath} (${file.language}${file.isHeader ? " header" : ""})`}
        >
          <span className={`fileTypeIcon ${file.language}`}>{badge}</span>
          <span className="explorerFileName">{file.fileName}</span>
          {isEntry && <span className="entryBadge" title="Entry file">●</span>}
          {file.dirty && <span className="dirtyDot" title="Unsaved changes">●</span>}
        </button>

        {workspaceMode !== "scratch" && (
          <div className="treeRowActions">
            {workspaceMode === "cloud" && (
              <>
                <button
                  type="button"
                  title="Rename file"
                  onClick={() => openPrompt({ mode: "renameFile", target: file }, file.fileName)}
                >
                  <Pencil size={11} />
                </button>
                <button
                  type="button"
                  title="Delete file"
                  onClick={() => onDeleteFile?.(file)}
                >
                  <Trash2 size={11} />
                </button>
              </>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderFolder = (folder, depth = 0) => {
    const isOpen = expanded.has(folder.path);
    return (
      <div key={folder.path} className="explorerTreeBranch">
        <div className="explorerTreeFolderRow" style={{ paddingLeft: 6 + depth * 12 }}>
          <button
            type="button"
            className="explorerTreeFolderBtn"
            onClick={() => toggleFolder(folder.path)}
          >
            {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            {isOpen ? <FolderOpen size={13} /> : <Folder size={13} />}
            <span>{folder.name}</span>
          </button>

          {workspaceMode === "cloud" && (
            <div className="treeRowActions">
              <button
                type="button"
                title="New file inside folder"
                onClick={() => openPrompt({ mode: "newFile", parentFolder: folder.path }, "helper.py")}
              >
                <FilePlus size={11} />
              </button>
              <button
                type="button"
                title="Rename folder"
                onClick={() => openPrompt({ mode: "renameFolder", target: folder }, folder.name)}
              >
                <Pencil size={11} />
              </button>
              <button
                type="button"
                title="Delete folder"
                onClick={() => onDeleteFolder?.(folder)}
              >
                <Trash2 size={11} />
              </button>
            </div>
          )}
        </div>

        {isOpen && (
          <div>
            {folder.childFolders.map((sub) => renderFolder(sub, depth + 1))}
            {folder.childFiles.map((file) => renderFileRow(file, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="ideExplorer" aria-label="Workspace File Explorer">
      <div className="explorerTopStrip">
        <span className={`workspaceKindPill ${workspaceMode}`}>
          {workspaceMode === "cloud" && <Cloud size={11} />}
          {workspaceMode === "local" && <HardDrive size={11} />}
          <span>
            {workspaceMode === "cloud"
              ? "CLOUD WORKSPACE"
              : workspaceMode === "local"
                ? "LOCAL PC"
                : "SCRATCH"}
          </span>
        </span>

        {saveState === "conflict" && (
          <span className="saveStatePill conflict" title="Revision conflict detected">
            <AlertTriangle size={11} /> Conflict
          </span>
        )}
      </div>

      {/* Explicit Local / Cloud Workspace Actions */}
      <div className="explorerActionRow">
        <button
          type="button"
          className="explorerMiniBtn"
          onClick={onOpenLocalFiles}
          title="Open file(s) from your PC"
          disabled={disabled}
        >
          <FilePlus size={12} /> <span>Open File</span>
        </button>
        <button
          type="button"
          className="explorerMiniBtn"
          onClick={onOpenLocalFolder}
          title="Open local folder from your PC"
          disabled={disabled}
        >
          <HardDrive size={12} /> <span>Open Folder</span>
        </button>
      </div>

      {(workspaceMode === "cloud" || workspaceMode === "local") && (
        <div className="explorerActionRow">
          <button
            type="button"
            className="explorerMiniBtn"
            onClick={() => openPrompt({ mode: "newFile", parentFolder: "" }, "solution.py")}
            title="New supported source/resource file"
            disabled={disabled}
          >
            <FilePlus size={12} /> <span>New File</span>
          </button>

          {workspaceMode === "cloud" && (
            <button
              type="button"
              className="explorerMiniBtn"
              onClick={() => openPrompt({ mode: "newFolder", parentFolder: "" }, "src")}
              title="New folder"
              disabled={disabled}
            >
              <FolderPlus size={12} /> <span>Folder</span>
            </button>
          )}

          <button
            type="button"
            className="explorerMiniBtn"
            onClick={onSaveActiveFile}
            title={workspaceMode === "cloud" ? "Save to Cloud (Ctrl+S)" : "Save to Local PC (Ctrl+S)"}
            disabled={disabled}
          >
            <Save size={12} /> <span>Save</span>
          </button>

          {workspaceMode === "local" && (
            <button
              type="button"
              className="explorerMiniBtn accent"
              onClick={onUploadLocalToCloud}
              title="Explicitly upload local files to a Traceora cloud project"
              disabled={disabled}
            >
              <UploadCloud size={12} /> <span>To Cloud</span>
            </button>
          )}
        </div>
      )}

      {promptBox && (
        <form className="explorerInlinePrompt" onSubmit={handlePromptSubmit}>
          <input
            value={promptInput}
            onChange={(e) => setPromptInput(e.target.value)}
            placeholder={
              promptBox.mode === "newFolder"
                ? "Folder name..."
                : "File name (e.g. Main.java)..."
            }
            autoFocus
          />
          <button type="submit">OK</button>
          <button type="button" onClick={() => setPromptBox(null)}>×</button>
        </form>
      )}

      <div className="explorerProject">
        <ChevronDown size={13} />
        <span className="explorerProjectLabel">{workspaceTitle}</span>
      </div>

      <div className="explorerTreeScroll">
        {workspaceMode === "scratch" ? (
          files.map((f) => renderFileRow(f, 0))
        ) : files.length === 0 && folders.length === 0 ? (
          <div className="explorerEmptyMsg">No supported files yet.</div>
        ) : (
          <>
            {rootFolders.map((folder) => renderFolder(folder, 0))}
            {rootFiles.map((file) => renderFileRow(file, 0))}
          </>
        )}
      </div>

      {ignoredUnsupportedCount > 0 && (
        <div className="explorerNoticeBox">
          Skipped {ignoredUnsupportedCount} unsupported/binary file(s) from folder scan.
        </div>
      )}

      {examples.length > 0 && (
        <>
          <div className="explorerHeading subHeading">EXAMPLES ({currentLanguage.toUpperCase()})</div>
          <div className="explorerExamplesList">
            {examples.map((ex) => (
              <button
                key={ex.id}
                type="button"
                className="explorerExampleBtn"
                onClick={() => onLoadExample(ex.id)}
                disabled={disabled}
              >
                <span className={`fileTypeIcon ${currentLanguage}`}>•</span>
                <span>{ex.label}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </aside>
  );
}

export default AdvancedFileExplorer;
