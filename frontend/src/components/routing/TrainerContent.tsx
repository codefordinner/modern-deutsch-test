import { lazy, Suspense } from 'react';
import { ArticlesTrainer } from '../ArticlesTrainer';
import { NumbersTrainer } from '../NumbersTrainer';
import { TimeTrainer } from '../TimeTrainer';
import { VerbsTrainer } from '../VerbsTrainer';
import { WordsTrainer } from '../WordsTrainer';
import type { AppTab } from '../../config/tabs';
import { PictureDescriptionTrainer } from '../PictureDescriptionTrainer';
import { ProfilePage, ProgressPage, TrainerCatalog } from './HubPages';
import type { Scores } from '../../hooks/useScores';

const AdminPanel = lazy(() => import('../AdminPanel').then((module) => ({ default: module.AdminPanel })));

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
  if (activeTab === 'numbers') return <NumbersTrainer onAnswer={onAnswer} />;
  if (activeTab === 'words') return <WordsTrainer onAnswer={onAnswer} />;
  if (activeTab === 'articles') return <ArticlesTrainer onAnswer={onAnswer} />;
  if (activeTab === 'verbs') return <VerbsTrainer onAnswer={onAnswer} />;
  if (activeTab === 'time') return <TimeTrainer />;
  if (activeTab === 'pictures') return <PictureDescriptionTrainer key={learnerId ?? 'anonymous'} learnerId={learnerId} />;
  return (
    <Suspense fallback={<div className="centered-message">Загрузка панели управления…</div>}>
      <AdminPanel currentUserId={learnerId} />
    </Suspense>
  );
}
