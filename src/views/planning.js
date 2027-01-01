import {
  obtenirSemaine,
  assurerSemaine,
  toggleArchiveeSemaine,
  listerSemainesRenseignees,
  enregistrerNotes,
  retirerEmployeSemaine,
  reintegrerEmployeSemaine,
  ajouterEmployeSemaine,
  lireSemainesAvecCases,
} from '../db/semaines.js';
import {
  listerCasesSemaine,
  enregistrerCase,
  enregistrerCases,
  supprimerCase,
  supprimerCasesEmploye,
  dupliquerSemaine,
  restaurerCases,
  obtenirCompteurCreneaux,
} from '../db/cases.js';
import { lirePourRemplissage, remplirSemaines, annulerRemplissage } from '../db/remplissage.js';
import { listerEmployes } from '../db/employes.js';
import { listerStatuts } from '../db/statuts.js';
import { lireMeta, ecrireMeta } from '../db/meta.js';
import {
  NOMS_JOURS,
  semaineActuelle,
  semaineDepuisParams,
  joursDeSemaine,
  semaineVoisine,
  jourCivilUTC,
  cleSemaine,
  formatJourCourt,
  formatDateCourte,
  formatJourLong,
  formatPeriode,
} from '../utils/semaine.js';
import { analyserHeure, dureeHeures, formatHeures, estTravaillee, heureVersMinutes } from '../utils/horaire.js';
import { effectifVisible } from '../utils/effectif.js';
import { creneauxSuggeres } from '../utils/creneaux.js';
import { normaliserReperes, signauxDuJour, tientLaFermeture } from '../utils/reperes.js';
import { etatDeSemaine, moisDuRuban, semainesDuTrimestre } from '../utils/ruban.js';
import { nomStatut, estRepos, estAbsence } from '../utils/statuts.js';
import { preparerEchangeSamedi } from '../utils/samedi.js';
import { casesDeSemaineType, preparerRemplissage, semainesEntre } from '../utils/remplissage.js';
import { creerSauvegardeDifferee } from '../utils/differe.js';
import { el, bouton } from '../ui/dom.js';
import { ouvrirDialogue, ligneActions, confirmer } from '../ui/dialogue.js';
import { ouvrirFlottant, fermerFlottant, ouvrirMenu, clicVientDeFermer } from '../ui/flottant.js';
import { afficherCreneau, formatCreneau, nomsCourts } from '../ui/creneau.js';
import { notifier } from '../ui/toast.js';

/** Contenu de la dernière case copiée ; conservé d'une semaine à l'autre. */
let pressePapiers = null;

/** Nombre de semaines proposées au-delà de la semaine affichée pour un remplissage groupé (six mois). */
const SEMAINES_REMPLISSAGE = 26;

const cleCase = (employeId, jour) => `${employeId}-${jour}`;
const lienSemaine = ({ annee, numero }) => `#/planning?annee=${annee}&semaine=${numero}`;
const nomComplet = (employe) => `${employe.prenom} ${employe.nom}`.trim();

export async function afficher(conteneur, params) {
  const { annee, numero } = semaineDepuisParams(params);
  await dessiner(conteneur, annee, numero);
}

/**
 * Charge la semaine et (re)construit tout l'écran. Réservé à la navigation et aux actions
 * qui touchent plusieurs lignes : la saisie d'une case, elle, ne repeint que la case, le
 * total de la ligne et le pied de grille (voir `ecrireCase`).
 */
async function dessiner(conteneur, annee, numero) {
  fermerFlottant();
  const semaineExistante = await obtenirSemaine(annee, numero);
  const trimestre = semainesDuTrimestre(annee, numero);
  const [tousEmployes, statuts, listeCases, compteurCreneaux, pensebete, reperes, donneesTrimestre] = await Promise.all([
    listerEmployes(),
    listerStatuts(),
    semaineExistante ? listerCasesSemaine(semaineExistante.id) : [],
    obtenirCompteurCreneaux(),
    lireMeta('pensebete'),
    lireMeta('reperes'),
    lireSemainesAvecCases(trimestre),
  ]);

  const effectif = effectifVisible(tousEmployes, annee, numero, semaineExistante, listeCases);
  const idsVisibles = new Set(effectif.map((e) => e.employe.id));
  const idsRetires = new Set(semaineExistante?.retires ?? []);

  const vue = {
    annee,
    numero,
    semaine: semaineExistante ?? { id: null, annee, numeroSemaine: numero, archivee: false, notes: '' },
    jours: joursDeSemaine(annee, numero),
    statuts,
    statutsParId: new Map(statuts.map((s) => [s.id, s])),
    statutTravail: statuts.find((s) => s.compteCommeTravail),
    compteurCreneaux,
    pensebete: pensebete ?? '',
    reperes: normaliserReperes(reperes),
    tousEmployes,
    effectif,
    retires: tousEmployes.filter((e) => idsRetires.has(e.id)),
    candidatsAjout: tousEmployes.filter((e) => !idsVisibles.has(e.id) && !idsRetires.has(e.id)),
    // Seules les cases des personnes visibles comptent à l'écran (celles d'un employé retiré restent en base, masquées).
    cases: new Map(listeCases.filter((c) => idsVisibles.has(c.employeId)).map((c) => [cleCase(c.employeId, c.jour), c])),
    boutons: new Map(),
    totaux: new Map(),
    pied: null,
    trimestre,
    donneesTrimestre,
    lienRuban: null,
    rafraichir: () => dessiner(conteneur, annee, numero),
    /** Faux dès que l'on a changé d'écran : une annulation tardive ne doit pas repeindre par-dessus. */
    estAffichee: () => conteneur.isConnected,
  };
  let promesseId = null;
  /** Crée la ligne « semaine » en base si elle n'existe pas encore. À appeler avant tout vrai écrit. */
  vue.assurerSemaineId = async () => {
    promesseId ??= vue.semaine.id != null ? Promise.resolve(vue.semaine.id) : assurerSemaine(annee, numero);
    vue.semaine.id = await promesseId;
    return vue.semaine.id;
  };

  const page = el(
    'div',
    { class: 'page-planning' },
    construireEntete(vue),
    construireRuban(vue),
    vue.semaine.archivee && construireBandeauArchivee(vue),
    vue.cases.size === 0 && !vue.semaine.archivee && effectif.length > 0 && construireBandeauVide(vue),
    el('div', { class: 'plan', style: { '--lignes': Math.max(effectif.length, 1) } }, construireGrille(vue), construireBlocRetires(vue), construireNotes(vue))
  );
  conteneur.replaceChildren(page);
}

