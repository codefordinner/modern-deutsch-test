import React, { useEffect, useRef, useState } from 'react';
import { Sliders, BookOpen, RefreshCw } from 'lucide-react';
import { WordsQuizCard } from './words/WordsQuizCard';
import { WordsDictionaryModal } from './words/WordsDictionaryModal';
import { WordsSettingsModal } from './words/WordsSettingsModal';
import { SRSIdleCard } from './srs/SRSIdleCard';
import { ModeSwitch } from './ModeSwitch';
import { ToolbarButton } from './ToolbarButton';
import { useWordsQuizEngine } from '../hooks/useWordsQuizEngine';
import type { DirectionMode } from '../hooks/useWordsQuizEngine';
import { insertAtSelection } from '../utils/textInsertion';
import { speakGerman } from '../utils/audio';

export const WordsTrainer: React.FC<{ onAnswer: (isCorrect: boolean) => void }> = ({ onAnswer }) => {
  const {
    words, categories, isLoading, loadError, reload, isPoolEmpty,
    directionMode, setDirectionMode, selectedCats, setSelectedCats,
    requireArticle, setRequireArticle, enableBase, setEnableBase,
    enablePlural, setEnablePlural, enableFeminine, setEnableFeminine,
    useSRS, setUseSRS, srsMap, resetSRS, poolKeys,
    currentWord, activeDirection, currentFormType, currentSrsItem,
    userInput, setUserInput, handleInputChange, feedback, emptySubmitHint, hint, requestHint, nextWord, handleSubmit, selectionReady, cardRevision,
  } = useWordsQuizEngine(onAnswer);

  const [isDictOpen, setIsDictOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const previousAudioMode = useRef(directionMode === 'de_to_ru_audio');
  const previousCardRevision = useRef(cardRevision);
  const hasSeenFirstCard = useRef(false);
  const skipNextAudioCard = useRef(false);

  useEffect(() => {
    const enteredAudioMode = directionMode === 'de_to_ru_audio' && !previousAudioMode.current;
    const newCard = cardRevision !== previousCardRevision.current;
    previousAudioMode.current = directionMode === 'de_to_ru_audio';
    previousCardRevision.current = cardRevision;
    if (enteredAudioMode) skipNextAudioCard.current = true;
    if (directionMode === 'de_to_ru_audio' && currentWord && !hasSeenFirstCard.current) {
      hasSeenFirstCard.current = true;
      skipNextAudioCard.current = false;
      return;
    }
    if (directionMode === 'de_to_ru_audio' && newCard && skipNextAudioCard.current) {
      skipNextAudioCard.current = false;
      return;
    }
    if (directionMode === 'de_to_ru_audio' && newCard && !enteredAudioMode && currentWord) {
      const target = currentFormType === 'plural' ? currentWord.plural || currentWord.de
        : currentFormType === 'feminine' ? currentWord.feminine || currentWord.de : currentWord.de;
      void speakGerman(target);
    }
  }, [directionMode, cardRevision, currentWord, currentFormType]);
  const insertChar = (char: string, input: HTMLInputElement | null) => {
    const { value, caret } = insertAtSelection(userInput, input?.selectionStart ?? null, input?.selectionEnd ?? null, char);
    setUserInput(value);
    requestAnimationFrame(() => { input?.focus(); input?.setSelectionRange(caret, caret); });
  };

  const scope = selectedCats.includes('all') ? 'все категории' : `выбрано категорий: ${selectedCats.length}`;

  return (
    <div>
      <div className="trainer-toolbar">
        <ModeSwitch<DirectionMode>
          ariaLabel="Направление"
          value={directionMode}
          onChange={setDirectionMode}
          options={[
            { value: 'ru_to_de', label: 'Русский → Немецкий', short: 'Рус → Нем' },
            { value: 'de_to_ru', label: 'Немецкий → Русский', short: 'Нем → Рус' },
            { value: 'mixed', label: 'Случайно (Оба)', short: 'Случайно' },
            { value: 'de_to_ru_audio', label: 'Немецкий → Русский (аудио)', short: 'Нем → Рус (аудио)' },
          ]}
        />
        <div className="toolbar-actions">
          <ToolbarButton icon={<BookOpen size={15} />} label="Словарь" onClick={() => setIsDictOpen(true)} />
          <ToolbarButton icon={<Sliders size={15} />} label="Настройки" onClick={() => setIsSettingsOpen(true)} />
        </div>
      </div>

      {isLoading ? (
        <div className="card state-card state-card--compact">Загрузка слов...</div>
      ) : loadError ? (
        <div className="card state-card">
          <div className="state-icon">⚠️</div>
          <h3 className="state-title">Не удалось загрузить слова</h3>
          <p className="state-text state-text--narrow">{loadError}</p>
          <button className="btn-secondary" onClick={reload}><RefreshCw size={14} /> Повторить</button>
        </div>
      ) : words.length === 0 ? (
        <div className="card state-card">
          <div className="state-icon">📚</div>
          <h3 className="state-title">В словаре пока нет слов</h3>
          <p className="state-text">
            База данных пуста и готова к наполнению. Перейдите в раздел <strong>«Панель управления»</strong> (Админка), чтобы добавить слова, глаголы и категории или импортировать свой список через JSON / CSV.
          </p>
        </div>
      ) : selectedCats.length === 0 ? (
        <div className="card state-card">
          <div className="state-icon">📂</div>
          <h3 className="state-title">Категории не выбраны</h3>
          <p className="state-text state-text--narrow">
            Вы очистили список категорий. Выберите нужные категории в настройках или включите все сразу.
          </p>
          <div className="state-actions">
            <button className="btn-primary" onClick={() => setSelectedCats(['all'])}>
              Выбрать все категории
            </button>
            <button className="btn-secondary" onClick={() => setIsSettingsOpen(true)}>
              Открыть настройки
            </button>
          </div>
        </div>
      ) : isPoolEmpty ? (
        <div className="card state-card">
          <div className="state-icon">🧩</div>
          <h3 className="state-title">Нет карточек для этих настроек</h3>
          <p className="state-text state-text--narrow">
            {!enableBase && !enablePlural && !enableFeminine
              ? 'Все типы форм отключены. Включите хотя бы один в настройках.'
              : 'В выбранных категориях нет слов с включёнными формами (например, отключена базовая форма, а у слов нет plural или feminin). Включите другие формы или категории в настройках.'}
          </p>
          <div className="state-actions">
            <button className="btn-primary" onClick={() => setIsSettingsOpen(true)}>Открыть настройки</button>
          </div>
        </div>
      ) : currentWord ? (
        <WordsQuizCard
          key={cardRevision}
          currentWord={currentWord} direction={activeDirection === 'de_to_ru_audio' ? 'de_to_ru' : activeDirection} formType={currentFormType}
          audioMode={directionMode === 'de_to_ru_audio'}
          srsItem={currentSrsItem} useSRS={useSRS} emptySubmitHint={emptySubmitHint}
          userInput={userInput} feedback={feedback} hint={hint} onHint={requestHint} onInputChange={handleInputChange}
          onSubmit={handleSubmit} onNext={nextWord} onInsertChar={insertChar}
        />
      ) : (
        <SRSIdleCard exhausted={selectionReady} />
      )}

      {isDictOpen && <WordsDictionaryModal words={words} categories={categories} onClose={() => setIsDictOpen(false)} />}
      {isSettingsOpen && (
        <WordsSettingsModal
          categories={categories} selectedCategories={selectedCats} requireArticle={requireArticle}
          enableBase={enableBase} enablePlural={enablePlural} enableFeminine={enableFeminine} useSRS={useSRS}
          srsState={srsMap} poolKeys={poolKeys} scope={scope} onResetSRS={resetSRS}
          onClose={() => setIsSettingsOpen(false)} onCategoriesChange={setSelectedCats} onRequireArticleChange={setRequireArticle}
          onEnableBaseChange={setEnableBase} onEnablePluralChange={setEnablePlural} onEnableFeminineChange={setEnableFeminine}
          onUseSRSChange={setUseSRS}
        />
      )}
    </div>
  );
};
