import React, { useState } from 'react';
import { BookOpen, Sliders, RefreshCw } from 'lucide-react';
import { VerbsTableModal } from './verbs/VerbsTableModal';
import { VerbsSettingsModal } from './verbs/VerbsSettingsModal';
import { PraesensQuiz } from './verbs/PraesensQuiz';
import { StammformenQuiz } from './verbs/StammformenQuiz';
import { MultipleChoiceQuiz } from './verbs/MultipleChoiceQuiz';
import { FormToInfinitiveQuiz } from './verbs/FormToInfinitiveQuiz';
import { RequiredCaseQuiz } from './verbs/RequiredCaseQuiz';
import { SRSIdleCard } from './srs/SRSIdleCard';
import { ToolbarButton } from './ToolbarButton';
import { useVerbsQuizEngine } from '../hooks/useVerbsQuizEngine';
import type { VerbQuizMode } from '../hooks/useVerbsQuizEngine';
import { insertAtSelection } from '../utils/textInsertion';

export const VerbsTrainer: React.FC<{ onAnswer: (ok: boolean) => void }> = ({ onAnswer }) => {
  const {
    verbs, isLoading, loadError, reload, isPoolEmpty, selectionReady,
    mode, setMode, praesensSubMode, handleSetPraesensSubMode,
    useSRS, setUseSRS, srsMap, resetSRS,
    currentVerb, currentPronoun, currentPraesensType, currentFormText, expectedPraesens, mcOptions, currentSrsItem,
    userInput, setUserInput,
    praeteritumInput, setPraeteritumInput, partizip2Input, setPartizip2Input, hilfsverbInput, setHilfsverbInput, requiredCaseInput,
    feedback, emptySubmitHint,
    nextQuestion, handlePraesensSubmit, handleFormToInfinitiveSubmit, handleStammSubmit, handleSelectOption, handleCaseSelect,
  } = useVerbsQuizEngine(onAnswer);

  const [isTableOpen, setIsTableOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const insertChar = (char: string, input: HTMLInputElement | null) => {
    const { value, caret } = insertAtSelection(userInput, input?.selectionStart ?? null, input?.selectionEnd ?? null, char);
    setUserInput(value);
    requestAnimationFrame(() => { input?.focus(); input?.setSelectionRange(caret, caret); });
  };

  const emptyPoolMessage: Record<VerbQuizMode, string> = {
    stammformen: 'Нет глаголов, у которых заполнены обе формы — Präteritum и Partizip II. Заполните их в «Панели управления», чтобы этот режим заработал.',
    multiple_choice: 'Для теста нужно минимум два глагола с разными формами Partizip II — неверные варианты берутся из формы других глаголов словаря. Заполните Partizip II в «Панели управления», чтобы этот режим заработал.',
    required_case: 'Нет глаголов с указанным падежом. Укажите падеж в карточке глагола в «Панели управления».',
    praesens: 'Нет данных для этого режима. Заполните спряжение Präsens (ich/du/er.../wir/ihr/sie), Präteritum и/или Partizip II в «Панели управления» — формы «wir» и «sie/Sie» подставляются автоматически, остальное нужно указать вручную.',
  };

  return (
    <div>
      <div className="trainer-toolbar">
        <div className="toolbar-actions">
          <ToolbarButton icon={<Sliders size={15} />} label="Настройки" onClick={() => setIsSettingsOpen(true)} />
          <ToolbarButton icon={<BookOpen size={15} />} label="Таблица глаголов" onClick={() => setIsTableOpen(true)} />
        </div>
      </div>

      {isLoading ? (
        <div className="card state-card state-card--compact">Загрузка глаголов...</div>
      ) : loadError ? (
        <div className="card state-card">
          <div className="state-icon">⚠️</div>
          <h3 className="state-title">Не удалось загрузить глаголы</h3>
          <p className="state-text state-text--narrow">{loadError}</p>
          <button className="btn-secondary" onClick={reload}><RefreshCw size={14} /> Повторить</button>
        </div>
      ) : verbs.length === 0 ? (
        <div className="card state-card">
          <div className="state-icon">⚡</div>
          <h3 className="state-title">В базе пока нет глаголов</h3>
          <p className="state-text">
            Чтобы тренировать формы глаголов (Präsens, Präteritum, Partizip II), добавьте слова через <strong>«Панель управления»</strong> (Админка), указав часть речи «Глагол» и заполнив формы.
          </p>
        </div>
      ) : isPoolEmpty ? (
        <div className="card state-card">
          <div className="state-icon">✍️</div>
          <h3 className="state-title">Недостаточно данных для этого режима</h3>
          <p className="state-text state-text--flush">
            {emptyPoolMessage[mode]}
          </p>
        </div>
      ) : currentVerb && mode === 'stammformen' ? (
        <StammformenQuiz
          verb={currentVerb} srsItem={currentSrsItem} useSRS={useSRS} praeteritumInput={praeteritumInput} partizip2Input={partizip2Input} hilfsverbInput={hilfsverbInput} feedback={feedback}
          onPraeteritumChange={setPraeteritumInput} onPartizip2Change={setPartizip2Input} onHilfsverbChange={setHilfsverbInput}
          onSubmit={handleStammSubmit} emptySubmitHint={emptySubmitHint}
        />
      ) : currentVerb && mode === 'praesens' && currentPraesensType === 'praesens' ? (
        <PraesensQuiz
          verb={currentVerb} srsItem={currentSrsItem} useSRS={useSRS} pronoun={currentPronoun} expected={expectedPraesens} userInput={userInput} feedback={feedback}
          onInputChange={setUserInput} onSubmit={handlePraesensSubmit} onNext={nextQuestion} onInsertChar={insertChar} emptySubmitHint={emptySubmitHint}
        />
      ) : currentVerb && mode === 'praesens' && currentPraesensType === 'form_to_infinitive' ? (
        <FormToInfinitiveQuiz
          srsItem={currentSrsItem} useSRS={useSRS} pronoun={currentPronoun} formText={currentFormText} userInput={userInput} feedback={feedback}
          onInputChange={setUserInput} onSubmit={handleFormToInfinitiveSubmit} onNext={nextQuestion} onInsertChar={insertChar} emptySubmitHint={emptySubmitHint}
        />
      ) : currentVerb && mode === 'multiple_choice' ? (
        <MultipleChoiceQuiz
          verb={currentVerb} srsItem={currentSrsItem} useSRS={useSRS} options={mcOptions} feedback={feedback}
          onSelectOption={handleSelectOption}
          onNext={nextQuestion}
        />
      ) : currentVerb && mode === 'required_case' ? (
        <RequiredCaseQuiz verb={currentVerb} srsItem={currentSrsItem} useSRS={useSRS} value={requiredCaseInput} feedback={feedback} onSelect={handleCaseSelect} onNext={nextQuestion} />
      ) : (
        <SRSIdleCard exhausted={selectionReady} />
      )}

      {isTableOpen && <VerbsTableModal verbs={verbs} onClose={() => setIsTableOpen(false)} />}
      {isSettingsOpen && (
        <VerbsSettingsModal
          verbs={verbs}
          mode={mode}
          praesensSubMode={praesensSubMode}
          srsState={srsMap}
          useSRS={useSRS}
          onClose={() => setIsSettingsOpen(false)}
          onModeChange={setMode}
          onSubModeChange={handleSetPraesensSubMode}
          onResetSRS={resetSRS}
          onToggleUseSRS={setUseSRS}
        />
      )}
    </div>
  );
};
