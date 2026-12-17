# Didascalia

Didascalia est un logiciel local pour écrire et diffuser les surtitres d'un spectacle, en plusieurs langues, depuis la régie. Cette charte fixe son nom, son symbole, ses couleurs et sa typographie. Elle s'applique à l'application, à son icône, au PDF régie et à tout document qui en parle.

**Ce que la charte ne couvre pas : les surtitres eux-mêmes.** La fenêtre de sortie (projecteur, mur LED) n'affiche jamais le logo ni les couleurs de la marque. Police, couleur et fond des surtitres se règlent spectacle par spectacle, pour s'accorder à la lumière du plateau.

## Le nom

- On écrit **didascalia** en minuscules dans le logo, et **Didascalia** avec une majuscule dans une phrase.
- Le mot est italien et latin. Il vient du grec *didaskalía* : les indications de jeu que l'auteur écrit à côté du texte. Comme les surtitres, elles accompagnent ce qui se dit sans être dites.
- À ne pas écrire : « Didascalie », « DidascalIA », « Δidascalia ».

## Le symbole

![Symbole sur fond sombre](logos/didascalia-symbole-nuit.svg)

Un faisceau de projecteur dessiné en pixels de LED, qui forme un **Δ**, le D grec. Le sommet est l'objectif. La lumière part claire (`brume`) et se fonce en descendant (`encre`). La dernière rangée, plus large, s'allume en `tungstene` : c'est le surtitre qui arrive à l'écran.

**Construction.** Une grille de 15 × 15 cases. Les rangées font 1, 1, 3, 3, 5, 5, 7, 7, 9, 9, 11, 11, 13 et 13 pixels, toujours centrées, puis la base fait 15 pixels. Chaque pixel est un carré (`radius-pixel`) qui occupe 84 % de sa case. L'espace restant forme la grille visible. Le dégradé avance d'un pas par rangée, jamais en continu.

**Zone de protection.** Autour du symbole, garder un espace libre de 2 pixels de la grille (2/15 de sa largeur).

**Tailles minimales.** 16 px pour une icône, 24 px dans une interface. En dessous de 32 px, la grille ne se voit plus et le symbole devient un triangle dégradé : c'est prévu.

### Les versions

| Fichier | Quand l'utiliser |
| --- | --- |
| `didascalia-symbole-nuit.svg` | Sur `nuit`, `prune` ou toute surface sombre. Version principale. |
| `didascalia-symbole-clair.svg` | Sur blanc ou sur `surface` claire : documents, PDF régie, site. |
| `didascalia-icone-app.svg` | Icône macOS et Windows : le symbole nuit dans un carré `nuit` aux coins arrondis (`radius-icone`). |
| `didascalia-symbole-blanc.svg` · `didascalia-symbole-noir.svg` | Une seule encre : gravure, tampon, impression noir et blanc, fond photo. |

### Avec le nom

Le symbole se place à gauche du nom, sa hauteur égale à la hauteur de capitale × 1,6. L'écart entre les deux fait 4 pixels de grille. Le nom est composé en Space Grotesk 500, couleur `texte` (le style `titre-xl` de l'interface est en 700 : il ne sert pas au logo).

### À ne pas faire

- Arrondir les pixels, les fusionner ou lisser le dégradé.
- Changer la couleur de la base : elle est toujours `tungstene` (`#C77412` sur fond clair).
- Remplacer le D du nom par le symbole.
- Poser le symbole nuit sur un fond clair : son sommet `brume` disparaît.
- Déformer, faire pivoter ou ajouter une ombre.

## Les couleurs

La palette s'appelle « Gélatine et tungstène » : le violet d'un filtre de projecteur et une seule touche chaude, couleur d'ampoule.

- **Le violet, c'est la marque.** `nuit`, `prune`, `encre`, `violet`, `lilas` et `brume` couvrent tous les fonds, textes et contrôles.
- **Le tungstène, c'est le direct.** `tungstene` ne sert qu'à ce qui est à l'écran en ce moment : la base du symbole, le surtitre en cours, le voyant de diffusion. Il ne décore jamais rien. Dans la régie, si quelque chose est ambre, c'est que le public le voit.
- **L'alerte a sa propre couleur.** `alerte` (rouge corail) ne se confond ni avec le violet ni avec l'ambre. Elle s'accompagne toujours d'une icône et d'un libellé.

Deux thèmes : **Régie** (sombre, par défaut dans l'application) et **Document** (clair, pour le PDF régie, les exports et l'impression). Les jetons de rôle (`fond`, `texte`, `action`, `direct`…) changent de valeur selon le thème. Les jetons de marque (`nuit` à `tungstene`) restent fixes.

**Dans le noir.** Un violet foncé éblouit moins qu'un bleu-vert, mais plus qu'un ambre ou un rouge. En régie, garder les grands aplats en `nuit` et `prune`, et réserver les couleurs claires au texte et aux petits éléments. Un futur « mode spectacle » plus sombre pourra baisser `texte` vers `lilas` et `action` vers `encre`.

## La typographie

- **Space Grotesk** (Google Fonts) pour tout : titres, interface, nom. Elle a un côté technique (formes géométriques, chiffres nets) qui va avec une régie.
- **JetBrains Mono** (Google Fonts) pour ce qui se compte et se tape : numéros de surtitre (`numero`), messages OSC (`code`), coordonnées en pixels. Les chiffres à chasse fixe gardent les colonnes alignées.
- Pas d'italique dans l'interface : dans un surtitre, l'italique a un sens (didascalie, voix off). On le garde pour ça.

## Le ton

- En français, phrases courtes, à l'infinitif pour les actions : « Importer », « Diffuser », « Passer au noir ».
- On parle comme en régie : « surtitre », « repère », « sortie », « mise en page », « noir ». Pas « slide », pas « sous-titre ».
- Une alerte dit le problème et le chiffre : « Ligne trop longue : 46 caractères sur 40. » Pas de point d'exclamation.

## Iconographie

Les icônes reprennent la logique du symbole : traits de 1,5 px, angles nets, et le moins de courbes possible. La couleur `tungstene` n'apparaît dans une icône que pour signaler le direct.
