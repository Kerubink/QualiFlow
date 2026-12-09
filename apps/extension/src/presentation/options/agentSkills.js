// Aba de skills da pagina de opcoes: liga o gerenciador compartilhado aos elementos `skill-*`.
import { getStorage, setStorage } from './messaging.js';
import { showStatus } from './ui.js';
import { setupSkillsManager } from '../shared/skillsManager.js';

export function setupSkillsTab() {
    setupSkillsManager({
        prefix: '',
        classes: { item: 'project-item', info: 'project-info', name: 'project-name', desc: 'project-url', empty: 'project-empty', btn: 'btn', btnDanger: 'btn btn-ghost-danger' },
        getStorage,
        setStorage,
        notify: (message, type) => showStatus(message, type)
    });
}
