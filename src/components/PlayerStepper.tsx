import { MAX_PLAYERS, MIN_PLAYERS } from "../poker/seats";

interface Props {
  value: number;
  onChange: (n: number) => void;
}

export function PlayerStepper({ value, onChange }: Props) {
  return (
    <div className="stepper" role="group" aria-label="Players">
      <span className="stepper-label" aria-hidden="true">
        Players
      </span>
      <button
        type="button"
        className="stepper-btn"
        aria-label="Fewer players"
        onClick={() => onChange(Math.max(MIN_PLAYERS, value - 1))}
        aria-disabled={value <= MIN_PLAYERS}
      >
        −
      </button>
      <output className="stepper-value" aria-live="polite" aria-label={`${value} players`}>
        {value}
      </output>
      <button
        type="button"
        className="stepper-btn"
        aria-label="More players"
        onClick={() => onChange(Math.min(MAX_PLAYERS, value + 1))}
        aria-disabled={value >= MAX_PLAYERS}
      >
        +
      </button>
    </div>
  );
}
