import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Navbar } from './components/Navbar';
import { TrainerContent } from './components/routing/TrainerContent';
import { ToastHost } from './components/ToastHost';
import { trackEvent } from './api/analytics';
import { isTelegramMiniAppHash, tabHref, useHashRoute } from './hooks/useHashRoute';
import { useServiceWorkerUpdates } from './hooks/useServiceWorkerUpdates';
import { useScores } from './hooks/useScores';
import { QueryStoreContext } from './api/queryCache';
import { QueryStore } from './api/queryStore';
import { useSrsSync, useSyncStatus } from './hooks/useSrsSync';
import { getSyncGeneration, getSyncStatus, hasSeenLearnerOnboarding, markLearnerOnboardingSeen, setLearnerSyncUser, syncNow } from './utils/srsSync';
import { hasAccountTrainerSettings } from './utils/trainerSettingsStore';
import type { ScoredTab } from './config/tabs';
import { getTabDefinition } from './config/tabs';
import { OnboardingModal } from './components/OnboardingModal';
import { ConfirmProvider } from './components/ConfirmProvider';
import { useConfirm } from './hooks/useConfirm';
import { TelegramLogin } from './components/TelegramLogin';
import {
  getLearnerSession,
  getLearnerAuthConfig,
  loginWithMiniApp,
  logoutLearner,
} from './api/telegramAuth';
import { advanceApiSession, ApiError, getErrorMessage, UNAUTHORIZED_EVENT } from './api/request';
import type { LearnerSession } from './api/telegramAuth';
import { clearPictureProgress } from './utils/pictureProgress';
import { clearDictionaryCache } from './utils/dictionaryCache';
import { hasCacheWriteFailure, subscribeProgress } from './utils/progressStore';

function SyncNotice() {
  const status = useSyncStatus();
  const cacheFailed = useSyncExternalStore(subscribeProgress, hasCacheWriteFailure);
  if (status.state !== 'error') {
    return cacheFailed ? (
      <div role="status" className="status-msg">
        Браузер не сохранил копию. Перед закрытием страницы проверьте синхронизацию в разделе «Прогресс».
      </div>
    ) : null;
  }
  return (
    <div role="alert" className="card">
      <p>Не удалось сохранить прогресс на сервере. Оставьте страницу открытой и повторите попытку.</p>
      <button type="button" className="btn-secondary" onClick={() => void syncNow()}>Повторить синхронизацию</button>
    </div>
  );
}

