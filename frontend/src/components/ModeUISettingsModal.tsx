import { Modal } from './Modal';
import { ModeUISettings } from './ModeUISettings';

export function ModeUISettingsModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Настройки режима" size="md" onClose={onClose}>
      <div className="modal-body modal-body--stack">
        <ModeUISettings />
      </div>
      <div className="modal-footer">
        <button type="button" className="btn-primary" onClick={onClose}>Готово</button>
      </div>
    </Modal>
  );
}
