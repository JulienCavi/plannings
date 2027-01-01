export const formatCreneau = (debut, fin) => `${debut}–${fin}`;

/** Prénom seul, complété par le nom quand deux personnes de la liste ont le même. Rend une Map id → texte. */
export function nomsCourts(employes) {
  const compte = new Map();
  for (const { prenom } of employes) compte.set(prenom, (compte.get(prenom) ?? 0) + 1);
  return new Map(employes.map((e) => [e.id, compte.get(e.prenom) > 1 ? `${e.prenom} ${e.nom}`.trim() : e.prenom]));
}
