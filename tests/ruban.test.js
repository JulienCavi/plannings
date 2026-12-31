import test from 'node:test';
import assert from 'node:assert/strict';
import { etatDeSemaine, moisDuRuban, semainesDuTrimestre } from '../src/utils/ruban.js';
import { REPERES_PAR_DEFAUT } from '../src/utils/reperes.js';

const numeros = (annee, numero) => semainesDuTrimestre(annee, numero).map((s) => s.numero);

test('trimestres : 13 semaines, et la 53e quand elle existe', () => {
  assert.deepEqual(numeros(2027, 1), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  assert.deepEqual(numeros(2027, 13), numeros(2027, 1));
  assert.equal(numeros(2027, 14)[0], 14);
  assert.equal(numeros(2027, 39).at(-1), 39);
  assert.equal(numeros(2026, 53).at(-1), 53);
  assert.equal(numeros(2027, 52).at(-1), 52);
});

test('le mois n’est écrit que lorsqu’il change', () => {
  assert.deepEqual(moisDuRuban(semainesDuTrimestre(2027, 4)), ['janv.', '', '', '', 'févr.', '', '', '', 'mars', '', '', '', '']);
});

const statutsParId = new Map([
  [1, { id: 1, code: 'TR', compteCommeTravail: true }],
  [3, { id: 3, code: 'CP', compteCommeTravail: false }],
]);
const effectif = Array.from({ length: 12 }, (_, i) => ({ employe: { id: i + 1 } }));
const contexte = { effectif, statutsParId, reperes: REPERES_PAR_DEFAUT, cleActuelle: 202653 };
const travail = (employeId, jour, heureFin = '21:00') => ({ employeId, jour, statutId: 1, heureDebut: '13:30', heureFin });
const conges = (employeId) => [0, 1, 2, 3, 4, 5, 6].map((jour) => ({ employeId, jour, statutId: 3, heureDebut: null, heureFin: null }));
const complete = effectif.flatMap(({ employe }) => [1, 2, 3, 4, 5, 6].map((jour) => travail(employe.id, jour)));
const semaine = { annee: 2027, numero: 4 };

test('une semaine de congés posés, ou à peine commencée, n’est pas remplie', () => {
  assert.deepEqual(etatDeSemaine(semaine, { ...contexte, cases: [] }), { remplie: false, signalee: false });
  assert.deepEqual(etatDeSemaine(semaine, { ...contexte, cases: effectif.flatMap((e) => conges(e.employe.id)) }), { remplie: false, signalee: false });
  assert.deepEqual(etatDeSemaine(semaine, { ...contexte, cases: [travail(1, 2)] }), { remplie: false, signalee: false });
});

test('une semaine remplie n’est signalée que si un jour sort des repères', () => {
  assert.deepEqual(etatDeSemaine(semaine, { ...contexte, cases: complete }), { remplie: true, signalee: false });
  const sansSoir = complete.map((c) => (c.jour === 2 ? travail(c.employeId, 2, '20:00') : c));
  assert.deepEqual(etatDeSemaine(semaine, { ...contexte, cases: sansSoir }), { remplie: true, signalee: true });
  assert.equal(etatDeSemaine(semaine, { ...contexte, cases: sansSoir, reperes: { ...REPERES_PAR_DEFAUT, actif: false } }).signalee, false);
});

test('une semaine passée n’est jamais signalée, une personne retirée ne compte pas', () => {
  const sansSoir = complete.map((c) => ({ ...c, heureFin: '20:00' }));
  assert.equal(etatDeSemaine({ annee: 2026, numero: 52 }, { ...contexte, cases: sansSoir }).signalee, false);
  const avecRetire = [...sansSoir, ...[1, 2, 3, 4, 5, 6].map((jour) => travail(99, jour))];
  assert.equal(etatDeSemaine(semaine, { ...contexte, cases: avecRetire }).signalee, true);
});