/* ---------- En-tête ---------- */

function construireEntete(vue) {
  const { annee, numero, semaine, jours } = vue;
  const actuelle = semaineActuelle();
  const estActuelle = actuelle.annee === annee && actuelle.numero === numero;

  // Les flèches passent avant le titre : elles ne bougent pas quand la longueur des dates change.
  const fleche = (delta, texte, libelle) =>
    el('a', {
      class: 'bouton bouton-carre',
      href: lienSemaine(semaineVoisine(annee, numero, delta)),
      text: texte,
      title: libelle,
      'aria-label': libelle,
      data: { focus: libelle },
    });
  const titre = el(
    'div',
    { class: 'titre-semaine' },
    el('div', { class: 'groupe-boutons' }, fleche(-1, '<', 'Semaine précédente'), fleche(1, '>', 'Semaine suivante')),
    el('h1', { text: `Semaine ${numero}` }),
    el('p', { text: formatPeriode(jours[0], jours[6]) }),
    estActuelle
      ? el('p', { class: 'mention-actuelle', text: 'en cours' })
      : el('a', { class: 'lien', href: lienSemaine(actuelle), text: 'aujourd’hui', title: `Revenir à la semaine en cours (semaine ${actuelle.numero})` })
  );

  const boutonPlus = el('button', {
    type: 'button',
    class: 'bouton bouton-carre',
    text: '...',
    title: 'Autres actions',
    'aria-label': 'Autres actions sur la semaine',
    'aria-haspopup': 'menu',
  });
  boutonPlus.addEventListener('click', () =>
    ouvrirMenu(boutonPlus, [
      { libelle: 'Ajouter quelqu’un à cette semaine', action: () => ouvrirDialogueAjouter(vue), desactive: semaine.archivee },
      { libelle: semaine.archivee ? 'Désarchiver la semaine' : 'Archiver la semaine', action: () => basculerArchivage(vue) },
    ])
  );

  const actions = el(
    'div',
    { class: 'groupe-boutons' },
    bouton('Semaines types', {
      disabled: semaine.archivee,
      title: 'Remplir cette semaine, ou plusieurs d’un coup, avec la semaine type de chacun',
      on: () => ouvrirDialogueRemplir(vue),
    }),
    bouton('Dupliquer', { disabled: semaine.archivee, on: () => ouvrirDialogueDupliquer(vue) }),
    el('a', { class: 'bouton bouton-accent', href: `#/export?annee=${annee}&semaine=${numero}`, text: 'Aperçu équipe' }),
    boutonPlus
  );

  return el('header', { class: 'entete-planning' }, titre, actions);
}

/* ---------- Ruban des semaines ---------- */

/**
 * Les semaines du trimestre, à portée de clic : pleine quand la semaine est remplie, en creux quand
 * elle reste à faire, avec un point rouge quand un jour sort des repères.
 */
function construireRuban(vue) {
  const mois = moisDuRuban(vue.trimestre);
  const actuelle = semaineActuelle();
  return el(
    'nav',
    { class: 'ruban', 'aria-label': 'Semaines du trimestre' },
    vue.trimestre.map((semaine, i) => {
      const affichee = semaine.numero === vue.numero;
      const enCours = semaine.annee === actuelle.annee && semaine.numero === actuelle.numero;
      const lien = el(
        'a',
        { href: lienSemaine(semaine), 'aria-current': affichee ? 'true' : null, data: { focus: `ruban-${i}` } },
        el('span', { class: 'ruban-numero' }, String(semaine.numero), mois[i] && el('span', { class: 'ruban-mois', text: mois[i] }))
      );
      if (enCours) lien.classList.add('ruban-en-cours');
      if (affichee) vue.lienRuban = lien;
      peindreSemaineRuban(vue, lien, semaine, enCours);
      return lien;
    })
  );
}

/** Met à jour l'état d'une semaine du ruban ; pour la semaine affichée, d'après la grille à l'écran. */
function peindreSemaineRuban(vue, lien, semaine, enCours) {
  const { annee, numero } = semaine;
  const affichee = numero === vue.numero;
  const { semaine: enBase, cases } = vue.donneesTrimestre.get(cleSemaine(annee, numero)) ?? { semaine: null, cases: [] };
  const actuelle = semaineActuelle();
  const { remplie, signalee } = etatDeSemaine(semaine, {
    effectif: affichee ? vue.effectif : effectifVisible(vue.tousEmployes, annee, numero, enBase, cases),
    cases: affichee ? vue.cases.values() : cases,
    statutsParId: vue.statutsParId,
    reperes: vue.reperes,
    cleActuelle: cleSemaine(actuelle.annee, actuelle.numero),
  });
  lien.classList.toggle('ruban-remplie', remplie);
  lien.classList.toggle('ruban-signalee', signalee);
  const jours = joursDeSemaine(annee, numero);
  const etat = [enCours && 'en cours', remplie ? 'remplie' : 'à remplir', signalee && 'un jour à regarder'].filter(Boolean).join(', ');
  lien.title = `${formatPeriode(jours[0], jours[6])} : ${etat}`;
  lien.setAttribute('aria-label', `Semaine ${numero}, ${etat}`);
}

async function basculerArchivage(vue) {
  const id = await vue.assurerSemaineId();
  await toggleArchiveeSemaine(id, !vue.semaine.archivee);
  vue.rafraichir();
}

function construireBandeauArchivee(vue) {
  return el(
    'div',
    { class: 'bandeau' },
    el('p', { text: 'Semaine archivée, en lecture seule.' }),
    bouton('Désarchiver', { on: () => basculerArchivage(vue) })
  );
}

function construireBandeauVide(vue) {
  const precedente = semaineVoisine(vue.annee, vue.numero, -1);
  const boutonPrecedente = bouton(`Dupliquer la semaine ${precedente.numero}`, { hidden: true });
  // Le raccourci n'apparaît que si la semaine précédente contient réellement des horaires.
  obtenirSemaine(precedente.annee, precedente.numero).then(async (source) => {
    if (!source || (await listerCasesSemaine(source.id)).length === 0) return;
    boutonPrecedente.hidden = false;
    boutonPrecedente.addEventListener('click', () => executerDuplication(vue, source.id, false));
  });
  return el(
    'div',
    { class: 'bandeau' },
    el('p', { text: 'Cette semaine est vide.' }),
    el(
      'div',
      { class: 'groupe-boutons' },
      bouton('Remplir avec les semaines types', { variante: 'accent', on: () => remplirCetteSemaine(vue) }),
      boutonPrecedente,
      bouton('Dupliquer une autre semaine', { on: () => ouvrirDialogueDupliquer(vue) })
    )
  );
}

