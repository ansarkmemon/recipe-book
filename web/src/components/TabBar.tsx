import { Link, useLocation } from 'react-router';
import { AddIcon, BookIcon, InboxIcon } from './Icons';

interface Tab {
  to: string;
  label: string;
  icon: typeof BookIcon;
  isActive: (path: string) => boolean;
}

const TABS: Tab[] = [
  { to: '/', label: 'Recipes', icon: BookIcon, isActive: (p) => p === '/' || p.startsWith('/recipes') },
  { to: '/add', label: 'Add', icon: AddIcon, isActive: (p) => p.startsWith('/add') },
  { to: '/uploads', label: 'Uploads', icon: InboxIcon, isActive: (p) => p.startsWith('/uploads') },
];

export function TabBar({ uploadsBadge }: { uploadsBadge: boolean }) {
  const { pathname } = useLocation();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-bg/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
    >
      <ul className="mx-auto flex max-w-xl">
        {TABS.map(({ to, label, icon: TabIcon, isActive }) => {
          const active = isActive(pathname);
          const badge = to === '/uploads' && uploadsBadge;
          return (
            <li key={to} className="flex-1">
              <Link
                to={to}
                aria-current={active ? 'page' : undefined}
                aria-label={badge ? `${label}, extraction in progress` : label}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 pt-2 pb-1 text-xs font-medium ${
                  active ? 'text-accent' : 'text-muted'
                }`}
              >
                <span className="relative">
                  <TabIcon />
                  {badge && (
                    <span className="absolute -top-0.5 -right-1 size-2.5 rounded-full bg-accent ring-2 ring-bg" />
                  )}
                </span>
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
