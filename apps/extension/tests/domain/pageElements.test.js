import test from 'node:test';
import assert from 'node:assert/strict';
import { accessibleName, isSecretField, roleOf, visibleValue } from '../../src/domain/pageElements.js';

test('roleOf: role explicito vence; senao tag e type', () => {
    assert.equal(roleOf({ tag: 'div', roleAttr: 'Button' }), 'button');
    assert.equal(roleOf({ tag: 'a' }), 'link');
    assert.equal(roleOf({ tag: 'input', type: 'checkbox' }), 'checkbox');
    assert.equal(roleOf({ tag: 'input', type: 'submit' }), 'button');
    assert.equal(roleOf({ tag: 'input', type: 'email' }), 'textbox');
    assert.equal(roleOf({ tag: 'select' }), 'select');
    assert.equal(roleOf({ tag: 'span' }), 'generic');
});

test('accessibleName: segue a ordem de prioridade e normaliza espacos', () => {
    assert.equal(accessibleName({ ariaLabel: ' E-mail  ', text: 'x', placeholder: 'y' }), 'E-mail');
    assert.equal(accessibleName({ text: '', placeholder: 'Seu CPF', name: 'cpf' }), 'Seu CPF');
    assert.equal(accessibleName({ name: 'cpf' }), 'cpf');
    assert.equal(accessibleName({}), '');
    assert.equal(accessibleName({ text: 'a'.repeat(200) }).length, 80);
});

test('isSecretField: senha, cartao e codigos sao secretos; campos comuns nao', () => {
    assert.equal(isSecretField({ type: 'password' }), true);
    assert.equal(isSecretField({ type: 'text', name: 'senhaAtual' }), true);
    assert.equal(isSecretField({ type: 'text', autocomplete: 'cc-number' }), true);
    assert.equal(isSecretField({ type: 'text', autocomplete: 'one-time-code' }), true);
    assert.equal(isSecretField({ type: 'text', name: 'cvv' }), true);
    assert.equal(isSecretField({ type: 'text', name: 'nome' }), false);
    assert.equal(isSecretField({ type: 'email', name: 'email' }), false);
});

test('visibleValue: secretos nunca expoem o valor', () => {
    assert.equal(visibleValue({ value: 'segredo', secret: true }), '');
    assert.equal(visibleValue({ value: ' ok ', secret: false }), 'ok');
});
