// Skills do agente nas configuracoes do QualiFlow (Integracoes de IA): liga o gerenciador compartilhado aos elementos
// `qualiflow-skill-*` do modal.
import { getStorage, setStorage } from '../shared/runtime.js';
import { setupSkillsManager } from '../../shared/skillsManager.js';
import { setStatusTone } from './status.js';

export function setupUISkills() {
    setupSkillsManager({
        prefix: 'qualiflow-',
        classes: {
            item: 'qualiflow-card qualiflow-card-raised qualiflow-run-proj-item qualiflow-skill-item',
            info: 'qualiflow-run-proj-info', name: 'qualiflow-run-proj-name', desc: 'qualiflow-run-proj-url',
            empty: 'qualiflow-empty', btn: 'qualiflow-btn-inline qualiflow-btn-secondary', btnDanger: 'qualiflow-btn-inline qualiflow-btn-secondary'
        },
        getStorage,
        setStorage,
        notify: (message, type) => {
            const el = document.getElementById('qualiflow-skill-status');
            if (!el) return;
            el.textContent = message;
            setStatusTone(el, type === 'error' ? 'error' : 'success');
        }
    });
}
