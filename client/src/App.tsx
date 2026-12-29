import { lazy, Suspense } from 'react';
import { DesktopGamePage } from './pages/DesktopGamePage';
import { MobileControllerPage } from './pages/MobileControllerPage';

const BowlerPreviewPage = lazy(() => import('./pages/BowlerPreviewPage').then((m) => ({ default: m.BowlerPreviewPage })));
const UmpirePreviewPage = lazy(() => import('./pages/UmpirePreviewPage').then((m) => ({ default: m.UmpirePreviewPage })));
const FielderPreviewPage = lazy(() => import('./pages/FielderPreviewPage').then((m) => ({ default: m.FielderPreviewPage })));
const MotionDebugDashboard = lazy(() => import('./controller/debug/MotionDebugDashboard').then((m) => ({ default: m.MotionDebugDashboard })));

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

  if (path === '/preview/umpire') {
    return (
      <Suspense fallback={null}>
        <UmpirePreviewPage />
      </Suspense>
    );
  }

  if (path === '/preview/fielder') {
    return (
      <Suspense fallback={null}>
        <FielderPreviewPage />
      </Suspense>
    );
  }

  if (path === '/debug/motion') {
    return (
      <Suspense fallback={null}>
        <MotionDebugDashboard />
      </Suspense>
    );
  }

  return <DesktopGamePage />;
}
