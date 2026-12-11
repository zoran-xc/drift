export function SettingSliderRow({
  id,
  hintId,
  label,
  hint,
  min,
  max,
  step,
  value,
  display,
  valueText,
  onChange,
}: {
  id?: string;
  hintId?: string;
  label: string;
  hint?: string;
  min: number;
  max: number;
  step: number;
  value: number;
  display: string;
  valueText?: string;
  onChange: (value: number) => void;
}) {
  return (
    <div className="setting-row">
      <div className="setting-label">
        {id ? <label htmlFor={id}>{label}</label> : <span>{label}</span>}
        {hint && <small id={hintId}>{hint}</small>}
      </div>
      <div className="setting-control">
        <input
          id={id}
          type="range"
          aria-label={id ? undefined : label}
          aria-describedby={hintId}
          aria-valuetext={valueText}
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(e.currentTarget.valueAsNumber)}
        />
        <span className="setting-val" aria-hidden={valueText ? true : undefined}>{display}</span>
      </div>
    </div>
  );
}

export function SettingToggleRow({
  labelId,
  label,
  hint,
  checked,
  onLabel,
  offLabel,
  onToggle,
}: {
  labelId?: string;
  label: string;
  hint: string;
  checked: boolean;
  onLabel: string;
  offLabel: string;
  onToggle: () => void;
}) {
  return (
    <div className="setting-row">
      <div className="setting-label">
        <span id={labelId}>{label}</span>
        <small>{hint}</small>
      </div>
      <button
        type="button"
        role="switch"
        aria-labelledby={labelId}
        aria-checked={checked}
        className={`toggle-btn ${checked ? 'is-on' : ''}`}
        onClick={onToggle}
      >
        {checked ? onLabel : offLabel}
      </button>
    </div>
  );
}
