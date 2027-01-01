/** « de Marc », « d’Alban » : le prénom précédé de « de », élidé devant une voyelle. */
export function dePrenom(prenom) {
  const premiere = prenom.trim().normalize('NFD').charAt(0);
  return /[aeiou]/i.test(premiere) ? `d’${prenom}` : `de ${prenom}`;
}
