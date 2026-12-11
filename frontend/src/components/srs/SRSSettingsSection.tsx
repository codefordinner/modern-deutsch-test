import React from 'react';
import { SRSBoxStats } from './SRSBoxStats';
import { SRSDueControls, SRSPoolProgress, SRSResetButton, SRSToggle } from './SRSControls';
import { SRSExplanation } from './SRSExplanation';
import type { SRSRecord } from '../../types';

interface SRSSettingsSectionProps {
  description: string;
  keys: readonly string[];
  srsState: Record<string, SRSRecord>;
  useSRS: boolean;
  scope?: string;
  emptyMessage?: string;
  resetConfirmText: string;
  onToggleUseSRS: (value: boolean) => void;
  onResetSRS: () => void;
}

export const SRSSettingsSection: React.FC<SRSSettingsSectionProps> = ({
  description,
  keys,
  srsState,
  useSRS,
  scope,
  emptyMessage,
  resetConfirmText,
  onToggleUseSRS,
  onResetSRS,
}) => (
  <section className="settings-card trainer-srs-section" aria-labelledby="trainer-srs-title">
    <h3 id="trainer-srs-title" className="settings-group-title">Интервальное повторение (SRS)</h3>
    <SRSExplanation details={description} />
    {emptyMessage && keys.length === 0 && <div className="panel panel--warning">{emptyMessage}</div>}
    <SRSToggle
      checked={useSRS}
      onChange={onToggleUseSRS}
      onLabel="Включено: сложные карточки повторяются чаще"
      offLabel="Отключено: выбор без расписания повторений"
    />
    {scope && <SRSPoolProgress keys={keys} srsState={srsState} scope={scope} />}
    <SRSDueControls keys={keys} srsState={srsState} useSRS={useSRS} />
    <SRSBoxStats keys={keys} srsState={srsState} />
    <SRSResetButton confirmText={resetConfirmText} onReset={onResetSRS} />
  </section>
);
