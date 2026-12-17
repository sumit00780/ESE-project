import React from "react";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
} from "lucide-react";

function ExecutionControls({
  totalSteps,
  currentStep,
  isPlaying,
  playbackSpeed,
  onFirst,
  onPrevious,
  onTogglePlay,
  onNext,
  onLast,
  onSpeedChange,
  disabled = false,
}) {
  const hasSteps = totalSteps > 0 && !disabled;
  const atStart = !hasSteps || currentStep <= 0;
  const atEnd = !hasSteps || currentStep >= totalSteps - 1;
  const progressPct = hasSteps ? ((currentStep + 1) / totalSteps) * 100 : 0;

  return (
    <div className="playbackToolbar">
      <div className="playbackControlsRow">
        <div className="playbackButtons" role="group" aria-label="Execution step controls">
          <button
            type="button"
            className="pbBtn"
            onClick={onFirst}
            disabled={atStart}
            title="Reset to first step"
            aria-label="Reset to first step"
          >
            <RotateCcw size={13} />
          </button>

          <button
            type="button"
            className="pbBtn"
            onClick={onFirst}
            disabled={atStart}
            title="First step"
            aria-label="First step"
          >
            <SkipBack size={13} />
          </button>

          <button
            type="button"
            className="pbBtn"
            onClick={onPrevious}
            disabled={atStart}
            title="Previous step"
            aria-label="Previous step"
          >
            <ChevronLeft size={14} />
            <span>Prev</span>
          </button>

          <button
            type="button"
            className={`pbBtn pbBtnPrimary ${isPlaying ? "isPlaying" : ""}`}
            onClick={onTogglePlay}
            disabled={!hasSteps}
            title={isPlaying ? "Pause playback" : "Play trace"}
            aria-label={isPlaying ? "Pause playback" : "Play trace"}
          >
            {isPlaying ? <Pause size={13} /> : <Play size={13} />}
            <span>{isPlaying ? "Pause" : "Play"}</span>
          </button>

          <button
            type="button"
            className="pbBtn"
            onClick={onNext}
            disabled={atEnd}
            title="Next step"
            aria-label="Next step"
          >
            <span>Next</span>
            <ChevronRight size={14} />
          </button>

          <button
            type="button"
            className="pbBtn"
            onClick={onLast}
            disabled={atEnd}
            title="Last step"
            aria-label="Last step"
          >
            <SkipForward size={13} />
          </button>
        </div>

        <div className="playbackMetaGroup">
          <span className="stepCounter">
            {hasSteps ? (
              <>
                Step <strong>{currentStep + 1}</strong> / {totalSteps}
              </>
            ) : (
              "No active trace"
            )}
          </span>

          <label className="speedControl" htmlFor="playback-speed-select">
            <span>Speed</span>
            <select
              id="playback-speed-select"
              value={playbackSpeed}
              onChange={(e) => onSpeedChange(e.target.value)}
              disabled={!hasSteps}
            >
              <option value="0.5">0.5x</option>
              <option value="1">1x</option>
              <option value="2">2x</option>
              <option value="4">4x</option>
            </select>
          </label>
        </div>
      </div>

      <div className="playbackProgressTrack" aria-hidden="true">
        <div
          className="playbackProgressFill"
          style={{ width: `${progressPct}%` }}
        />
      </div>
    </div>
  );
}

export default ExecutionControls;
