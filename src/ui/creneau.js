import { el } from './dom.js';
import { tientLaFermeture } from '../utils/reperes.js';

export const formatCreneau = (debut, fin) => `${debut}–${fin}`;

/**
 * Un créneau tel qu'il s'affiche à l'écran. Quand il tient la fermeture, `classe` allume la case et
 * l'heure de fin prend la couleur de la lampe.
 */
export function afficherCreneau(debut, fin, fermeture) {
  if (!tientLaFermeture({ heureDebut: debut, heureFin: fin }, fermeture)) return { classe: '', contenu: [formatCreneau(debut, fin)] };
  return { classe: ' case-fermeture', contenu: [`${debut}–`, el('span', { class: 'heure-fermeture', text: fin })] };
}

/** Prénom seul, complété par le nom quand deux personnes de la liste ont le même. Rend une Map id → texte. */
export function nomsCourts(employes) {
  const compte = new Map();
  for (const { prenom } of employes) compte.set(prenom, (compte.get(prenom) ?? 0) + 1);
  return new Map(employes.map((e) => [e.id, compte.get(e.prenom) > 1 ? `${e.prenom} ${e.nom}`.trim() : e.prenom]));
}
