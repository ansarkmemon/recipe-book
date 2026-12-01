import { useLocation } from 'react-router';
import { TabBar } from './components/TabBar';
import { ToastHost } from './components/Toast';
import { useHasActiveUploads } from './queries/uploads';
import { AppRoutes } from './routes';

const HIDE_TABS = /^\/recipes\/[^/]+\/edit$/;

export function App() {
  const { pathname } = useLocation();
  const showTabs = !HIDE_TABS.test(pathname);
  const uploadsBadge = useHasActiveUploads();
  return (
    <div className={showTabs ? 'pb-[calc(env(safe-area-inset-bottom)+4.5rem)]' : ''}>
      <AppRoutes />
      {showTabs && <TabBar uploadsBadge={uploadsBadge} />}
      <ToastHost />
    </div>
  );
}
