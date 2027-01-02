import { ArrowRight, LogOut, MessageCircle } from 'lucide-react';
import { TRAINER_GROUPS } from '../../config/tabs';
import { tabHref } from '../../hooks/useHashRoute';
import { trainerScreens } from './trainerScreens';

export function TrainerCatalog() {
  return (
    <section className="hub-page" aria-labelledby="trainer-catalog-title">
      <div className="hub-heading">
        <span className="hub-eyebrow">BlitzDeutsch</span>
        <h2 id="trainer-catalog-title">Что будем тренировать?</h2>
        <p>Выберите режим и продолжайте заниматься в своём темпе.</p>
      </div>
      {TRAINER_GROUPS.map((group, index) => (
        <section className="trainer-group" key={group.title} aria-labelledby={`trainer-group-${index}`}>
          <h3 id={`trainer-group-${index}`}>{group.title}</h3>
          <div className="trainer-card-grid">
            {group.tabs.map((tab) => {
              const Icon = tab.icon;
              return (
                <a
                  className="trainer-hub-card"
                  href={tabHref(tab.id)}
                  key={tab.id}
                  onPointerDown={(event) => {
                    if (event.button === 0) void trainerScreens[tab.id].preload();
                  }}
                >
                  <span className="trainer-hub-icon"><Icon size={22} aria-hidden="true" /></span>
                  <span className="trainer-hub-copy">
                    <strong>{tab.label}</strong>
                    <span>{tab.description}</span>
                  </span>
                  <ArrowRight className="trainer-hub-arrow" size={18} aria-hidden="true" />
                </a>
              );
            })}
          </div>
        </section>
      ))}
    </section>
  );
}

interface ProfilePageProps {
  isAdmin: boolean;
  onLogout: () => void;
  hideLogout: boolean;
}

export function ProfilePage({ isAdmin, onLogout, hideLogout }: ProfilePageProps) {
  return (
    <section className="hub-page" aria-labelledby="profile-title">
      <div className="profile-heading-row">
        <div className="hub-heading">
          <span className="hub-eyebrow">BlitzDeutsch</span>
          <h2 id="profile-title">Профиль</h2>
          <p>Информация о приложении и ваш аккаунт.</p>
        </div>
        {isAdmin && <span className="profile-admin-badge">Администратор</span>}
      </div>
      <div className="profile-actions">
        <a className="profile-action" href="https://t.me/garcheg" target="_blank" rel="noopener noreferrer">
          <span className="profile-action-icon"><MessageCircle size={19} aria-hidden="true" /></span>
          <span><strong>Обратная связь</strong><small>Напишите в Telegram: @garcheg</small></span>
          <ArrowRight size={17} aria-hidden="true" />
        </a>
        {!hideLogout && <button className="profile-action profile-action--danger" type="button" onClick={onLogout}>
          <span className="profile-action-icon"><LogOut size={19} aria-hidden="true" /></span>
          <span><strong>Выйти из аккаунта</strong><small>Завершить сеанс на этом устройстве</small></span>
          <ArrowRight size={17} aria-hidden="true" />
        </button>}
      </div>
      <section className="profile-info" aria-labelledby="profile-about-title">
        <h3 id="profile-about-title">О приложении</h3>
        <p>BlitzDeutsch — тренажёр немецкого языка для русскоязычных. Практикуйте слова, грамматику, числа и аудирование, а карточки для повторения помогут закрепить изученное.</p>
        <p>Ваш прогресс синхронизируется с Telegram-аккаунтом.</p>
      </section>
    </section>
  );
}
