import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Eye, LoaderCircle, MoreHorizontal, Search, Shield, ShieldOff, Trash2, UserRoundX, RotateCcw } from 'lucide-react';
import { deleteAdminUser, getAdminUserProgress, getAdminUsers, resetUserProgress, setUserAdmin, setUserBanned } from '../../api/adminUsers';
import type { AdminUser, LearnerProgressSnapshot } from '../../api/adminUsers';
import { Modal } from '../Modal';
import { reportError, showToast } from '../../utils/toast';

const dateTime = (value: string | null) => value
  ? new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
  : '—';
const userLabel = (user: AdminUser) => user.username ? `@${user.username}` : `Telegram ID ${user.telegramId}`;
const titleByTrainer: Record<string, string> = {
  words: 'Слова',
  verbs: 'Глаголы',
  articles: 'Артикли',
  pronouns: 'Местоимения',
  numbers: 'Числа',
};

const UserActionsMenu: React.FC<{
  label: string;
  children: React.ReactNode;
}> = ({ label, children }) => {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !panelRef.current) return;
    const trigger = triggerRef.current.getBoundingClientRect();
    const panel = panelRef.current.getBoundingClientRect();
    setPosition({
      left: Math.max(8, Math.min(trigger.right - panel.width, window.innerWidth - panel.width - 8)),
      top: trigger.bottom + panel.height + 8 <= window.innerHeight
        ? trigger.bottom + 4
        : Math.max(8, trigger.top - panel.height - 4),
    });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!triggerRef.current?.contains(target) && !panelRef.current?.contains(target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const closeOnViewportChange = () => setOpen(false);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', closeOnViewportChange);
    window.addEventListener('scroll', closeOnViewportChange, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', closeOnViewportChange);
      window.removeEventListener('scroll', closeOnViewportChange, true);
    };
  }, [open]);

  return <>
    <button
      ref={triggerRef}
      type="button"
      className="user-actions-trigger"
      aria-label={`Действия для ${label}`}
      aria-expanded={open}
      aria-controls={panelId}
      title="Действия"
      onClick={() => setOpen((value) => !value)}
    >
      <MoreHorizontal size={19} aria-hidden="true" />
    </button>
    {open && createPortal(
      <div
        ref={panelRef}
        id={panelId}
        className="user-admin-actions"
        role="group"
         aria-label={`Действия для ${label}`}
        style={{ top: position.top, left: position.left }}
        onClick={(event) => {
          if ((event.target as HTMLElement).closest('button')) setOpen(false);
        }}
      >
        {children}
      </div>,
      document.body,
    )}
  </>;
};

