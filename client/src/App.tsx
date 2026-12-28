import { DesktopGamePage } from './pages/DesktopGamePage';
import { MobileControllerPage } from './pages/MobileControllerPage';

export function App() {
  const path = window.location.pathname.toLowerCase();
  const isController = path === '/controller' || path.startsWith('/controller/');

  if (isController) {
    return <MobileControllerPage />;
  }

  return <DesktopGamePage />;
}