/* ---------- Grille ---------- */

function construireGrille(vue) {
  const { effectif, jours, semaine } = vue;

  if (effectif.length === 0) {
    return el(
      'div',
      { class: 'etat-vide' },
      el('p', { text: 'Personne ne figure sur cette semaine.' }),
      el('p', { class: 'etat-vide-sous-texte' }, el('a', { href: '#/employes', text: 'Ajouter des employés' }), ' pour commencer à planifier.')
    );
  }

  const aujourdhui = jourCivilUTC().getTime();
  const estAujourdhui = jours.map((j) => j.getTime() === aujourdhui);
  const noms = nomsCourts(effectif.map((e) => e.employe));

  const entete = el(
    'tr',
    {},
    el('th', { class: 'col-employe', scope: 'col', text: 'Équipe' }),
    jours.map((date, jour) =>
      el(
        'th',
        {
          class: estAujourdhui[jour] ? 'col-jour col-aujourdhui' : 'col-jour',
          scope: 'col',
          title: `${NOMS_JOURS[jour]} ${formatDateCourte(date)}${estAujourdhui[jour] ? ', aujourd’hui' : ''}`,
        },
        `${formatJourCourt(date)} `,
        el('span', { class: 'jour-numero', text: String(date.getUTCDate()) })
      )
    ),
    el('th', { class: 'col-total', scope: 'col', text: 'Total' })
  );

  const corps = el('tbody');
  for (const { employe, motif } of effectif) {
    const cellules = [];
    for (let jour = 0; jour < 7; jour++) {
      const boutonCase = el('button', { type: 'button', class: 'case', disabled: semaine.archivee });
      boutonCase.addEventListener('click', () => ouvrirEditeur(vue, boutonCase, employe, jour));
      vue.boutons.set(cleCase(employe.id, jour), boutonCase);
      cellules.push(el('td', {}, boutonCase));
    }
    peindreLigne(vue, employe);
    const total = el('td', { class: 'col-total' });
    vue.totaux.set(employe.id, total);

    corps.append(
      el('tr', { class: motif === 'apres' ? 'ligne-partie' : '' }, construireCelluleEmploye(vue, employe, motif, noms.get(employe.id)), cellules, total)
    );
    peindreTotalLigne(vue, employe.id);
  }

  const cellulesJours = () => Array.from({ length: 7 }, () => el('td'));
  vue.pied = { presents: cellulesJours(), fermeture: cellulesJours(), total: el('td', { class: 'col-total' }) };
  const heureFermeture = formatHeures(heureVersMinutes(vue.reperes.fermeture) / 60);
  const pied = el(
    'tfoot',
    {},
    el('tr', { class: 'pied-presents' }, el('th', { scope: 'row', text: 'Présents' }), vue.pied.presents, vue.pied.total),
    el('tr', { class: 'pied-fermeture' }, el('th', { scope: 'row', text: `À ${heureFermeture}` }), vue.pied.fermeture, el('td'))
  );
  peindrePied(vue);

  return el('div', { class: 'cadre-grille' }, el('table', { class: 'grille' }, el('thead', {}, entete), corps, pied));
}

/** Cellule du prénom : elle ouvre le menu des actions de la personne sur cette semaine. */
function construireCelluleEmploye(vue, employe, motif, nom) {
  const mention =
    motif === 'apres'
      ? { texte: 'parti', titre: 'Ne fait plus partie de l’équipe, affiché parce qu’il a des horaires cette semaine' }
      : motif === 'avant' && { texte: 'ajouté', titre: 'Ajouté à cette semaine avant son arrivée dans l’équipe' };
  const contenu = [
    el('span', { class: 'personne-nom', text: nom }),
    mention && el('span', { class: 'personne-mention', text: mention.texte, title: mention.titre }),
  ];
  const cellule = (enfant) => el('th', { class: 'col-employe', scope: 'row' }, enfant);
  if (vue.semaine.archivee) return cellule(el('div', { class: 'personne', title: nomComplet(employe) }, contenu));

  const aSemaineType = Array.isArray(employe.semaineType) && employe.semaineType.some(Boolean);
  const aDesCases = () => [0, 1, 2, 3, 4, 5, 6].some((jour) => vue.cases.has(cleCase(employe.id, jour)));
  const boutonMenu = el(
    'button',
    {
      type: 'button',
      class: 'personne',
      title: `${nomComplet(employe)} : actions sur la semaine`,
      'aria-label': `${nom}${mention ? `, ${mention.texte}` : ''} : actions sur la semaine`,
      'aria-haspopup': 'menu',
    },
    contenu,
    el('span', { class: 'personne-plus', 'aria-hidden': 'true', text: '...' })
  );
  boutonMenu.addEventListener('click', () => {
    const echange = calculerEchangeSamedi(vue, employe);
    ouvrirMenu(
      boutonMenu,
      [
        echange && {
          libelle: echange.action === 'donner' ? 'Donner son samedi' : 'Reprendre son samedi',
          detail: decrireEchange(vue, echange),
          action: () => echangerSamedi(vue, employe, echange),
        },
        { libelle: 'Appliquer sa semaine type', action: () => appliquerSemaineType(vue, employe), desactive: !aSemaineType },
        { libelle: 'Semaine entière en absence', action: () => ouvrirDialogueAbsence(vue, employe) },
        { libelle: 'Vider sa semaine', action: () => viderSemaineEmploye(vue, employe), desactive: !aDesCases() },
        { libelle: 'Retirer de cette semaine', action: () => retirerDeLaSemaine(vue, employe) },
      ].filter(Boolean),
      { titre: nom }
    );
  });
  return cellule(boutonMenu);
}

