import test from 'node:test';
import assert from 'node:assert/strict';
import { REPERES_PAR_DEFAUT, normaliserReperes, signauxDuJour, tientLaFermeture } from '../src/utils/reperes.js';

const jour = { heureDebut: '12:30', heureFin: '20:00' };
const soir = { heureDebut: '13:30', heureFin: '21:00' };
const fois = (n, c) => Array(n).fill(c);

test('un jour normal ne signale rien', () => {
  assert.deepEqual(signauxDuJour(2, [...fois(5, jour), soir], REPERES_PAR_DEFAUT), { presents: 6, manque: 0, sansFermeture: false });
});

test('personne à la fermeture, ou sous le minimum : signalé, avec le bon seuil', () => {
  assert.deepEqual(signauxDuJour(2, fois(7, jour), REPERES_PAR_DEFAUT), { presents: 7, manque: 0, sansFermeture: true });
  assert.deepEqual(signauxDuJour(3, [soir, ...fois(3, jour)], REPERES_PAR_DEFAUT), { presents: 4, manque: 1, sansFermeture: false });
  assert.equal(signauxDuJour(6, fois(9, soir), REPERES_PAR_DEFAUT).manque, 1);
  assert.equal(signauxDuJour(6, fois(10, soir), REPERES_PAR_DEFAUT).manque, 0);
});

test('rien n’est signalé le dimanche, un jour sans personne, ou signaux coupés', () => {
  const neutre = (n) => ({ presents: n, manque: 0, sansFermeture: false });
  assert.deepEqual(signauxDuJour(0, [jour], REPERES_PAR_DEFAUT), neutre(1));
  assert.deepEqual(signauxDuJour(4, [], REPERES_PAR_DEFAUT), neutre(0));
  assert.deepEqual(signauxDuJour(4, [jour], { ...REPERES_PAR_DEFAUT, actif: false }), neutre(1));
});

test('fermeture : 21h30 ou un créneau de nuit comptent', () => {
  assert.equal(tientLaFermeture({ heureDebut: '12:30', heureFin: '21:30' }, '21:00'), true);
  assert.equal(tientLaFermeture({ heureDebut: '22:00', heureFin: '06:00' }, '21:00'), true);
  assert.equal(tientLaFermeture({ heureDebut: '13:30', heureFin: '20:59' }, '21:00'), false);
});

test('des repères absents ou abîmés retombent sur les valeurs par défaut', () => {
  assert.deepEqual(normaliserReperes(undefined), REPERES_PAR_DEFAUT);
  assert.deepEqual(normaliserReperes({ semaine: -2, samedi: '8', fermeture: '25:00', actif: 'oui' }), REPERES_PAR_DEFAUT);
  assert.deepEqual(normaliserReperes({ actif: false, semaine: 4, samedi: 0, fermeture: '20:30' }), { actif: false, semaine: 4, samedi: 0, fermeture: '20:30' });
});
