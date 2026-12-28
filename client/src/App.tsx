import { lazy, Suspense } from 'react';
import { DesktopGamePage } from './pages/DesktopGamePage';
import { MobileControllerPage } from './pages/MobileControllerPage';

const BowlerPreviewPage = lazy(() => import('./pages/BowlerPreviewPage').then((m) => ({ default: m.BowlerPreviewPage })));

export function App() {
  const path = window.location.pathname.toLowerCase();
  const isController = path === '/controller' || path.startsWith('/controller/');

  if (isController) {
    return <MobileControllerPage />;
  }

  if (path === '/preview/bowler') {
    return (
      <Suspense fallback={null}>
        <BowlerPreviewPage />
      </Suspense>
    );
  }

  return <DesktopGamePage />;
}