/** Dit en une ligne ce que l'échange va changer, avant de cliquer. */
function decrireEchange(vue, { action, jourRepos, creneau }) {
  const date = (jour) => vue.jours[jour].getUTCDate();
  const jour = `${NOMS_JOURS[jourRepos].toLowerCase()} ${date(jourRepos)}`;
  if (action === 'reprendre') return `Travaille samedi ${date(6)}, retrouve son repos du ${jour}`;
  return creneau
    ? `Repos samedi ${date(6)}, travaille ${jour}, ${formatCreneau(creneau.heureDebut, creneau.heureFin)}`
    : `Repos samedi ${date(6)}, son ${jour} ne change pas`;
}

/**
 * Met à jour l'apparence des sept cases d'une personne d'après `vue.cases`. Toute la ligne est
 * repeinte : des jours d'absence qui se suivent forment une seule bande, nommée une seule fois.
 */
function peindreLigne(vue, employe) {
  let absencePrecedente = null;
  for (let jour = 0; jour < 7; jour++) {
    const boutonCase = vue.boutons.get(cleCase(employe.id, jour));
    const c = vue.cases.get(cleCase(employe.id, jour));
    const statut = c && vue.statutsParId.get(c.statutId);
    let texte = '';
    let contenu = [];
    let classe = 'case case-vide';
    if (estTravaillee(c, vue.statutsParId)) {
      texte = formatCreneau(c.heureDebut, c.heureFin);
      const creneau = afficherCreneau(c.heureDebut, c.heureFin, vue.reperes.fermeture);
      contenu = creneau.contenu;
      classe = `case case-travail${creneau.classe}`;
    } else if (statut) {
      texte = nomStatut(statut);
      contenu = estAbsence(statut) && absencePrecedente === statut.id ? [] : [texte];
      classe = estAbsence(statut) ? 'case case-absence' : 'case case-repos';
    }
    absencePrecedente = estAbsence(statut) ? statut.id : null;
    boutonCase.className = classe;
    boutonCase.replaceChildren(...contenu);
    boutonCase.setAttribute('aria-label', `${employe.prenom}, ${NOMS_JOURS[jour].toLowerCase()} : ${texte || 'vide'}`);
  }
}

function peindreTotalLigne(vue, employeId) {
  let total = 0;
  for (let jour = 0; jour < 7; jour++) {
    const c = vue.cases.get(cleCase(employeId, jour));
    if (estTravaillee(c, vue.statutsParId)) total += dureeHeures(c.heureDebut, c.heureFin);
  }
  const cellule = vue.totaux.get(employeId);
  cellule.textContent = total > 0 ? formatHeures(total) : '';
}

/**
 * Pied de grille : combien de personnes travaillent chaque jour, combien tiennent la fermeture, et
 * le total d'heures de l'équipe. Un jour sous le minimum, ou sans personne à la fermeture, passe en
 * rouge, sans rien bloquer.
 */
function peindrePied(vue) {
  if (!vue.pied) return;
  const creneaux = Array.from({ length: 7 }, () => []);
  let heures = 0;
  for (const c of vue.cases.values()) {
    if (!estTravaillee(c, vue.statutsParId)) continue;
    creneaux[c.jour].push(c);
    heures += dureeHeures(c.heureDebut, c.heureFin);
  }
  const nombre = (n) => el('span', { class: 'pied-nombre', text: n > 0 ? String(n) : '' });
  const signal = (texte) => el('span', { class: 'pied-nombre pied-signal', text: texte });
  for (let jour = 0; jour < 7; jour++) {
    const { presents, manque, sansFermeture } = signauxDuJour(jour, creneaux[jour], vue.reperes);
    const soir = creneaux[jour].filter((c) => tientLaFermeture(c, vue.reperes.fermeture)).length;
    const nom = NOMS_JOURS[jour];
    const cellulePresents = vue.pied.presents[jour];
    cellulePresents.replaceChildren(manque > 0 ? signal(`${presents} sur ${presents + manque}`) : nombre(presents));
    cellulePresents.title = manque > 0 ? `${nom} : ${presents} présents pour un minimum de ${presents + manque}` : '';
    const celluleFermeture = vue.pied.fermeture[jour];
    celluleFermeture.replaceChildren(sansFermeture ? signal('personne') : nombre(soir));
    celluleFermeture.title = sansFermeture ? `${nom} : personne ne finit à ${formatHeures(heureVersMinutes(vue.reperes.fermeture) / 60)}` : '';
  }
  vue.pied.total.textContent = heures > 0 ? formatHeures(heures) : '';
}

/**
 * Enregistre (ou efface, si `contenu` est `null`) la case d'un employé, puis ne repeint que
 * ce qui a changé. L'écran entier n'est reconstruit que si la semaine vient de passer de
 * vide à renseignée (ou l'inverse), ou si la ligne d'une personne hors période n'a plus de
 * raison d'être affichée.
 */
async function ecrireCase(vue, employe, jour, contenu) {
  const id = await vue.assurerSemaineId();
  const cle = cleCase(employe.id, jour);
  const etaitVide = vue.cases.size === 0;
  if (contenu) {
    await enregistrerCase(id, employe.id, jour, contenu);
    vue.cases.set(cle, { semaineId: id, employeId: employe.id, jour, ...contenu });
  } else {
    await supprimerCase(id, employe.id, jour);
    vue.cases.delete(cle);
  }
  const horsPeriode = vue.effectif.find((e) => e.employe.id === employe.id)?.horsEffectif;
  if (etaitVide !== (vue.cases.size === 0) || (!contenu && horsPeriode)) {
    await vue.rafraichir();
    return;
  }
  peindreLigne(vue, employe);
  peindreTotalLigne(vue, employe.id);
  peindrePied(vue);
  const actuelle = semaineActuelle();
  const { annee, numero } = vue;
  peindreSemaineRuban(vue, vue.lienRuban, { annee, numero }, annee === actuelle.annee && numero === actuelle.numero);
}

/* ---------- Bulle de saisie d'une case ---------- */

/**
 * Ouvre la bulle de saisie d'une case. Les créneaux en un clic et les statuts enregistrent
 * immédiatement ; les deux champs d'heure ne sont enregistrés qu'à la validation (Entrée,
 * bouton OK, ou clic en dehors si les deux heures sont valides). Échap annule.
 */
