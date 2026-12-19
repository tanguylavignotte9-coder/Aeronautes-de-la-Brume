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
| Action simple sur l'objet visé (porte, interrupteur, caisse, couchette, installations de quai…) | **clic gauche** (ou E) |
| Vanne, levier, barre (manœuvre) | **maintenir le clic gauche et glisser la souris** dans le sens voulu, **ou molette** |
| Zoom / longue-vue (lire un cadran, la carte, scruter l'horizon) | **maintenir le clic droit** |
| Prendre le poste de pilotage | clic gauche (ou E) en visant la barre |
| Choisir l'objet en main (barre d'objets) | **1 à 5** ou molette (quand on ne vise rien) |
| Manger / boire / utiliser l'objet en main | **F** (ou clic gauche dans le vide) |
| Sac (13 places) | **Tab** — molette/flèches : choisir · 1 à 5 : ranger dans la barre · X : jeter |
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

- **Démarrage à froid** : au réveil, le navire est entièrement éteint (foyer vide, chaudière
  froide, veilleuse éteinte, brûleurs et alternateur fermés). Pelletez 10–15 kg dans le foyer,
  allumez, attendez la pression (le tirage se règle seul) ; ouvrez l'alternateur ; allumez la veilleuse
  puis le brûleur régulateur pour chauffer le ballon avant de larguer les amarres.
