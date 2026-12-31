import { cleSemaine, semaineVoisine } from './semaine.js';
import { effectifVisible } from './effectif.js';

/** Cases de la semaine type d'un employé, sous la forme attendue par la couche db. */
export function casesDeSemaineType(employe) {
  return (employe.semaineType ?? [])
    .map((entree, jour) => entree && { employeId: employe.id, jour, ...entree })
    .filter(Boolean);
}

/** Liste des semaines de `debut` à `fin` incluses ; juste `debut` si `fin` est avant. */
export function semainesEntre(debut, fin) {
  const cleFin = cleSemaine(fin.annee, fin.numero);
  const liste = [debut];
  let courante = debut;
  while (cleSemaine(courante.annee, courante.numero) < cleFin) {
    courante = semaineVoisine(courante.annee, courante.numero, 1);
    liste.push(courante);
  }
  return liste;
}

/**
 * Prépare le remplissage de plusieurs semaines avec les semaines types, sans rien écrire.
 * Seules les cases vides sont proposées : congés, repos déplacés et horaires déjà saisis
 * restent tels quels. Les semaines archivées sont sautées, et l'effectif est celui de chaque
 * semaine (une personne partie ou retirée n'est pas remplie).
 *
 * @param {Array<{annee: number, numero: number}>} cibles
 * @param {{employes: object[], semaines: object[], cases: object[], exclus?: Set<number>}} donnees
 */
export function preparerRemplissage(cibles, { employes, semaines, cases, exclus = new Set() }) {
  const semaineParCle = new Map(semaines.map((s) => [cleSemaine(s.annee, s.numeroSemaine), s]));
  const casesParSemaine = new Map();
  for (const c of cases) {
    if (!casesParSemaine.has(c.semaineId)) casesParSemaine.set(c.semaineId, []);
    casesParSemaine.get(c.semaineId).push(c);
  }

  const plan = { semaines: [], aRemplir: 0, conservees: 0, archivees: 0 };
  for (const { annee, numero } of cibles) {
    const semaine = semaineParCle.get(cleSemaine(annee, numero));
    if (semaine?.archivee) {
      plan.archivees += 1;
      continue;
    }
    const existantes = (semaine && casesParSemaine.get(semaine.id)) ?? [];
    const prises = new Set(existantes.map((c) => `${c.employeId}-${c.jour}`));
    const concernes = effectifVisible(employes, annee, numero, semaine, existantes)
      .filter((e) => e.motif !== 'apres' && !exclus.has(e.employe.id))
      .map((e) => e.employe);
    const liste = concernes.flatMap(casesDeSemaineType).filter((c) => !prises.has(`${c.employeId}-${c.jour}`));
    const ids = new Set(concernes.map((e) => e.id));
    plan.conservees += existantes.filter((c) => ids.has(c.employeId)).length;
    plan.aRemplir += liste.length;
    if (liste.length > 0) plan.semaines.push({ annee, numero, liste });
  }
  return plan;
}
