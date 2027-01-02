import { ArrowLeft } from 'lucide-react';
import { getTabDefinition, type AppTab, type TrainerTabDefinition } from '../../config/tabs';
import { ProfilePage, TrainerCatalog } from './HubPages';
import { ErrorBoundary } from '../ErrorBoundary';
import { lazyScreen } from './lazyScreen';
import { trainerScreens } from './trainerScreens';
import { tabHref } from '../../hooks/useHashRoute';
import { useSrsWeightsSync } from '../../hooks/useSrsWeightsSync';

const AdminPanel = lazyScreen(() => import('../AdminPanel').then((m) => m.AdminPanel));
const ProgressPage = lazyScreen(() => import('./ProgressPage').then((m) => m.ProgressPage));

function TrainerPageHeader({ trainer }: { trainer: TrainerTabDefinition }) {
  const Icon = trainer.icon;

  return (
    <header className={`trainer-page-heading${trainer.hasToolbar ? ' trainer-page-heading--with-toolbar' : ''}`}>
      <a className="trainer-back-link" href={tabHref('trainers')}>
        <ArrowLeft size={16} aria-hidden="true" />
        <span>Тренажёры</span>
      </a>
      <span className="trainer-page-divider" aria-hidden="true" />
      <div className="trainer-page-title">
        <span className="trainer-page-icon" aria-hidden="true">
          <Icon size={19} />
        </span>
        <h2>{trainer.pageTitle}</h2>
      </div>
    </header>
  );
}

interface TrainerContentProps {
  activeTab: AppTab;
  learnerId: string | null;
  onAnswer: (isCorrect: boolean) => void;
  profileProps: {
    isAdmin: boolean;
    onLogout: () => void;
    hideLogout: boolean;
  };
}

/** Keeps the app shell independent from the growing list of trainer screens. */
export function TrainerContent({ activeTab, learnerId, onAnswer, profileProps }: TrainerContentProps) {
  useSrsWeightsSync();
  if (activeTab === 'trainers') return <TrainerCatalog />;
  if (activeTab === 'progress') {
    return <ErrorBoundary inline key="progress"><ProgressPage /></ErrorBoundary>;
  }
  if (activeTab === 'profile') return <ProfilePage {...profileProps} />;
  const tab = getTabDefinition(activeTab);
  if (tab.surface === 'trainer') {
    const Screen = trainerScreens[tab.id];

    return (
      <>
        <TrainerPageHeader trainer={tab} />
        <div className={`trainer-page-content${tab.hasToolbar ? ' trainer-page-content--with-toolbar' : ''}`}>
          <ErrorBoundary inline key={tab.id}>
            <Screen key={learnerId} learnerId={learnerId} onAnswer={onAnswer} />
          </ErrorBoundary>
        </div>
      </>
    );
  }
  return (
    <ErrorBoundary inline key="admin">
      <AdminPanel currentUserId={learnerId} />
    </ErrorBoundary>
  );
}
