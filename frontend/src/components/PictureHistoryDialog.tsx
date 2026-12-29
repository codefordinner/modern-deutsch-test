import { useState } from "react";
import { Clock3 } from "lucide-react";
import type {
  PictureHistoryDetail,
  PictureHistoryItem,
} from "../api/pictures";
import { Modal } from "./Modal";

interface PictureHistoryDialogProps {
  detail: PictureHistoryDetail | null;
  items: PictureHistoryItem[];
  cursor: string | null;
  unreadCount: number;
  filter: "all" | "unread";
  loading: boolean;
  onClose: () => void;
  onFilterChange: (filter: "all" | "unread") => void;
  onLoadMore: () => void;
  onOpenDetail: (item: PictureHistoryItem) => void;
  onBack: () => void;
}

export function PictureHistoryDialog({
  detail,
  items,
  cursor,
  unreadCount,
  filter,
  loading,
  onClose,
  onFilterChange,
  onLoadMore,
  onOpenDetail,
  onBack,
}: PictureHistoryDialogProps) {
  const [selection, setSelection] = useState<{ detailId: string; index: number } | null>(null);
  const selectedSegment = selection && selection.detailId === detail?.id ? selection.index : null;

  return (
    <Modal
      title={detail ? "Результат проверки" : "История проверок"}
      onClose={onClose}
      size="xl"
    >
      {detail ? (
        <div className="modal-body picture-history-detail">
          <button className="btn-secondary picture-history-back" onClick={onBack}>
            ← К истории
          </button>
          <div className="picture-history-detail-head">
            {detail.imageUrl ? (
              <img src={detail.imageUrl} alt="" />
            ) : (
              <div className="picture-history-image-placeholder">
                Изображение больше недоступно
              </div>
            )}
            <div>
              <strong>{detail.pictureTitle}</strong>
              <time>{new Date(detail.createdAt).toLocaleString("ru-RU")}</time>
              <span>
                Оценка: <b>{detail.score} / 100</b>
              </span>
            </div>
          </div>
          <section>
            <h4>Ваш ответ</h4>
            <p className="picture-history-answer">{detail.answer}</p>
          </section>
          <div className="picture-score">
            Оценка: <strong>{detail.result.score} / {detail.result.maxScore}</strong>
          </div>
          <div className="picture-categories">
            Содержание: {detail.result.categories.content}/25 · Грамматика:{" "}
            {detail.result.categories.grammar}/25 · Лексика:{" "}
            {detail.result.categories.vocabulary}/25 · Связность:{" "}
            {detail.result.categories.fluency}/25 · Уровень: {detail.result.level}
          </div>
          <div className="picture-report">{detail.result.report}</div>
          <div className="picture-marked-text" aria-label="Проверенный текст">
            {detail.result.segments.map((segment, index) => (
              <button
                type="button"
                key={`${index}-${segment.text}`}
                className={`picture-segment picture-segment--${segment.severity} ${selectedSegment === index ? "is-selected" : ""}`}
                onClick={() =>
                  setSelection(selectedSegment === index ? null : { detailId: detail.id, index })
                }
                title={segment.note}
              >
                {segment.text}
              </button>
            ))}
          </div>
          {selectedSegment !== null &&
            (detail.result.segments[selectedSegment]?.note ||
              detail.result.segments[selectedSegment]?.correction) && (
              <div className="picture-segment-note">
                {detail.result.segments[selectedSegment].note}
                {detail.result.segments[selectedSegment].correction && (
                  <span className="picture-segment-correction">
                    Правильно:{" "}
                    <strong>
                      {detail.result.segments[selectedSegment].correction}
                    </strong>
                  </span>
                )}
              </div>
            )}
          {detail.result.correctedText &&
            detail.result.correctedText !== detail.answer && (
              <div className="picture-corrected">
                <strong>Исправленный вариант:</strong>
                <br />
                {detail.result.correctedText}
              </div>
            )}
          {detail.result.usefulExpressions.length > 0 && (
            <details>
              <summary>Полезные выражения</summary>
              <ul>
                {detail.result.usefulExpressions.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      ) : (
        <div className="modal-body picture-history">
          <p className="picture-history-away-hint">
            Задача продолжит работу на сервере, даже если вы закроете это окно
            или уйдёте. Результат появится здесь после завершения.
          </p>
          <div className="picture-history-filters" role="group" aria-label="Фильтр истории">
            <button
              type="button"
              aria-pressed={filter === "all"}
              className={filter === "all" ? "is-active" : ""}
              onClick={() => onFilterChange("all")}
            >
              Все
            </button>
            <button
              type="button"
              aria-pressed={filter === "unread"}
              className={filter === "unread" ? "is-active" : ""}
              onClick={() => onFilterChange("unread")}
            >
              Новые{unreadCount > 0 ? ` · ${unreadCount}` : ""}
            </button>
          </div>
          {loading && !items.length ? (
            <p role="status">Загружаем историю…</p>
          ) : items.length === 0 ? (
            <div className="picture-history-empty">
              <Clock3 size={34} aria-hidden="true" />
              <strong>Здесь появятся ваши проверенные описания</strong>
              <span>Завершите упражнение, чтобы сохранить результат.</span>
              <button className="btn-primary" onClick={onClose}>
                К упражнению
              </button>
            </div>
          ) : (
            <>
              <div className="picture-history-list">
                {items.map((item) => (
                  <button
                    className="picture-history-item"
                    key={item.id}
                    onClick={() => onOpenDetail(item)}
                  >
                    <span className="picture-history-item-top">
                      <strong>{item.pictureTitle}</strong>
                      {item.viewedAt === null && (
                        <span className="picture-history-new">Новое</span>
                      )}
                    </span>
                    <span>
                      {new Date(item.createdAt).toLocaleString("ru-RU")} · Оценка{" "}
                      {item.score}/100
                    </span>
                    <span className="picture-history-excerpt">{item.answer}</span>
                  </button>
                ))}
              </div>
              {cursor && (
                <button
                  className="btn-secondary picture-history-more"
                  disabled={loading}
                  onClick={onLoadMore}
                >
                  {loading ? "Загружаем…" : "Загрузить ещё"}
                </button>
              )}
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
