import type { TrainerTab } from '../../config/tabs';
import { lazyScreen } from './lazyScreen';

interface ScreenProps {
  learnerId: string | null;
  onAnswer: (isCorrect: boolean) => void;
}

export const trainerScreens: Record<TrainerTab, ReturnType<typeof lazyScreen<ScreenProps>>> = {
  numbers: lazyScreen(() => import('../NumbersTrainer').then((m) => m.NumbersTrainer)),
  words: lazyScreen(() => import('../WordsTrainer').then((m) => m.WordsTrainer)),
  articles: lazyScreen(() => import('../ArticlesTrainer').then((m) => m.ArticlesTrainer)),
  verbs: lazyScreen(() => import('../VerbsTrainer').then((m) => m.VerbsTrainer)),
  pronouns: lazyScreen(() => import('../PronounsTrainer').then((m) => m.PronounsTrainer)),
  time: lazyScreen(() => import('../TimeTrainer').then((m) => m.TimeTrainer)),
  pictures: lazyScreen(() => import('../PictureDescriptionTrainer').then((m) => m.PictureDescriptionTrainer)),
  listening: lazyScreen(() => import('../ListeningTrainer').then((m) => m.ListeningTrainer)),
};
