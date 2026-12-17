# Aéronautes de la Brume

Jeu à la première personne : vous êtes transporteur de marchandises à bord d'un dirigeable
steampunk, dans un monde englouti sous une brume toxique et corrosive. Les villes survivent
sur les toits des anciens gratte-ciel.

Piliers : **immersion**, **systèmes simulés**, **gameplay émergent**, **interface 100 % diégétique**
(aucun HUD : jauges, carnet de bord, étiquettes des caisses, tableaux d'affrètement, pendule…).

## Lancer le jeu (Windows)

Double-cliquez sur **`start.bat`**. Il :
1. utilise Node.js s'il est installé, sinon télécharge une copie portable dans `.runtime/` ;
2. installe les dépendances (dont Electron) au premier lancement ;
3. compile et lance le client Electron.

Autres plateformes / développement :

```bash
npm install
npm run dev      # navigateur sur http://localhost:5173 (rechargement à chaud)
npm run play     # build + Electron
npm run typecheck
```

## Commandes

| Action | Touche |
|---|---|
| Se déplacer | ZQSD (AZERTY) / WASD (QWERTY) — touches physiques |
| Courir / sauter | Maj / Espace |
| Utiliser l'objet visé | E ou clic gauche |
| Ouvrir / fermer une vanne, tourner la barre | maintenir clic gauche / clic droit, ou molette |
| Levier à crans (marche) | clic gauche / clic droit |
| Plein écran / outils dev | F11 / F12 |
| Panneau de performance | F3 (touches 1 à 6 : réglages graphiques à chaud) |
| Rapport de performance (10 s) | F4 → fichier dans `rapports/` + presse-papier |

Une note du précédent capitaine, affichée dans la cabine, résume la conduite du navire.

## Boucle de jeu (MVP)

- **Chaufferie** : pelletez le charbon de la soute vers le foyer, réglez le tirage,
  alimentez la chaudière avec l'injecteur. Pression trop haute : la soupape crache ;
  trop d'eau manquante ou surpression prolongée : la chaudière explose.
- **Pilotage** : régulateur + levier de marche pour les hélices, barre pour le gouvernail,
  gaz/purge/compresseur/lest pour l'altitude. La masse embarquée (charbon, eau, caisses)
  change réellement la portance.
- **Brume** : sous l'altitude 0 la coque se corrode, le ballon fuit, et l'on suffoque.
- **Commerce** : chaque ponton propose des caisses étiquetées (destination, poids, prime).
  Chargez-les sur le pont, volez jusqu'à la ville indiquée, amarrez-vous, déposez-les sur
  le ponton : vous êtes payé. Achetez charbon, eau et gaz aux pontons.
- **Monde vivant** : cycle jour/nuit (1 h de jeu = 1 min), habitants aux routines
  (travail, taverne, retour chez soi), dirigeables marchands PNJ, réverbères, cloches.

## Architecture

```
electron/            processus principal Electron
src/shared/          code commun client/serveur — aucune dépendance au rendu
  protocol.ts        commandes client -> serveur (intentions uniquement)
  sim/               simulation autoritaire à pas fixe (60 Hz)
    Simulation.ts    boucle, joueurs, interactions, séquences
    airship.ts       thermodynamique foyer/chaudière, machine, portance, vol, collisions
    physicsWorld.ts  Rapier : décor, ponts de dirigeables, personnages
    worldGen.ts      monde déterministe généré depuis une graine
    economy.ts, npc.ts, shipLayout.ts, state.ts
  net/connection.ts  interface GameConnection (solo = local, multi = réseau)
src/server/          LocalServer : la simulation tourne dans le client en solo
src/client/          rendu three.js, audio WebAudio procédural, entrées
```

**Prêt pour le multijoueur** : le client n'écrit jamais dans l'état du monde ; il envoie
des commandes (`ClientCommand`) et lit un état sérialisable (`WorldState`). Le monde statique
est régénéré à l'identique par chaque client à partir de la graine. Passer en réseau consiste
à faire tourner `Simulation` dans un processus Node (`tsx`) et à implémenter `GameConnection`
au-dessus d'un WebSocket (snapshots + interpolation, déjà utilisée pour le rendu).

Tout le contenu (modèles, textures, sons) est procédural : aucun asset externe.
