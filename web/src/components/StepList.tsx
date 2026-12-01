interface Props {
  steps: string[];
  /** Cooking mode: index of the step being cooked, or null. */
  currentStep?: number | null;
  onSelect?: (index: number) => void;
}

export function StepList({ steps, currentStep = null, onSelect }: Props) {
  return (
    <ol className="divide-y divide-line">
      {steps.map((step, i) => {
        const current = currentStep === i;
        const past = currentStep !== null && i < currentStep;
        const cls = `flex w-full gap-4 py-4 text-left text-lg leading-relaxed transition-colors ${
          current ? 'rounded-2xl bg-accent-soft px-3 -mx-3' : ''
        } ${past ? 'opacity-45' : ''}`;
        const content = (
          <>
            <span className={`w-6 shrink-0 font-bold ${current ? 'text-accent' : 'text-muted'}`}>{i + 1}</span>
            <span className="min-w-0 flex-1">{step}</span>
          </>
        );
        return (
          <li key={i} data-step={i}>
            {onSelect ? (
              <button type="button" aria-current={current ? 'step' : undefined} onClick={() => onSelect(i)} className={cls}>
                {content}
              </button>
            ) : (
              <div className={cls}>{content}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
