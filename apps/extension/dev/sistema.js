// Sistema testado do fluxo completo: um cadastro com defeitos ligaveis + o runner REAL por cima do chrome simulado.
import './boardChrome.js';
import { seedSettings } from './seed.js';

const $ = (sel) => document.querySelector(sel);
await seedSettings();

const cpfValid = (v) => v.replace(/\D/g, '').length === 11;
const show = (text, ok) => { const m = $('#msg'); m.textContent = text; m.className = ok ? 'ok' : 'bad'; };

$('#email').addEventListener('input', () => { $('#email-err').textContent = ''; });
$('#form').addEventListener('submit', (e) => {
    e.preventDefault();
    $('#cpf-err').textContent = cpfValid($('#cpf').value) || !$('#cpf').value ? '' : 'CPF inválido';
    const email = $('#email').value;
    const emailBad = email && !/^\S+@\S+\.\S+$/.test(email);
    $('#email-err').textContent = emailBad && !$('#bug-email').checked ? 'E-mail inválido' : '';
    if ($('#cpf-err').textContent || $('#email-err').textContent) return show('Corrija os campos destacados.', false);

    if ($('#bug-500').checked) {
        console.error('POST /api/clientes falhou: HTTP 500 (erro simulado do playground)');
        fetch('/dev/api/clientes?token=segredo123').catch(() => {});
        return show('Erro 500: java.lang.NullPointerException at ClienteService.salvar(ClienteService.java:88)', false);
    }
    if ($('#bug-save').checked) { $('#msg').className = ''; $('#msg').textContent = ''; return; } // nao grava e nao avisa
    show('Cliente salvo', true);
});

// Runner real: so e injetado se esta URL for um projeto alvo (o seed registra esta pagina).
await import('../src/presentation/content/runner/main.js');
