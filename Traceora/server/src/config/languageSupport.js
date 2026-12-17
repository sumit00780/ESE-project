const LANGUAGE_EXTENSIONS = {
  python: [".py"],
  javascript: [".js", ".jsx", ".mjs", ".cjs"],
  java: [".java"],
  cpp: [".cpp", ".cc", ".cxx", ".h", ".hpp", ".hh", ".hxx"],
};

const EXECUTABLE_EXTENSIONS = {
  python: [".py"],
  javascript: [".js", ".jsx", ".mjs", ".cjs"],
  java: [".java"],
  cpp: [".cpp", ".cc", ".cxx"],
};

const CPP_HEADER_EXTENSIONS = new Set([".h", ".hpp", ".hh", ".hxx"]);
const AUXILIARY_EXTENSIONS = new Set([".json", ".txt", ".md", ".html", ".css"]);

const MAX_SOURCE_BYTES = 100 * 1024; // 100 KB per executable/source file
const MAX_AUXILIARY_BYTES = 256 * 1024; // 256 KB per resource file

const EXTENSION_TO_LANGUAGE = {};
for (const [lang, exts] of Object.entries(LANGUAGE_EXTENSIONS)) {
  for (const ext of exts) {
    EXTENSION_TO_LANGUAGE[ext] = lang;
  }
}

function getFileExtension(fileName = "") {
  if (typeof fileName !== "string") return "";
  const base = fileName.split(/[\\/]/).pop() || "";
  const dotIdx = base.lastIndexOf(".");
  if (dotIdx <= 0) return "";
  return base.slice(dotIdx).toLowerCase();
}

function containsBinaryBytes(text = "") {
  if (typeof text !== "string") return true;
  // Null byte check rejects binary files disguised with source extensions
  return text.includes("\u0000");
}

function detectLanguageFromFilename(fileName = "") {
  const extension = getFileExtension(fileName);
  if (!extension) {
    return { extension: "", language: null, category: "unsupported", executable: false };
  }
  const language = EXTENSION_TO_LANGUAGE[extension] || null;
  if (language) {
    const executable = EXECUTABLE_EXTENSIONS[language].includes(extension);
    return {
      extension,
      language,
      category: "source",
      executable,
      isHeader: CPP_HEADER_EXTENSIONS.has(extension),
    };
  }
  if (AUXILIARY_EXTENSIONS.has(extension)) {
    return {
      extension,
      language: "auxiliary",
      category: "auxiliary",
      executable: false,
      isHeader: false,
    };
  }
  return { extension, language: null, category: "unsupported", executable: false, isHeader: false };
}

function validateWorkspaceFile({ fileName, sourceCode = "", declaredLanguage = null, requireExecutable = false }) {
  if (typeof fileName !== "string" || !fileName.trim()) {
    return { ok: false, status: 400, error: "A valid file name is required." };
  }
  if (fileName.length > 200 || /[<>:"|?*\x00-\x1f]/.test(fileName)) {
    return { ok: false, status: 400, error: "File name contains invalid characters or exceeds 200 characters." };
  }

  const info = detectLanguageFromFilename(fileName);
  if (info.category === "unsupported") {
    return {
      ok: false,
      status: 400,
      error: `Unsupported file type '${info.extension || fileName}'. Supported source extensions: .py, .js, .jsx, .mjs, .cjs, .java, .cpp, .cc, .cxx, .h, .hpp, .hh, .hxx.`,
    };
  }

  if (requireExecutable && !info.executable) {
    return {
      ok: false,
      status: 400,
      error: info.isHeader
        ? `Header file '${fileName}' cannot be executed directly; select a C++ implementation entry file (.cpp, .cc, .cxx).`
        : `File '${fileName}' (${info.extension}) is a non-executable resource and cannot be sent to code execution.`,
    };
  }

  if (declaredLanguage && info.category === "source" && info.language !== declaredLanguage) {
    return {
      ok: false,
      status: 400,
      error: `Language mismatch: file extension '${info.extension}' maps to '${info.language}', not '${declaredLanguage}'.`,
    };
  }

  if (typeof sourceCode !== "string") {
    return { ok: false, status: 400, error: "File content must be UTF-8 text." };
  }
  if (containsBinaryBytes(sourceCode)) {
    return { ok: false, status: 400, error: "Binary content is not allowed in workspace files." };
  }

  const byteLen = Buffer.byteLength(sourceCode, "utf8");
  const limit = info.category === "source" ? MAX_SOURCE_BYTES : MAX_AUXILIARY_BYTES;
  if (byteLen > limit) {
    return {
      ok: false,
      status: 413,
      error: `File '${fileName}' exceeds the ${Math.round(limit / 1024)} KB size limit.`,
    };
  }

  return { ok: true, ...info, byteLen };
}

module.exports = {
  LANGUAGE_EXTENSIONS,
  EXECUTABLE_EXTENSIONS,
  AUXILIARY_EXTENSIONS,
  CPP_HEADER_EXTENSIONS,
  MAX_SOURCE_BYTES,
  MAX_AUXILIARY_BYTES,
  getFileExtension,
  detectLanguageFromFilename,
  validateWorkspaceFile,
};