function ouvrirEditeur(vue, boutonCase, employe, jour) {
  if (clicVientDeFermer(boutonCase)) return;
  const actuelle = vue.cases.get(cleCase(employe.id, jour));
  const estTravail = estTravaillee(actuelle, vue.statutsParId);
  let termine = false;

  const enregistrer = async (contenu) => {
    termine = true;
    fermerFlottant('action');
    await ecrireCase(vue, employe, jour, contenu);
    vue.boutons.get(cleCase(employe.id, jour))?.focus();
  };

  // Créneaux en un clic : l'habituel de la personne ce jour-là, puis les plus fréquents.
  const suggestions = creneauxSuggeres(vue.compteurCreneaux, employe.semaineType?.[jour]);
  const rapides = el(
    'div',
    { class: 'editeur-rapides' },
    suggestions.map(({ debut, fin, habituel }) => {
      const { classe, contenu } = afficherCreneau(debut, fin, vue.reperes.fermeture);
      return el(
        'button',
        {
          type: 'button',
          class: `creneau-rapide${habituel ? ' creneau-habituel' : ''}${classe}`,
          title: habituel ? `Créneau habituel de ${employe.prenom} le ${NOMS_JOURS[jour].toLowerCase()}` : null,
          'aria-label': formatCreneau(debut, fin),
          'aria-pressed': String(estTravail && actuelle.heureDebut === debut && actuelle.heureFin === fin),
          on: { click: () => enregistrer({ statutId: vue.statutTravail.id, heureDebut: debut, heureFin: fin }) },
        },
        contenu
      );
    })
  );

  const champ = (libelle, valeur) =>
    el('input', {
      type: 'text',
      class: 'champ-heure',
      inputMode: 'numeric',
      autocomplete: 'off',
      placeholder: '13h30',
      maxLength: 5,
      value: valeur ?? '',
      'aria-label': libelle,
    });
  const champDebut = champ('Heure de début', estTravail ? actuelle.heureDebut : '');
  const champFin = champ('Heure de fin', estTravail ? actuelle.heureFin : '');
  const duree = el('span', { class: 'editeur-duree', 'aria-live': 'polite' });

  /** Rend le créneau saisi s'il est complet et valide, sinon `null`. */
  const lireCreneau = () => {
    const heureDebut = analyserHeure(champDebut.value);
    const heureFin = analyserHeure(champFin.value);
    return heureDebut && heureFin && heureDebut !== heureFin ? { heureDebut, heureFin } : null;
  };
  const majDuree = () => {
    const creneau = lireCreneau();
    duree.textContent = creneau ? formatHeures(dureeHeures(creneau.heureDebut, creneau.heureFin)) : '';
    for (const c of [champDebut, champFin]) c.removeAttribute('aria-invalid');
  };
  const valider = () => {
    const creneau = lireCreneau();
    if (creneau) return enregistrer({ statutId: vue.statutTravail.id, ...creneau });
    const debutValide = analyserHeure(champDebut.value);
    const fautif = !debutValide ? champDebut : champFin;
    fautif.setAttribute('aria-invalid', 'true');
    fautif.focus();
    fautif.select();
  };

  champDebut.addEventListener('input', (evt) => {
    majDuree();
    // Heure de début complète (« 1330 », « 13h30 ») : on passe seul au champ de fin.
    if (evt.inputType?.startsWith('insert') && /^(\d{4}|\d{1,2}[h:.,]\d{2})$/.test(champDebut.value.trim())) {
      champFin.focus();
      champFin.select();
    }
  });
  champFin.addEventListener('input', majDuree);
  for (const c of [champDebut, champFin]) {
    c.addEventListener('focus', () => c.select());
    c.addEventListener('keydown', (evt) => {
      if (evt.key === 'Enter') {
        evt.preventDefault();
        valider();
      }
    });
  }

  const horaire = el(
    'div',
    { class: 'editeur-horaire' },
    champDebut,
    el('span', { text: 'à' }),
    champFin,
    duree,
    el('button', { type: 'button', class: 'bouton bouton-accent', text: 'OK', on: { click: valider } })
  );

  const statuts = el(
    'div',
    { class: 'editeur-statuts' },
    vue.statuts
      .filter((s) => !s.compteCommeTravail)
      .map((statut) =>
        el('button', {
          type: 'button',
          class: 'bouton-texte',
          text: nomStatut(statut),
          'aria-pressed': String(!estTravail && actuelle?.statutId === statut.id),
          on: { click: () => enregistrer({ statutId: statut.id, heureDebut: null, heureFin: null }) },
        })
      )
  );

  const contenuPressePapiers =
    pressePapiers &&
    (pressePapiers.heureDebut
      ? formatCreneau(pressePapiers.heureDebut, pressePapiers.heureFin)
      : vue.statutsParId.has(pressePapiers.statutId) && nomStatut(vue.statutsParId.get(pressePapiers.statutId)));
  const actions = el(
    'div',
    { class: 'editeur-actions' },
    el('button', { type: 'button', class: 'bouton-texte', text: 'Vider', disabled: !actuelle, on: { click: () => enregistrer(null) } }),
    el('button', {
      type: 'button',
      class: 'bouton-texte',
      text: 'Copier',
      disabled: !actuelle,
      on: {
        click: () => {
          pressePapiers = { statutId: actuelle.statutId, heureDebut: actuelle.heureDebut, heureFin: actuelle.heureFin };
          termine = true;
          fermerFlottant('action');
          notifier('Case copiée.');
        },
      },
    }),
    el('button', {
      type: 'button',
      class: 'bouton-texte',
      text: contenuPressePapiers ? `Coller ${contenuPressePapiers}` : 'Coller',
      disabled: !contenuPressePapiers,
      on: { click: () => enregistrer({ ...pressePapiers }) },
    })
  );

  const bulle = el(
    'div',
    { class: 'editeur', role: 'dialog', 'aria-label': `${employe.prenom}, ${NOMS_JOURS[jour].toLowerCase()}` },
    el('p', { class: 'editeur-titre' }, employe.prenom, el('span', { text: ` ${formatJourLong(vue.jours[jour])}` })),
    suggestions.length > 0 && rapides,
    horaire,
    statuts,
    actions
  );

  ouvrirFlottant(boutonCase, bulle, {
    onFermer: (raison) => {
      // Clic en dehors avec deux heures valides et modifiées : on enregistre plutôt que de perdre la saisie.
      if (termine || raison !== 'exterieur') return;
      const creneau = lireCreneau();
      const inchange = estTravail && creneau?.heureDebut === actuelle.heureDebut && creneau?.heureFin === actuelle.heureFin;
      if (creneau && !inchange) ecrireCase(vue, employe, jour, { statutId: vue.statutTravail.id, ...creneau });
    },
  });
  majDuree();
  champDebut.focus();
}

