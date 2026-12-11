import React from 'react';

/** The "Ящик N" badge of a card, or "Без SRS" when SRS is switched off. */
export const LeitnerBadge: React.FC<{ box: number; useSRS?: boolean }> = ({ box, useSRS = true }) =>
  useSRS ? (
    <span className={`leitner-badge box-${box}`} title="Чем выше ящик, тем реже карточка">
      Ящик {box}
    </span>
  ) : (
    <span className="leitner-badge leitner-badge--random">Без SRS</span>
  );
