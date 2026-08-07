// Small inline SVGs (currentColor stroke/fill, no external assets or icon
// library) for the header's persistent controls.

interface SpeakerIconProps {
  muted: boolean;
}

export function SpeakerIcon({ muted }: SpeakerIconProps) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path d="M4 9v6h4l5 5V4L8 9H4z" fill="currentColor" />
      {muted ? (
        <path
          d="M16 9l5 6M21 9l-5 6"
          stroke="currentColor"
          strokeWidth="1.6"
          fill="none"
          strokeLinecap="round"
        />
      ) : (
        <path
          d="M16.5 8.3a5 5 0 0 1 0 7.4"
          stroke="currentColor"
          strokeWidth="1.6"
          fill="none"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

export function TargetIcon() {
  return (
    <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="12" cy="12" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" />
    </svg>
  );
}

interface PauseIconProps {
  paused: boolean;
}

export function PauseIcon({ paused }: PauseIconProps) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      {paused ? (
        <path d="M7 4l13 8-13 8V4z" fill="currentColor" />
      ) : (
        <>
          <rect x="6" y="4" width="4" height="16" fill="currentColor" />
          <rect x="14" y="4" width="4" height="16" fill="currentColor" />
        </>
      )}
    </svg>
  );
}
