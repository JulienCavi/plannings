import { compterCreneaux } from './creneaux.js';

const SAMEDI = 6;
const JOURS_OUVRES = [1, 2, 3, 4, 5];

/** Jour de repos habituel (1 à 5) d'après la semaine type, ou `null` s'il n'y en a pas. */
export function jourDeRepos(employe, statutRepos) {
  return JOURS_OUVRES.find((jour) => employe.semaineType?.[jour]?.statutId === statutRepos.id) ?? null;
}

/**
 * Créneau le plus courant ce jour-là dans les semaines types de l'équipe : 13:30–21:00 un
 * lundi où tout le monde ferme, 12:30–20:00 un jour ordinaire. `null` si personne n'en a.
 */
export function creneauHabituelDuJour(employes, jour) {
  const compteur = compterCreneaux(employes.map((e) => e.semaineType?.[jour]).filter(Boolean));
  const [premier] = [...compteur.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (!premier) return null;
  const [heureDebut, heureFin] = premier[0].split('|');
  return { heureDebut, heureFin };
}

/**
 * Prépare l'échange « samedi contre jour de repos » pour une semaine.
 *
 * - `donner` : le samedi passe en repos et le jour de repos habituel devient travaillé.
 * - `reprendre` : les deux jours reviennent à la semaine type.
 *
 * Une absence (CP, maladie, formation, férié) n'est jamais écrasée : si le jour de repos
 * habituel en porte une, ou s'il est déjà travaillé, seul le samedi change.
 *
 * @param {object} employe
 * @param {(jour: number) => object|undefined} caseDuJour lecture d'une case de la semaine
 * @param {object[]} equipe employés de la semaine, pour trouver le créneau courant du jour
 * @returns {{action: 'donner'|'reprendre', cases: object[], jourRepos: number, creneau: object|null}|null}
 *   `null` si l'échange n'a pas de sens (pas de repos fixe, samedi non travaillé, absence le samedi)
 */
export function preparerEchangeSamedi(employe, caseDuJour, equipe, { statutTravail, statutRepos }) {
  const jourRepos = jourDeRepos(employe, statutRepos);
  if (jourRepos === null) return null;
  const samedi = caseDuJour(SAMEDI);
  const repos = caseDuJour(jourRepos);
  const caseRepos = (jour) => ({ employeId: employe.id, jour, statutId: statutRepos.id, heureDebut: null, heureFin: null });
  const caseTravail = (jour, { heureDebut, heureFin }) => ({ employeId: employe.id, jour, statutId: statutTravail.id, heureDebut, heureFin });

  if (samedi?.statutId === statutTravail.id) {
    const libre = !repos || repos.statutId === statutRepos.id;
    const creneau = libre ? creneauHabituelDuJour(equipe.filter((e) => e.id !== employe.id), jourRepos) : null;
    const cases = [caseRepos(SAMEDI)];
    if (creneau) cases.push(caseTravail(jourRepos, creneau));
    return { action: 'donner', cases, jourRepos, creneau };
  }

  const samediType = employe.semaineType?.[SAMEDI];
  if (samedi?.statutId === statutRepos.id && samediType?.statutId === statutTravail.id) {
    const cases = [caseTravail(SAMEDI, samediType)];
    if (repos?.statutId === statutTravail.id) cases.push(caseRepos(jourRepos));
    return { action: 'reprendre', cases, jourRepos, creneau: null };
  }
  return null;
}
