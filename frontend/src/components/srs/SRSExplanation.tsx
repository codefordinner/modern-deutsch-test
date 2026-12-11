import React from 'react';

interface SRSExplanationProps {
  details: string;
}

export const SRSExplanation: React.FC<SRSExplanationProps> = ({ details }) => (
  <div className="srs-explanation">
    <p className="srs-intro">Сложные карточки повторяются чаще, знакомые — реже.</p>
    <details className="srs-explanation-details">
      <summary>Как это работает</summary>
      <p>{details}</p>
    </details>
  </div>
);
