import { useState, useEffect, useRef, useCallback } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import Editor from "@monaco-editor/react";
import {
  Code2,
  Terminal,
  Sun,
  Moon,
  Files,
  Bug,
  ChevronDown,
  ChevronUp,
  Settings,
  Maximize2,
  Minimize2,
  Columns2,
  Save,
  Cloud,
  HardDrive,
  FolderKanban,
  User,
  LogIn,
  AlertTriangle,
  X,
} from "lucide-react";

import "../visualizer/styles/visualizer.css";
import {
  LANGUAGES,
  DEFAULT_LANGUAGE,
  EXAMPLE_SNIPPETS,
} from "../../constants/editorConfig";
import {
  validateWorkspaceFile,
  getExtensionBadgeLabel,
} from "../../constants/languageSupport";
import { useAuth } from "../../context/authContextDef";
import {
  getProject,
  updateProject,
  createProject,
  createProjectFile,
  updateProjectFile,
  deleteProjectFile,
} from "../../services/projectService";
import {
  openLocalFiles,
  openLocalFolder,
  saveLocalFileToDisk,
  createFileInLocalFolder,
} from "../../services/localWorkspaceService";
import { traceCode } from "../../services/traceService";
import { executeCode } from "../../services/executionService";
import { analyzeCode } from "../../services/analysisService";

import EditorActions from "./EditorActions";
import AdvancedFileExplorer from "./AdvancedFileExplorer";
import SettingsPopover from "./SettingsPopover";
import ExecutionControls from "./ExecutionControls";
import ExecutionTimeline from "./ExecutionTimeline";
import InputPanel from "./InputPanel";
import OutputPanel from "./OutputPanel";
import VariableInspector from "./VariableInspector";
import CallStackPanel from "./CallStackPanel";
import AiAssistantPanel from "./AiAssistantPanel";
import Visualizer from "../visualizer/Visualizer";
import RecursionTree from "../visualizer/components/RecursionTree";
import {
  normalizeVariables,
  getVisualizableVariables,
} from "../visualizer/engine/normalizeData";

function getErrorMessage(error, fallback = "Something went wrong.") {
  if (!error) return "";
  if (typeof error === "string") return error;
  if (typeof error === "object") {
    return error.message || error.error || error.type || fallback;
  }
  return fallback;
}

function formatCompactValue(v) {
  if (v === null) return "null";
  if (v === undefined) return "undefined";
  if (typeof v === "string") {
    return v.length > 14 ? `"${v.slice(0, 12)}…"` : JSON.stringify(v);
  }
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) {
    if (v.length <= 4 && v.every((x) => x === null || typeof x !== "object")) {
      return `[${v.join(", ")}]`;
    }
    return `Array(${v.length})`;
  }
  if (typeof v === "object") {
    if (v.__type__ === "deque") return `Queue(${v.values?.length ?? 0})`;
    if (v.__type__ === "Set" || v.__type__ === "set") return `Set(${v.values?.length ?? 0})`;
    if (v.__class__) {
      const p = v.val ?? v.value ?? v.data ?? v.id ?? v.key;
      return p !== undefined && typeof p !== "object"
        ? `${v.__class__}(${p})`
        : `${v.__class__}`;
    }
    return `{…}`;
  }
  return String(v);
}

/**
 * Only render inline tracking hints for variables referenced on the active source line.
 */
function formatInlineVars(variables = {}, sourceLine = "") {
  if (!sourceLine) return "";
  const tokens = new Set(sourceLine.match(/[A-Za-z_$][\w$]*/g) || []);
  const relevant = Object.entries(variables).filter(
    ([name, val]) => tokens.has(name) && val !== "<function>"
  );
  if (relevant.length === 0) return "";

  const parts = relevant
    .slice(0, 3)
    .map(([k, v]) => `${k} = ${formatCompactValue(v)}`);

  const text = parts.join("  ·  ");
  return `   // ${text.length > 56 ? `${text.slice(0, 54)}…` : text}`;
}

const SPEED_MS = {
  "0.5": 1200,
  "1": 650,
  "2": 320,
  "4": 150,
};

function getDraftStorageKey(projectId, fileId) {
  return `traceora_draft_${projectId}_${fileId}`;
}

