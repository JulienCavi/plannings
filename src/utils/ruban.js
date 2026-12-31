import { cleSemaine, joursDeSemaine, semaineValide } from './semaine.js';
import { estTravaillee } from './horaire.js';
import { signauxDuJour } from './reperes.js';

const SEMAINES_PAR_TRIMESTRE = 13;
const MERCREDI = 3;

/** Les semaines du trimestre qui contient (annee, numero) : 1 à 13, 14 à 26, 27 à 39, 40 à 52 (ou 53). */
export function semainesDuTrimestre(annee, numero) {
  const trimestre = Math.min(3, Math.floor((numero - 1) / SEMAINES_PAR_TRIMESTRE));
  const premiere = trimestre * SEMAINES_PAR_TRIMESTRE + 1;
  const derniere = trimestre === 3 ? (semaineValide(annee, 53) ? 53 : 52) : premiere + SEMAINES_PAR_TRIMESTRE - 1;
  return Array.from({ length: derniere - premiere + 1 }, (_, i) => ({ annee, numero: premiere + i }));
}

/**
 * Mois à écrire sous chaque semaine : seulement à la première, puis à chaque changement de mois.
 * Une semaine appartient au mois de son mercredi, son jour du milieu.
 * @returns {string[]} « janv. », « févr. »…, ou '' quand le mois ne change pas
 */
export function moisDuRuban(semaines) {
  let precedent = null;
  return semaines.map(({ annee, numero }) => {
    const milieu = joursDeSemaine(annee, numero)[MERCREDI];
    const mois = milieu.getUTCMonth();
    if (mois === precedent) return '';
    precedent = mois;
    return milieu.toLocaleDateString('fr-FR', { month: 'short', timeZone: 'UTC' });
  });
}

/**
 * État d'une semaine dans le ruban.
 * - `remplie` : des gens travaillent, et la moitié de l'équipe au moins a quelque chose de saisi.
 *   Une semaine où seuls des congés sont posés n'est donc pas remplie.
 * - `signalee` : un jour au moins sort des repères. Jamais sur une semaine passée (il n'y a plus
 *   rien à y faire) ni sur une semaine pas encore remplie (elle le serait toujours).
 *
 * @param {{annee: number, numero: number}} semaine
 * @param {{effectif: object[], cases: Iterable<object>, statutsParId: Map, reperes: object, cleActuelle: number}} contexte
 *   `effectif` : sortie de `effectifVisible` ; les cases des autres personnes sont ignorées.
 */
export function etatDeSemaine({ annee, numero }, { effectif, cases, statutsParId, reperes, cleActuelle }) {
  const visibles = new Set(effectif.map((e) => e.employe.id));
  const saisis = new Set();
  const creneaux = Array.from({ length: 7 }, () => []);
  for (const c of cases) {
    if (!visibles.has(c.employeId)) continue;
    saisis.add(c.employeId);
    if (estTravaillee(c, statutsParId)) creneaux[c.jour].push(c);
  }
  const remplie = creneaux.some((c) => c.length > 0) && saisis.size * 2 >= visibles.size;
  const signalee =
    remplie &&
    cleSemaine(annee, numero) >= cleActuelle &&
    creneaux.some((liste, jour) => {
      const { manque, sansFermeture } = signauxDuJour(jour, liste, reperes);
      return manque > 0 || sansFermeture;
    });
  return { remplie, signalee };
}
