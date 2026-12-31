/** Nom affiché à l'écran : « Congés » est plus parlant que « CP ». Les données et l'impression gardent « CP ». */
export const nomStatut = (statut) => (statut.code === 'CP' ? 'Congés' : statut.nom);

/** Le repos est le seul statut non travaillé qui n'est pas une absence. */
export const estRepos = (statut) => statut.code === 'R';

/** Congés, maladie, formation, férié : les jours dessinés en bande dans la grille. */
export const estAbsence = (statut) => Boolean(statut) && !statut.compteCommeTravail && !estRepos(statut);
