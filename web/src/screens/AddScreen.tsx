import {
  closestCenter,
  DndContext,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { horizontalListSortingStrategy, SortableContext, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { errorMessage } from '../components/ErrorState';
import { CloseIcon, PlusIcon } from '../components/Icons';
import { showToast } from '../components/Toast';
import { useCreateUpload } from '../queries/uploads';
import { ACCEPTED_TYPES, addFiles, MAX_FILES, move, remove, type Selected } from '../upload/selection';

export function AddScreen() {
  const navigate = useNavigate();
  const [selected, setSelected] = useState<Selected[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const sending = useRef(false);
  const [sendingNow, setSendingNow] = useState(false);
  const create = useCreateUpload();

  // Free preview URLs when leaving the screen.
  const latest = useRef(selected);
  latest.current = selected;
  useEffect(() => () => latest.current.forEach((s) => URL.revokeObjectURL(s.previewUrl)), []);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
  );

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = selected.findIndex((s) => s.id === active.id);
    const to = selected.findIndex((s) => s.id === over.id);
    setSelected(move(selected, from, to));
  };

  const extract = () => {
    if (sending.current || selected.length === 0) return;
    sending.current = true;
    setSendingNow(true);
    create.mutate(
      selected.map((s) => s.file),
      {
        onSuccess: () => {
          selected.forEach((s) => URL.revokeObjectURL(s.previewUrl));
          setSelected([]);
          showToast("Extracting… you'll find it in Uploads");
          void navigate('/');
        },
        onSettled: () => {
          sending.current = false;
          setSendingNow(false);
        },
      },
    );
  };

  const busy = create.isPending || sendingNow;

  return (
    <main className="mx-auto max-w-xl px-5 pt-[calc(env(safe-area-inset-top)+1.5rem)] pb-44">
      <div className="flex items-start justify-between">
        <h1 className="text-4xl font-bold tracking-tight">Add recipe</h1>
        <button type="button" aria-label="Close" onClick={() => void navigate(-1)} className="-mr-2 p-2">
          <CloseIcon width={28} height={28} />
        </button>
      </div>
      <p className="mt-2 text-lg text-muted">
        Pick 1–5 screenshots of one post. Drag to set the page order — page 1 is read first.
      </p>

      <input
        ref={inputRef}
        id="pick-screenshots"
        type="file"
        multiple
        accept={ACCEPTED_TYPES.join(',')}
        aria-label="Choose screenshots"
        className="sr-only"
        onChange={(e) => {
          const r = addFiles(selected, Array.from(e.target.files ?? []));
          setSelected(r.selected);
          setErrors(r.errors);
          create.reset();
          e.target.value = '';
        }}
      />

      {selected.length === 0 ? (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="mt-8 flex min-h-40 w-full flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-line text-lg font-semibold"
        >
          <PlusIcon width={32} height={32} className="text-accent" />
          Choose screenshots
        </button>
      ) : (
        <section className="mt-8">
          <div className="flex items-center justify-between text-sm font-semibold tracking-wider text-muted uppercase">
            <h2>Selected</h2>
            <span className="normal-case tracking-normal">
              {selected.length} of {MAX_FILES}
            </span>
          </div>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={selected.map((s) => s.id)} strategy={horizontalListSortingStrategy}>
              <ol className="mt-3 flex gap-3 overflow-x-auto pb-2">
                {selected.map((s, i) => (
                  <Thumb
                    key={s.id}
                    item={s}
                    page={i + 1}
                    onRemove={() => {
                      setSelected(remove(selected, s.id));
                      create.reset();
                    }}
                  />
                ))}
                {selected.length < MAX_FILES && (
                  <li className="shrink-0">
                    <button
                      type="button"
                      onClick={() => inputRef.current?.click()}
                      className="flex h-40 w-[5.5rem] flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-line text-sm font-semibold text-muted"
                    >
                      <PlusIcon />
                      Add
                    </button>
                  </li>
                )}
              </ol>
            </SortableContext>
          </DndContext>
        </section>
      )}

      {errors.length > 0 && (
        <ul className="mt-4 space-y-1 text-danger">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}

      {create.isError && (
        <div role="alert" className="mt-6 flex items-center justify-between gap-4 rounded-2xl bg-warn-bg p-4 text-warn-ink">
          <p className="font-medium">{errorMessage(create.error)}</p>
          <button type="button" onClick={extract} className="min-h-11 shrink-0 rounded-xl bg-card px-4 font-semibold text-ink">
            Retry
          </button>
        </div>
      )}

      <div className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] z-10 border-t border-line bg-bg/95 px-5 pt-4 pb-3 backdrop-blur">
        <div className="mx-auto max-w-xl">
          <button
            type="button"
            disabled={selected.length === 0 || busy}
            onClick={extract}
            className="min-h-14 w-full rounded-2xl bg-accent text-lg font-semibold text-accent-ink disabled:opacity-50"
          >
            {busy ? 'Sending…' : 'Extract recipe'}
          </button>
          <p className="mt-2 text-sm text-muted">Takes 10–60 seconds and runs in the background. You'll find it in Uploads.</p>
        </div>
      </div>
    </main>
  );
}

function Thumb({ item, page, onRemove }: { item: Selected; page: number; onRemove: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`relative shrink-0 touch-none ${isDragging ? 'z-10 scale-105 opacity-90' : ''}`}
      {...attributes}
      {...listeners}
    >
      <img src={item.previewUrl} alt={`Page ${page}`} className="h-40 w-[5.5rem] rounded-2xl border border-line object-cover" draggable={false} />
      <span className="absolute bottom-2 left-2 grid size-7 place-items-center rounded-full bg-ink text-sm font-bold text-bg">
        {page}
      </span>
      <button
        type="button"
        aria-label={`Remove page ${page}`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={onRemove}
        className="absolute -top-2 -right-2 grid size-8 place-items-center rounded-full border border-line bg-card"
      >
        <CloseIcon width={16} height={16} />
      </button>
    </li>
  );
}
