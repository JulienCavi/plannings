import { heureVersMinutes } from './horaire.js';

/**
 * Repères du planning : de simples signaux visuels sur la ligne « Présents ». Ils ne bloquent
 * jamais rien et ne sortent pas sur l'aperçu équipe. Aucune notion de contrat, de pause ou
 * d'heures dues ici, volontairement.
 */
export const REPERES_PAR_DEFAUT = { actif: true, semaine: 5, samedi: 10, fermeture: '21:00' };

const DIMANCHE = 0;
const SAMEDI = 6;

/** Complète et assainit des repères lus en base ou dans un fichier (champ absent ou invalide → défaut). */
export function normaliserReperes(brut) {
  const entier = (valeur, defaut) => (Number.isInteger(valeur) && valeur >= 0 && valeur <= 99 ? valeur : defaut);
  return {
    actif: typeof brut?.actif === 'boolean' ? brut.actif : REPERES_PAR_DEFAUT.actif,
    semaine: entier(brut?.semaine, REPERES_PAR_DEFAUT.semaine),
    samedi: entier(brut?.samedi, REPERES_PAR_DEFAUT.samedi),
    fermeture: heureVersMinutes(brut?.fermeture) !== null ? brut.fermeture : REPERES_PAR_DEFAUT.fermeture,
  };
}

/** Vrai si ce créneau va jusqu'à l'heure de fermeture (un créneau qui passe minuit compte aussi). */
export function tientLaFermeture({ heureDebut, heureFin }, fermeture) {
  const debut = heureVersMinutes(heureDebut);
  const fin = heureVersMinutes(heureFin);
  if (debut === null || fin === null) return false;
  return fin < debut || fin >= heureVersMinutes(fermeture);
}

/**
 * Signaux d'une journée.
 * @param {number} jour 0 (dimanche) à 6 (samedi)
 * @param {Array<{heureDebut: string, heureFin: string}>} creneaux créneaux travaillés ce jour-là
 * @returns {{presents: number, manque: number, sansFermeture: boolean}} `manque` : nombre de
 *   personnes sous le minimum (0 si tout va bien). Rien n'est signalé le dimanche, ni un jour
 *   où personne ne travaille (magasin fermé, ou semaine pas encore remplie).
 */
export function signauxDuJour(jour, creneaux, reperes) {
  const presents = creneaux.length;
  if (!reperes.actif || jour === DIMANCHE || presents === 0) return { presents, manque: 0, sansFermeture: false };
  const minimum = jour === SAMEDI ? reperes.samedi : reperes.semaine;
  return {
    presents,
    manque: Math.max(0, minimum - presents),
    sansFermeture: !creneaux.some((c) => tientLaFermeture(c, reperes.fermeture)),
  };
}
