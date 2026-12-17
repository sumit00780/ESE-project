import React from "react";
import { LANGUAGES } from "../../constants/editorConfig";

function LanguageSelector({ language, onChange, disabled }) {
  return (
    <select
      value={language}
      onChange={onChange}
      disabled={disabled}
      aria-label="Programming language"
    >
      {LANGUAGES.map((lang) => (
        <option key={lang.id} value={lang.id}>
          {lang.label}
        </option>
      ))}
    </select>
  );
}

export default LanguageSelector;
