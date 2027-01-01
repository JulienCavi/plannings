import {
  listerEmployes,
  ajouterEmploye,
  modifierEmploye,
  marquerEmployeParti,
  reintegrerEmploye,
  supprimerEmploye,
  definirSemaineType,
} from '../db/employes.js';
import { listerEmployeIdsAvecCases } from '../db/cases.js';
import { listerStatuts } from '../db/statuts.js';
import { NOMS_JOURS, semaineActuelle, semaineVoisine, cleSemaine, depuisCleSemaine } from '../utils/semaine.js';
import { analyserHeure, dureeHeures, estTravaillee, formatHeures } from '../utils/horaire.js';
import { dePrenom } from '../utils/francais.js';
import { nomStatut, estAbsence } from '../utils/statuts.js';
import { el, bouton } from '../ui/dom.js';
import { ouvrirDialogue, ligneActions, confirmer } from '../ui/dialogue.js';
import { ouvrirMenu } from '../ui/flottant.js';
import { formatCreneau } from '../ui/creneau.js';
import { notifier } from '../ui/toast.js';

const nomComplet = (employe) => `${employe.prenom} ${employe.nom}`.trim();

export async function afficher(conteneur) {
  const [tous, idsAvecCases, statuts] = await Promise.all([listerEmployes(), listerEmployeIdsAvecCases(), listerStatuts()]);
  const statutsParId = new Map(statuts.map((s) => [s.id, s]));
  const { annee, numero } = semaineActuelle();
  const cleActuelle = cleSemaine(annee, numero);
  const dansEquipe = tous.filter((e) => e.finCle == null || cleActuelle <= e.finCle);
  const partis = tous.filter((e) => e.finCle != null && cleActuelle > e.finCle);
  const rafraichir = () => afficher(conteneur);

  const page = el(
    'div',
    { class: 'page-employes' },
    el(
      'header',
      { class: 'entete-page' },
      el('h1', { text: 'Employés' }),
      bouton('Ajouter un employé', { variante: 'accent', on: () => ouvrirDialogueEmploye() })
    )
  );

  if (tous.length === 0) {
    page.append(
      el(
        'div',
        { class: 'etat-vide' },
        el('p', { text: 'Aucun employé pour l’instant.' }),
        el('p', { class: 'etat-vide-sous-texte', text: 'Ajoutez une première personne pour commencer à monter un planning.' })
      )
    );
  } else {
    page.append(
      el('p', { class: 'aide', text: `${dansEquipe.length} dans l’équipe. Cliquez sur un jour pour changer la semaine type, sur un nom pour le reste.` }),
      construireGrilleTypes(dansEquipe)
    );
    if (partis.length > 0) page.append(construirePartis(partis));
  }
  conteneur.replaceChildren(page);

  /** La semaine type de chacun, dans la même grille que le planning. */
  function construireGrilleTypes(liste) {
    return el(
      'div',
      { class: 'cadre-grille' },
      el(
        'table',
        { class: 'grille grille-types' },
        el(
          'thead',
          {},
          el(
            'tr',
            {},
            el('th', { class: 'col-employe', scope: 'col', text: 'Équipe' }),
            NOMS_JOURS.map((nom) => el('th', { class: 'col-jour', scope: 'col', text: nom.toLowerCase() })),
            el('th', { class: 'col-total', scope: 'col', text: 'Total' })
          )
        ),
        el('tbody', {}, liste.map(construireLigneType))
      )
    );
  }

  function construireLigneType(employe) {
    const entrees = Array.from({ length: 7 }, (_, jour) => employe.semaineType?.[jour] ?? null);
    const heures = entrees.reduce((total, e) => total + (estTravaillee(e, statutsParId) ? dureeHeures(e.heureDebut, e.heureFin) : 0), 0);
    const caseJour = (jour, classe, contenu, texte) =>
      el(
        'button',
        {
          type: 'button',
          class: `case ${classe}`,
          'aria-label': `Semaine type ${dePrenom(employe.prenom)}, ${NOMS_JOURS[jour].toLowerCase()} : ${texte}`,
          on: { click: () => ouvrirDialogueSemaineType(employe, jour) },
        },
        contenu
      );
    let cellules;
    if (!entrees.some(Boolean)) {
      cellules = el('td', { colSpan: 7 }, caseJour(0, 'case-repos', 'Semaine type à définir', 'à définir'));
    } else {
      let absencePrecedente = null;
      cellules = entrees.map((entree, jour) => {
        const statut = entree && statutsParId.get(entree.statutId);
        const suite = estAbsence(statut) && absencePrecedente === statut.id;
        absencePrecedente = estAbsence(statut) ? statut.id : null;
        if (estTravaillee(entree, statutsParId)) {
          return el('td', {}, caseJour(jour, 'case-travail', formatCreneau(entree.heureDebut, entree.heureFin), `${entree.heureDebut} à ${entree.heureFin}`));
        }
        if (!statut) return el('td', {}, caseJour(jour, 'case-vide', [], 'non défini'));
        const nom = nomStatut(statut);
        return el('td', {}, caseJour(jour, estAbsence(statut) ? 'case-absence' : 'case-repos', suite ? [] : nom, nom));
      });
    }
    return el('tr', {}, el('th', { class: 'col-employe', scope: 'row' }, boutonPersonne(employe, false)), cellules, el('td', { class: 'col-total', text: heures > 0 ? formatHeures(heures) : '' }));
  }

  /** Nom cliquable : il ouvre les actions sur la personne. */
  function boutonPersonne(employe, estParti) {
    const nom = nomComplet(employe);
    const ancre = el(
      'button',
      { type: 'button', class: 'personne', title: `Actions pour ${nom}`, 'aria-label': `Actions pour ${nom}`, 'aria-haspopup': 'menu' },
      el('span', { class: 'personne-nom', text: nom }),
      employe.matricule && el('span', { class: 'personne-mention', text: employe.matricule, title: 'Matricule' }),
      el('span', { class: 'personne-plus', 'aria-hidden': 'true', text: '...' })
    );
    ancre.addEventListener('click', () =>
      ouvrirMenu(
        ancre,
        [
          { libelle: 'Modifier sa semaine type', action: () => ouvrirDialogueSemaineType(employe) },
          { libelle: 'Modifier sa fiche', detail: 'Prénom, nom, matricule', action: () => ouvrirDialogueEmploye(employe) },
          estParti
            ? { libelle: 'Réintégrer dans l’équipe', action: () => reintegrer(employe) }
            : { libelle: 'Marquer parti', detail: 'Ses anciens plannings sont conservés', action: () => marquerParti(employe) },
          !idsAvecCases.has(employe.id) && { libelle: 'Supprimer', danger: true, action: () => supprimer(employe) },
        ].filter(Boolean),
        { titre: nom }
      )
    );
    return ancre;
  }

  function construirePartis(liste) {
    const lignes = liste.map((employe) => {
      // finCle: 0 est une sentinelle (aucune période de présence), pas une semaine réelle : pas de mention dans ce cas.
      const fin = employe.finCle ? depuisCleSemaine(employe.finCle) : null;
      return el(
        'tr',
        {},
        el('th', { class: 'col-employe', scope: 'row' }, boutonPersonne(employe, true)),
        el('td', { text: fin ? `Dernière semaine : ${fin.numero} de ${fin.annee}` : '' }),
        el('td', { class: 'cellule-actions' }, el('button', { type: 'button', class: 'bouton-texte', text: 'Réintégrer', on: { click: () => reintegrer(employe) } }))
      );
    });
    return el('section', { class: 'section-partis' }, el('h2', { text: `Partis (${liste.length})` }), el('table', { class: 'table-liste' }, el('tbody', {}, lignes)));
  }

  async function marquerParti(employe) {
    const precedente = semaineVoisine(annee, numero, -1);
    await marquerEmployeParti(employe.id, cleSemaine(precedente.annee, precedente.numero));
    await rafraichir();
    notifier(`${employe.prenom} ne figure plus sur les semaines à venir. Ses anciens plannings sont conservés.`);
  }

  async function reintegrer(employe) {
    await reintegrerEmploye(employe.id);
    await rafraichir();
    notifier(`${employe.prenom} est de retour dans l’équipe.`);
  }

  async function supprimer(employe) {
    const ok = await confirmer({
      titre: `Supprimer ${nomComplet(employe)} ?`,
      texte: 'Cette personne n’a aucune case de planning enregistrée. La suppression est définitive.',
      libelle: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    await supprimerEmploye(employe.id);
    rafraichir();
  }

  async function ouvrirDialogueEmploye(employe) {
    const donnees = await ouvrirDialogue(employe ? `Fiche ${dePrenom(employe.prenom)}` : 'Ajouter un employé', (fermer) => {
      const champPrenom = el('input', { type: 'text', name: 'prenom', required: true, value: employe?.prenom ?? '', autocomplete: 'off' });
      const champNom = el('input', { type: 'text', name: 'nom', required: true, value: employe?.nom ?? '', autocomplete: 'off' });
      const champMatricule = el('input', { type: 'text', name: 'matricule', value: employe?.matricule ?? '', autocomplete: 'off' });
      return el(
        'form',
        {
          method: 'dialog',
          class: 'formulaire',
          on: {
            submit: (evt) => {
              evt.preventDefault();
              fermer({ prenom: champPrenom.value, nom: champNom.value, matricule: champMatricule.value });
            },
          },
        },
        el('label', {}, 'Prénom', champPrenom),
        el('label', {}, 'Nom', champNom),
        el('label', {}, 'Matricule', champMatricule),
        !employe && el('p', { class: 'aide', text: `Figurera sur le planning à partir de la semaine ${numero}.` }),
        ligneActions(bouton('Annuler', { on: () => fermer() }), bouton('Enregistrer', { variante: 'accent', type: 'submit' }))
      );
    });
    if (!donnees) return;
    if (employe) await modifierEmploye(employe.id, donnees);
    else await ajouterEmploye({ ...donnees, debutCle: cleActuelle });
    rafraichir();
  }

  /** `jourVise` : le jour cliqué dans la grille, prêt à être modifié. */
  async function ouvrirDialogueSemaineType(employe, jourVise = 0) {
    const modele = Array.isArray(employe.semaineType) && employe.semaineType.length === 7 ? employe.semaineType : Array(7).fill(null);
    const nouveau = await ouvrirDialogue(
      `Semaine type ${dePrenom(employe.prenom)}`,
      (fermer) => {
        const lignes = NOMS_JOURS.map((nomJour, jour) => construireLigneJourType(nomJour, modele[jour], statuts, jour === jourVise));
        const total = el('p', { class: 'aide' });
        const majTotal = () => {
          const heures = lignes.reduce((somme, l) => somme + l.heures(), 0);
          total.textContent = heures > 0 ? `Total de la semaine type : ${formatHeures(heures)}` : '';
        };
        const grille = el('div', { class: 'grille-semaine-type', on: { input: majTotal, change: majTotal } }, lignes.map((l) => l.element));
        majTotal();
        return el(
          'form',
          {
            method: 'dialog',
            class: 'formulaire',
            on: {
              submit: (evt) => {
                evt.preventDefault();
                const invalide = lignes.find((l) => !l.valide());
                if (invalide) {
                  invalide.signaler();
                  return;
                }
                fermer(lignes.map((l) => l.valeur()));
              },
            },
          },
          el('p', { class: 'aide', text: 'Laissez « Non défini » les jours qui changent d’une semaine à l’autre.' }),
          grille,
          total,
          ligneActions(
            bouton('Tout effacer', {
              on: () => {
                lignes.forEach((l) => l.reinitialiser());
                majTotal();
              },
            }),
            bouton('Annuler', { on: () => fermer() }),
            bouton('Enregistrer', { variante: 'accent', type: 'submit' })
          )
        );
      },
      { large: true }
    );
    if (!nouveau) return;
    await definirSemaineType(employe.id, nouveau);
    rafraichir();
  }
}

/** Construit une ligne éditable (statut + horaires) pour un jour de la semaine type. */
function construireLigneJourType(nomJour, entree, statuts, vise) {
  const selectStatut = el(
    'select',
    { 'aria-label': `Statut du ${nomJour.toLowerCase()}`, autofocus: vise },
    el('option', { value: '', text: 'Non défini' }),
    statuts.map((s) => el('option', { value: String(s.id), text: nomStatut(s), selected: entree?.statutId === s.id }))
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
      'aria-label': `${libelle} du ${nomJour.toLowerCase()}`,
    });
  const champDebut = champ('Heure de début', entree?.heureDebut);
  const champFin = champ('Heure de fin', entree?.heureFin);
  const duree = el('span', { class: 'jour-type-duree' });

  const statutChoisi = () => statuts.find((s) => s.id === Number(selectStatut.value));
  const lire = () => ({ heureDebut: analyserHeure(champDebut.value), heureFin: analyserHeure(champFin.value) });

  function majEtat() {
    const travaille = Boolean(statutChoisi()?.compteCommeTravail);
    champDebut.disabled = !travaille;
    champFin.disabled = !travaille;
    if (!travaille) {
      champDebut.value = '';
      champFin.value = '';
    }
    const { heureDebut, heureFin } = lire();
    duree.textContent = travaille && heureDebut && heureFin ? formatHeures(dureeHeures(heureDebut, heureFin)) : '';
    for (const c of [champDebut, champFin]) c.removeAttribute('aria-invalid');
  }
  selectStatut.addEventListener('change', () => {
    majEtat();
    if (!champDebut.disabled) champDebut.focus();
  });
  for (const c of [champDebut, champFin]) {
    c.addEventListener('input', majEtat);
    // À la sortie du champ, l'heure comprise est réécrite au format standard (« 1330 » → « 13:30 »).
    c.addEventListener('blur', () => {
      const comprise = analyserHeure(c.value);
      if (comprise) c.value = comprise;
    });
  }
  majEtat();

  return {
    element: el('div', { class: 'ligne-jour-type' }, el('span', { class: 'jour-type-nom', text: nomJour }), selectStatut, champDebut, champFin, duree),
    reinitialiser() {
      selectStatut.value = '';
      majEtat();
    },
    /** Un jour travaillé doit avoir deux heures valides et différentes. */
    valide() {
      if (!statutChoisi()?.compteCommeTravail) return true;
      const { heureDebut, heureFin } = lire();
      return Boolean(heureDebut && heureFin && heureDebut !== heureFin);
    },
    signaler() {
      const fautif = analyserHeure(champDebut.value) ? champFin : champDebut;
      fautif.setAttribute('aria-invalid', 'true');
      fautif.focus();
    },
    heures() {
      const { heureDebut, heureFin } = lire();
      return statutChoisi()?.compteCommeTravail && heureDebut && heureFin ? dureeHeures(heureDebut, heureFin) : 0;
    },
    valeur() {
      const statut = statutChoisi();
      if (!statut) return null;
      if (statut.compteCommeTravail) return { statutId: statut.id, ...lire() };
      return { statutId: statut.id, heureDebut: null, heureFin: null };
    },
  };
}
