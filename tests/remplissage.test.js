import test from 'node:test';
import assert from 'node:assert/strict';
import { preparerRemplissage, semainesEntre } from '../src/utils/remplissage.js';

const travail = { statutId: 1, heureDebut: '12:30', heureFin: '20:00' };
const repos = { statutId: 2, heureDebut: null, heureFin: null };
const cinqJours = [null, travail, travail, travail, travail, repos, travail]; // 6 cases définies
const employes = [
  { id: 1, prenom: 'Un', debutCle: null, finCle: null, semaineType: cinqJours },
  { id: 2, prenom: 'Deux', debutCle: null, finCle: 202702, semaineType: cinqJours },
  { id: 3, prenom: 'Trois', debutCle: null, finCle: null, semaineType: Array(7).fill(null) },
];
const cp = (semaineId, employeId) => [0, 1, 2, 3, 4, 5, 6].map((jour) => ({ semaineId, employeId, jour, statutId: 3, heureDebut: null, heureFin: null }));

test('semainesEntre passe l’année et tolère une fin avant le début', () => {
  assert.deepEqual(semainesEntre({ annee: 2026, numero: 52 }, { annee: 2027, numero: 2 }).map((s) => `${s.annee}-${s.numero}`), ['2026-52', '2026-53', '2027-1', '2027-2']);
  assert.equal(semainesEntre({ annee: 2027, numero: 5 }, { annee: 2027, numero: 3 }).length, 1);
});

test('les congés saisis sont conservés, les semaines absentes sont prévues, les partis ignorés', () => {
  const semaines = [{ id: 10, annee: 2027, numeroSemaine: 2, retires: [], ajoutes: [] }, { id: 11, annee: 2027, numeroSemaine: 3, retires: [], ajoutes: [] }];
  const cibles = semainesEntre({ annee: 2027, numero: 2 }, { annee: 2027, numero: 4 });
  const plan = preparerRemplissage(cibles, { employes, semaines, cases: cp(11, 1) });
  // s2 : Un et Deux (12 cases) ; s3 : Un en CP, Deux parti → rien ; s4 (pas en base) : Un (6 cases).
  assert.deepEqual(plan.semaines.map((s) => [s.numero, s.liste.length]), [[2, 12], [4, 6]]);
  assert.equal(plan.aRemplir, 18);
  assert.equal(plan.conservees, 7);
});

test('semaine archivée, personne retirée ou décochée : non remplies', () => {
  const cible = [{ annee: 2027, numero: 2 }];
  const semaine = { id: 10, annee: 2027, numeroSemaine: 2, retires: [], ajoutes: [] };
  assert.deepEqual(preparerRemplissage(cible, { employes, semaines: [{ ...semaine, archivee: true }], cases: [] }), { semaines: [], aRemplir: 0, conservees: 0, archivees: 1 });
  assert.equal(preparerRemplissage(cible, { employes, semaines: [{ ...semaine, retires: [1] }], cases: [] }).aRemplir, 6);
  assert.equal(preparerRemplissage(cible, { employes, semaines: [semaine], cases: [], exclus: new Set([1, 2]) }).aRemplir, 0);
});