/* ---------- Actions sur une ligne ---------- */

/** Échange « samedi contre jour de repos » possible cette semaine pour cette personne, ou `null`. */
function calculerEchangeSamedi(vue, employe) {
  return preparerEchangeSamedi(
    employe,
    (jour) => vue.cases.get(cleCase(employe.id, jour)),
    vue.effectif.map((e) => e.employe),
    { statutTravail: vue.statutTravail, statutRepos: vue.statuts.find(estRepos) }
  );
}

/** Donne (ou reprend) le samedi d'une personne en une seule action, annulable juste après. */
async function echangerSamedi(vue, employe, { action, cases, jourRepos, creneau }) {
  const id = await vue.assurerSemaineId();
  const avant = cases.map(({ employeId, jour }) => {
    const c = vue.cases.get(cleCase(employeId, jour));
    return { employeId, jour, contenu: c ? { statutId: c.statutId, heureDebut: c.heureDebut, heureFin: c.heureFin } : null };
  });
  await enregistrerCases(id, cases);
  await vue.rafraichir();
  const jour = `${NOMS_JOURS[jourRepos].toLowerCase()} ${formatDateCourte(vue.jours[jourRepos])}`;
  let texte = `Samedi repris : ${employe.prenom} retrouve sa semaine type.`;
  if (action === 'donner') {
    texte = creneau
      ? `Samedi donné à ${employe.prenom}. En échange : ${jour}, ${formatCreneau(creneau.heureDebut, creneau.heureFin)}.`
      : `Samedi donné à ${employe.prenom}. Son ${jour} n’a pas été modifié.`;
  }
  notifier(texte, {
    annuler: async () => {
      await restaurerCases(id, avant);
      if (vue.estAffichee()) await vue.rafraichir();
    },
  });
}

/** Applique la semaine type de l'employé aux jours qu'elle définit ; les autres jours ne bougent pas. */
async function appliquerSemaineType(vue, employe) {
  const aDejaDesCases = [0, 1, 2, 3, 4, 5, 6].some((jour) => vue.cases.has(cleCase(employe.id, jour)));
  if (aDejaDesCases) {
    const ok = await confirmer({
      titre: `Appliquer la semaine type de ${employe.prenom} ?`,
      texte: 'Les jours définis dans sa semaine type remplacent ce qui est déjà saisi pour lui cette semaine. Les autres jours ne changent pas.',
      libelle: 'Appliquer',
    });
    if (!ok) return;
  }
  const id = await vue.assurerSemaineId();
  await enregistrerCases(id, casesDeSemaineType(employe));
  vue.rafraichir();
}

/** Boîte « Semaine entière en absence » : un statut, des jours cochés, une seule validation. */
async function ouvrirDialogueAbsence(vue, employe) {
  const absences = vue.statuts.filter(estAbsence);
  const choix = await ouvrirDialogue(`Absence de ${employe.prenom} sur la semaine ${vue.numero}`, (fermer) => {
    const selectStatut = el('select', { name: 'statut' }, absences.map((s) => el('option', { value: String(s.id), text: nomStatut(s) })));
    const cases = NOMS_JOURS.map((nom, jour) => ({
      jour,
      champ: el('input', { type: 'checkbox', checked: true }),
      libelle: `${nom.slice(0, 3).toLowerCase()}. ${formatDateCourte(vue.jours[jour])}`,
    }));
    return el(
      'form',
      {
        method: 'dialog',
        class: 'formulaire',
        on: {
          submit: (evt) => {
            evt.preventDefault();
            fermer({ statutId: Number(selectStatut.value), jours: cases.filter((c) => c.champ.checked).map((c) => c.jour) });
          },
        },
      },
      el('label', {}, 'Motif', selectStatut),
      el('fieldset', { class: 'jours-a-cocher' }, el('legend', { text: 'Jours concernés' }), cases.map((c) => el('label', { class: 'coche' }, c.champ, c.libelle))),
      el('p', { class: 'aide', text: 'Les jours cochés remplacent ce qui est déjà saisi pour ces jours-là.' }),
      ligneActions(bouton('Annuler', { on: () => fermer() }), bouton('Appliquer', { variante: 'accent', type: 'submit' }))
    );
  });
  if (!choix || choix.jours.length === 0) return;
  const id = await vue.assurerSemaineId();
  await enregistrerCases(id, choix.jours.map((jour) => ({ employeId: employe.id, jour, statutId: choix.statutId, heureDebut: null, heureFin: null })));
  vue.rafraichir();
}

async function viderSemaineEmploye(vue, employe) {
  const ok = await confirmer({
    titre: `Vider la semaine de ${employe.prenom} ?`,
    texte: 'Toutes ses cases de cette semaine sont effacées.',
    libelle: 'Vider',
    danger: true,
  });
  if (!ok) return;
  await supprimerCasesEmploye(await vue.assurerSemaineId(), employe.id);
  vue.rafraichir();
}

/** Retire l'employé de l'effectif de la semaine affichée. Confirme si des horaires seraient masqués. */
async function retirerDeLaSemaine(vue, employe) {
  const aDesCases = [0, 1, 2, 3, 4, 5, 6].some((jour) => vue.cases.has(cleCase(employe.id, jour)));
  if (aDesCases) {
    const ok = await confirmer({
      titre: `Retirer ${employe.prenom} de cette semaine ?`,
      texte: 'Ses horaires déjà saisis cette semaine sont conservés, pas supprimés : ils réapparaissent si vous le réintégrez.',
      libelle: 'Retirer',
      danger: true,
    });
    if (!ok) return;
  }
  await retirerEmployeSemaine(await vue.assurerSemaineId(), employe.id);
  vue.rafraichir();
}

function construireBlocRetires(vue) {
  if (vue.retires.length === 0) return null;
  return el(
    'section',
    { class: 'bloc-retires' },
    el('h2', { text: 'Retirés de cette semaine' }),
    el(
      'ul',
      {},
      vue.retires.map((employe) =>
        el(
          'li',
          {},
          nomComplet(employe),
          !vue.semaine.archivee &&
            el('button', {
              type: 'button',
              class: 'bouton-texte',
              text: 'Réintégrer',
              on: {
                click: async () => {
                  await reintegrerEmployeSemaine(vue.semaine.id, employe.id);
                  vue.rafraichir();
                },
              },
            })
        )
      )
    )
  );
}

