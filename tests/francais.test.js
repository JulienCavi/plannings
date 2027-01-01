import test from 'node:test';
import assert from 'node:assert/strict';
import { dePrenom } from '../src/utils/francais.js';

test('« de » s’élide devant une voyelle, accentuée ou non', () => {
  assert.equal(dePrenom('Marc'), 'de Marc');
  assert.equal(dePrenom('Alban'), 'd’Alban');
  assert.equal(dePrenom('Élise'), 'd’Élise');
  assert.equal(dePrenom('Yanis'), 'de Yanis');
});
