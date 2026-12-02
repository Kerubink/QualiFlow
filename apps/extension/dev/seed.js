// Configuracoes de demonstracao do fluxo completo (IA e Azure simulados). So na primeira vez: nao sobrescreve o que o
// usuario mudou. As "credenciais" sao textos fixos sem valor: nada aqui fala com servico real.
import { ORG_URL, PROJECT } from './fakeBoard.js';

export function seedSettings() {
    return new Promise((resolve) => chrome.storage.local.get(['playgroundSeeded'], (d) => {
        if (d.playgroundSeeded) return resolve();
        chrome.storage.local.set({
            playgroundSeeded: true,
            selectedBoard: 'azure',
            selectedAi: 'gemini',
            geminiKey: 'chave-simulada-playground',
            geminiModel: 'modelo-simulado-1',
            azureSessionToken: 'sessao-simulada-playground',
            azureOrg: ORG_URL,
            azureProject: PROJECT,
            qaEmail: 'qa@playground.local',
            runnerEnabled: true,
            runnerProjects: [{ name: 'Sistema testado (playground)', url: `${location.origin}/dev/sistema.html` }]
        }, resolve);
    }));
}