- **Chaufferie, deux circuits** : pelletez le charbon de la soute vers le foyer (40 kg au
  plus dans le feu), alimentez la chaudière avec l'injecteur. Le **tirage est automatique** :
  un petit **régulateur à boules** devant la chaudière tourne avec la vapeur, ses boules
  s'écartent quand la pression monte et ferment le registre d'air, pour tenir **12 bar**
  (on l'entend chuinter de près). Sa **molette de tarage** (violette) règle la pression tenue
  de 6 à 15 bar. Le levier rouge **TIRAGE FERMÉ** ferme le registre en grand : privé d'air,
  le feu s'étouffe en une trentaine de secondes et le charbon restant ne brûle plus. La chaudière est le **circuit primaire
  haute pression** (cadran « Haute pression », 0–20 bar, soupape à 15 bar) ; un thermomètre
  « Eau chaudière » donne la température de l'eau. Un **détendeur taré à 7 bar** remplit un
  **réservoir détendu** (cadran « Vapeur détendue », répété au pupitre sous le nom « Vapeur
  machine ») d'où la machine, l'alternateur et le sifflet tirent leur vapeur. Le réservoir
  sert de tampon : la puissance reste constante tant qu'il est au-dessus de ~4,5 bar, et il
  tient plusieurs minutes si le feu faiblit. Surpression prolongée (> 17 bar) ou manque
  d'eau : la chaudière explose.
- **Le dirigeable** : de la proue à la poupe, poste de pilotage (barre au centre sur une
  petite estrade qui dégage la vue au-dessus des cadrans, pupitre
  « ballon » à bâbord, pupitre « propulsion » à tribord, tableau d'instruments devant ;
  les cadrans qui seraient cachés par la roue sont sur deux tableaux latéraux, derrière
  les pupitres : BALLON à bâbord — température, gaz, lest — et ROUTE à tribord — vitesse, cap),
  pont de chargement, écoutille et escalier vers les quartiers (couchette, coffre, bureau
  et livre de bord), puis la chaufferie (soute, foyer, chaudière, alternateur, machine).
- **Portance (montgolfière)** : le ballon porte parce que son air est plus chaud que l'air
  ambiant. Une veilleuse entretient la flamme ; le brûleur régulateur chauffe en continu,
  le gros brûleur donne des coups de chauffe. **Les trois (veilleuse, régulateur, gros
  brûleur) puisent dans la même réserve de gaz** — des bouteilles, cadran « Gaz brûleurs »
  du tableau — à racheter aux pontons : la veilleuse en consomme très peu, le régulateur
  ouvert en grand environ 9 kg/min, le gros brûleur environ 24 kg/min. Le ballon a de
  l'inertie : la chauffe et le refroidissement mettent du temps à se faire sentir. La soupape vide l'air chaud pour descendre, le lest
  se vidange pour monter. Au-delà de 120 °C l'enveloppe s'abîme. La masse embarquée
  (charbon, eau, gaz, caisses) et la température de l'air (jour/nuit, altitude) comptent.
- **Vapeur** : elle entraîne les hélices (régulateur + levier de marche, voir Manœuvre) et un alternateur
  qui charge les accumulateurs : l'éclairage de bord s'éteint quand ils sont vides.
  Au-dessus de l'alternateur, un ampèremètre (+ = les accus se chargent, − = ils se vident)
  et un répétiteur des accus. Au foyer, un cadran « Charge » donne les kilos de charbon dans
  le feu (visibles aussi porte ouverte) ; un cadran « Soute » donne la réserve.
- **Pontons** : goulotte à charbon, eau et gaz ont chacune une armoire de fonte fixée au
  ponton, face à l'allée : un cadran donne la réserve du navire amarré, des compteurs à
  tambours les kilos livrés et le prix payé, une plaque le tarif, et cinq voyants le
  résultat (PRÊT, SERVI, PLEIN, NON AMARRÉ, BOURSE), avec une sonnerie de réussite ou de refus. Une passerelle relie
  le ponton au flanc du navire amarré.
- **Brume** : sous l'altitude 0 la coque se corrode, l'enveloppe se ronge, et l'on suffoque.
- **Le monde** : environ 20 × 20 km de mer de brume, hérissée de plus de 2 600 ruines
  (anciens quartiers en amas, tours isolées jusqu'à ~170 m), de quatorze « cités mortes » de
  colosses à gradins (150 à 360 m) reliés de passerelles effondrées et de câbles pendants,
  d'une quarantaine de flèches isolées (130 à 240 m) et d'épaves de dirigeables empalées au
  sommet des ruines. Dix villes perchées, de 2 à 10 km les unes des autres. Le ciel est
  profond, la brume sombre, et la vue porte à 5–6 km.
- **Le plafond** : vers 340–420 m s'étend une couche de nuages trouée. Au-dessus de 300 m
  l'air se raréfie (le ballon porte de moins en moins),
  le courant d'altitude souffle fort et secoue ; dans les nuages on n'y voit plus rien et
  **le givre** charge l'enveloppe (jusqu'à 600 kg, il fond en redescendant, plus vite si le
  ballon est chaud). Les plus hauts colosses se perdent dans le plafond : il faut les
  contourner.
- **Manœuvre** : le gouvernail n'agit que par le vent relatif : sans vitesse dans l'air, il
  ne fait rien. Les grosses manœuvres se font avec les **deux nacelles moteur orientables**,
  déportées sur des bras de part et d'autre de la poupe, qui pivotent jusqu'à 180° : le
  levier de marche les oriente vers l'avant, en travers (neutre) ou vers l'arrière, et la
  barre les braque en sens opposé (poussée différentielle). Marche au neutre, régulateur
  ouvert et barre à fond : le navire pivote sur place (un tour en ~20 s). La machine tourne
  toujours dans le même sens ; les nacelles mettent ~3 s à se retourner.
- **Amarres** : à quai, le levier largue les amarres. En vol, l'enclencher le met en
  attente : à ~5 m d'un poste libre (cap aligné, à faible vitesse), les amarres partent
  seules. Un second coup le désenclenche.
- **Villes** : chacune repose sur le sommet d'un ancien gratte-ciel (le « pied »), ceinturé
  d'acier, d'où partent des contreforts qui portent une plateforme bien plus large, en
  encorbellement. Chaque ville a son caractère (matériaux, toits, place, industries) :
  - *Haute-Cuivre* (70 m) — la ville-horloge : brique et cuivre, fonderie, chaudronnerie, horlogerie ;
  - *La Vigie* (105 m) — village perché des serres et des moulins à vent, enduit clair et tuiles ;
  - *Port-des-Cendres* (50 m) — houillères, verrerie, tas de charbon, brique noircie, marché ;
  - *Sainte-Ondine* (60 m) — châteaux d'eau et citernes, distillerie, blanchisserie ;
  - *Les Haubans* (80 m) — chantiers aéronavals en bois goudronné, ville tenue par des
    câbles à une vieille tour voisine, cale sèche suspendue sous son rebord ;
  - *Saint-Vitriol* (65 m) — chimistes et teinturiers, sphères de stockage, cornue monumentale ;
  - *La Chancellerie* (90 m) — pierre de taille, combles à la Mansart, coupoles, banque et imprimerie ;
  - *Gué-des-Hélices* (75 m) — motoristes : bancs d'essai d'hélices qui tournent, ateliers ;
  - *Basse-Rouille* (40 m) — bas quartier de bicoques en planches et tôle, linge aux fenêtres ;
  - *Belle-Écluse* (125 m) — la haute ville : hôtels particuliers, opéra, parfumerie, confiserie.
- **Port** : un grand quai longe un côté de la ville ; 5 à 8 pontons numérotés (QUAI n) en
  partent, chacun avec goulotte à charbon, eau et gaz des brûleurs.
  Vingt-quatre dirigeables marchands PNJ circulent de ville en ville vers 185 m, contournent
  les cités mortes, les flèches et les autres villes, et choisissent un ponton libre.
- **Navigation** : une carte est punaisée dans le poste de pilotage (villes, altitudes,
  colosses et flèches, ruines émergées, échelle, nord, destinations des caisses à
  bord entourées de rouge). Elle n'indique pas où se trouve le navire : on fait le point
  soi-même, au compas, aux phares et aux repères. Chaque ville a un phare au sommet de sa plus haute flèche, avec
  sa propre signature : une couleur (blanc, ambre, rouge, vert) et un rythme d'éclats brefs
  (·) et longs (—) suivi d'une longue nuit — aucune ville n'a la même. Sa lueur perce la
  brume mais est masquée par les tours et les obstacles ; la carte donne la signature de
  chaque ville.
- **Halle aux marchandises** : en amont des quais, sous une voûte de cuivre. Chaque ville a
  cinq sociétés, qui confient toutes leurs expéditions au **Bureau des affrètements** de la
  ville : deux grands tableaux listent l'ensemble des caisses en partance (marchandise,
  société, destination, poids, prime), posées dans une aire commune de 30 emplacements (au
  plus 18 offres à la fois ; une offre non prise est retirée au bout de 36 h de jeu). Portez
  la caisse à la main jusqu'à votre navire (6 emplacements sur le pont de chargement), volez
  jusqu'à la ville indiquée, puis déposez-la sur un emplacement de la **Réception** de sa
  halle : vous êtes payé comptant.
