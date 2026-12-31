import test from 'node:test';
import assert from 'node:assert/strict';
import { creneauHabituelDuJour, jourDeRepos, preparerEchangeSamedi } from '../src/utils/samedi.js';

const TR = { id: 1, code: 'TR' };
const R = { id: 2, code: 'R' };
const statuts = { statutTravail: TR, statutRepos: R };
const travail = (heureDebut, heureFin) => ({ statutId: 1, heureDebut, heureFin });
const jour = travail('12:30', '20:00');
const soir = travail('13:30', '21:00');
const repos = { statutId: 2, heureDebut: null, heureFin: null };
const cp = { statutId: 3, heureDebut: null, heureFin: null };

// Dimanche → samedi. Le lundi, toute l'équipe finit à 21h.
const vendredi = { id: 1, semaineType: [null, soir, jour, jour, jour, repos, jour] };
const lundi = { id: 2, semaineType: [null, repos, jour, jour, jour, jour, jour] };
const autre = { id: 3, semaineType: [null, soir, soir, jour, repos, jour, soir] };
const partiel = { id: 4, semaineType: [null, soir, null, null, null, soir, soir] };
const equipe = [vendredi, lundi, autre, partiel];
const lire = (cases) => (j) => cases[j] ?? undefined;

test('donner un samedi : repos le samedi, jour de repos habituel travaillé', () => {
  const e = preparerEchangeSamedi(vendredi, lire(vendredi.semaineType), equipe, statuts);
  assert.equal(e.action, 'donner');
  assert.equal(e.jourRepos, 5);
  assert.deepEqual(e.cases, [
    { employeId: 1, jour: 6, statutId: 2, heureDebut: null, heureFin: null },
    { employeId: 1, jour: 5, statutId: 1, heureDebut: '12:30', heureFin: '20:00' },
  ]);
});

test('le lundi rendu prend le créneau du lundi, 21h pour tout le monde', () => {
  const e = preparerEchangeSamedi(lundi, lire(lundi.semaineType), equipe, statuts);
  assert.deepEqual(e.creneau, { heureDebut: '13:30', heureFin: '21:00' });
  assert.equal(creneauHabituelDuJour([], 1), null);
});

test('reprendre un samedi rend exactement la semaine de départ', () => {
  const semaine = [...vendredi.semaineType];
  for (const c of preparerEchangeSamedi(vendredi, lire(semaine), equipe, statuts).cases) semaine[c.jour] = c;
  const retour = preparerEchangeSamedi(vendredi, lire(semaine), equipe, statuts);
  assert.equal(retour.action, 'reprendre');
  for (const { jour: j, statutId, heureDebut, heureFin } of retour.cases) semaine[j] = { statutId, heureDebut, heureFin };
  assert.deepEqual(semaine, vendredi.semaineType);
});

test('une absence n’est jamais écrasée', () => {
  const semaine = [null, soir, jour, jour, jour, cp, jour];
  const e = preparerEchangeSamedi(vendredi, lire(semaine), equipe, statuts);
  assert.deepEqual(e.cases.map((c) => c.jour), [6]);
  assert.equal(preparerEchangeSamedi(vendredi, lire([null, cp, cp, cp, cp, cp, cp]), equipe, statuts), null);
});

test('pas d’échange pour qui n’a pas de repos fixe', () => {
  assert.equal(jourDeRepos(partiel, R), null);
  assert.equal(preparerEchangeSamedi(partiel, lire(partiel.semaineType), equipe, statuts), null);
  assert.equal(preparerEchangeSamedi({ id: 9, semaineType: null }, lire([]), equipe, statuts), null);
});
