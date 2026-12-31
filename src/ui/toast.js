import { el } from './dom.js';

let zone = null;

/**
 * Affiche un message bref en haut de l'écran. Les erreurs restent plus longtemps et sont
 * annoncées immédiatement aux lecteurs d'écran. `annuler`, s'il est fourni, ajoute un bouton
 * « Annuler » qui rejoue la fonction donnée puis ferme le message.
 */
export function notifier(texte, { erreur = false, annuler = null } = {}) {
  if (!zone) {
    zone = el('div', { class: 'zone-messages no-print', 'aria-live': 'polite' });
    document.body.append(zone);
  }
  const message = el('div', {
    class: erreur ? 'message message-erreur' : 'message',
    role: erreur ? 'alert' : 'status',
  });
  message.append(el('span', { text: texte }));
  if (annuler) {
    message.append(
      el('button', {
        type: 'button',
        class: 'message-annuler',
        text: 'Annuler',
        on: {
          click: () => {
            message.remove();
            annuler();
          },
        },
      })
    );
  }
  zone.append(message);
  setTimeout(() => message.remove(), annuler ? 12000 : erreur ? 9000 : 3500);
}