/* ---------- Actions sur la semaine ---------- */

const pluriel = (n, mot) => `${n.toLocaleString('fr-FR')} ${mot}${n > 1 ? 's' : ''}`;

/** Écrit un remplissage préparé, repeint l'écran et propose d'annuler. */
async function executerRemplissage(vue, plan) {
  const trace = await remplirSemaines(plan.semaines);
  await vue.rafraichir();
  const n = trace.ecrites.length;
  if (n === 0) {
    notifier('Aucune case à compléter.');
    return;
  }
  const ou = plan.semaines.length > 1 ? ` sur ${plan.semaines.length} semaines` : '';
  notifier(`${pluriel(n, 'case')} ${n > 1 ? 'remplies' : 'remplie'}${ou}.`, {
    annuler: async () => {
      await annulerRemplissage(trace);
      if (vue.estAffichee()) await vue.rafraichir();
      notifier('Remplissage annulé.');
    },
  });
}

/** Raccourci d'une semaine vide : la remplit tout de suite avec les semaines types. */
async function remplirCetteSemaine(vue) {
  const cibles = [{ annee: vue.annee, numero: vue.numero }];
  const plan = preparerRemplissage(cibles, { employes: vue.tousEmployes, ...(await lirePourRemplissage()) });
  if (plan.aRemplir === 0) {
    notifier('Personne n’a encore de semaine type. Elles se définissent dans l’onglet Employés.');
    return;
  }
  await executerRemplissage(vue, plan);
}

/**
 * Boîte « Semaines types » : remplit la semaine affichée, ou toutes celles jusqu'à la semaine
 * choisie. Les cases déjà saisies (congés, repos déplacés…) sont toujours conservées, sauf si
 * l'on demande explicitement de les remplacer, ce qui n'est possible que sur une seule semaine.
 */
async function ouvrirDialogueRemplir(vue) {
  const debut = { annee: vue.annee, numero: vue.numero };
  const donnees = { employes: vue.tousEmployes, ...(await lirePourRemplissage()) };
  const fins = [debut];
  for (let i = 0; i < SEMAINES_REMPLISSAGE; i++) fins.push(semaineVoisine(fins.at(-1).annee, fins.at(-1).numero, 1));
  const avecType = vue.tousEmployes.filter((e) => casesDeSemaineType(e).length > 0);
  const preparer = (indexFin, exclus) => preparerRemplissage(semainesEntre(debut, fins[indexFin]), { ...donnees, exclus });
  // Seules les personnes présentes sur au moins une des semaines possibles sont proposées.
  const proposables = new Set(preparer(fins.length - 1, new Set()).semaines.flatMap((s) => s.liste.map((c) => c.employeId)));
  const personnes = avecType.filter((e) => proposables.has(e.id) || vue.effectif.some((v) => v.employe.id === e.id && v.motif !== 'apres'));
  if (personnes.length === 0) {
    notifier('Personne n’a encore de semaine type. Elles se définissent dans l’onglet Employés.');
    return;
  }

  const choix = await ouvrirDialogue('Remplir avec les semaines types', (fermer) => {
    const selectFin = el(
      'select',
      { name: 'fin' },
      fins.map((s, i) => {
        const jours = joursDeSemaine(s.annee, s.numero);
        return el('option', { value: String(i), text: i === 0 ? `Semaine ${s.numero} seulement` : `Semaine ${s.numero} (${formatPeriode(jours[0], jours[6])})` });
      })
    );
    const coches = personnes.map((employe) => ({ employe, champ: el('input', { type: 'checkbox', checked: true }) }));
    const compteur = el('summary', {});
    const cocheRemplacer = el('input', { type: 'checkbox' });
    const ligneRemplacer = el('label', { class: 'coche' }, cocheRemplacer, 'Remplacer aussi ce qui est déjà saisi');
    const bilan = el('p', { class: 'aide', role: 'status' });
    const boutonRemplir = bouton('Remplir', { variante: 'accent', type: 'submit' });
    let plan = null;

    const exclus = () => new Set(coches.filter((c) => !c.champ.checked).map((c) => c.employe.id));
    const maj = () => {
      const index = Number(selectFin.value);
      plan = preparer(index, exclus());
      const seule = index === 0;
      ligneRemplacer.hidden = !seule || vue.cases.size === 0;
      const remplace = !ligneRemplacer.hidden && cocheRemplacer.checked;
      const nb = coches.filter((c) => c.champ.checked).length;
      compteur.textContent = nb === coches.length ? `Toute l’équipe (${nb})` : `${pluriel(nb, 'personne')} sur ${coches.length}`;
      const conserve = plan.conservees > 0 ? ` ${plan.conservees > 1 ? `Les ${plan.conservees} cases déjà saisies (congés, repos…) ne bougent pas.` : 'La case déjà saisie ne bouge pas.'}` : '';
      bilan.textContent = remplace
        ? 'Les jours définis dans les semaines types remplacent ce qui est saisi cette semaine.'
        : plan.aRemplir === 0
          ? 'Rien à remplir : toutes ces cases sont déjà saisies.'
          : `${pluriel(plan.aRemplir, 'case')} ${plan.aRemplir > 1 ? 'vides seront remplies' : 'vide sera remplie'}${seule ? '' : ` sur ${plan.semaines.length} semaines`}.${conserve}`;
      boutonRemplir.disabled = nb === 0 || (!remplace && plan.aRemplir === 0);
      boutonRemplir.textContent = remplace ? 'Remplacer' : 'Remplir';
      boutonRemplir.className = `bouton bouton-${remplace ? 'danger' : 'accent'}`;
    };

    const formulaire = el(
      'form',
      {
        method: 'dialog',
        class: 'formulaire',
        on: {
          change: maj,
          submit: (evt) => {
            evt.preventDefault();
            fermer({ plan, exclus: exclus(), remplacer: !ligneRemplacer.hidden && cocheRemplacer.checked });
          },
        },
      },
      el('label', {}, `De la semaine ${vue.numero} jusqu’à`, selectFin),
      el(
        'details',
        { class: 'choix-personnes' },
        compteur,
        el('div', { class: 'choix-personnes-liste' }, coches.map((c) => el('label', { class: 'coche' }, c.champ, c.employe.prenom)))
      ),
      ligneRemplacer,
      bilan,
      ligneActions(bouton('Annuler', { on: () => fermer() }), boutonRemplir)
    );
    maj();
    return formulaire;
  });
  if (!choix) return;

  if (choix.remplacer) {
    const liste = vue.effectif.filter((e) => e.motif !== 'apres' && !choix.exclus.has(e.employe.id)).flatMap((e) => casesDeSemaineType(e.employe));
    const id = await vue.assurerSemaineId();
    const ecrites = await enregistrerCases(id, liste);
    await vue.rafraichir();
    notifier(`${pluriel(ecrites, 'case')} ${ecrites > 1 ? 'remplacées' : 'remplacée'} par les semaines types.`);
    return;
  }
  await executerRemplissage(vue, choix.plan);
}

