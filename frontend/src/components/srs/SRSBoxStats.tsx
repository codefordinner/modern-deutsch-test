import React, { useMemo } from 'react';
import { boxProbabilityPercent } from '../../utils/srs';
import { useSrsWeights } from '../../utils/srsWeights';
import type { SRSRecord } from '../../types';

const BOX_LABELS: Record<number, string> = {
  1: 'Ящик 1 (новые и ошибки)',
  2: 'Ящик 2',
  3: 'Ящик 3',
  4: 'Ящик 4',
  5: 'Ящик 5 (изучено)',
};
const BOXES = [1, 2, 3, 4, 5];

interface SRSBoxStatsProps {
  /** The Leitner keys of every card that can be asked (see `srsKeys` in utils/srs.ts). */
  keys: readonly string[];
  srsState: Record<string, SRSRecord>;
}

/** How many of the cards are in each of the five Leitner boxes; a card never answered yet counts as box 1. */
export const SRSBoxStats: React.FC<SRSBoxStatsProps> = ({ keys, srsState }) => {
  // The probabilities are set by the admin (see the "Ящики SRS" tab), so they are read from the shared store.
  const weights = useSrsWeights();
  const counts = useMemo(() => {
    const result = [0, 0, 0, 0, 0, 0];
    for (const key of keys) {
      const box = Math.min(5, Math.max(1, srsState[key]?.box ?? 1));
      result[box] += 1;
    }
    return result;
  }, [keys, srsState]);

  return (
    <div className="srs-boxes">
      {BOXES.map((box) => (
        <div key={box} className="srs-box-row">
          <span className="srs-box-label" title="Чем выше ящик, тем реже карточка">
            {BOX_LABELS[box]} · ~{boxProbabilityPercent(box, weights)}%
          </span>
          <span className={`leitner-badge box-${box}`}>{counts[box]} карточек</span>
        </div>
      ))}
    </div>
  );
};
