export function Placeholder({ title }: { title: string }) {
  return (
    <main className="px-5 pt-[calc(env(safe-area-inset-top)+1.5rem)]">
      <h1 className="text-4xl font-bold tracking-tight">{title}</h1>
    </main>
  );
}
