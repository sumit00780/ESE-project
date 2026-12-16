import RecursionTree from "../visualizer/components/RecursionTree";
import { useState, useEffect, useRef } from "react";
import "../visualizer/styles/visualizer.css";
import Editor from "@monaco-editor/react";
import {
  Play,
  RotateCcw,
  Code2,
  Clock,
  Cpu,
  MemoryStick,
  Terminal,
  AlertCircle,
  CheckCircle2,
  Copy,
  Sun,
  Moon,
  Files,
  Bug,
  ChevronRight,
} from "lucide-react";

import {
  LANGUAGES,
  DEFAULT_LANGUAGE,
} from "../../constants/editorConfig";

import { traceCode } from "../../services/traceService";
import { executeCode } from "../../services/executionService";

import Visualizer from "../visualizer/Visualizer";
import { normalizeVariables } from "../visualizer/engine/normalizeData";

function formatMemory(bytes) {
  if (bytes === null || bytes === undefined) return "N/A";
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTime(value) {
  if (value === null || value === undefined) return "N/A";
  return `${value} ms`;
}

function getErrorMessage(error, fallback = "Something went wrong.") {
  if (!error) return "";

  if (typeof error === "string") {
    return error;
  }

  if (typeof error === "object") {
    return (
      error.message ||
      error.error ||
      error.type ||
      fallback
    );
  }

  return fallback;
}

function MetricCard({ icon: Icon, label, value }) {
  return (
    <div className="executionMetric">
      <div className="metricIcon">
        <Icon size={17} />
      </div>

      <div>
        <span className="metricLabel">{label}</span>
        <strong className="metricValue">{value}</strong>
      </div>
    </div>
  );
}

function CodeEditor() {
  const [language, setLanguage] = useState(DEFAULT_LANGUAGE);

  const [showExplorer, setShowExplorer] = useState(true);

  const [cursorPosition, setCursorPosition] = useState({
    lineNumber: 1,
    column: 1,
  });

  const [theme, setTheme] = useState("dark");

  const toggleTheme = () => {
    setTheme((current) =>
      current === "dark" ? "light" : "dark"
    );
  };

  // Monaco references
  const editorRef = useRef(null);
  const monacoRef = useRef(null);
  const decorationsRef = useRef([]);

  const selectedLanguage =
    LANGUAGES.find((lang) => lang.id === language) ||
    LANGUAGES[0];

  const [code, setCode] = useState(
    selectedLanguage.starterCode
  );

  const [input, setInput] = useState("");

  // Execution state
  const [loading, setLoading] = useState(false);
  const [execution, setExecution] = useState(null);
  const [output, setOutput] = useState("");
  const [errorOutput, setErrorOutput] = useState("");

  const [activeTab, setActiveTab] = useState("output");

  // Tracing state
  const [tracing, setTracing] = useState(false);
  const [traceAttempted, setTraceAttempted] = useState(false);
  const [traceEvents, setTraceEvents] = useState([]);
  const [traceOutput, setTraceOutput] = useState("");
  const [traceError, setTraceError] = useState("");
  const [currentStep, setCurrentStep] = useState(0);

  const currentEvent = traceEvents[currentStep] || null;

  // Normalize variables for the visualizer
  const visualizedVariables = normalizeVariables(
    currentEvent?.variables || {}
  );

  const selectedArray = visualizedVariables.find(
    (variable) => variable.type === "array"
  );

  const currentLine = Number(
    currentEvent?.line ??
    currentEvent?.lineNumber ??
    0
  );

  // Clear all previous results
  const clearResults = () => {
    setExecution(null);
    setOutput("");
    setErrorOutput("");
    setActiveTab("output");

    setTraceEvents([]);
    setTraceOutput("");
    setTraceError("");
    setTraceAttempted(false);
    setCurrentStep(0);

    if (editorRef.current) {
      decorationsRef.current =
        editorRef.current.deltaDecorations(
          decorationsRef.current,
          []
        );
    }
  };

  // Trace navigation
  const handlePreviousStep = () => {
    setCurrentStep((prev) => Math.max(0, prev - 1));
  };

  const handleNextStep = () => {
    setCurrentStep((prev) =>
      Math.min(traceEvents.length - 1, prev + 1)
    );
  };

  // Monaco mount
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

  // Highlight the current traced line
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;

    if (!editor || !monaco) return;

    if (!currentEvent || currentLine < 1) {
      decorationsRef.current =
        editor.deltaDecorations(
          decorationsRef.current,
          []
        );
      return;
    }

    const lineCount =
      editor.getModel()?.getLineCount() || 0;

    if (currentLine > lineCount) return;

    decorationsRef.current =
      editor.deltaDecorations(
        decorationsRef.current,
        [
          {
            range: new monaco.Range(
              currentLine,
              1,
              currentLine,
              1
            ),
            options: {
              isWholeLine: true,
              className: "trace-current-line",
              glyphMarginClassName: "trace-glyph-margin",
              stickiness:
                monaco.editor.TrackedRangeStickiness
                  .NeverGrowsWhenTypingAtEdges,
            },
          },
        ]
      );

    editor.revealLineInCenter(currentLine);
  }, [currentEvent, currentLine]);

  // Language selection
  const handleLanguageChange = (e) => {
    const newLanguage = e.target.value;

    const selected = LANGUAGES.find(
      (lang) => lang.id === newLanguage
    );

    if (!selected) return;

    setLanguage(newLanguage);
    setCode(selected.starterCode);
    setInput("");

    clearResults();
  };

  // Reset editor
  const handleReset = () => {
    setCode(selectedLanguage.starterCode);
    setInput("");
    clearResults();
  };

  // Execute code
  const handleRun = async () => {
    if (!code.trim()) {
      setErrorOutput("Please write some code first.");
      setActiveTab("errors");
      return;
    }

    setLoading(true);
    clearResults();

    try {
      const result = await executeCode({
        code,
        language,
        input,
      });

      const stdout = [
        result.compile?.stdout,
        result.run?.stdout,
      ]
        .filter(Boolean)
        .join("");

      const stderr = [
        result.compile?.stderr,
        result.run?.stderr,
      ]
        .filter(Boolean)
        .join("");

      setExecution(
        result.execution
          ? {
            ...result.execution,
            metrics: result.metrics,
          }
          : null
      );

      setOutput(
        stdout || "Program finished with no output."
      );

      setErrorOutput(stderr);

      setActiveTab(stderr ? "errors" : "output");
    } catch (error) {
      setExecution({
        status: "error",
      });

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

  // Trace code
  const handleTrace = async () => {
    if (!code.trim()) {
      setTraceAttempted(true);
      setTraceError("Please write some code first.");
      return;
    }

    setTracing(true);
    clearResults();
    setTraceAttempted(true);

    try {
      const result = await traceCode({
        code,
        language,
        input,
      });

      const events = Array.isArray(result.events)
        ? result.events
        : [];

      setTraceEvents(events);
      setCurrentStep(0);
      setTraceOutput(result.output || "");

      const errorMessage = getErrorMessage(
        result.error,
        result.errorOutput || ""
      );

      setTraceError(errorMessage);
    } catch (error) {
      setTraceEvents([]);
      setTraceOutput("");

      setTraceError(
        getErrorMessage(
          error.response?.data?.error || error.message,
          "Tracing failed."
        )
      );
    } finally {
      setTracing(false);
    }
  };

  // Execution status
  const status = execution?.status;

  const statusConfig = {
    success: {
      label: "Successful",
      color: "#16a34a",
      icon: CheckCircle2,
    },

    compile_error: {
      label: "Compilation Error",
      color: "#dc2626",
      icon: AlertCircle,
    },

    runtime_error: {
      label: "Runtime Error",
      color: "#dc2626",
      icon: AlertCircle,
    },

    error: {
      label: "Execution Error",
      color: "#dc2626",
      icon: AlertCircle,
    },
  };

  const currentStatus = statusConfig[status];
  const StatusIcon = currentStatus?.icon;

  const showTracePanel =
    traceAttempted ||
    traceEvents.length > 0 ||
    Boolean(traceError) ||
    tracing;

  return (
    <div className="editorContainer" data-theme={theme}>

      {/* Titlebar */}
      <header className="ideTitlebar">
        <div className="ideBrand">
          <Code2 size={17} />
          <strong>Traceora</strong>
          <span className="titlebarDivider">/</span>
          <span>Playground</span>
        </div>

        <div className="titlebarCaption">
          Interactive code workspace
        </div>

        <div className="windowControls" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      </header>

      <div className="ideBody">

        {/* Activity bar */}
        <nav className="activityBar" aria-label="Workspace views">

          <button
            className={
              showExplorer
                ? "activityButton selected"
                : "activityButton"
            }
            onClick={() =>
              setShowExplorer((visible) => !visible)
            }
            title="Toggle Explorer"
            aria-label="Toggle Explorer"
            aria-pressed={showExplorer}
          >
            <Files size={19} />
          </button>

          <button
            className="activityButton"
            onClick={handleTrace}
            title="Trace code"
            aria-label="Trace code"
            disabled={loading || tracing}
          >
            <Bug size={19} />
          </button>

          <div className="activitySpacer" />

          <button
            className="activityButton"
            onClick={toggleTheme}
            title={
              theme === "dark"
                ? "Switch to light theme"
                : "Switch to dark theme"
            }
            aria-label="Toggle color theme"
          >
            {theme === "dark"
              ? <Sun size={18} />
              : <Moon size={18} />}
          </button>

        </nav>

        {/* Explorer */}
        {showExplorer && (
          <aside className="ideExplorer">

            <div className="explorerHeading">
              EXPLORER
            </div>

            <div className="explorerSection">

              <div className="explorerProject">
                <ChevronRight size={14} />
                <span>TRACEORA</span>
              </div>

              <div className="explorerFile">
                <span className={`fileTypeIcon ${language}`}>
                  {selectedLanguage.extension}
                </span>

                <span>
                  main.{selectedLanguage.extension}
                </span>
              </div>

              <div className="explorerHint">
                Choose a language to switch files
              </div>

            </div>
          </aside>
        )}

        {/* Main workbench */}
        <main className="workbench">

          {/* Toolbar */}
          <div className="editorToolbar">

            <div className="breadcrumbs">
              <span>Traceora</span>
              <ChevronRight size={13} />
              <span>src</span>
              <ChevronRight size={13} />

              <strong>
                main.{selectedLanguage.extension}
              </strong>
            </div>

            <div className="actions">

              <select
                value={language}
                onChange={handleLanguageChange}
                disabled={loading || tracing}
                aria-label="Programming language"
              >
                {LANGUAGES.map((lang) => (
                  <option key={lang.id} value={lang.id}>
                    {lang.label}
                  </option>
                ))}
              </select>

              <button
                onClick={handleReset}
                className="resetButton"
                disabled={loading || tracing}
              >
                <RotateCcw size={16} />
                Reset
              </button>

              <button
                onClick={handleRun}
                className="runButton"
                disabled={loading || tracing}
              >
                <Play size={16} />
                {loading ? "Running..." : "Run Code"}
              </button>

              <button
                onClick={handleTrace}
                className="traceButton"
                disabled={loading || tracing}
              >
                <Code2 size={16} />
                {tracing ? "Tracing..." : "Trace Code"}
              </button>

            </div>
          </div>

          {/* Editor tab */}
          <div className="editorTab">
            <Code2 size={15} />
            <span>
              main.{selectedLanguage.extension}
            </span>
            <span className="tabDirty" title="Unsaved changes">
              ●
            </span>
          </div>

          {/* Monaco editor */}
          <div className="editor">
            <Editor
              height="min(58vh, 590px)"
              onMount={handleEditorDidMount}
              language={selectedLanguage.monacoLanguage}
              theme={theme === "dark" ? "vs-dark" : "vs"}
              value={code}
              onChange={(value) => setCode(value ?? "")}
              options={{
                fontSize: 15,
                minimap: { enabled: false },
                glyphMargin: true,
                automaticLayout: true,
                scrollBeyondLastLine: false,
                wordWrap: "on",
                tabSize: 4,
                lineNumbers: "on",
                roundedSelection: false,
                padding: { top: 15 },
              }}
            />
          </div>

          {/* Execution metrics */}
          {execution && (
            <div className="executionDashboard">

              <div className="dashboardHeader">

                <div className="dashboardTitle">
                  <Terminal size={18} />
                  <h3>Execution Summary</h3>
                </div>

                {currentStatus && (
                  <span
                    className="executionStatus"
                    style={{ color: currentStatus.color }}
                  >
                    {StatusIcon && <StatusIcon size={16} />}
                    {currentStatus.label}
                  </span>
                )}

              </div>

              <div className="executionMetrics">

                <MetricCard
                  icon={Clock}
                  label="Total Duration"
                  value={formatTime(execution.durationMs)}
                />

                <MetricCard
                  icon={Cpu}
                  label="CPU Time"
                  value={formatTime(
                    execution.metrics?.cpuTimeMs
                  )}
                />

                <MetricCard
                  icon={MemoryStick}
                  label="Memory"
                  value={formatMemory(
                    execution.metrics?.memoryBytes
                  )}
                />

              </div>

              {execution.id && (
                <div className="executionId">

                  <span>
                    Execution ID: {execution.id}
                  </span>

                  <button
                    title="Copy execution ID"
                    onClick={() => {
                      if (navigator.clipboard) {
                        navigator.clipboard.writeText(
                          execution.id
                        );
                      }
                    }}
                  >
                    <Copy size={14} />
                  </button>

                </div>
              )}

            </div>
          )}

          {/* Input and output */}
          <div className="bottomPanel">

            <div className="panel">
              <h3>Custom Input (stdin)</h3>

              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Enter your input here..."
                disabled={loading || tracing}
              />
            </div>

            <div className="panel">

              <div className="outputHeader">
                <h3>Execution Results</h3>

                <div className="outputTabs">

                  <button
                    className={
                      activeTab === "output" ? "activeTab" : ""
                    }
                    onClick={() => setActiveTab("output")}
                  >
                    Output
                  </button>

                  <button
                    className={
                      activeTab === "errors" ? "activeTab" : ""
                    }
                    onClick={() => setActiveTab("errors")}
                  >
                    Errors
                  </button>

                </div>
              </div>

              <pre className="executionOutput">
                {activeTab === "output"
                  ? output || "Run your code to see output here..."
                  : errorOutput || "No errors reported."}
              </pre>

            </div>
          </div>

          {/* Trace visualization */}
          {showTracePanel && (
            <div className="tracePanel">

              {/* Trace header */}
              <div className="traceTopBar">

                <div>
                  <div className="traceTitle">
                    <Code2 size={20} />
                    <h3>Execution Visualizer</h3>
                  </div>

                  <p className="traceSubtitle">
                    Follow your program execution step by step
                  </p>
                </div>

                <span className="traceStatus">
                  {tracing
                    ? "TRACE RUNNING"
                    : traceError
                      ? "TRACE FAILED"
                      : traceEvents.length
                        ? "TRACE COMPLETED"
                        : "NO EVENTS"}
                </span>

              </div>

              {/* Progress */}
              {traceEvents.length > 0 && (
                <div className="traceProgressSection">

                  <div className="traceProgressInfo">
                    <span>Execution Progress</span>

                    <strong>
                      Step {currentStep + 1} / {traceEvents.length}
                    </strong>
                  </div>

                  <div className="traceProgressTrack">
                    <div
                      className="traceProgressFill"
                      style={{
                        width: `${((currentStep + 1) /
                            traceEvents.length) * 100
                          }%`,
                      }}
                    />
                  </div>

                </div>
              )}

              {/* Navigation */}
              {traceEvents.length > 0 && (
                <div className="traceNavigation">

                  <button
                    onClick={handlePreviousStep}
                    disabled={currentStep === 0}
                    className="traceNavButton"
                  >
                    ← Previous
                  </button>

                  <span className="traceStepNumber">
                    {currentStep + 1} of {traceEvents.length}
                  </span>

                  <button
                    onClick={handleNextStep}
                    disabled={
                      currentStep >= traceEvents.length - 1
                    }
                    className="traceNavButton nextButton"
                  >
                    Next Step →
                  </button>

                </div>
              )}

              {/* Main trace grid */}
              <div className="traceMainGrid">

                {/* Current execution */}
                {currentEvent && (
                  <div className="traceCard currentExecutionCard">

                    <div className="traceCardHeader">
                      <h4>Current Execution</h4>

                      <span
                        className={`eventBadge ${currentEvent.type || ""}`}
                      >
                        {currentEvent.type || "event"}
                      </span>
                    </div>

                    <div className="traceDetailRow">
                      <span>Function</span>
                      <strong>
                        {currentEvent.function || "N/A"}
                      </strong>
                    </div>

                    <div className="traceDetailRow">
                      <span>Line Number</span>

                      <strong>
                        {currentLine > 0
                          ? currentLine
                          : "Program start"}
                      </strong>
                    </div>

                    <div className="traceCodeBlock">
                      <span>EXECUTED CODE</span>

                      <code>
                        {currentEvent.source ||
                          "Program started"}
                      </code>
                    </div>

                    {currentEvent.type === "return" && (
                      <div className="traceReturnValue">
                        <span>Return Value</span>

                        <strong>
                          {JSON.stringify(
                            currentEvent.returnValue ?? null
                          )}
                        </strong>
                      </div>
                    )}

                  </div>
                )}

                {/* Variables */}
                {currentEvent && (
                  <div className="traceCard variablesCard">

                    <div className="traceCardHeader">
                      <h4>Variable Inspector</h4>

                      <span className="variableCount">
                        {Object.keys(
                          currentEvent.variables || {}
                        ).length} variables
                      </span>
                    </div>

                    {Object.keys(
                      currentEvent.variables || {}
                    ).length > 0 ? (

                      <div className="variableTable">

                        <div className="variableTableHeader">
                          <span>NAME</span>
                          <span>VALUE</span>
                        </div>

                        {Object.entries(
                          currentEvent.variables || {}
                        ).map(([name, value]) => (
                          <div
                            className="variableTableRow"
                            key={name}
                          >
                            <span className="variableName">
                              {name}
                            </span>

                            <code className="variableValue">
                              {JSON.stringify(value)}
                            </code>
                          </div>
                        ))}

                      </div>

                    ) : (
                      <div className="emptyVariables">
                        No variables available at this step.
                      </div>
                    )}

                  </div>
                )}

                {/* Dynamic Data Structure Visualizer */}
                <div className="traceCard">

                  <div className="traceCardHeader">
                    <h4>Data Structure Visualization</h4>

                    <span className="variableCount">
                      {selectedArray ? "ARRAY" : "WAITING"}
                    </span>
                  </div>

                  <Visualizer
                    variables={visualizedVariables}
                    selectedVariable={selectedArray?.name || null}
                  />

                  <div className="visualizerSection">
                    <h3>Recursion Tree</h3>

                    <RecursionTree
                      events={traceEvents}
                      currentStep={currentStep}
                    />
                  </div>

                </div>

              </div>

              {/* Empty trace state */}
              {!currentEvent && !tracing && !traceError && (
                <div className="traceCard emptyVariables">
                  No execution events were returned by the tracer.
                </div>
              )}

              {/* Execution timeline */}
              {traceEvents.length > 0 && (
                <div className="traceCard timelineCard">

                  <div className="traceCardHeader">
                    <h4>Execution Timeline</h4>

                    <span className="variableCount">
                      {traceEvents.length} events
                    </span>
                  </div>

                  <div className="timelineScroll">
                    <div className="timelineTrack">

                      {traceEvents.map((event, index) => (
                        <button
                          key={event.step ?? index}
                          className={`timelineStep ${currentStep === index
                              ? "selectedTimelineStep"
                              : ""
                            } ${event.type || ""}`}
                          onClick={() => setCurrentStep(index)}
                        >
                          <span className="timelineDot">
                            {index + 1}
                          </span>

                          <strong>
                            {event.type || "event"}
                          </strong>

                          <small>
                            Line {event.line ?? event.lineNumber ?? "N/A"}
                          </small>
                        </button>
                      ))}

                    </div>
                  </div>

                </div>
              )}

              {/* Program output */}
              <div className="traceCard terminalCard">

                <div className="terminalHeader">

                  <div>
                    <Terminal size={17} />
                    <h4>Program Output</h4>
                  </div>

                  <span>TERMINAL</span>

                </div>

                <pre className="traceTerminalOutput">
                  {traceOutput ||
                    (tracing
                      ? "Tracing your program..."
                      : "No output produced.")}
                </pre>

              </div>

              {/* Trace error */}
              {traceError && (
                <div className="traceError">

                  <AlertCircle size={18} />

                  <div>
                    <strong>Trace Error</strong>
                    <pre>{traceError}</pre>
                  </div>

                </div>
              )}

            </div>
          )}

          {/* Status bar */}
          <footer className="statusBar">

            <div className="statusGroup">

              <span className="statusBranch">
                <Code2 size={13} />
                Traceora
              </span>

              <span>
                Ln {cursorPosition.lineNumber},
                Col {cursorPosition.column}
              </span>

            </div>

            <div className="statusGroup">

              <span>{selectedLanguage.label}</span>

              <span>
                {tracing
                  ? "Tracing..."
                  : traceEvents.length
                    ? `${traceEvents.length} trace steps`
                    : "Ready"}
              </span>

            </div>

          </footer>

        </main>
      </div>
    </div>
  );
}

export default CodeEditor;
