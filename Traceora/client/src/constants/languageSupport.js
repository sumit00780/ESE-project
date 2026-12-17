export const LANGUAGE_EXTENSIONS = {
  python: [".py"],
  javascript: [".js", ".jsx", ".mjs", ".cjs"],
  java: [".java"],
  cpp: [".cpp", ".cc", ".cxx", ".h", ".hpp", ".hh", ".hxx"],
};

export const EXECUTABLE_EXTENSIONS = {
  python: [".py"],
  javascript: [".js", ".jsx", ".mjs", ".cjs"],
  java: [".java"],
  cpp: [".cpp", ".cc", ".cxx"],
};

export const CPP_HEADER_EXTENSIONS = new Set([".h", ".hpp", ".hh", ".hxx"]);
export const AUXILIARY_EXTENSIONS = new Set([".json", ".txt", ".md", ".html", ".css"]);

export const MAX_SOURCE_BYTES = 100 * 1024;
export const MAX_AUXILIARY_BYTES = 256 * 1024;

export const ALL_SUPPORTED_EXTENSIONS = [
  ...Object.values(LANGUAGE_EXTENSIONS).flat(),
  ...AUXILIARY_EXTENSIONS,
];

export const SOURCE_FILE_ACCEPT = Object.values(LANGUAGE_EXTENSIONS).flat().join(",");
export const WORKSPACE_FILE_ACCEPT = ALL_SUPPORTED_EXTENSIONS.join(",");

const EXTENSION_TO_LANGUAGE = {};
for (const [lang, exts] of Object.entries(LANGUAGE_EXTENSIONS)) {
  for (const ext of exts) {
    EXTENSION_TO_LANGUAGE[ext] = lang;
  }
}

export function getFileExtension(fileName = "") {
  if (typeof fileName !== "string") return "";
  const base = fileName.split(/[\\/]/).pop() || "";
  const dotIdx = base.lastIndexOf(".");
  if (dotIdx <= 0) return "";
  return base.slice(dotIdx).toLowerCase();
}

export function detectLanguageFromFilename(fileName = "") {
  const extension = getFileExtension(fileName);
  if (!extension) {
    return { extension: "", language: null, category: "unsupported", executable: false, isHeader: false };
  }
  const language = EXTENSION_TO_LANGUAGE[extension] || null;
  if (language) {
    return {
      extension,
      language,
      category: "source",
      executable: EXECUTABLE_EXTENSIONS[language].includes(extension),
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

export function validateWorkspaceFile(fileName, content = "", { requireSource = false } = {}) {
  const info = detectLanguageFromFilename(fileName);
  if (info.category === "unsupported") {
    return {
      ok: false,
      error: `Unsupported file '${fileName}'. Supported source extensions: .py, .js, .jsx, .mjs, .cjs, .java, .cpp, .cc, .cxx, .h, .hpp, .hh, .hxx.`,
      ...info,
    };
  }
  if (requireSource && info.category !== "source") {
    return {
      ok: false,
      error: `'${fileName}' is an auxiliary resource (${info.extension}), not an executable source file.`,
      ...info,
    };
  }
  if (typeof content !== "string" || content.includes("\u0000")) {
    return {
      ok: false,
      error: `'${fileName}' contains binary data and cannot be opened in the code editor.`,
      ...info,
    };
  }
  const bytes = new Blob([content]).size;
  const limit = info.category === "source" ? MAX_SOURCE_BYTES : MAX_AUXILIARY_BYTES;
  if (bytes > limit) {
    return {
      ok: false,
      error: `'${fileName}' exceeds the ${Math.round(limit / 1024)} KB size limit.`,
      ...info,
    };
  }
  return { ok: true, ...info, bytes };
}

export function getExtensionBadgeLabel(fileName = "") {
  const ext = getFileExtension(fileName);
  return ext ? ext.slice(1) : "?";
}