export const UsersTab: React.FC<{ currentUserId?: string | null }> = ({ currentUserId }) => {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<AdminUser | null>(null);
  const [progress, setProgress] = useState<LearnerProgressSnapshot | null>(null);
  const [progressLoading, setProgressLoading] = useState(false);
  const [destructiveAction, setDestructiveAction] = useState<{ user: AdminUser; kind: 'reset' | 'delete' } | null>(null);
  const [confirmationId, setConfirmationId] = useState('');
  const confirmationInputId = useId();
  const progressRequestId = useRef(0);

  const load = useCallback(async () => {
    setLoading(true);
    try { setUsers(await getAdminUsers()); }
    catch (error) { reportError(error, 'Не удалось загрузить пользователей'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => {
    let active = true;
    getAdminUsers().then((result) => { if (active) setUsers(result); })
      .catch((error) => { if (active) reportError(error, 'Не удалось загрузить пользователей'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => () => { progressRequestId.current += 1; }, []);

  const filteredUsers = useMemo(() => {
    const query = search.trim().toLowerCase();
     return users.filter((user) => !query || user.telegramId.includes(query) || user.username?.toLowerCase().includes(query.replace(/^@/, '')));
  }, [users, search]);

  const perform = async (user: AdminUser, action: () => Promise<unknown>, success: string) => {
    setBusyId(user.id);
    try { await action(); showToast(success, 'success'); await load(); }
    catch (error) { reportError(error, 'Не удалось изменить пользователя'); }
    finally { setBusyId(null); }
  };

  const openProgress = async (user: AdminUser) => {
    const requestId = ++progressRequestId.current;
    setSelected(user);
    setProgress(null);
    setProgressLoading(true);
    try {
      const result = await getAdminUserProgress(user.id);
      if (requestId === progressRequestId.current) setProgress(result);
    } catch (error) {
      if (requestId === progressRequestId.current) reportError(error, 'Не удалось загрузить прогресс');
    } finally {
      if (requestId === progressRequestId.current) setProgressLoading(false);
    }
  };

  const actions = (user: AdminUser) => {
    const busy = busyId === user.id;
    const isCurrentUser = Boolean(currentUserId && currentUserId === user.id);
     return <UserActionsMenu label={userLabel(user)}>
      <button type="button" className="btn-secondary" disabled={busy} onClick={() => void openProgress(user)}><Eye size={15} /> Прогресс</button>
      {!isCurrentUser && <button type="button" className="btn-secondary" disabled={busy} onClick={() => void perform(user, () => setUserAdmin(user.id, !user.isAdmin), user.isAdmin ? 'Права администратора сняты' : 'Права администратора выданы')}>
        {user.isAdmin ? <ShieldOff size={15} /> : <Shield size={15} />}{user.isAdmin ? 'Снять админку' : 'Выдать админку'}
      </button>}
      <button type="button" className="btn-secondary" disabled={busy || user.isAdmin} onClick={() => void perform(user, () => setUserBanned(user.id, !user.isBanned), user.isBanned ? 'Пользователь разблокирован' : 'Пользователь заблокирован')}>
        <UserRoundX size={15} />{user.isBanned ? 'Разблокировать' : 'Заблокировать'}
      </button>
      <button type="button" className="btn-secondary" disabled={busy || !user.hasProgress} onClick={() => {
        setConfirmationId('');
        setDestructiveAction({ user, kind: 'reset' });
      }}><RotateCcw size={15} /> Сбросить прогресс</button>
      {!isCurrentUser && <button type="button" className="btn-secondary btn-danger-text" disabled={busy} onClick={() => {
        setConfirmationId('');
        setDestructiveAction({ user, kind: 'delete' });
      }}><Trash2 size={15} /> Удалить</button>}
      {busy && <LoaderCircle className="spin" size={16} aria-label="Выполняется действие" />}
    </UserActionsMenu>;
  };

  const confirmDestructiveAction = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!destructiveAction || confirmationId.trim() !== destructiveAction.user.telegramId) return;
    const { user, kind } = destructiveAction;
    setDestructiveAction(null);
    await perform(
      user,
      () => kind === 'delete' ? deleteAdminUser(user.id) : resetUserProgress(user.id),
      kind === 'delete' ? 'Пользователь удалён' : 'Прогресс пользователя сброшен',
    );
  };

  const data = progress?.data;
  const srsRows = Object.entries(data?.srs ?? {}).map(([trainer, cards]) => ({ trainer, count: Object.keys(cards ?? {}).length }));
  const scores = Object.entries(data?.scores ?? {});

  return <div className="users-admin">
    <div className="users-admin-toolbar">
       <label className="users-admin-search"><Search size={16} /><span className="visually-hidden">Поиск по логину или Telegram ID</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Поиск по логину или ID" /></label>
      <span className="users-admin-count">Всего: {users.length}</span>
      <button type="button" className="btn-secondary" onClick={() => void load()} disabled={loading}>{loading ? 'Загрузка…' : 'Обновить'}</button>
    </div>
    {loading && users.length === 0 ? <div className="centered-message">Загрузка пользователей…</div> : filteredUsers.length === 0
      ? <div className="users-admin-empty">{users.length ? 'Пользователи не найдены.' : 'Пользователей пока нет.'}</div>
      : <div className="users-table-scroll" role="region" aria-label="Список пользователей" tabIndex={0}>
        <table className="users-table">
          <caption className="visually-hidden">Управление Telegram-пользователями</caption>
           <thead><tr><th scope="col">Пользователь</th><th scope="col">Статус</th><th scope="col">Регистрация</th><th scope="col">Прогресс обновлён</th><th scope="col">Действия</th></tr></thead>
          <tbody>{filteredUsers.map((user) => <tr key={user.id}>
             <th scope="row" data-label="Пользователь">{userLabel(user)}</th>
            <td data-label="Статус"><span className={user.isBanned ? 'user-status user-status-banned' : user.isAdmin ? 'user-status user-status-admin' : 'user-status'}>{user.isBanned ? 'Заблокирован' : user.isAdmin ? 'Администратор' : 'Ученик'}</span></td>
            <td data-label="Регистрация">{dateTime(user.createdAt)}</td>
            <td data-label="Прогресс обновлён">{dateTime(user.progressUpdatedAt)}</td>
            <td data-label="Действия">{actions(user)}</td>
          </tr>)}</tbody>
        </table>
      </div>}

     {selected && <Modal title={`Прогресс · ${userLabel(selected)}`} onClose={() => setSelected(null)} size="lg">
      <div className="modal-body user-progress">
        {progressLoading ? <p>Загрузка прогресса…</p> : !progress?.data ? <p>Сохранённого прогресса пока нет.</p> : <>
          <p className="user-progress-updated">Последнее обновление: {dateTime(progress.updatedAt)} · ревизия {progress.revision}</p>
          <h4>Карточки SRS</h4>
          {srsRows.length ? <ul>{srsRows.map(({ trainer, count }) => <li key={trainer}>{titleByTrainer[trainer] ?? trainer}: {count}</li>)}</ul> : <p>Карточек пока нет.</p>}
          <h4>Счёт по тренажёрам</h4>
          {scores.length ? <ul>{scores.map(([trainer, score]) => <li key={trainer}>{titleByTrainer[trainer] ?? trainer}: {score.correct ?? 0} из {score.total ?? 0}, серия {score.streak ?? 0}, рекорд {score.bestStreak ?? 0}</li>)}</ul> : <p>Ответов пока нет.</p>}
          <h4>Настройки и активность</h4>
          <p>Цель на день: {data?.settings?.dailyGoal ?? '—'} · ответов сегодня: {data?.daily?.count ?? 0} {data?.daily?.day ? `(дата ${data.daily.day})` : ''}</p>
          <p>Обучение пройдено: {data?.onboardingSeen ? 'да' : 'нет'}</p>
        </>}
      </div>
    </Modal>}
    {destructiveAction && <Modal
      title={destructiveAction.kind === 'delete' ? 'Удалить пользователя?' : 'Сбросить прогресс?'}
      onClose={() => setDestructiveAction(null)}
      size="sm"
      initialFocus="dialog"
    >
      <form className="modal-form" onSubmit={(event) => void confirmDestructiveAction(event)}>
        <div className="modal-body modal-body--form">
          <p>
            {destructiveAction.kind === 'delete'
              ? 'Аккаунт, сессии и сохранённый прогресс будут удалены без возможности восстановления.'
              : 'Карточки SRS, настройки и счёт пользователя будут удалены.'}
          </p>
          <label className="field-label" htmlFor={confirmationInputId}>
            Для подтверждения введите Telegram ID: <strong>{destructiveAction.user.telegramId}</strong>
          </label>
          <input
            id={confirmationInputId}
            className="text-input w-full"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={confirmationId}
            onChange={(event) => setConfirmationId(event.target.value)}
            required
          />
        </div>
        <div className="modal-footer">
          <button type="button" className="btn-secondary" onClick={() => setDestructiveAction(null)}>Отмена</button>
          <button type="submit" className="btn-primary btn-danger" disabled={confirmationId.trim() !== destructiveAction.user.telegramId}>
            {destructiveAction.kind === 'delete' ? 'Удалить пользователя' : 'Сбросить прогресс'}
          </button>
        </div>
      </form>
    </Modal>}
  </div>;
};
