import { lazy, Suspense } from 'react';
import { ArrowLeft } from 'lucide-react';
import { APP_TABS } from '../../config/tabs';
import { ArticlesTrainer } from '../ArticlesTrainer';
import { NumbersTrainer } from '../NumbersTrainer';
import { TimeTrainer } from '../TimeTrainer';
import { VerbsTrainer } from '../VerbsTrainer';
import { WordsTrainer } from '../WordsTrainer';
import type { AppTab } from '../../config/tabs';
import { PictureDescriptionTrainer } from '../PictureDescriptionTrainer';
import { ProfilePage, ProgressPage, TrainerCatalog } from './HubPages';
import type { Scores } from '../../hooks/useScores';
import { tabHref } from '../../hooks/useHashRoute';

const AdminPanel = lazy(() => import('../AdminPanel').then((module) => ({ default: module.AdminPanel })));

function TrainerPageHeader({ activeTab }: { activeTab: AppTab }) {
  const trainer = APP_TABS.find((tab) => tab.id === activeTab);

  if (!trainer || trainer.surface !== 'trainer') return null;

  const Icon = trainer.icon;
  const hasToolbar = activeTab !== 'pictures';

  return (
    <header className={`trainer-page-heading${hasToolbar ? ' trainer-page-heading--with-toolbar' : ''}`}>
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
  scores: Scores;
  resetScore: (tab: keyof Scores) => void;
  onOpenReminders: () => void;
  profileProps: {
    isAdmin: boolean;
    onOpenSettings: () => void;
    onOpenReminders: () => void;
    onToggleTheme: () => void;
    isDark: boolean;
    onLogout: () => void;
    hideLogout: boolean;
  };
}

/** Keeps the app shell independent from the growing list of trainer screens. */
export function TrainerContent({ activeTab, learnerId, onAnswer, scores, resetScore, onOpenReminders, profileProps }: TrainerContentProps) {
  if (activeTab === 'trainers') return <TrainerCatalog />;
  if (activeTab === 'progress') return <ProgressPage onOpenReminders={onOpenReminders} />;
  if (activeTab === 'profile') return <ProfilePage {...profileProps} scores={scores} resetScore={resetScore} />;
  if (activeTab === 'numbers' || activeTab === 'words' || activeTab === 'articles' || activeTab === 'verbs' || activeTab === 'time' || activeTab === 'pictures') {
    const hasToolbar = activeTab !== 'pictures';

    return (
      <>
        <TrainerPageHeader activeTab={activeTab} />
        <div className={`trainer-page-content${hasToolbar ? ' trainer-page-content--with-toolbar' : ''}`}>
          {activeTab === 'numbers' && <NumbersTrainer onAnswer={onAnswer} />}
          {activeTab === 'words' && <WordsTrainer onAnswer={onAnswer} />}
          {activeTab === 'articles' && <ArticlesTrainer onAnswer={onAnswer} />}
          {activeTab === 'verbs' && <VerbsTrainer onAnswer={onAnswer} />}
          {activeTab === 'time' && <TimeTrainer />}
          {activeTab === 'pictures' && <PictureDescriptionTrainer key={learnerId ?? 'anonymous'} learnerId={learnerId} />}
        </div>
      </>
    );
  }
  return (
    <Suspense fallback={<div className="centered-message">Загрузка панели управления…</div>}>
      <AdminPanel currentUserId={learnerId} />
    </Suspense>
  );
}
