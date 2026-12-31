import { useEffect, useMemo, useState } from 'react';
import { getErrorMessage } from '../api/request';
import { useQuery } from '../api/queryCache';
import { getListeningPassages } from '../api/listening';
import { getCompletedPictureIds, getPictures } from '../api/pictures';
import { useWords } from '../hooks/useDictionary';
import { buildMasterySectors, formatMasteryPercent, masteryRadius, readMasterySrs } from '../utils/masteryProgress';
import { readListeningProgress } from '../utils/listeningProgress';
import { SRS_SYNCED_EVENT } from '../utils/srsSync';

function sectorPath(inner: number, outer: number, startDegrees: number, endDegrees: number): string {
  const point = (radius: number, degrees: number) => {
    const angle = degrees * Math.PI / 180;
    return `${(180 + radius * Math.cos(angle)).toFixed(2)} ${(180 + radius * Math.sin(angle)).toFixed(2)}`;
  };
  return `M ${point(inner, startDegrees)} L ${point(outer, startDegrees)} A ${outer} ${outer} 0 0 1 ${point(outer, endDegrees)} L ${point(inner, endDegrees)} A ${inner} ${inner} 0 0 0 ${point(inner, startDegrees)} Z`;
}

export function MasteryChart() {
  const dictionary = useWords();
  const pictures = useQuery('mastery:pictures', getPictures, { staleTimeMs: 0 });
  const completedPictures = useQuery('mastery:completed-pictures', getCompletedPictureIds, { staleTimeMs: 0 });
  const passages = useQuery('mastery:listening', getListeningPassages, { staleTimeMs: 0 });
  const [localProgress, setLocalProgress] = useState(() => ({
    srs: readMasterySrs(), listening: readListeningProgress(),
  }));

  useEffect(() => {
    const refresh = () => setLocalProgress({ srs: readMasterySrs(), listening: readListeningProgress() });
    window.addEventListener(SRS_SYNCED_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(SRS_SYNCED_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  const sectors = useMemo(() => {
    if (!dictionary.hasData || !pictures.data || !completedPictures.data || !passages.data) return null;
    return buildMasterySectors(
      dictionary.words, localProgress.srs, pictures.data.map((picture) => picture.id),
      completedPictures.data, passages.data, localProgress.listening,
    );
  }, [dictionary.hasData, dictionary.words, pictures.data, completedPictures.data, passages.data, localProgress]);

  const error = (!dictionary.hasData && dictionary.error)
    || (!pictures.data && pictures.error)
    || (!completedPictures.data && completedPictures.error)
    || (!passages.data && passages.error);
  const completed = sectors?.reduce((sum, sector) => sum + sector.completed, 0) ?? 0;
  const total = sectors?.reduce((sum, sector) => sum + sector.total, 0) ?? 0;
  const overallPercent = formatMasteryPercent(completed, total);

  return (
    <section className="mastery-card" aria-labelledby="mastery-title">
      <div className="mastery-heading">
        <div>
          <span className="hub-eyebrow">Карта знаний</span>
          <h3 id="mastery-title">Что уже освоено</h3>
          <p>Карточки в ящиках 3–5, проверенные картинки и полностью пройденные тексты.</p>
        </div>
      </div>
      {error && !sectors ? (
        <div>
          <p role="alert">{getErrorMessage(error, 'Не удалось загрузить карту знаний.')}</p>
          <button type="button" className="btn-secondary" onClick={() => {
            void dictionary.refetch();
            void pictures.refetch();
            void completedPictures.refetch();
            void passages.refetch();
          }}>Повторить загрузку</button>
        </div>
      ) : !sectors ? <p role="status">Загружаем карту знаний…</p> : (
        <figure className="mastery-figure">
          <progress
            className="sr-only"
            value={completed}
            max={Math.max(1, total)}
            aria-label="Общий прогресс изучения"
            aria-valuetext={total ? `${overallPercent} освоено` : 'Пока нет доступных заданий'}
          />
          <div className="mastery-visual" aria-hidden="true">
            <svg className="mastery-wheel" viewBox="0 0 360 360" focusable="false">
              <circle cx="180" cy="180" r="158" className="mastery-guide" />
              {sectors.map((sector, index) => {
                const start = index * (360 / sectors.length) - 87;
                const end = (index + 1) * (360 / sectors.length) - 93;
                return <g key={sector.id} className={`mastery-sector mastery-sector--${sector.id}`}>
                  <path className="mastery-track" d={sectorPath(52, 158, start, end)} />
                  {sector.completed > 0 && <path className="mastery-fill" d={sectorPath(52, masteryRadius(sector.completed, sector.total), start, end)} />}
                </g>;
              })}
              <circle cx="180" cy="180" r="47" className="mastery-core" />
            </svg>
            <div className="mastery-center">
              <strong>{overallPercent}</strong>
              <span>освоено</span>
            </div>
          </div>
          <figcaption className="mastery-caption">
            <p>Длина сектора показывает долю освоенного. Начальные успехи увеличены для наглядности; точные значения — ниже.</p>
            <ul className="mastery-legend">
              {sectors.map((sector) => (
                <li className={`mastery-legend-item mastery-sector--${sector.id}`} key={sector.id}>
                  <span className="mastery-swatch" aria-hidden="true" />
                  <span>{sector.label}</span>
                  <strong>{sector.completed} / {sector.total}</strong>
                  <span className="mastery-legend-percent">{sector.total ? Math.round(sector.completed / sector.total * 100) : 0}%</span>
                </li>
              ))}
            </ul>
          </figcaption>
        </figure>
      )}
    </section>
  );
}
