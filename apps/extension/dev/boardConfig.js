// Opcoes do board simulado (persistidas em localStorage; compartilhadas entre board.html e sistema.html).
const KEY = 'qf-board-config';
export const DEFAULT_BOARD_CONFIG = { latencyMs: 300, aiDelayMs: 600, saveFails: false, bugFails: false, draftFails: false, generateFails: false, attachFails: false, realAi: false };

function read() {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}
// Sempre le do storage: a pagina do sistema e a do board podem mudar as opcoes uma da outra.
export function boardConfig() {
    return { ...DEFAULT_BOARD_CONFIG, ...read() };
}
export function setBoardConfig(partial) {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), ...partial }));
}
export function resetBoardConfig() {
    localStorage.removeItem(KEY);
}