- **Marché (offre et demande)** : chaque marchandise appartient à une catégorie (métaux,
  vivres, chimie, luxe…) et chaque ville a des besoins selon sa spécialisation (la houillère
  réclame des vivres et des remèdes, le chantier du métal, la cité chimique du verre…). Pour
  chaque marchandise qu'elle ne produit pas, une ville a un cours de demande :
  - livrer une caisse (vous ou un marchand PNJ) fait baisser ce cours ; il remonte peu à peu
    vers son niveau de base ;
  - des **pénuries** surviennent (environ une par demi-heure et par ville) : le cours bondit
    pendant 12 à 30 h de jeu ;
  - les sociétés expédient de préférence vers les villes demandeuses (sans les inonder : les
    caisses déjà en route comptent), et la prime suit le cours au moment de la publication
    (× 0,4 à × 1,4), la distance, le poids et la valeur de la marchandise ;
  - la **Bourse des marchandises** de chaque halle affiche ce que la ville achète (cours,
    tendance ▲▼, pénuries) et ce que produisent ses sociétés.
- **Météo** : un baromètre suit le passage des dépressions (cycles de 35 à 50 min, tirés au
  hasard à chaque partie, avec des aléas). Les événements sont tirés avec une probabilité
  décroissante selon leur violence : averses légères fréquentes, fortes averses moins,
  orages (pression < 1008 hPa) rares, gros orages (< 999 hPa) très rares. Les cellules
  sont de larges plafonds nuageux (300 à 950 m de rayon) sous lesquels tombe un voile de
  pluie diffus. Quand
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
- **Monde vivant** : cycle jour/nuit (1 h de jeu = 2 min), habitants aux routines
  (travail, taverne, retour chez soi), dirigeables marchands PNJ, réverbères (leur flaque
  de lumière au sol se voit de loin). Les phares ne s'allument qu'au crépuscule et pâlissent
  avec la distance. La météo évolue lentement : dépressions, cellules et nuages dérivent
  sans hâte.

- **Vie de bord** : faim et soif baissent doucement (≈ 18 h et 12 h de jeu, plus vite en
  courant). Rien de mortel : estomac qui gargouille, course ralentie et vue voilée quand on
  néglige. Pain, saucisson, conserves, eau, bière ; fontaine publique gratuite en ville,
  robinet d'eau à bord (tiré du réservoir) et poêle des quartiers (café, thermos).
- **Entretien du navire** : la chaudière et la machine s'usent avec l'usage (rendement en
  baisse). En vol surviennent des pannes visibles et audibles : fuite de vapeur (clé +
  joint), palier qui chauffe (burette), déchirure d'enveloppe (aiguille + rustine), bordé
  enfoncé après un choc (marteau + tôle), fusible grillé par la foudre (fusible). On les
  répare à la main en visant la panne avec l'outil et la pièce dans le sac. La burette
  regraisse aussi la machine. Le **tableau d'état** (salle des machines) résume coque,
  enveloppe, chaudière et machine.
- **Cale sèche** : au bout de chaque port, un portique de radoub. Amarrer le navire au
  dernier ponton, sonner la cloche du bureau : devis affiché, révision complète (≈ 2 h),
  payée à la livraison.
- **Boutiques** (dans chaque port) : épicerie (vivres), shipchandler (pièces, outils) et
  quincaillerie (lanterne, longue-vue, montre, boussole, disques). Viser un article
  et cliquer pour l'acheter.
- **Confort de bord** : poêle à bois avec bouilloire, gramophone (air de bord + disques
  achetés), tapis, plantes, tableaux, bibliothèque, lanterne qui se balance… et un chat.
- **Villes animées** : 75 à 110 habitants par ville — dockers, marchands, ouvriers du
  radoub, crieurs, enfants qui jouent, badauds qui discutent ; pigeons, linge aux fenêtres,
  charrettes, rumeur de foule.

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
    altitude.ts      plafond nuageux, air raréfié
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
