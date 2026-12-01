import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { RecipeSummary } from '../api/types';
import { formatMinutes, formatServings, recipeTitle } from '../format/time';
import { ClockIcon } from './Icons';
import { RemoteImage } from './RemoteImage';

interface Props {
  recipe: RecipeSummary;
  variant: 'hero' | 'tile' | 'row';
  onImageExpired?: () => void;
  /** Row variant: custom title rendering (e.g. search highlights). */
  title?: ReactNode;
}

const join = (parts: (string | null)[]) => parts.filter(Boolean).join(' · ');

export function RecipeCard({ recipe, variant, onImageExpired, title }: Props) {
  const t = recipeTitle(recipe.title);
  const time = formatMinutes(recipe.totalMinutes);
  const serves = formatServings(recipe.servings);
  const heading = (
    <h3 className={`font-semibold tracking-tight ${t.untitled ? 'text-muted italic' : ''}`}>{title ?? t.text}</h3>
  );

  if (variant === 'hero') {
    return (
      <Link to={`/recipes/${recipe.id}`} data-testid="recipe-hero" className="block">
        <div className="relative">
          <RemoteImage src={recipe.thumbnailUrl} alt="" onExpired={onImageExpired} className="aspect-[16/10] w-full rounded-3xl" />
          {time && (
            <span className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-card px-3 py-1.5 text-sm font-semibold">
              <ClockIcon width={16} height={16} />
              {time}
            </span>
          )}
        </div>
        <div className="mt-3 text-2xl">{heading}</div>
        {join([serves, recipe.source]) && <p className="mt-1 text-muted">{join([serves, recipe.source])}</p>}
      </Link>
    );
  }

  if (variant === 'tile') {
    return (
      <Link to={`/recipes/${recipe.id}`} data-testid="recipe-tile" className="block">
        <RemoteImage src={recipe.thumbnailUrl} alt="" onExpired={onImageExpired} className="aspect-square w-full rounded-2xl" />
        <div className="mt-2 line-clamp-2 text-base leading-snug">{heading}</div>
        {join([time, serves]) && <p className="mt-0.5 text-sm text-muted">{join([time, serves])}</p>}
      </Link>
    );
  }

  return (
    <Link to={`/recipes/${recipe.id}`} data-testid="recipe-row" className="flex items-center gap-4 py-3">
      <RemoteImage src={recipe.thumbnailUrl} alt="" onExpired={onImageExpired} className="h-16 w-20 shrink-0 rounded-xl" />
      <div className="min-w-0">
        <div className="text-lg leading-snug">{heading}</div>
        {join([time, serves]) && <p className="text-sm text-muted">{join([time, serves])}</p>}
      </div>
    </Link>
  );
}