/** Copie une semaine source vers la semaine affichée, pour les personnes visibles. */
async function executerDuplication(vue, sourceId, avecAbsences) {
  const statutIds = avecAbsences
    ? null
    : vue.statuts.filter((s) => s.compteCommeTravail || estRepos(s)).map((s) => s.id);
  const cibleId = await vue.assurerSemaineId();
  const copiees = await dupliquerSemaine(sourceId, cibleId, vue.effectif.map((e) => e.employe.id), { statutIds });
  await vue.rafraichir();
  notifier(`${copiees} case${copiees > 1 ? 's' : ''} copiée${copiees > 1 ? 's' : ''}.`);
}

async function ouvrirDialogueDupliquer(vue) {
  const { annee, numero } = vue;
  const sources = (await listerSemainesRenseignees()).filter((s) => s.id !== vue.semaine.id);
  if (sources.length === 0) {
    notifier('Aucune autre semaine renseignée à dupliquer pour l’instant.');
    return;
  }
  const precedente = semaineVoisine(annee, numero, -1);
  const parDefaut = sources.find((s) => s.annee === precedente.annee && s.numeroSemaine === precedente.numero) ?? sources[0];
  const cibleRenseignee = vue.cases.size > 0;

  const choix = await ouvrirDialogue(`Dupliquer vers la semaine ${numero}`, (fermer) => {
    const selectSource = el(
      'select',
      { name: 'source' },
      sources.map((s) => {
        const jours = joursDeSemaine(s.annee, s.numeroSemaine);
        return el('option', {
          value: String(s.id),
          selected: s.id === parDefaut.id,
          text: `Semaine ${s.numeroSemaine} (${formatPeriode(jours[0], jours[6])})`,
        });
      })
    );
    const cocheAbsences = el('input', { type: 'checkbox' });
    return el(
      'form',
      {
        method: 'dialog',
        class: 'formulaire',
        on: {
          submit: (evt) => {
            evt.preventDefault();
            fermer({ sourceId: Number(selectSource.value), avecAbsences: cocheAbsences.checked });
          },
        },
      },
      el('label', {}, 'Semaine à copier', selectSource),
      el('label', { class: 'coche' }, cocheAbsences, 'Copier aussi les absences (congés, maladie, formation, férié)'),
      el('p', { class: 'aide', text: 'Sans cette option, seuls les jours travaillés et les repos sont copiés.' }),
      cibleRenseignee &&
        el('p', {
          class: 'avertissement',
          text: 'Cette semaine contient déjà des horaires : ils seront supprimés puis remplacés par ceux de la semaine copiée.',
        }),
      ligneActions(
        bouton('Annuler', { on: () => fermer() }),
        bouton(cibleRenseignee ? 'Remplacer et dupliquer' : 'Dupliquer', { variante: cibleRenseignee ? 'danger' : 'accent', type: 'submit' })
      )
    );
  });
  if (choix) await executerDuplication(vue, choix.sourceId, choix.avecAbsences);
}

/** Rattrapage : ajoute à la semaine affichée une personne qui n'y figure pas (nouvelle recrue, parti oublié). */
async function ouvrirDialogueAjouter(vue) {
  if (vue.candidatsAjout.length === 0) {
    notifier('Tout le monde figure déjà sur cette semaine.');
    return;
  }
  const employeId = await ouvrirDialogue(`Ajouter quelqu’un à la semaine ${vue.numero}`, (fermer) => {
    const select = el('select', { name: 'employeId' }, vue.candidatsAjout.map((e) => el('option', { value: String(e.id), text: nomComplet(e) })));
    return el(
      'form',
      {
        method: 'dialog',
        class: 'formulaire',
        on: {
          submit: (evt) => {
            evt.preventDefault();
            fermer(Number(select.value));
          },
        },
      },
      el('label', {}, 'Personne', select),
      ligneActions(bouton('Annuler', { on: () => fermer() }), bouton('Ajouter', { variante: 'accent', type: 'submit' }))
    );
  });
  if (employeId == null) return;
  await ajouterEmployeSemaine(await vue.assurerSemaineId(), employeId);
  vue.rafraichir();
}

/* ---------- Notes ---------- */

/** Zone de texte enregistrée seule pendant la frappe, avec une mention discrète une fois écrite. */
function zoneDeNotes({ titre, valeur, placeholder, enregistrer }) {
  const etat = el('span', { class: 'notes-etat', 'aria-live': 'polite' });
  const zone = el('textarea', { class: 'notes-zone', placeholder, value: valeur, 'aria-label': titre });
  const tache = creerSauvegardeDifferee(async () => {
    await enregistrer(zone.value);
    etat.textContent = 'Enregistré';
  });
  zone.addEventListener('input', () => {
    etat.textContent = '';
    tache.planifier();
  });
  zone.addEventListener('blur', () => tache.vider());
  return el('section', { class: 'bloc-notes' }, el('div', { class: 'notes-entete' }, el('h2', { text: titre }), etat), zone);
}

function construireNotes(vue) {
  return el(
    'div',
    { class: 'notes' },
    zoneDeNotes({
      titre: `Notes de la semaine ${vue.numero}`,
      valeur: vue.semaine.notes || '',
      placeholder: 'Demandes, rappels, changements propres à cette semaine…',
      enregistrer: async (texte) => {
        if (!texte && vue.semaine.id == null) return;
        await enregistrerNotes(await vue.assurerSemaineId(), texte);
      },
    }),
    zoneDeNotes({
      titre: 'Pense-bête',
      valeur: vue.pensebete,
      placeholder: 'Reste affiché sur toutes les semaines…',
      enregistrer: (texte) => ecrireMeta('pensebete', texte),
    })
  );
}
