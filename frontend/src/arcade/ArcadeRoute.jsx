import { Component, Suspense, lazy } from 'react';
import LoadingScreen from '../components/LoadingScreen/LoadingScreen';
import { useLanguage } from '../services/api/publicContentLanguage';

/*
  The only Arcade module the main bundle loads. The Arcade itself (screens, styles, mascot and
  artwork) is a separate chunk fetched when a visitor opens /arcade, so the rest of the site
  does not grow. If that chunk cannot load (offline, a new deploy), the visitor gets a clear
  message and a retry instead of a blank page.
*/
const ArcadeApp = lazy(() => import('./ArcadeApp'));

function ArcadeLoadError() {
  const { language, dir, t } = useLanguage();
  return (
    <div className="container page" lang={language} dir={dir}>
      <div className="api-state api-state--error" role="alert">
        <span>{t('تعذّر فتح الألعاب. تحقّق من اتصالك وحاول مرة أخرى.', 'The Arcade couldn’t open. Check your connection and try again.')}</span>
        <button type="button" onClick={() => window.location.reload()}>{t('إعادة المحاولة', 'Try again')}</button>
      </div>
    </div>
  );
}

class ArcadeBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error('RoboTactic Arcade failed to render', error);
  }

  render() {
    return this.state.failed ? <ArcadeLoadError /> : this.props.children;
  }
}

export default function ArcadeRoute() {
  return (
    <ArcadeBoundary>
      <Suspense fallback={<LoadingScreen compact />}>
        <ArcadeApp />
      </Suspense>
    </ArcadeBoundary>
  );
}
