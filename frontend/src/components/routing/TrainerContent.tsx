import { lazy, Suspense, type ComponentType } from 'react';
import { ArrowLeft } from 'lucide-react';
import { getTabDefinition, type AppTab, type TrainerTab, type TrainerTabDefinition } from '../../config/tabs';
import { ArticlesTrainer } from '../ArticlesTrainer';
import { NumbersTrainer } from '../NumbersTrainer';
import { TimeTrainer } from '../TimeTrainer';
import { VerbsTrainer } from '../VerbsTrainer';
import { WordsTrainer } from '../WordsTrainer';
import { PictureDescriptionTrainer } from '../PictureDescriptionTrainer';
import { PronounsTrainer } from '../PronounsTrainer';
import { ListeningTrainer } from '../ListeningTrainer';
import { ProfilePage, ProgressPage, TrainerCatalog } from './HubPages';
import { tabHref } from '../../hooks/useHashRoute';
import { useSrsWeightsSync } from '../../hooks/useSrsWeightsSync';

const AdminPanel = lazy(() => import('../AdminPanel').then((module) => ({ default: module.AdminPanel })));

type ScreenProps = Pick<TrainerContentProps, 'learnerId' | 'onAnswer'>;
const trainerScreens: Record<TrainerTab, ComponentType<ScreenProps>> = {
  numbers: NumbersTrainer,
  words: WordsTrainer,
  articles: ArticlesTrainer,
  verbs: VerbsTrainer,
  pronouns: PronounsTrainer,
  time: TimeTrainer,
  pictures: PictureDescriptionTrainer,
  listening: ListeningTrainer,
};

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
  if (activeTab === 'progress') return <ProgressPage />;
  if (activeTab === 'profile') return <ProfilePage {...profileProps} />;
  const tab = getTabDefinition(activeTab);
  if (tab.surface === 'trainer') {
    const Screen = trainerScreens[tab.id];

    return (
      <>
        <TrainerPageHeader trainer={tab} />
        <div className={`trainer-page-content${tab.hasToolbar ? ' trainer-page-content--with-toolbar' : ''}`}>
          <Screen key={learnerId} learnerId={learnerId} onAnswer={onAnswer} />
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
