import { db } from './database.js';
import { contenuCase, listerCasesSemaine, noterCreneaux, oublierCompteurCreneaux } from './cases.js';
import { assurerSemaine } from './semaines.js';

/** Semaines et cases de toute la base, lues une seule fois pour préparer un remplissage (voir utils/remplissage.js). */
export async function lirePourRemplissage() {
  const [semaines, cases] = await Promise.all([db.semaines.toArray(), db.cases.toArray()]);
  return { semaines, cases };
}

/**
 * Écrit les cases préparées par `preparerRemplissage` (tout ou rien, en une transaction).
 * Une case remplie entre-temps n'est pas écrasée.
 * @param {Array<{annee: number, numero: number, liste: object[]}>} semaines
 * @returns {Promise<{ecrites: object[], semainesCreees: number[]}>} de quoi annuler juste après
 */
export async function remplirSemaines(semaines) {
  const ecrites = [];
  const semainesCreees = [];
  await db.transaction('rw', db.semaines, db.cases, async () => {
    for (const { annee, numero, liste } of semaines) {
      const existait = await db.semaines.where('[annee+numeroSemaine]').equals([annee, numero]).count();
      const semaineId = await assurerSemaine(annee, numero);
      if (!existait) semainesCreees.push(semaineId);
      const prises = new Set((await listerCasesSemaine(semaineId)).map((c) => `${c.employeId}-${c.jour}`));
      const nouvelles = liste
        .filter((c) => !prises.has(`${c.employeId}-${c.jour}`))
        .map((c) => ({ semaineId, employeId: c.employeId, jour: c.jour, ...contenuCase(c) }));
      const ids = await db.cases.bulkAdd(nouvelles, { allKeys: true });
      nouvelles.forEach((c, i) => ecrites.push({ ...c, id: ids[i] }));
    }
  });
  await noterCreneaux(ecrites);
  return { ecrites, semainesCreees };
}

/**
 * Annule un remplissage : retire les cases écrites, sauf celles modifiées depuis, puis les
 * semaines créées pour l'occasion si elles sont redevenues vides.
 * @returns {Promise<number>} nombre de cases retirées
 */
export async function annulerRemplissage({ ecrites, semainesCreees }) {
  let retirees = 0;
  await db.transaction('rw', db.semaines, db.cases, async () => {
    const actuelles = await db.cases.bulkGet(ecrites.map((c) => c.id));
    const intactes = ecrites.filter((c, i) => {
      const a = actuelles[i];
      return a && a.statutId === c.statutId && a.heureDebut === c.heureDebut && a.heureFin === c.heureFin;
    });
    await db.cases.bulkDelete(intactes.map((c) => c.id));
    retirees = intactes.length;
    for (const id of semainesCreees) {
      const semaine = await db.semaines.get(id);
      const utilisee =
        !semaine || semaine.archivee || semaine.notes || semaine.retires?.length || semaine.ajoutes?.length || (await db.cases.where('semaineId').equals(id).count()) > 0;
      if (!utilisee) await db.semaines.delete(id);
    }
  });
  oublierCompteurCreneaux();
  return retirees;
}
