
import { useState } from "react";
import Editor from "@monaco-editor/react";
import {
  Play,
  RotateCcw,
  Code2
} from "lucide-react";

import { LANGUAGES, DEFAULT_LANGUAGE } from "../../constants/editorConfig";

function CodeEditor() {

  const [language, setLanguage] = useState(DEFAULT_LANGUAGE);

  const selectedLanguage = LANGUAGES.find(
    (lang) => lang.id === language
  );

  const [code, setCode] = useState(
    selectedLanguage.starterCode
  );

  const [input, setInput] = useState("");
  const [output, setOutput] = useState(
    "Your output will appear here..."
  );
  const [loading, setLoading] = useState(false);

  // Language change
  const handleLanguageChange = (e) => {
    const newLanguage = e.target.value;

    setLanguage(newLanguage);

    const selected = LANGUAGES.find(
      (lang) => lang.id === newLanguage
    );

    setCode(selected.starterCode);
    setOutput("Your output will appear here...");
  };

  // Reset editor
  const handleReset = () => {
    setCode(selectedLanguage.starterCode);
    setInput("");
    setOutput("Your output will appear here...");
  };

  // Run code
  const handleRun = async () => {
    if (!code.trim()) {
      setOutput("Please write some code first.");
      return;
    }

    setLoading(true);
    setOutput("Running your code...");

    try {
      setOutput("Backend integration is coming in Step 9.");
    } catch (error) {
      setOutput("Something went wrong.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="editorContainer">

      {/* Header */}
      <div className="header">

        <div className="logo">
          <Code2 size={20} />
          <h2>Traceora Editor</h2>
        </div>

        <div className="actions">

          <select
            value={language}
            onChange={handleLanguageChange}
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
          >
            <RotateCcw size={16} />
            Reset
          </button>

          <button
            onClick={handleRun}
            disabled={loading}
            className="runButton"
          >
            <Play size={16} />
            {loading ? "Running..." : "Run Code"}
          </button>

        </div>
      </div>

      {/* Monaco Editor */}
      <div className="editor">
        <Editor
          height="450px"
          language={selectedLanguage.monacoLanguage}
          theme="vs-dark"
          value={code}
          onChange={(value) => setCode(value ?? "")}
          options={{
            fontSize: 15,
            minimap: { enabled: false },
            automaticLayout: true,
            scrollBeyondLastLine: false,
            wordWrap: "on",
            tabSize: 4,
            lineNumbers: "on",
            roundedSelection: false,
            padding: { top: 15 }
          }}
        />
      </div>

      {/* Input and Output */}
      <div className="bottomPanel">

        <div className="panel">
          <h3>Custom Input (stdin)</h3>

          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Enter your input here..."
          />
        </div>

        <div className="panel">
          <h3>Output</h3>

          <pre>{output}</pre>
        </div>

      </div>

    </div>
  );
}

export default CodeEditor;
