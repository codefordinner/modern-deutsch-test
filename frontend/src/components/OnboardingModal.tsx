import { useEffect, useRef, useState } from 'react';
import { tabHref } from '../hooks/useHashRoute';
import { Modal } from './Modal';

interface OnboardingModalProps {
  onClose: () => void;
}

const steps = [
  {
    title: 'Выберите, что тренировать',
    content: (
      <>
        <p>В разделе «Тренажёры» выберите слова, артикли, глаголы, числа или другой режим. Отвечайте на карточки в своём темпе — ответы учитываются в прогрессе.</p>
        <p>Можно менять тренажёр в любой момент: результаты занятий останутся в вашем аккаунте Telegram.</p>
      </>
    ),
  },
  {
    title: 'Настройте занятия под себя',
    content: (
      <>
        <p>Откройте «Настройки» в тренажёре: в зависимости от режима там можно выбрать категории, формы и повторение SRS. Система повторений возвращает карточки, которые пора повторить.</p>
        <p>Там же находятся настройки удобства — например, тема и звук. Настройки занятий синхронизируются с Telegram-аккаунтом, а тема и звук действуют только на этом устройстве.</p>
      </>
    ),
  },
  {
    title: 'Поставьте цель на день',
    content: (
      <>
        <p>В разделе «Прогресс» укажите, сколько ответов хотите дать за день. Ответы из разных тренажёров складываются; шкала показывает, сколько осталось до цели.</p>
        <p>Цель можно изменить в любой момент или поставить 0, чтобы заниматься без цели. Там же можно настроить напоминания в Telegram и посмотреть историю занятий.</p>
      </>
    ),
  },
] as const;

export function OnboardingModal({ onClose }: OnboardingModalProps) {
  const [step, setStep] = useState(0);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (step > 0) headingRef.current?.focus();
  }, [step]);

  return (
    <Modal title="Знакомство с BlitzDeutsch" size="md" onClose={onClose} initialFocus="dialog">
      <div className="modal-body onboarding-content">
        <p className="onboarding-step">Шаг {step + 1} из {steps.length}</p>
        <h4 ref={headingRef} tabIndex={-1}>{steps[step].title}</h4>
        {steps[step].content}
      </div>
      <div className="modal-footer onboarding-actions">
        {step > 0 && (
          <button type="button" className="btn-secondary" onClick={() => setStep(step - 1)}>Назад</button>
        )}
        {step < steps.length - 1 ? (
          <button type="button" className="btn-primary" onClick={() => setStep(step + 1)}>Далее</button>
        ) : (
          <>
            <a className="btn-secondary" href={tabHref('progress')} onClick={onClose}>Настроить цель</a>
            <button type="button" className="btn-primary" onClick={onClose}>Начать заниматься</button>
          </>
        )}
      </div>
    </Modal>
  );
}
