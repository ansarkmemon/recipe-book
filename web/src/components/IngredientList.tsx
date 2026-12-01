import type { IngredientGroup } from '../api/types';
import { formatQuantity, formatUnit, ingredientName } from '../format/quantity';

interface Props {
  groups: IngredientGroup[];
  /** Keys "<groupIndex>:<ingredientIndex>" that are crossed off (cooking mode). */
  crossedOff?: Set<string>;
  onToggle?: (key: string) => void;
}

export const ingredientKey = (g: number, i: number) => `${g}:${i}`;

export function IngredientList({ groups, crossedOff, onToggle }: Props) {
  return (
    <div className="space-y-6">
      {groups.map((group, g) => (
        <div key={g}>
          {group.name && (
            <h3 className="mb-1 text-sm font-semibold tracking-wider text-muted uppercase">{group.name}</h3>
          )}
          <ul aria-label={group.name ?? 'Ingredients'} className="divide-y divide-line">
            {group.ingredients.map((ing, i) => {
              const key = ingredientKey(g, i);
              const done = crossedOff?.has(key) ?? false;
              const amount = formatQuantity(ing.quantity, ing.quantity_max);
              const unit = formatUnit(ing.unit, ing.quantity, ing.quantity_max);
              const content = (
                <>
                  <span className="w-24 shrink-0 font-semibold">
                    {amount}
                    {unit && (
                      <>
                        {amount && ' '}
                        <span className="font-normal">{unit}</span>
                      </>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    {ingredientName(ing)}
                    {ing.name.trim() && ing.preparation && <span className="text-muted">, {ing.preparation}</span>}
                  </span>
                </>
              );
              const cls = `flex w-full items-baseline gap-3 py-3 text-left text-lg ${done ? 'text-muted line-through opacity-60' : ''}`;
              return (
                <li key={key}>
                  {onToggle ? (
                    <button type="button" aria-pressed={done} onClick={() => onToggle(key)} className={`min-h-11 ${cls}`}>
                      {content}
                    </button>
                  ) : (
                    <div className={cls}>{content}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
