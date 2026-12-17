import React from "react";
import { X } from "lucide-react";

function SettingsPopover({
  open,
  onClose,
  settings,
  onUpdateSetting,
}) {
  if (!open) return null;

  return (
    <div className="settingsPopover" role="dialog" aria-label="Workspace Settings">
      <div className="settingsHeader">
        <strong>Editor &amp; Trace Settings</strong>
        <button
          type="button"
          className="paneIconBtn"
          onClick={onClose}
          aria-label="Close settings"
        >
          <X size={14} />
        </button>
      </div>

      <div className="settingsBody">
        <label className="settingRow">
          <span>Font Size</span>
          <select
            value={settings.fontSize}
            onChange={(e) => onUpdateSetting("fontSize", Number(e.target.value))}
          >
            <option value={12}>12 px</option>
            <option value={13}>13 px</option>
            <option value={14}>14 px</option>
            <option value={15}>15 px</option>
            <option value={16}>16 px</option>
            <option value={18}>18 px</option>
          </select>
        </label>

        <label className="settingRow">
          <span>Tab Size</span>
          <select
            value={settings.tabSize}
            onChange={(e) => onUpdateSetting("tabSize", Number(e.target.value))}
          >
            <option value={2}>2 spaces</option>
            <option value={4}>4 spaces</option>
          </select>
        </label>

        <label className="settingRow">
          <span>Word Wrap</span>
          <input
            type="checkbox"
            checked={settings.wordWrap}
            onChange={(e) => onUpdateSetting("wordWrap", e.target.checked)}
          />
        </label>

        <label className="settingRow">
          <span>Editor Minimap</span>
          <input
            type="checkbox"
            checked={settings.minimap}
            onChange={(e) => onUpdateSetting("minimap", e.target.checked)}
          />
        </label>

        <label className="settingRow">
          <span>Inline Line Variables</span>
          <input
            type="checkbox"
            checked={settings.inlineVars}
            onChange={(e) => onUpdateSetting("inlineVars", e.target.checked)}
          />
        </label>
      </div>
    </div>
  );
}

export default SettingsPopover;
