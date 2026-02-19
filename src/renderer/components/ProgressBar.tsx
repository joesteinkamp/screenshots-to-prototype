interface ProgressBarProps {
  value: number; // 0-100
  animated?: boolean;
}

export default function ProgressBar({ value, animated = false }: ProgressBarProps) {
  const clamped = Math.max(0, Math.min(100, value));

  return (
    <div className="progress-bar">
      <div
        className={`progress-bar__fill ${animated ? 'progress-bar__fill--striped' : ''}`}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}