function AppContent() {
  const confirm = useConfirm();
  const activeTab = useHashRoute();
  const [learner, setLearner] = useState<(LearnerSession['user'] & { queries: QueryStore }) | null>(null);
  useServiceWorkerUpdates(learner?.queries);
  const [authRequired, setAuthRequired] = useState(true);
  const [authLoading, setAuthLoading] = useState(true);
  const [authUnavailable, setAuthUnavailable] = useState(false);
  const [authError, setAuthError] = useState('');
  const [logoutError, setLogoutError] = useState('');
  const isMiniApp = Boolean(typeof window !== 'undefined'
    && (window.Telegram?.WebApp?.initData || isTelegramMiniAppHash(window.location.hash)));
  const miniAppAttempted = useRef(false);
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const saved = localStorage.getItem('theme');
      if (saved) return saved === 'dark';
    } catch {
      // Fall back to the system preference when browser storage is unavailable.
    }
    return typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true;
  });
  const [isOnboardingOpen, setIsOnboardingOpen] = useState(false);
  const clearSessionClientData = useCallback(async () => {
    advanceApiSession();
    learner?.queries.dispose();
    setLearner(null);
    setLearnerSyncUser(null);
    try {
      localStorage.removeItem('picture_draft');
      localStorage.removeItem('admin_last_word_category_id');
    } catch {
      // Session data will not persist when browser storage is unavailable.
    }
    clearPictureProgress();
    await clearDictionaryCache();
  }, [learner]);
  const closeOnboarding = () => {
    markLearnerOnboardingSeen();
    setIsOnboardingOpen(false);
    void syncNow();
  };

  const handleLearnerAuthenticated = useCallback(async (user: LearnerSession['user']) => {
    advanceApiSession();
    setLearnerSyncUser(user.id);
    // Hydrate account-owned trainer preferences before any trainer is mounted.
    await syncNow();
    if (!hasAccountTrainerSettings()) {
      const status = getSyncStatus();
      throw new Error(status.state === 'error' ? status.message : 'Не удалось загрузить настройки аккаунта.');
    }
    setIsOnboardingOpen(!hasSeenLearnerOnboarding());
    setLearner({ ...user, queries: new QueryStore() });
    setAuthUnavailable(false);
    setAuthError('');
    setAuthLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    const authenticate = async () => {
      try {
        if (!window.Telegram?.WebApp) {
          const script = document.getElementById('telegram-web-app-sdk') as HTMLScriptElement | null;
          if (script && script.dataset.loaded !== 'true') {
            await new Promise<void>((resolve) => {
              if (window.Telegram?.WebApp) return resolve();
              script.addEventListener('load', () => resolve(), { once: true });
              script.addEventListener('error', () => resolve(), { once: true });
              window.setTimeout(resolve, 2500);
            });
          }
        }
        const webApp = window.Telegram?.WebApp;
        if (webApp?.initData) {
          webApp.ready?.();
          webApp.expand?.();
        }
        try {
          await getLearnerAuthConfig();
        } catch (error) {
          if (error instanceof ApiError && error.status === 404) {
            // Fail closed: never allow trainers to run without an authenticated learner.
            if (active) {
              setAuthRequired(true);
              setAuthError('Сервер не поддерживает обязательный вход. Обновите приложение и сервер.');
            }
            return;
          }
          throw error;
        }
        if (active) setAuthRequired(true);
        try {
          const session = await getLearnerSession();
          if (active) await handleLearnerAuthenticated(session.user);
        } catch (error) {
          if (!active) return;
          if (!(error instanceof ApiError) || error.status !== 401) {
            setAuthUnavailable(true);
            setAuthError(error instanceof Error ? error.message : getErrorMessage(error, 'Не удалось проверить вход. Проверьте соединение и попробуйте ещё раз.'));
            return;
          }
          const initData = window.Telegram?.WebApp?.initData;
          if (initData && !miniAppAttempted.current) {
            miniAppAttempted.current = true;
            try {
              const session = await loginWithMiniApp(initData);
              if (active) await handleLearnerAuthenticated(session.user);
            } catch (error) {
              if (active) setAuthError(getErrorMessage(error, 'Не удалось войти через Telegram.'));
            }
          } else {
            setAuthError('');
          }
        }
      } catch (error) {
        if (active) {
          setAuthRequired(true);
          setAuthUnavailable(true);
          setAuthError(getErrorMessage(error, 'Не удалось проверить состояние входа.'));
        }
      } finally {
        if (active) setAuthLoading(false);
      }
    };
    void authenticate();
    return () => { active = false; };
  }, [handleLearnerAuthenticated]);

  useEffect(() => {
    const handleUnauthorized = () => {
      void clearSessionClientData();
      setAuthRequired(true);
      setAuthUnavailable(false);
      setAuthError('Сеанс завершён. Войдите снова, чтобы продолжить.');
    };
    window.addEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
  }, [clearSessionClientData]);

  const handleLearnerLogout = useCallback(async () => {
    setLogoutError('');
    const generation = getSyncGeneration();
    try {
      await syncNow();
      if (getSyncStatus().state === 'error' && !await confirm(
        'Синхронизация не удалась. При выходе последние изменения могут потеряться.',
        { title: 'Выйти без сохранения?', confirmLabel: 'Выйти без сохранения', danger: true },
      )) return;
      if (generation !== getSyncGeneration()) return;
      await logoutLearner();
      await clearSessionClientData();
    } catch (error) {
      setLogoutError(getErrorMessage(error, 'Не удалось завершить сеанс. Попробуйте ещё раз.'));
    }
  }, [clearSessionClientData, confirm]);

  const { recordAnswer } = useScores();
  const scoredTab: ScoredTab | null = getTabDefinition(activeTab).scored ? activeTab as ScoredTab : null;

  // Keeps SRS progress in step with the learner's other devices through their Telegram account.
  useSrsSync(learner?.id ?? null);

  // NOTE: the light theme in index.css is scoped to `html.light` (dark is
  // the default `:root`), so toggling a `dark` class here (as before) never
  // matched any selector and the switch silently did nothing. Toggle the
  // `light` class instead.
  useEffect(() => {
    const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (isDark) {
      document.documentElement.classList.remove('light');
      themeColor?.setAttribute('content', '#0e1015');
      try {
        localStorage.setItem('theme', 'dark');
      } catch {
        // Keep the theme usable when browser storage is unavailable.
      }
    } else {
      document.documentElement.classList.add('light');
      themeColor?.setAttribute('content', '#eef1f6');
      try {
        localStorage.setItem('theme', 'light');
      } catch {
        // Keep the theme usable when browser storage is unavailable.
      }
    }
  }, [isDark]);

  useEffect(() => {
    const toggleTheme = () => setIsDark((value) => !value);
    window.addEventListener('app-theme-toggle', toggleTheme);
    return () => window.removeEventListener('app-theme-toggle', toggleTheme);
  }, []);

  // Count visits only after Telegram authentication, so analytics can identify learners
  // consistently across devices without treating the login screen as a visit.
  const learnerId = learner?.id;
  useEffect(() => {
    if (learnerId) trackEvent('visit');
  }, [learnerId]);

  // One event per tab change — however it happened (a tab link, Back/Forward, a pasted link).
  const previousTab = useRef(activeTab);
  useEffect(() => {
    if (previousTab.current === activeTab) return;
    previousTab.current = activeTab;
    window.scrollTo(0, 0);
    document.getElementById('main')?.focus({ preventScroll: true });
    if (getTabDefinition(activeTab).surface !== 'primary') trackEvent('tab_switch', activeTab);
  }, [activeTab]);

  useEffect(() => {
    document.title = `${getTabDefinition(activeTab).pageTitle} — BlitzDeutsch`;
  }, [activeTab]);

  const handleAnswer = (isCorrect: boolean) => {
    if (!scoredTab) return;
    trackEvent('quiz_answer', scoredTab, isCorrect);
    recordAnswer(scoredTab, isCorrect);
  };

  // A single Telegram session gates both trainers and administrator access.
  if (authLoading) {
    return <main className="telegram-login" id="main" aria-live="polite">Загружаем профиль ученика…</main>;
  }
  if (authUnavailable && !learner) {
    return (
      <main className="telegram-login" id="main" role="alert" aria-live="assertive">
        <p>{authError || 'Не удалось проверить вход. Проверьте соединение.'}</p>
        <button type="button" className="btn-primary" onClick={() => window.location.reload()}>Повторить проверку</button>
      </main>
    );
  }
  if (authRequired && !learner) {
    return <TelegramLogin onAuthenticated={handleLearnerAuthenticated} initialError={authError} />;
  }
  if (activeTab === 'admin' && !learner?.isAdmin) {
    return (
      <div className="app-shell">
        <Navbar activeTab={activeTab} isAdmin={false} />
        <main className="app-container" id="main" tabIndex={-1}>
          <section className="telegram-login" role="status">
            <h1>Доступ к админке не предоставлен</h1>
            <p>У вашей учётной записи нет прав администратора.</p>
            <div className="state-actions">
              <a className="btn-secondary" href={tabHref('trainers')}>Вернуться к тренировкам</a>
              <button type="button" className="btn-primary" onClick={() => void handleLearnerLogout()}>
                Выйти из аккаунта
              </button>
            </div>
            {logoutError && <p className="telegram-login-error" role="alert">{logoutError}</p>}
          </section>
        </main>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <Navbar
        activeTab={activeTab}
        isAdmin={Boolean(learner?.isAdmin)}
      />

       <main className="app-container" id="main" tabIndex={-1}>
          <SyncNotice />
          <QueryStoreContext key={learner?.id} value={learner?.queries ?? null}>
            <TrainerContent
              activeTab={activeTab}
              learnerId={learner?.id ?? null}
              onAnswer={handleAnswer}
              profileProps={{
                isAdmin: Boolean(learner?.isAdmin),
                onLogout: () => { void handleLearnerLogout(); },
                hideLogout: isMiniApp,
              }}
            />
          </QueryStoreContext>
       </main>

      {isOnboardingOpen && <OnboardingModal onClose={closeOnboarding} />}
      {logoutError && <p className="telegram-login-error" role="alert">{logoutError}</p>}
    </div>
  );
}

export function App() {
  return (
    <>
      <ConfirmProvider><AppContent /></ConfirmProvider>
      <ToastHost />
    </>
  );
}

export default App;
