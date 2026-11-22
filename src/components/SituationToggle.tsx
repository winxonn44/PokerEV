export type Situation = "folded" | "raised";

interface Props {
  value: Situation;
  onChange: (v: Situation) => void;
}

const OPTIONS: { value: Situation; label: string }[] = [
  { value: "folded", label: "Folded to me" },
  { value: "raised", label: "Someone raised" },
];

export function SituationToggle({ value, onChange }: Props) {
  return (
    <div className="segmented" role="radiogroup" aria-label="What happened before you">
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className="segment"
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