function CodeEditor() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const { user, theme, toggleTheme } = useAuth();

  const [language, setLanguage] = useState(DEFAULT_LANGUAGE);
  const [showExplorer, setShowExplorer] = useState(Boolean(projectId));
  const [showConsole, setShowConsole] = useState(true);
  const [consoleHeight, setConsoleHeight] = useState(190);
  const [cursorPosition, setCursorPosition] = useState({ lineNumber: 1, column: 1 });
  const [visualizerTab, setVisualizerTab] = useState("variables");

  // Workspace state (scratch | cloud | local)
  const [workspaceMode, setWorkspaceMode] = useState("scratch");
  const [workspaceTitle, setWorkspaceTitle] = useState("TRACEORA");
  const [cloudProject, setCloudProject] = useState(null);
  const [wsFolders, setWsFolders] = useState([]);
  const [wsFiles, setWsFiles] = useState([
    {
      id: "scratch:main",
      fileName: `main.${LANGUAGES[0].extension}`,
      filePath: `main.${LANGUAGES[0].extension}`,
      parentFolder: "",
      language: DEFAULT_LANGUAGE,
      category: "source",
      executable: true,
      isHeader: false,
      sourceCode: LANGUAGES[0].starterCode,
      revision: 1,
      dirty: false,
    },
  ]);
  const [openTabIds, setOpenTabIds] = useState(["scratch:main"]);
  const [activeFileId, setActiveFileId] = useState("scratch:main");
  const [localDirHandles, setLocalDirHandles] = useState(() => new Map());
  const [ignoredUnsupportedCount, setIgnoredUnsupportedCount] = useState(0);
  const [saveState, setSaveState] = useState("idle"); // idle | saving | saved | dirty | conflict | error
  const [lastSavedAt, setLastSavedAt] = useState(null);
  const [conflictInfo, setConflictInfo] = useState(null);
  const [workspaceBanner, setWorkspaceBanner] = useState("");
  const [cloudUploadOpen, setCloudUploadOpen] = useState(false);
  const [uploadProjectName, setUploadProjectName] = useState("");
  const [uploadingToCloud, setUploadingToCloud] = useState(false);

  // Settings popover state
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editorSettings, setEditorSettings] = useState({
    fontSize: 14,
    tabSize: 4,
    wordWrap: true,
    minimap: false,
    inlineVars: true,
  });

  // Layout Focus & Resizer state
  const [focusPane, setFocusPane] = useState("split"); // "split" | "editor" | "visualizer"
  const [splitPercent, setSplitPercent] = useState(50);
  const splitContainerRef = useRef(null);
  const isResizingSplitRef = useRef(false);
  const isResizingConsoleRef = useRef(false);
  const consoleStartYRef = useRef(0);
  const consoleStartHRef = useRef(190);

  const editorRef = useRef(null);
  const monacoRef = useRef(null);
  const decorationsRef = useRef([]);

  const selectedLanguage =
    LANGUAGES.find((lang) => lang.id === language) || LANGUAGES[0];

  const [code, setCode] = useState(selectedLanguage.starterCode);
  const [input, setInput] = useState("");

  // Execution & Console state
  const [loading, setLoading] = useState(false);
  const [execution, setExecution] = useState(null);
  const [output, setOutput] = useState("");
  const [errorOutput, setErrorOutput] = useState("");
  const [activeTab, setActiveTab] = useState("output");

  // Tracing state
  const [tracing, setTracing] = useState(false);
  const [traceEvents, setTraceEvents] = useState([]);
  const [traceError, setTraceError] = useState("");
  const [traceTruncated, setTraceTruncated] = useState(false);
  const [traceRawResult, setTraceRawResult] = useState(null);
  const [currentStep, setCurrentStep] = useState(0);

  // Playback state
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState("1");

  // Data structure selection & override
  const [selectedDsVar, setSelectedDsVar] = useState("");
  const [dsViewOverride, setDsViewOverride] = useState("auto");

  // AI Explanation & Analysis state
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState(null);
  const [analysisError, setAnalysisError] = useState("");

  const currentEvent = traceEvents[currentStep] || null;
  const previousEvent = currentStep > 0 ? traceEvents[currentStep - 1] : null;

  const baseVariables = normalizeVariables(currentEvent?.variables || {});
  const baseVisualizable = getVisualizableVariables(baseVariables);
  const PRIMARY_DS_PRIORITY = [
    "dsu",
    "head",
    "root",
    "trie",
    "segTree",
    "tree",
    "adj",
    "graph",
    "pq",
    "heap",
    "arr",
    "nums",
    "stack",
    "st",
    "queue",
    "q",
    "this",
  ];
  const preferredDefaultDs =
    baseVisualizable.find((v) => v.type === "dsu")?.name ||
    baseVisualizable.find((v) => PRIMARY_DS_PRIORITY.includes(v.name))?.name ||
    baseVisualizable[0]?.name ||
    "";
  const resolvedDsName =
    baseVisualizable.find((v) => v.name === selectedDsVar)?.name ||
    preferredDefaultDs;

  const overrides =
    resolvedDsName && dsViewOverride !== "auto"
      ? { [resolvedDsName]: dsViewOverride }
      : {};

  const visualizedVariables = normalizeVariables(
    currentEvent?.variables || {},
    overrides
  );
  const visualizableList = getVisualizableVariables(visualizedVariables);
  const activeDs =
    visualizableList.find((v) => v.name === resolvedDsName) || visualizableList[0];

  const activeFile = wsFiles.find((f) => f.id === activeFileId) || wsFiles[0] || null;
  const currentLine = Number(currentEvent?.line ?? currentEvent?.lineNumber ?? 0);
  const playingNow =
    isPlaying && traceEvents.length > 0 && currentStep < traceEvents.length - 1;

  // Load Cloud Project when navigating to /workspace/:projectId
  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    (async () => {
      try {
        setSaveState("idle");
        setConflictInfo(null);
        setWorkspaceBanner("");
        const data = await getProject(projectId);
        if (cancelled) return;
        const filesWithState = (data.files || []).map((f) => {
          let recoveredCode = f.sourceCode;
          let wasRecovered = false;
          try {
            const rawDraft = window.localStorage.getItem(getDraftStorageKey(data.project.id, f.id));
            if (rawDraft) {
              const parsed = JSON.parse(rawDraft);
              if (parsed?.sourceCode !== undefined && parsed.sourceCode !== f.sourceCode) {
                recoveredCode = parsed.sourceCode;
                wasRecovered = true;
              }
            }
          } catch {
            // Ignore draft parse failures
          }
          return {
            ...f,
            sourceCode: recoveredCode,
            dirty: wasRecovered,
          };
        });

        const preferred =
          filesWithState.find((f) => f.filePath === data.project.lastOpenedFilePath) ||
          filesWithState.find((f) => f.filePath === data.project.entryFilePath) ||
          filesWithState[0];

        setWorkspaceMode("cloud");
        setWorkspaceTitle(data.project.projectName);
        setCloudProject(data.project);
        setWsFolders(data.project.folders || []);
        setWsFiles(filesWithState);
        setOpenTabIds(preferred ? [preferred.id] : []);
        setActiveFileId(preferred?.id || "");
        setShowExplorer(true);

        if (preferred) {
          setCode(preferred.sourceCode);
          if (preferred.category === "source" && preferred.language) {
            setLanguage(preferred.language);
          }
          if (preferred.dirty) {
            setSaveState("dirty");
            setWorkspaceBanner(`Recovered unsaved local draft for ${preferred.fileName}. Click Save to sync to cloud.`);
          } else {
            setSaveState("saved");
          }
        }
      } catch (err) {
        if (!cancelled) {
          setWorkspaceBanner(err.response?.data?.error || "Could not load cloud project.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const updateSetting = (key, value) => {
    setEditorSettings((prev) => ({ ...prev, [key]: value }));
  };

  // Drag-resize handlers for split divider & console drawer
  useEffect(() => {
    const onMouseMove = (e) => {
      if (isResizingSplitRef.current && splitContainerRef.current) {
        const rect = splitContainerRef.current.getBoundingClientRect();
        if (rect.width > 0) {
          const pct = ((e.clientX - rect.left) / rect.width) * 100;
          setSplitPercent(Math.max(28, Math.min(72, Math.round(pct))));
        }
      }
      if (isResizingConsoleRef.current) {
        const dy = consoleStartYRef.current - e.clientY;
        setConsoleHeight(Math.max(120, Math.min(400, consoleStartHRef.current + dy)));
      }
    };

    const onMouseUp = () => {
      if (isResizingSplitRef.current || isResizingConsoleRef.current) {
        isResizingSplitRef.current = false;
        isResizingConsoleRef.current = false;
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
      }
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, []);

  const startSplitResize = () => {
    isResizingSplitRef.current = true;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  };

  const startConsoleResize = (e) => {
    isResizingConsoleRef.current = true;
    consoleStartYRef.current = e.clientY;
    consoleStartHRef.current = consoleHeight;
    document.body.style.cursor = "row-resize";
    document.body.style.userSelect = "none";
  };

  const clearResults = () => {
    setIsPlaying(false);
    setExecution(null);
    setOutput("");
    setErrorOutput("");
    setActiveTab("output");

    setTraceEvents([]);
    setTraceError("");
    setTraceTruncated(false);
    setTraceRawResult(null);
    setCurrentStep(0);

    if (editorRef.current) {
      decorationsRef.current = editorRef.current.deltaDecorations(
        decorationsRef.current,
        []
      );
    }
  };

  useEffect(() => {
    if (!playingNow) return;

    const delay = SPEED_MS[playbackSpeed] || 650;
    const timer = setTimeout(() => {
      setCurrentStep((prev) => {
        const next = Math.min(traceEvents.length - 1, prev + 1);
        if (next >= traceEvents.length - 1) {
          setIsPlaying(false);
        }
        return next;
      });
    }, delay);

    return () => clearTimeout(timer);
  }, [playingNow, currentStep, traceEvents.length, playbackSpeed]);

  const handleFirstStep = () => {
    setIsPlaying(false);
    setCurrentStep(0);
  };

  const handlePreviousStep = () => {
    setIsPlaying(false);
    setCurrentStep((prev) => Math.max(0, prev - 1));
  };

  const handleNextStep = () => {
    setIsPlaying(false);
    setCurrentStep((prev) => Math.min(traceEvents.length - 1, prev + 1));
  };

  const handleLastStep = () => {
    setIsPlaying(false);
    setCurrentStep(Math.max(0, traceEvents.length - 1));
  };

  const handleTogglePlay = () => {
    if (traceEvents.length === 0) return;
    if (currentStep >= traceEvents.length - 1) {
      setCurrentStep(0);
      setIsPlaying(true);
    } else {
      setIsPlaying((p) => !p);
    }
  };

  const handleSelectStep = (idx) => {
    setIsPlaying(false);
    setCurrentStep(Math.max(0, Math.min(traceEvents.length - 1, idx)));
  };

  const handleCodeChange = (nextVal) => {
    const val = nextVal ?? "";
    setCode(val);
    if (!activeFile) return;

    setWsFiles((prev) =>
      prev.map((f) =>
        f.id === activeFile.id ? { ...f, sourceCode: val, dirty: true } : f
      )
    );

    if (workspaceMode === "cloud" && cloudProject) {
      setSaveState((prev) => (prev === "conflict" ? "conflict" : "dirty"));
      try {
        window.localStorage.setItem(
          getDraftStorageKey(cloudProject.id, activeFile.id),
          JSON.stringify({ sourceCode: val, updatedAt: Date.now() })
        );
      } catch {
        // Ignore quota limits
      }
    } else if (workspaceMode === "local") {
      setSaveState("dirty");
    }
  };

  const handleSelectFile = (fileId) => {
    const target = wsFiles.find((f) => f.id === fileId);
    if (!target) return;
    if (!openTabIds.includes(fileId)) {
      setOpenTabIds((prev) => [...prev, fileId]);
    }
    setActiveFileId(fileId);
    setCode(target.sourceCode);
    if (target.category === "source" && target.language) {
      setLanguage(target.language);
    }
    clearResults();
    if (workspaceMode === "cloud" && cloudProject) {
      updateProject(cloudProject.id, { lastOpenedFilePath: target.filePath }).catch(() => {});
    }
  };

  const handleCloseTab = (e, fileId) => {
    e.stopPropagation();
    if (openTabIds.length <= 1) return;
    const remaining = openTabIds.filter((id) => id !== fileId);
    setOpenTabIds(remaining);
    if (activeFileId === fileId) {
      const nextId = remaining[remaining.length - 1];
      const nextFile = wsFiles.find((f) => f.id === nextId);
      if (nextFile) {
        setActiveFileId(nextId);
        setCode(nextFile.sourceCode);
        if (nextFile.category === "source" && nextFile.language) {
          setLanguage(nextFile.language);
        }
      }
    }
  };

  const saveCloudFile = useCallback(
    async (fileToSave, { forceOverwrite = false } = {}) => {
      if (!fileToSave || workspaceMode !== "cloud" || !cloudProject) return;
      setSaveState("saving");
      try {
        const res = await updateProjectFile(cloudProject.id, fileToSave.id, {
          sourceCode: fileToSave.sourceCode,
          expectedRevision: fileToSave.revision,
          forceOverwrite,
        });
        const updated = res.file;
        setWsFiles((prev) =>
          prev.map((f) => (f.id === updated.id ? { ...updated, dirty: false } : f))
        );
        setConflictInfo(null);
        setSaveState("saved");
        setLastSavedAt(new Date().toLocaleTimeString());
        try {
          window.localStorage.removeItem(getDraftStorageKey(cloudProject.id, updated.id));
        } catch {
          // Ignore storage errors
        }
      } catch (err) {
        if (err.response?.status === 409 && err.response?.data?.conflict) {
          setSaveState("conflict");
          setConflictInfo({
            fileId: fileToSave.id,
            latestFile: err.response.data.latestFile,
          });
        } else {
          setSaveState("error");
          setWorkspaceBanner(err.response?.data?.error || "Cloud save failed.");
        }
      }
    },
    [workspaceMode, cloudProject]
  );

  // Debounced autosave for Cloud Workspaces (pauses on conflict)
  useEffect(() => {
    if (workspaceMode !== "cloud" || !activeFile?.dirty || saveState === "conflict") {
      return;
    }
    const timer = setTimeout(() => {
      saveCloudFile(activeFile);
    }, 1800);
    return () => clearTimeout(timer);
  }, [workspaceMode, activeFile, saveState, saveCloudFile]);

  const handleSaveActiveFile = useCallback(async () => {
    if (!activeFile) return;
    setWorkspaceBanner("");
    if (workspaceMode === "cloud") {
      await saveCloudFile(activeFile);
    } else if (workspaceMode === "local") {
      try {
        const res = await saveLocalFileToDisk(activeFile, activeFile.sourceCode);
        setWsFiles((prev) =>
          prev.map((f) => (f.id === activeFile.id ? { ...f, dirty: false } : f))
        );
        setSaveState("saved");
        setLastSavedAt(new Date().toLocaleTimeString());
        if (res.method === "download") {
          setWorkspaceBanner("Direct write handle unavailable in this browser; downloaded edited file locally.");
        }
      } catch (err) {
        setSaveState("error");
        setWorkspaceBanner(err.message || "Could not save local file.");
      }
    }
  }, [activeFile, workspaceMode, saveCloudFile]);

  // Global Ctrl/Cmd+S shortcut
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        handleSaveActiveFile();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleSaveActiveFile]);

  const handleResolveConflict = async (mode) => {
    if (!conflictInfo) return;
    if (mode === "reload") {
      const latest = conflictInfo.latestFile;
      setWsFiles((prev) =>
        prev.map((f) => (f.id === latest.id ? { ...latest, dirty: false } : f))
      );
      if (activeFileId === latest.id) {
        setCode(latest.sourceCode);
      }
      setConflictInfo(null);
      setSaveState("saved");
    } else if (mode === "overwrite") {
      const current = wsFiles.find((f) => f.id === conflictInfo.fileId);
      await saveCloudFile(current, { forceOverwrite: true });
    }
  };

  const handleOpenLocalFiles = async () => {
    if (wsFiles.some((f) => f.dirty)) {
      if (!window.confirm("You have unsaved changes. Switch to local file(s)?")) return;
    }
    try {
      const res = await openLocalFiles();
      if (res.rejected?.length) {
        setWorkspaceBanner(res.rejected.map((r) => r.reason).join(" "));
      } else {
        setWorkspaceBanner("");
      }
      if (!res.files.length) return;
      setWorkspaceMode("local");
      setWorkspaceTitle(res.rootLabel);
      setCloudProject(null);
      setWsFolders([]);
      setWsFiles(res.files);
      setLocalDirHandles(new Map());
      setIgnoredUnsupportedCount(res.rejected.length);
      setOpenTabIds([res.files[0].id]);
      setActiveFileId(res.files[0].id);
      setCode(res.files[0].sourceCode);
      if (res.files[0].category === "source" && res.files[0].language) {
        setLanguage(res.files[0].language);
      }
      setShowExplorer(true);
      setSaveState("saved");
      clearResults();
    } catch (err) {
      if (err?.name !== "AbortError") {
        setWorkspaceBanner(err.message || "Could not open local file.");
      }
    }
  };

  const handleOpenLocalFolder = async () => {
    if (wsFiles.some((f) => f.dirty)) {
      if (!window.confirm("You have unsaved changes. Open local folder?")) return;
    }
    try {
      const res = await openLocalFolder();
      setWorkspaceMode("local");
      setWorkspaceTitle(res.rootLabel);
      setCloudProject(null);
      setWsFolders(res.folders);
      setWsFiles(res.files);
      setLocalDirHandles(res.dirHandles);
      setIgnoredUnsupportedCount(res.ignoredUnsupported?.length || 0);
      setWorkspaceBanner(
        res.canWriteDirectly
          ? ""
          : "Opened via folder fallback (read-only). Edits can be downloaded locally or uploaded to Cloud manually."
      );
      const firstSource = res.files.find((f) => f.executable) || res.files[0];
      setOpenTabIds(firstSource ? [firstSource.id] : []);
      setActiveFileId(firstSource?.id || "");
      setCode(firstSource ? firstSource.sourceCode : "");
      if (firstSource?.category === "source" && firstSource.language) {
        setLanguage(firstSource.language);
      }
      setShowExplorer(true);
      setSaveState("saved");
      clearResults();
    } catch (err) {
      if (err?.name !== "AbortError") {
        setWorkspaceBanner(err.message || "Could not open local folder.");
      }
    }
  };

  const handleCreateFile = async (parentFolder, fileName) => {
    const check = validateWorkspaceFile(fileName, "");
    if (!check.ok) {
      setWorkspaceBanner(check.error);
      return;
    }
    setWorkspaceBanner("");
    if (workspaceMode === "cloud" && cloudProject) {
      try {
        const res = await createProjectFile(cloudProject.id, {
          fileName,
          parentFolder,
          sourceCode: "",
          language: check.language,
        });
        const newFile = { ...res.file, dirty: false };
        setWsFiles((prev) => [...prev, newFile]);
        setOpenTabIds((prev) => [...prev, newFile.id]);
        setActiveFileId(newFile.id);
        setCode("");
        if (newFile.category === "source" && newFile.language) setLanguage(newFile.language);
      } catch (err) {
        setWorkspaceBanner(err.response?.data?.error || "Could not create cloud file.");
      }
    } else if (workspaceMode === "local") {
      try {
        const rec = await createFileInLocalFolder(localDirHandles, parentFolder, fileName, "");
        setWsFiles((prev) => [...prev, rec]);
        setOpenTabIds((prev) => [...prev, rec.id]);
        setActiveFileId(rec.id);
        setCode("");
        if (rec.category === "source" && rec.language) setLanguage(rec.language);
      } catch (err) {
        setWorkspaceBanner(err.message || "Could not create local file.");
      }
    }
  };

  const handleCreateFolder = async (parentPath, name) => {
    if (workspaceMode !== "cloud" || !cloudProject) return;
    try {
      const res = await updateProject(cloudProject.id, {
        folderAction: { type: "create", name, parentPath },
      });
      setCloudProject(res.project);
      setWsFolders(res.project.folders || []);
    } catch (err) {
      setWorkspaceBanner(err.response?.data?.error || "Could not create folder.");
    }
  };

  const handleRenameFile = async (file, newName) => {
    if (workspaceMode !== "cloud" || !cloudProject || newName === file.fileName) return;
    try {
      const res = await updateProjectFile(cloudProject.id, file.id, {
        fileName: newName,
        expectedRevision: file.revision,
      });
      const updated = { ...res.file, dirty: false };
      setWsFiles((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
      if (activeFileId === updated.id && updated.category === "source") {
        setLanguage(updated.language);
      }
    } catch (err) {
      setWorkspaceBanner(err.response?.data?.error || "Could not rename file.");
    }
  };

  const handleDeleteFile = async (file) => {
    if (workspaceMode !== "cloud" || !cloudProject) return;
    if (!window.confirm(`Delete ${file.filePath}?`)) return;
    try {
      await deleteProjectFile(cloudProject.id, file.id);
      const nextFiles = wsFiles.filter((f) => f.id !== file.id);
      setWsFiles(nextFiles);
      const nextTabs = openTabIds.filter((id) => id !== file.id);
      setOpenTabIds(nextTabs.length ? nextTabs : nextFiles[0] ? [nextFiles[0].id] : []);
      if (activeFileId === file.id) {
        const fallback = nextFiles[0] || null;
        setActiveFileId(fallback?.id || "");
        setCode(fallback?.sourceCode || "");
      }
    } catch (err) {
      setWorkspaceBanner(err.response?.data?.error || "Could not delete file.");
    }
  };

  const handleRenameFolder = async (folder, newName) => {
    if (workspaceMode !== "cloud" || !cloudProject) return;
    try {
      const res = await updateProject(cloudProject.id, {
        folderAction: { type: "rename", oldPath: folder.path, newName },
      });
      setCloudProject(res.project);
      setWsFolders(res.project.folders || []);
      setWsFiles(res.files.map((f) => ({ ...f, dirty: false })));
    } catch (err) {
      setWorkspaceBanner(err.response?.data?.error || "Could not rename folder.");
    }
  };

  const handleDeleteFolder = async (folder) => {
    if (workspaceMode !== "cloud" || !cloudProject) return;
    if (!window.confirm(`Delete folder '${folder.path}' and all files inside it?`)) return;
    try {
      const res = await updateProject(cloudProject.id, {
        folderAction: { type: "delete", oldPath: folder.path },
      });
      setCloudProject(res.project);
      setWsFolders(res.project.folders || []);
      const kept = res.files.map((f) => ({ ...f, dirty: false }));
      setWsFiles(kept);
      const validIds = new Set(kept.map((f) => f.id));
      const nextTabs = openTabIds.filter((id) => validIds.has(id));
      setOpenTabIds(nextTabs.length ? nextTabs : kept[0] ? [kept[0].id] : []);
      if (!validIds.has(activeFileId)) {
        const fb = kept[0] || null;
        setActiveFileId(fb?.id || "");
        setCode(fb?.sourceCode || "");
      }
    } catch (err) {
      setWorkspaceBanner(err.response?.data?.error || "Could not delete folder.");
    }
  };

  const handleConfirmUploadToCloud = async (e) => {
    e.preventDefault();
    if (!uploadProjectName.trim() || !user) return;
    setUploadingToCloud(true);
    try {
      const initialFiles = wsFiles
        .filter((f) => validateWorkspaceFile(f.fileName, f.sourceCode).ok)
        .map((f) => ({
          fileName: f.fileName,
          parentFolder: f.parentFolder || "",
          sourceCode: f.sourceCode,
          language: f.category === "source" ? f.language : null,
        }));
      const res = await createProject({
        projectName: uploadProjectName.trim(),
        defaultLanguage: language,
        initialFiles,
      });
      setCloudUploadOpen(false);
      navigate(`/workspace/${res.project.id}`);
    } catch (err) {
      setWorkspaceBanner(err.response?.data?.error || "Cloud upload failed.");
    } finally {
      setUploadingToCloud(false);
    }
  };

  const handleEditorDidMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;

    editor.onDidChangeCursorPosition(({ position }) => {
      setCursorPosition(position);
    });

    editor.addCommand(
      monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter,
      () => handleRun()
    );
  };

  // Active-line Monaco tracking + relevant inline variable lens
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco) return;

    const model = editor.getModel();
    const lineCount = model?.getLineCount() || 0;

    if (!currentEvent || currentLine < 1 || currentLine > lineCount) {
      decorationsRef.current = editor.deltaDecorations(decorationsRef.current, []);
      return;
    }

    const lineText = model ? model.getLineContent(currentLine) : currentEvent.source || "";
    const inlineHint = editorSettings.inlineVars
      ? formatInlineVars(currentEvent.variables, lineText)
      : "";
    const lineLength = model ? model.getLineMaxColumn(currentLine) : 1;

    decorationsRef.current = editor.deltaDecorations(decorationsRef.current, [
      {
        range: new monaco.Range(currentLine, 1, currentLine, lineLength),
        options: {
          isWholeLine: true,
          className: "trace-current-line",
          glyphMarginClassName: "trace-glyph-margin",
          stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
          ...(inlineHint
            ? {
                after: {
                  content: inlineHint,
                  inlineClassName: "trace-inline-vars",
                },
              }
            : {}),
        },
      },
    ]);

    editor.revealLineInCenter(currentLine);
  }, [currentEvent, currentLine, editorSettings.inlineVars]);

  const handleLanguageChange = (e) => {
    const newLanguage = e.target.value;
    const selected = LANGUAGES.find((lang) => lang.id === newLanguage);
    if (!selected) return;

    setLanguage(newLanguage);
    if (workspaceMode === "scratch") {
      const scratchName = `main.${selected.extension}`;
      setWsFiles([
        {
          id: "scratch:main",
          fileName: scratchName,
          filePath: scratchName,
          parentFolder: "",
          language: newLanguage,
          category: "source",
          executable: true,
          isHeader: false,
          sourceCode: selected.starterCode,
          revision: 1,
          dirty: false,
        },
      ]);
      setCode(selected.starterCode);
    }
    setInput("");
    setAnalysis(null);
    setAnalysisError("");
    clearResults();
  };

  const handleLoadExample = (exampleId) => {
    const examples = EXAMPLE_SNIPPETS[language] || [];
    const found = examples.find((ex) => ex.id === exampleId);
    if (!found) return;
    if (workspaceMode === "scratch" || (activeFile && activeFile.category === "source")) {
      handleCodeChange(found.code);
    } else {
      setCode(found.code);
    }
    setInput("");
    setAnalysis(null);
    setAnalysisError("");
    clearResults();
  };

  const handleReset = () => {
    if (workspaceMode === "scratch") {
      handleCodeChange(selectedLanguage.starterCode);
    } else {
      setCode(selectedLanguage.starterCode);
    }
    setInput("");
    setAnalysis(null);
    setAnalysisError("");
    clearResults();
  };

  const handleRun = async () => {
    if (!code.trim()) {
      setErrorOutput("Please write some code first.");
      setShowConsole(true);
      setActiveTab("errors");
      return;
    }

    if (activeFile && workspaceMode !== "scratch") {
      const v = validateWorkspaceFile(activeFile.fileName, code, { requireSource: true });
      if (!v.ok || !activeFile.executable) {
        setErrorOutput(
          v.ok
            ? `'${activeFile.fileName}' cannot run standalone; switch to an executable entry file (.py, .js, .java, .cpp).`
            : v.error
        );
        setShowConsole(true);
        setActiveTab("errors");
        return;
      }
    }

    setLoading(true);
    clearResults();
    setShowConsole(true);

    try {
      const projectSiblings =
        workspaceMode !== "scratch" && activeFile && (language === "java" || language === "cpp")
          ? [
              { fileName: activeFile.fileName, sourceCode: code },
              ...wsFiles
                .filter(
                  (f) =>
                    f.id !== activeFile.id &&
                    f.category === "source" &&
                    f.language === language
                )
                .map((f) => ({ fileName: f.fileName, sourceCode: f.sourceCode })),
            ]
          : null;

      const result = await executeCode({
        code,
        language,
        input,
        fileName: activeFile?.fileName || null,
        files: projectSiblings && projectSiblings.length > 1 ? projectSiblings : null,
      });
      const stdout = [result.compile?.stdout, result.run?.stdout]
        .filter(Boolean)
        .join("");
      const stderr = [result.compile?.stderr, result.run?.stderr]
        .filter(Boolean)
        .join("");

      setExecution(
        result.execution
          ? { ...result.execution, metrics: result.metrics }
          : null
      );
      setOutput(stdout || "Program finished with no output.");
      setErrorOutput(stderr);
      setActiveTab(stderr ? "errors" : "output");
    } catch (error) {
      setExecution({ status: "error" });
      setErrorOutput(
        getErrorMessage(
          error.response?.data?.error || error.message,
          "Code execution failed."
        )
      );
      setActiveTab("errors");
    } finally {
      setLoading(false);
    }
  };

  const handleTrace = async () => {
    if (!code.trim()) {
      setTraceError("Please write some code first.");
      setErrorOutput("Please write some code first.");
      setShowConsole(true);
      setActiveTab("errors");
      return;
    }

    if (activeFile && workspaceMode !== "scratch") {
      const v = validateWorkspaceFile(activeFile.fileName, code, { requireSource: true });
      if (!v.ok || !activeFile.executable) {
        const msg = v.ok
          ? `'${activeFile.fileName}' cannot be traced directly; open an executable entry file (.py, .js, .java, .cpp).`
          : v.error;
        setTraceError(msg);
        setErrorOutput(msg);
        setShowConsole(true);
        setActiveTab("errors");
        return;
      }
    }

    setTracing(true);
    clearResults();
    if (focusPane === "editor") setFocusPane("split");

    try {
      const result = await traceCode({
        code,
        language,
        input,
        fileName: activeFile?.fileName || null,
      });
      const events = Array.isArray(result.events) ? result.events : [];

      setTraceRawResult(result);
      setTraceEvents(events);
      setCurrentStep(0);
      setTraceTruncated(Boolean(result.truncated));

      // Mirror trace stdout/stderr into the bottom Console so output is always in one place
      const errMsg = getErrorMessage(result.error, "");
      const combinedErr = [errMsg, result.errorOutput].filter(Boolean).join("\n\n");
      setOutput(result.output || (events.length ? "Trace finished with no stdout." : ""));
      setErrorOutput(combinedErr);
      setTraceError(errMsg);
      if (combinedErr) {
        setShowConsole(true);
        setActiveTab("errors");
      }

      // Focus the most helpful visualizer tab automatically
      const hasAnyDs = events.some((ev) => {
        const norm = normalizeVariables(ev?.variables || {});
        return getVisualizableVariables(norm).length > 0;
      });
      const hasCalls = events.filter((e) => e.type === "call").length > 1;
      if (hasAnyDs) {
        setVisualizerTab("structures");
      } else if (hasCalls) {
        setVisualizerTab("recursion");
      } else {
        setVisualizerTab("variables");
      }
    } catch (error) {
      const msg = getErrorMessage(
        error.response?.data?.error || error.message,
        "Tracing failed."
      );
      setTraceEvents([]);
      setTraceError(msg);
      setErrorOutput(msg);
      setShowConsole(true);
      setActiveTab("errors");
    } finally {
      setTracing(false);
    }
  };

  const handleAnalyze = async () => {
    if (!code.trim()) {
      setAnalysisError("Please write some code first.");
      return;
    }
    setAnalyzing(true);
    setAnalysisError("");
    setVisualizerTab("analysis");
    if (focusPane === "editor") setFocusPane("split");
    try {
      const result = await analyzeCode({
        code,
        language,
        traceResult: traceRawResult,
      });
      setAnalysis(result);
    } catch (error) {
      setAnalysisError(
        getErrorMessage(
          error.response?.data?.error || error.message,
          "Analysis failed."
        )
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const showAnalysis = analyzing || Boolean(analysis) || Boolean(analysisError);
  const examplesForLang = EXAMPLE_SNIPPETS[language] || [];

  const loopMeta = currentEvent?.metadata?.loopLine
    ? `Loop Ln ${currentEvent.metadata.loopLine} · Iter ${currentEvent.metadata.iteration ?? 0}${
        currentEvent.metadata.phase ? ` (${currentEvent.metadata.phase})` : ""
      }`
    : null;

  const branchMeta =
    currentEvent?.metadata?.conditionResult !== undefined
      ? `Condition → ${String(currentEvent.metadata.conditionResult)}`
      : null;

  const splitGridStyle =
    focusPane === "split"
      ? { gridTemplateColumns: `${splitPercent}% 5px minmax(0, 1fr)` }
      : undefined;

  return (
    <div className="editorContainer" data-theme={theme}>
      {/* Compact IDE Top Navigation Bar */}
      <header className="topNavBar">
        <div className="navLeft">
          <Link to={user ? "/dashboard" : "/"} className="ideBrand authBrandLink">
            <span className="brandMark">
              <Code2 size={15} />
            </span>
            <strong>Traceora</strong>
          </Link>

          <span className="navDivider" aria-hidden="true">/</span>

          <span className={`workspaceChip mode-${workspaceMode}`}>
            {workspaceMode === "cloud" && <Cloud size={12} />}
            {workspaceMode === "local" && <HardDrive size={12} />}
            <span>
              {workspaceMode === "cloud"
                ? workspaceTitle
                : workspaceMode === "local"
                  ? `Local: ${workspaceTitle}`
                  : activeFile?.fileName || `main.${selectedLanguage.extension}`}
            </span>
          </span>

          {(workspaceMode === "cloud" || workspaceMode === "local") && (
            <button
              type="button"
              className={`saveStatusChip ${saveState}`}
              onClick={handleSaveActiveFile}
              title={workspaceMode === "cloud" ? "Save to Cloud (Ctrl+S)" : "Save to Local PC (Ctrl+S)"}
            >
              <Save size={12} />
              <span>
                {saveState === "saving"
                  ? "Saving..."
                  : saveState === "dirty"
                    ? "Unsaved"
                    : saveState === "conflict"
                      ? "Conflict!"
                      : saveState === "saved" && lastSavedAt
                        ? `Saved ${lastSavedAt}`
                        : "Saved"}
              </span>
            </button>
          )}

          <div className="layoutSwitcher" role="group" aria-label="Workspace layout">
            <button
              type="button"
              className={`layoutSwitchBtn ${focusPane === "editor" ? "active" : ""}`}
              onClick={() => setFocusPane(focusPane === "editor" ? "split" : "editor")}
              title="Focus Editor"
            >
              Editor
            </button>
            <button
              type="button"
              className={`layoutSwitchBtn desktopOnlyBtn ${focusPane === "split" ? "active" : ""}`}
              onClick={() => setFocusPane("split")}
              title="Split View"
            >
              <Columns2 size={13} />
              <span>Split</span>
            </button>
            <button
              type="button"
              className={`layoutSwitchBtn ${focusPane === "visualizer" ? "active" : ""}`}
              onClick={() => setFocusPane(focusPane === "visualizer" ? "split" : "visualizer")}
              title="Focus Visualizer"
            >
              Visualizer
            </button>
          </div>
        </div>

        <div className="navRight">
          <EditorActions
            language={language}
            onLanguageChange={handleLanguageChange}
            onLoadExample={handleLoadExample}
            onReset={handleReset}
            onRun={handleRun}
            onTrace={handleTrace}
            onAnalyze={handleAnalyze}
            loading={loading}
            tracing={tracing}
            analyzing={analyzing}
          />

          <div className="navUtilityGroup">
            {user ? (
              <>
                <Link to="/dashboard" className="navLinkPill" title="Cloud Projects Dashboard">
                  <FolderKanban size={13} />
                  <span>Dashboard</span>
                </Link>
                <Link to="/profile" className="navLinkPill" title="Profile & Security Settings">
                  <User size={13} />
                  <span>{user.username}</span>
                </Link>
              </>
            ) : (
              <Link to="/login" className="navLinkPill primary" title="Sign in for Cloud Projects">
                <LogIn size={13} />
                <span>Sign In</span>
              </Link>
            )}

            <button
              type="button"
              className="navIconBtn"
              onClick={toggleTheme}
              title={theme === "dark" ? "Switch to Light theme" : "Switch to Dark theme"}
              aria-label="Toggle color theme"
            >
              {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
            </button>

            <div className="settingsAnchor">
              <button
                type="button"
                className={`navIconBtn ${settingsOpen ? "active" : ""}`}
                onClick={() => setSettingsOpen((o) => !o)}
                title="Editor & Trace Settings"
                aria-label="Open settings"
                aria-expanded={settingsOpen}
              >
                <Settings size={15} />
              </button>

              <SettingsPopover
                open={settingsOpen}
                onClose={() => setSettingsOpen(false)}
                settings={editorSettings}
                onUpdateSetting={updateSetting}
              />
            </div>
          </div>
        </div>
      </header>

      {workspaceBanner && (
        <div className="workspaceNoticeBanner">
          <span>{workspaceBanner}</span>
          <button type="button" onClick={() => setWorkspaceBanner("")} aria-label="Dismiss notice">
            ×
          </button>
        </div>
      )}

      {conflictInfo && (
        <div className="conflictBanner" role="alert">
          <div className="conflictText">
            <AlertTriangle size={15} />
            <span>
              <strong>Save Conflict:</strong> Cloud file <code>{conflictInfo.latestFile?.filePath}</code> was updated externally (rev {conflictInfo.latestFile?.revision}).
            </span>
          </div>
          <div className="conflictActions">
            <button type="button" className="actionBtn sm" onClick={() => handleResolveConflict("reload")}>
              Reload Cloud Version
            </button>
            <button type="button" className="actionBtn primary sm" onClick={() => handleResolveConflict("overwrite")}>
              Force Overwrite Cloud
            </button>
          </div>
        </div>
      )}

      <div className="ideBody">
        {/* Compact Activity Bar */}
        <nav className="activityBar" aria-label="Primary sidebar">
          <button
            className={showExplorer ? "activityButton selected" : "activityButton"}
            onClick={() => setShowExplorer((v) => !v)}
            title="Toggle Examples & Explorer"
            aria-label="Toggle Explorer"
            aria-pressed={showExplorer}
            type="button"
          >
            <Files size={18} />
          </button>

          <button
            className={traceEvents.length > 0 ? "activityButton selected" : "activityButton"}
            onClick={handleTrace}
            title="Trace execution"
            aria-label="Trace execution"
            disabled={loading || tracing}
            type="button"
          >
            <Bug size={18} />
          </button>

          <button
            className={showConsole ? "activityButton selected" : "activityButton"}
            onClick={() => setShowConsole((c) => !c)}
            title="Toggle Input & Console"
            aria-label="Toggle Console"
            aria-pressed={showConsole}
            type="button"
          >
            <Terminal size={18} />
          </button>
        </nav>

        {/* Collapsible Advanced Explorer Sidebar */}
        {showExplorer && (
          <AdvancedFileExplorer
            workspaceMode={workspaceMode}
            workspaceTitle={workspaceTitle}
            folders={wsFolders}
            files={wsFiles}
            activeFileId={activeFile?.id || ""}
            entryFilePath={cloudProject?.entryFilePath || ""}
            saveState={saveState}
            ignoredUnsupportedCount={ignoredUnsupportedCount}
            examples={examplesForLang}
            currentLanguage={language}
            disabled={loading || tracing}
            onSelectFile={handleSelectFile}
            onCreateFile={handleCreateFile}
            onCreateFolder={handleCreateFolder}
            onRenameFile={handleRenameFile}
            onDeleteFile={handleDeleteFile}
            onRenameFolder={handleRenameFolder}
            onDeleteFolder={handleDeleteFolder}
            onSaveActiveFile={handleSaveActiveFile}
            onOpenLocalFiles={handleOpenLocalFiles}
            onOpenLocalFolder={handleOpenLocalFolder}
            onUploadLocalToCloud={() => {
              if (!user) {
                navigate("/login", { state: { from: "/ide" } });
                return;
              }
              setUploadProjectName(workspaceTitle || "Uploaded Local Project");
              setCloudUploadOpen(true);
            }}
            onLoadExample={handleLoadExample}
          />
        )}

        {/* Main Split Workbench */}
        <main className="workbench">
          <div
            ref={splitContainerRef}
            style={splitGridStyle}
            className={`workbenchSplit ${
              focusPane === "editor"
                ? "focusEditor"
                : focusPane === "visualizer"
                  ? "focusVisualizer"
                  : "hasVisualizer"
            }`}
          >
            {/* Left Pane: Multi-Tab Bar + Monaco Editor + Resizable Console */}
            {focusPane !== "visualizer" && (
              <section className="editorColumn" aria-label="Code editor workspace">
                <div className="paneSubHeader">
                  <div className="paneTitleGroup">
                    <Code2 size={14} className="paneAccentIcon" />
                    <span>{activeFile?.filePath || `main.${selectedLanguage.extension}`}</span>
                    {activeFile?.revision && workspaceMode === "cloud" && (
                      <span className="revBadge">v{activeFile.revision}</span>
                    )}
                    {currentLine > 0 && traceEvents.length > 0 && (
                      <span className="trackingBadge">
                        Executing Ln {currentLine}
                      </span>
                    )}
                    {loading && <span className="statusChip busy">Running…</span>}
                    {tracing && <span className="statusChip busy">Tracing…</span>}
                  </div>

                  <button
                    type="button"
                    className="paneIconBtn"
                    onClick={() =>
                      setFocusPane(focusPane === "editor" ? "split" : "editor")
                    }
                    title={focusPane === "editor" ? "Restore split view" : "Maximize editor"}
                    aria-label="Toggle maximize editor"
                  >
                    {focusPane === "editor" ? (
                      <Minimize2 size={14} />
                    ) : (
                      <Maximize2 size={14} />
                    )}
                  </button>
                </div>

                {openTabIds.length > 0 && workspaceMode !== "scratch" && (
                  <div className="editorTabsBar" role="tablist" aria-label="Open files">
                    {openTabIds.map((id) => {
                      const f = wsFiles.find((item) => item.id === id);
                      if (!f) return null;
                      const isActiveTab = f.id === activeFile?.id;
                      return (
                        <div
                          key={f.id}
                          role="tab"
                          aria-selected={isActiveTab}
                          tabIndex={0}
                          className={`editorTabItem ${isActiveTab ? "active" : ""}`}
                          onClick={() => handleSelectFile(f.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") handleSelectFile(f.id);
                          }}
                        >
                          <span className={`fileTypeIcon ${f.language}`}>
                            {getExtensionBadgeLabel(f.fileName)}
                          </span>
                          <span className="editorTabName">{f.fileName}</span>
                          {f.dirty && <span className="dirtyDot">●</span>}
                          {openTabIds.length > 1 && (
                            <button
                              type="button"
                              className="editorTabClose"
                              onClick={(e) => handleCloseTab(e, f.id)}
                              aria-label={`Close ${f.fileName}`}
                            >
                              <X size={11} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="editorSurface">
                  <Editor
                    height="100%"
                    onMount={handleEditorDidMount}
                    language={
                      activeFile?.category === "auxiliary"
                        ? activeFile.fileName.endsWith(".json")
                          ? "json"
                          : activeFile.fileName.endsWith(".html")
                            ? "html"
                            : activeFile.fileName.endsWith(".css")
                              ? "css"
                              : activeFile.fileName.endsWith(".md")
                                ? "markdown"
                                : "plaintext"
                        : selectedLanguage.monacoLanguage
                    }
                    theme={theme === "dark" ? "vs-dark" : "vs"}
                    value={code}
                    onChange={handleCodeChange}
                    options={{
                      fontSize: editorSettings.fontSize,
                      minimap: { enabled: editorSettings.minimap },
                      glyphMargin: true,
                      automaticLayout: true,
                      scrollBeyondLastLine: false,
                      wordWrap: editorSettings.wordWrap ? "on" : "off",
                      tabSize: editorSettings.tabSize,
                      lineNumbers: "on",
                      roundedSelection: false,
                      padding: { top: 12, bottom: 12 },
                    }}
                  />
                </div>

                {/* Resizable / Collapsible Bottom Output Panel */}
                {showConsole && (
                  <div
                    className="consoleResizer"
                    onMouseDown={startConsoleResize}
                    role="separator"
                    aria-orientation="horizontal"
                    aria-label="Resize bottom output panel"
                    title="Drag to resize console"
                  />
                )}

                <div className="consoleHeaderBar">
                  <button
                    type="button"
                    className="consoleToggleBtn"
                    onClick={() => setShowConsole((c) => !c)}
                    aria-expanded={showConsole}
                  >
                    <Terminal size={13} />
                    <span>Input &amp; Output</span>
                    {errorOutput && <span className="errDot" />}
                    {showConsole ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                  </button>
                </div>

                {showConsole && (
                  <div
                    className="consoleDrawerBody"
                    style={{ height: consoleHeight }}
                  >
                    <div className="bottomPanel">
                      <InputPanel
                        input={input}
                        onChange={setInput}
                        disabled={loading || tracing}
                      />
                      <OutputPanel
                        activeTab={activeTab}
                        onTabChange={setActiveTab}
                        output={output}
                        errorOutput={errorOutput}
                        execution={execution}
                        traceSummary={traceRawResult}
                      />
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* Draggable Split Resizer */}
            {focusPane === "split" && (
              <div
                className="splitResizer"
                onMouseDown={startSplitResize}
                onDoubleClick={() => setSplitPercent(50)}
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize editor and visualizer panes"
                title="Drag to resize · Double-click to reset"
              />
            )}

            {/* Right Pane: Dedicated Execution Visualization Workspace */}
            {focusPane !== "editor" && (
              <section className="visualizerColumn" aria-label="Execution visualizer">
                <div className="paneSubHeader visualizerHeaderBar">
                  <div className="visualizerTabsBar" role="tablist" aria-label="Visualizer tabs">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={visualizerTab === "variables"}
                      className={visualizerTab === "variables" ? "visTab active" : "visTab"}
                      onClick={() => setVisualizerTab("variables")}
                    >
                      Variables
                      {currentEvent && (
                        <span className="tabCount">
                          {Object.keys(currentEvent.variables || {}).filter(
                            (k) => currentEvent.variables[k] !== "<function>"
                          ).length}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      role="tab"
                      aria-selected={visualizerTab === "structures"}
                      className={visualizerTab === "structures" ? "visTab active" : "visTab"}
                      onClick={() => setVisualizerTab("structures")}
                    >
                      Data Structure
                      {visualizableList.length > 0 && (
                        <span className="tabCount">{visualizableList.length}</span>
                      )}
                    </button>

                    <button
                      type="button"
                      role="tab"
                      aria-selected={visualizerTab === "recursion"}
                      className={visualizerTab === "recursion" ? "visTab active" : "visTab"}
                      onClick={() => setVisualizerTab("recursion")}
                    >
                      Recursion Tree
                    </button>

                    <button
                      type="button"
                      role="tab"
                      aria-selected={visualizerTab === "callstack"}
                      className={visualizerTab === "callstack" ? "visTab active" : "visTab"}
                      onClick={() => setVisualizerTab("callstack")}
                    >
                      Call Stack
                    </button>

                    <button
                      type="button"
                      role="tab"
                      aria-selected={visualizerTab === "timeline"}
                      className={visualizerTab === "timeline" ? "visTab active" : "visTab"}
                      onClick={() => setVisualizerTab("timeline")}
                    >
                      Timeline
                      {traceEvents.length > 0 && (
                        <span className="tabCount">{traceEvents.length}</span>
                      )}
                    </button>

                    {showAnalysis && (
                      <button
                        type="button"
                        role="tab"
                        aria-selected={visualizerTab === "analysis"}
                        className={visualizerTab === "analysis" ? "visTab active" : "visTab"}
                        onClick={() => setVisualizerTab("analysis")}
                      >
                        AI Insights
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    className="paneIconBtn"
                    onClick={() =>
                      setFocusPane(focusPane === "visualizer" ? "split" : "visualizer")
                    }
                    title={
                      focusPane === "visualizer"
                        ? "Restore split view"
                        : "Maximize visualizer"
                    }
                    aria-label="Toggle maximize visualizer"
                  >
                    {focusPane === "visualizer" ? (
                      <Minimize2 size={14} />
                    ) : (
                      <Maximize2 size={14} />
                    )}
                  </button>
                </div>

                {/* Pinned Playback Controls Bar */}
                {visualizerTab !== "analysis" && (
                  <ExecutionControls
                    totalSteps={traceEvents.length}
                    currentStep={currentStep}
                    isPlaying={playingNow}
                    playbackSpeed={playbackSpeed}
                    onFirst={handleFirstStep}
                    onPrevious={handlePreviousStep}
                    onTogglePlay={handleTogglePlay}
                    onNext={handleNextStep}
                    onLast={handleLastStep}
                    onSpeedChange={setPlaybackSpeed}
                    disabled={tracing}
                  />
                )}

                {/* Active Step Context Strip */}
                {currentEvent && visualizerTab !== "analysis" && (
                  <div className="stepContextStrip">
                    <span className={`eventBadge ${currentEvent.type || ""}`}>
                      {currentEvent.type || "line"}
                    </span>
                    <span className="stepContextLoc">
                      {currentEvent.function || "main"}() · Ln {currentLine || "—"}
                    </span>
                    <code className="stepContextCode">
                      {currentEvent.source || "Program step"}
                    </code>
                    {loopMeta && <span className="metaPill loop">{loopMeta}</span>}
                    {branchMeta && <span className="metaPill branch">{branchMeta}</span>}
                    {currentEvent.type === "return" && (
                      <span className="metaPill ret">
                        return {JSON.stringify(currentEvent.returnValue ?? null)}
                      </span>
                    )}
                  </div>
                )}

                {traceError && visualizerTab !== "analysis" && (
                  <div className="traceErrorBanner">
                    <strong>Trace Error:</strong> {traceError}
                  </div>
                )}

                {traceTruncated && visualizerTab !== "analysis" && (
                  <div className="traceNoticeBanner">
                    Trace reached the {traceEvents.length}-step safety limit; showing the first {traceEvents.length} events.
                  </div>
                )}

                {/* Tab Content Viewport */}
                <div className="visualizerScrollBody">
                  {visualizerTab === "variables" && (
                    currentEvent ? (
                      <VariableInspector
                        currentEvent={currentEvent}
                        previousEvent={previousEvent}
                      />
                    ) : (
                      <div className="emptyStatePanel">
                        Click <strong>Trace</strong> in the top bar (or pick an example from Explorer) to step through variables, loops, and execution state.
                      </div>
                    )
                  )}

                  {visualizerTab === "structures" && (
                    traceEvents.length > 0 ? (
                      <div className="traceCard">
                        <div className="traceCardHeader">
                          <h4>Data Structure View</h4>
                          {visualizableList.length > 0 && (
                            <div className="dsControlsBar">
                              <label>
                                Variable
                                <select
                                  value={activeDs?.name || ""}
                                  onChange={(e) => {
                                    setSelectedDsVar(e.target.value);
                                    setDsViewOverride("auto");
                                  }}
                                >
                                  {visualizableList.map((v) => (
                                    <option key={v.name} value={v.name}>
                                      {v.name} ({v.detectedType})
                                    </option>
                                  ))}
                                </select>
                              </label>

                              {Array.isArray(activeDs?.value) && (
                                <label>
                                  Mode
                                  <select
                                    value={dsViewOverride}
                                    onChange={(e) => setDsViewOverride(e.target.value)}
                                  >
                                    <option value="auto">Auto ({activeDs.detectedType})</option>
                                    <option value="array">Array / Sorting</option>
                                    <option value="stack">Stack</option>
                                    <option value="queue">Queue</option>
                                    <option value="heap">Heap / Priority Queue</option>
                                    <option value="segtree">Segment Tree / BIT</option>
                                  </select>
                                </label>
                              )}
                            </div>
                          )}
                        </div>

                        <Visualizer
                          variables={visualizedVariables}
                          selectedVariable={activeDs?.name || null}
                          events={traceEvents}
                          currentStep={currentStep}
                          allVariables={currentEvent?.variables || {}}
                        />
                      </div>
                    ) : (
                      <div className="emptyStatePanel">
                        Click <strong>Trace</strong> on code with arrays, sorting, linked lists, stacks, queues, trees, or graphs to visualize mutations step by step.
                      </div>
                    )
                  )}

                  {visualizerTab === "recursion" && (
                    <div className="traceCard">
                      <div className="traceCardHeader">
                        <h4>Recursion &amp; Call Tree</h4>
                        <span className="variableCount">
                          {traceEvents.length > 0 ? `Step ${currentStep + 1}` : "Waiting"}
                        </span>
                      </div>
                      <RecursionTree
                        events={traceEvents}
                        currentStep={currentStep}
                        onSelectStep={handleSelectStep}
                      />
                    </div>
                  )}

                  {visualizerTab === "callstack" && (
                    <CallStackPanel
                      events={traceEvents}
                      currentStep={currentStep}
                    />
                  )}

                  {visualizerTab === "timeline" && (
                    <ExecutionTimeline
                      events={traceEvents}
                      currentStep={currentStep}
                      onSelectStep={handleSelectStep}
                    />
                  )}

                  {visualizerTab === "analysis" && showAnalysis && (
                    <AiAssistantPanel
                      analysis={analysis}
                      loading={analyzing}
                      error={analysisError}
                    />
                  )}
                </div>
              </section>
            )}
          </div>

          <footer className="statusBar">
            <div className="statusGroup">
              <span className="statusBranch">
                <Code2 size={12} />
                Traceora
              </span>
              <span>
                Ln {cursorPosition.lineNumber}, Col {cursorPosition.column}
              </span>
              <span>{theme === "dark" ? "Dark" : "Light"}</span>
            </div>

            <div className="statusGroup">
              <span>{selectedLanguage.label}</span>
              <span>
                {tracing
                  ? "Tracing..."
                  : loading
                    ? "Running..."
                    : traceEvents.length
                      ? `Step ${currentStep + 1} / ${traceEvents.length}`
                      : "Ready"}
              </span>
            </div>
          </footer>
        </main>
      </div>

      {cloudUploadOpen && (
        <div className="modalBackdrop" role="dialog" aria-modal="true" aria-label="Upload local workspace to cloud">
          <form className="authCard modalCard" onSubmit={handleConfirmUploadToCloud}>
            <div className="authCardHeader">
              <h2>Save Local Files to Traceora Cloud</h2>
              <p>
                Local files are never uploaded automatically. Confirm a new cloud project name to save{" "}
                <strong>{wsFiles.length}</strong> supported file(s) to your account.
              </p>
            </div>
            <div className="authField">
              <label htmlFor="upload-proj-name">Cloud Project Name</label>
              <input
                id="upload-proj-name"
                value={uploadProjectName}
                onChange={(e) => setUploadProjectName(e.target.value)}
                required
                autoFocus
              />
            </div>
            <div className="modalActions">
              <button type="button" className="actionBtn" onClick={() => setCloudUploadOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="actionBtn primary" disabled={uploadingToCloud}>
                {uploadingToCloud ? "Uploading..." : "Save to Cloud"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default CodeEditor;
