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
import { ModeSwitch } from './ModeSwitch';
import { ToolbarButton } from './ToolbarButton';
import { useVerbsQuizEngine } from '../hooks/useVerbsQuizEngine';
import type { VerbPracticeMode, VerbQuizMode } from '../hooks/useVerbsQuizEngine';
import { insertAtSelection } from '../utils/textInsertion';

export const VerbsTrainer: React.FC<{ onAnswer: (ok: boolean) => void }> = ({ onAnswer }) => {
  const {
    verbs, categories, selectedCats, setSelectedCats, selectedVerbCount,
    isLoading, loadError, reload, isPoolEmpty, selectionReady,
    modeChoice, setModeChoice,
    useSRS, setUseSRS, srsMap, poolKeys, resetSRS,
    currentVerb, currentCaseModel, currentCaseComplement, currentPronoun, currentPraesensType, currentFormText, expectedPraesens, mcOptions, selectedMcOption, currentSrsItem,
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
    stammformen: 'В выбранных категориях нет глаголов, у которых заполнены обе формы — Präteritum и Partizip II — и вспомогательный глагол. Заполните их в «Панели управления» или выберите другие категории.',
    multiple_choice: 'Для теста нужно минимум два глагола с разными формами Partizip II в выбранных категориях — неверные варианты берутся из форм других глаголов. Заполните Partizip II в «Панели управления» или выберите другие категории.',
    required_case: 'В выбранных категориях нет моделей управления. Добавьте проверенную модель управления и пример в карточке глагола в «Панели управления» или выберите другие категории.',
    praesens: 'В выбранных категориях нет данных для этого режима. Заполните спряжение Präsens (ich/du/er.../wir/ihr/sie), Präteritum и/или Partizip II в «Панели управления» — формы «wir» и «sie/Sie» подставляются автоматически, остальное нужно указать вручную.',
  };
  const emptyPoolMode: VerbQuizMode = modeChoice === 'stammformen' || modeChoice === 'multiple_choice' || modeChoice === 'required_case'
    ? modeChoice
    : 'praesens';

  return (
    <div>
      <div className="trainer-toolbar verbs-toolbar">
        <ModeSwitch<VerbPracticeMode>
          ariaLabel="Режим тренировки"
          value={modeChoice}
          onChange={setModeChoice}
          options={[
            { value: 'stammformen', label: '3 формы', short: '3 формы' },
            { value: 'praesens', label: 'Спряжение', short: 'Спряжение' },
            { value: 'form_to_infinitive', label: 'Форма → инфинитив', short: 'Форма → инфинитив' },
            { value: 'mixed', label: 'Смешанно', short: 'Смешанно' },
            { value: 'multiple_choice', label: 'Тест (4 варианта)', short: 'Тест (4 варианта)' },
            { value: 'required_case', label: 'Падеж', short: 'Падеж' },
          ]}
        />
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
      ) : selectedCats.length === 0 ? (
        <div className="card state-card">
          <div className="state-icon">📂</div>
          <h3 className="state-title">Категории не выбраны</h3>
          <p className="state-text state-text--narrow">
            Выберите нужные категории в настройках или включите все сразу.
          </p>
          <div className="state-actions">
            <button className="btn-primary" onClick={() => setSelectedCats(['all'])}>Выбрать все категории</button>
            <button className="btn-secondary" onClick={() => setIsSettingsOpen(true)}>Открыть настройки</button>
          </div>
        </div>
      ) : selectedVerbCount === 0 ? (
        <div className="card state-card">
          <div className="state-icon">📂</div>
          <h3 className="state-title">В выбранных категориях нет глаголов</h3>
          <p className="state-text state-text--narrow">
            Выберите другие категории или включите все глаголы.
          </p>
          <div className="state-actions">
            <button className="btn-primary" onClick={() => setSelectedCats(['all'])}>Все категории</button>
            <button className="btn-secondary" onClick={() => setIsSettingsOpen(true)}>Открыть настройки</button>
          </div>
        </div>
      ) : isPoolEmpty ? (
        <div className="card state-card">
          <div className="state-icon">✍️</div>
          <h3 className="state-title">Недостаточно данных для этого режима</h3>
          <p className="state-text state-text--flush">
            {emptyPoolMessage[emptyPoolMode]}
          </p>
          <div className="state-actions">
            <button className="btn-secondary" onClick={() => setIsSettingsOpen(true)}>Открыть настройки</button>
          </div>
        </div>
      ) : currentVerb && modeChoice === 'stammformen' ? (
        <StammformenQuiz
          verb={currentVerb} srsItem={currentSrsItem} useSRS={useSRS} praeteritumInput={praeteritumInput} partizip2Input={partizip2Input} hilfsverbInput={hilfsverbInput} feedback={feedback}
          onPraeteritumChange={setPraeteritumInput} onPartizip2Change={setPartizip2Input} onHilfsverbChange={setHilfsverbInput}
          onSubmit={handleStammSubmit} emptySubmitHint={emptySubmitHint}
        />
      ) : currentVerb && (modeChoice === 'praesens' || modeChoice === 'mixed') && currentPraesensType === 'praesens' ? (
        <PraesensQuiz
          verb={currentVerb} srsItem={currentSrsItem} useSRS={useSRS} pronoun={currentPronoun} expected={expectedPraesens} userInput={userInput} feedback={feedback}
          onInputChange={setUserInput} onSubmit={handlePraesensSubmit} onNext={nextQuestion} onInsertChar={insertChar} emptySubmitHint={emptySubmitHint}
        />
      ) : currentVerb && (modeChoice === 'form_to_infinitive' || modeChoice === 'mixed') && currentPraesensType === 'form_to_infinitive' ? (
        <FormToInfinitiveQuiz
          srsItem={currentSrsItem} useSRS={useSRS} pronoun={currentPronoun} formText={currentFormText} userInput={userInput} feedback={feedback}
          onInputChange={setUserInput} onSubmit={handleFormToInfinitiveSubmit} onNext={nextQuestion} onInsertChar={insertChar} emptySubmitHint={emptySubmitHint}
        />
      ) : currentVerb && modeChoice === 'multiple_choice' ? (
        <MultipleChoiceQuiz
           verb={currentVerb} srsItem={currentSrsItem} useSRS={useSRS} options={mcOptions} selectedOption={selectedMcOption} feedback={feedback}
          onSelectOption={handleSelectOption}
          onNext={nextQuestion}
        />
      ) : currentVerb && modeChoice === 'required_case' ? (
    <RequiredCaseQuiz verb={currentVerb} model={currentCaseModel} complement={currentCaseComplement} srsItem={currentSrsItem} useSRS={useSRS} value={requiredCaseInput} feedback={feedback} onSelect={handleCaseSelect} onNext={nextQuestion} />
      ) : (
        <SRSIdleCard exhausted={selectionReady} />
      )}

      {isTableOpen && <VerbsTableModal verbs={verbs} onClose={() => setIsTableOpen(false)} />}
      {isSettingsOpen && (
        <VerbsSettingsModal
          verbs={verbs}
          categories={categories}
          selectedCategories={selectedCats}
          poolKeys={poolKeys}
          srsState={srsMap}
          useSRS={useSRS}
          onClose={() => setIsSettingsOpen(false)}
          onCategoriesChange={setSelectedCats}
          onResetSRS={resetSRS}
          onToggleUseSRS={setUseSRS}
        />
      )}
    </div>
  );
};
