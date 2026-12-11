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
import { useDailyCount, useStudyPrefs } from '../../utils/studyPrefs';

const AdminPanel = lazy(() => import('../AdminPanel').then((module) => ({ default: module.AdminPanel })));

function TrainerPageHeader({ activeTab }: { activeTab: AppTab }) {
  const [{ dailyGoal }] = useStudyPrefs();
  const answeredToday = useDailyCount();
  const trainer = APP_TABS.find((tab) => tab.id === activeTab);
  const progress = dailyGoal > 0 ? Math.min(100, Math.round(answeredToday / dailyGoal * 100)) : 0;

  if (!trainer || trainer.surface !== 'trainer') return null;

  return (
    <header className="trainer-page-heading">
      <a className="trainer-back-link" href={tabHref('trainers')}>
        <ArrowLeft size={17} aria-hidden="true" />
        <span>Тренажёры</span>
      </a>
      <h2>{trainer.pageTitle}</h2>
      {dailyGoal > 0 ? (
        <div className="trainer-goal-mini">
          <div
            className="trainer-goal-mini-track"
            role="progressbar"
            aria-label={`Цель на сегодня: ${answeredToday} из ${dailyGoal} ответов`}
            aria-valuemin={0}
            aria-valuemax={dailyGoal}
            aria-valuenow={Math.min(answeredToday, dailyGoal)}
          >
            <span className={progress >= 100 ? 'is-done' : ''} style={{ width: `${progress}%` }} />
          </div>
          <span>{answeredToday} / {dailyGoal} ответов сегодня</span>
        </div>
      ) : (
        <a className="trainer-goal-unset" href={tabHref('progress')}>Настроить цель на день</a>
      )}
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
  if (activeTab === 'progress') return <ProgressPage scores={scores} onOpenReminders={onOpenReminders} />;
  if (activeTab === 'profile') return <ProfilePage {...profileProps} scores={scores} resetScore={resetScore} />;
  if (activeTab === 'numbers' || activeTab === 'words' || activeTab === 'articles' || activeTab === 'verbs' || activeTab === 'time' || activeTab === 'pictures') {
    return (
      <>
        <TrainerPageHeader activeTab={activeTab} />
        {activeTab === 'numbers' && <NumbersTrainer onAnswer={onAnswer} />}
        {activeTab === 'words' && <WordsTrainer onAnswer={onAnswer} />}
        {activeTab === 'articles' && <ArticlesTrainer onAnswer={onAnswer} />}
        {activeTab === 'verbs' && <VerbsTrainer onAnswer={onAnswer} />}
        {activeTab === 'time' && <TimeTrainer />}
        {activeTab === 'pictures' && <PictureDescriptionTrainer key={learnerId ?? 'anonymous'} learnerId={learnerId} />}
      </>
    );
  }
  return (
    <Suspense fallback={<div className="centered-message">Загрузка панели управления…</div>}>
      <AdminPanel currentUserId={learnerId} />
    </Suspense>
  );
}
