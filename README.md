# Aéronautes de la Brume

Jeu à la première personne : vous êtes transporteur de marchandises à bord d'un dirigeable
steampunk, dans un monde englouti sous une brume toxique et corrosive. Les villes survivent
sur les toits des anciens gratte-ciel.

Piliers : **immersion**, **systèmes simulés**, **gameplay émergent**, **interface 100 % diégétique**
(jauges, plaques gravées sur chaque commande, carnet de bord, étiquettes des caisses,
tableaux d'affrètement, pendule… ; seule exception : un petit point de visée au centre de l'écran).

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
| Utiliser l'objet visé (porte, interrupteur, caisse, couchette…) | E ou clic gauche |
| Vanne, levier, barre | **maintenir le clic gauche et glisser la souris** dans le sens voulu (ou molette) |
| Prendre le poste de pilotage | E en visant la barre |
| Plein écran / outils dev | F11 / F12 |
| Panneau de performance | F3 (touches 1 à 6 : réglages graphiques à chaud) |
| Rapport de performance (10 s) | F4 → fichier dans `rapports/` + presse-papier |

Au poste de pilotage (le regard reste libre, la souris peut toujours manœuvrer les pupitres) :

| Action | Touche |
|---|---|
| Régulateur (vapeur aux hélices) + / − | Z / S |
| Barre bâbord / tribord | Q / D |
| Levier de marche avant / arrière (crans) | T / G |
| Brûleur régulateur + / − | R / F |
| Gros brûleur (tant que maintenu) | Espace |
| Soupape du ballon (tant que maintenue) | Maj |
| Vidange du lest (tant que maintenue) | B |
| Sifflet · amarres · éclairage | H · M · L |
| Quitter le poste | E |

Le même aide-mémoire est gravé sur une plaque au-dessus du pare-brise, et une note du
précédent capitaine, dans les quartiers, résume la conduite du navire.

## Boucle de jeu (MVP)

- **Chaufferie** : pelletez le charbon de la soute vers le foyer, réglez le tirage,
  alimentez la chaudière avec l'injecteur. Pression trop haute : la soupape crache ;
  trop d'eau manquante ou surpression prolongée : la chaudière explose.
- **Le dirigeable** : de la proue à la poupe, poste de pilotage (barre au centre, pupitre
  « ballon » à bâbord, pupitre « propulsion » à tribord, tableau d'instruments devant),
  pont de chargement, écoutille et escalier vers les quartiers (couchette, coffre, bureau
  et livre de bord), puis la chaufferie (soute, foyer, chaudière, alternateur, machine).
- **Portance (montgolfière)** : le ballon porte parce que son air est plus chaud que l'air
  ambiant. Une veilleuse entretient la flamme ; le brûleur régulateur chauffe en continu,
  le gros brûleur donne des coups de chauffe. Le gaz des brûleurs est embarqué dans des
  bouteilles (à racheter aux pontons). La soupape vide l'air chaud pour descendre, le lest
  se vidange pour monter. Au-delà de 120 °C l'enveloppe s'abîme. La masse embarquée
  (charbon, eau, gaz, caisses) et la température de l'air (jour/nuit, altitude) comptent.
- **Vapeur** : elle entraîne les hélices (régulateur + levier de marche) et un alternateur
  qui charge les accumulateurs : l'éclairage de bord s'éteint quand ils sont vides.
- **Brume** : sous l'altitude 0 la coque se corrode, l'enveloppe se ronge, et l'on suffoque.
- **Villes** : chacune repose sur le sommet d'un ancien gratte-ciel (le « pied »), ceinturé
  d'acier, d'où partent des contreforts qui portent une plateforme bien plus large, en
  encorbellement. Brique noircie, cuivre, laiton, manufactures et leurs cheminées, usine à gaz.
- **Port** : un grand quai longe un côté de la ville ; 7 pontons numérotés (QUAI 1 à 7) en
  partent, chacun avec goulotte à charbon, eau et gaz des brûleurs. Les dirigeables PNJ
  choisissent un ponton libre.
- **Halle aux marchandises** : en amont des quais, sous une voûte de cuivre, trois sociétés
  industrielles par ville tiennent un comptoir et y déposent leurs caisses (étiquette :
  société, destination, poids, prime ; tableau des affrètements au comptoir). Portez la caisse
  à la main de la halle jusqu'à votre navire, volez jusqu'à la ville indiquée, puis déposez-la
  sur un emplacement de la **Réception** de sa halle : vous êtes payé comptant.
- **Météo** : un baromètre suit le passage des dépressions (cycles d'environ 40 min). Quand
  la pression baisse, le vent forcit et des averses puis des orages naissent au vent et
  dérivent avec lui (on les voit arriver : nuages, rideaux de pluie, éclairs, tonnerre
  retardé par la distance). Effets sur le pilotage :
  - le vent forcit et tourne avec l'altitude : changer de niveau pour trouver un vent portant ;
  - rafales et turbulence : le navire roule, embarde (effet girouette), monte et descend ;
    ascendance au cœur des orages, rabattants sous les averses ;
  - la pluie alourdit l'enveloppe (jusqu'à ~250 kg d'eau) et la refroidit : il faut chauffer
    davantage ; en échange, les gouttières remplissent le réservoir d'eau ;
  - une rafale peut souffler la veilleuse des brûleurs (à rallumer) ;
  - la foudre cherche les navires haut perchés : enveloppe roussie, accus grillés.
  À bord : baromètre et anémomètre aux deux bouts du tableau, fanion de proue (vent
  apparent), bulletin dans le carnet de bord ; à quai, le baromètre est affiché à la réception.
- **Monde vivant** : cycle jour/nuit (1 h de jeu = 1 min), habitants aux routines
  (travail, taverne, retour chez soi), dirigeables marchands PNJ, réverbères, cloches.

## Architecture

```
electron/            processus principal Electron
src/shared/          code commun client/serveur — aucune dépendance au rendu
  protocol.ts        commandes client -> serveur (intentions uniquement)
  sim/               simulation autoritaire à pas fixe (60 Hz)
    Simulation.ts    boucle, joueurs, interactions, séquences
    airship.ts       foyer/chaudière, machine, alternateur, ballon à air chaud, vol, collisions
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
