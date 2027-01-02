import type { LucideIcon } from 'lucide-react';
import { BookOpen, Clock, Hash, Images, LayoutGrid, ShieldCheck, Type, UserRound, Zap, ChartNoAxesColumn, Languages, Headphones } from 'lucide-react';
import { SCORE_TRAINERS, TRAINERS, type ScoreTrainer, type TrainerId } from '@sprachfunke/shared';

const groupTitles = ['Слова и грамматика', 'Основы', 'Практика'] as const;

interface TrainerUI {
  label: string;
  title: string;
  pageTitle: string;
  icon: LucideIcon;
  group: (typeof groupTitles)[number];
  description: string;
  hasToolbar: boolean;
  masteryLabel?: string;
}

const trainerUI: Record<TrainerId, TrainerUI> = {
  numbers: {
    label: 'Числа', title: '🔢 Числительные', pageTitle: 'Числительные', icon: Hash,
    group: 'Основы', hasToolbar: true, description: 'Учитесь читать и записывать числа по-немецки.',
  },
  words: {
    label: 'Слова', title: '📚 Словарь', pageTitle: 'Словарь', icon: BookOpen,
    group: 'Слова и грамматика', hasToolbar: true, description: 'Пополняйте словарный запас и повторяйте слова по карточкам.',
  },
  articles: {
    label: 'Артикли', title: '🔤 Артикли (der / die / das)', pageTitle: 'Артикли', icon: Type,
    group: 'Слова и грамматика', hasToolbar: true, description: 'Тренируйте der, die и das на существительных.',
  },
  verbs: {
    label: 'Глаголы', title: '⚡ Глаголы (Präsens, Präteritum, Partizip II)', pageTitle: 'Глаголы', icon: Zap,
    group: 'Слова и грамматика', hasToolbar: true, description: 'Закрепляйте формы немецких глаголов.',
  },
  pronouns: {
    label: 'Местоимения', title: '👤 Личные местоимения по падежам', pageTitle: 'Местоимения', icon: Languages,
    group: 'Слова и грамматика', hasToolbar: true, description: 'Тренируйте личные местоимения во всех четырёх падежах.',
  },
  time: {
    label: 'Время', title: '⏰ Немецкое время (Uhrzeit)', pageTitle: 'Время', icon: Clock,
    group: 'Основы', hasToolbar: true, description: 'Практикуйтесь на часах и времени.',
  },
  pictures: {
    label: 'Картинки', title: '🖼️ Описание картинки', pageTitle: 'Описание картинки', icon: Images, masteryLabel: 'Описание картинки',
    group: 'Практика', hasToolbar: false, description: 'Описывайте изображения на немецком языке.',
  },
  listening: {
    label: 'Аудирование', title: '🎧 Аудирование', pageTitle: 'Аудирование', icon: Headphones,
    group: 'Практика', hasToolbar: true, description: 'Слушайте немецкие тексты и отвечайте на вопросы.',
  },
};

export const TRAINER_TABS = TRAINERS.map((trainer) => ({
  ...trainer, ...trainerUI[trainer.id], surface: 'trainer' as const,
}));
export type TrainerTabDefinition = (typeof TRAINER_TABS)[number];

export const TRAINER_GROUPS = groupTitles.map((title) => ({
  title, tabs: TRAINER_TABS.filter((tab) => tab.group === title),
}));

export const APP_TABS = [
  { id: 'trainers', label: 'Тренажёры', title: 'Тренажёры', pageTitle: 'Тренажёры', icon: LayoutGrid, scored: false, srs: false, analytics: false, surface: 'primary' },
  { id: 'progress', label: 'Прогресс', title: 'Прогресс', pageTitle: 'Прогресс', icon: ChartNoAxesColumn, scored: false, srs: false, analytics: false, surface: 'primary' },
  { id: 'profile', label: 'Профиль', title: 'Профиль', pageTitle: 'Профиль', icon: UserRound, scored: false, srs: false, analytics: false, surface: 'primary' },
  ...TRAINER_TABS,
  { id: 'admin', label: 'Админка', title: '⚙️ Панель управления', pageTitle: 'Админка', icon: ShieldCheck, scored: false, srs: false, analytics: true, surface: 'admin' },
] as const;

export type AppTab = (typeof APP_TABS)[number]['id'];
export type TrainerTab = TrainerId;
export type ScoredTab = ScoreTrainer;

export const TAB_IDS: readonly AppTab[] = APP_TABS.map((tab) => tab.id);
export const SCORED_TABS = SCORE_TRAINERS;

export function getTabDefinition(tab: AppTab) {
  return APP_TABS.find((definition) => definition.id === tab) ?? APP_TABS[0];
}

export const TAB_LABELS: Record<string, string> = Object.fromEntries(
  APP_TABS.map((tab) => [tab.id, tab.title])
);

// Kept in the registry so analytics labels cannot silently lag behind navigation.
export const ANALYTICS_TAB_LABELS: Record<string, string> = {
  ...TAB_LABELS,
  other: 'Прочее',
};
