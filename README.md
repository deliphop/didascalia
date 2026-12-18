# Didascalia — version 0.8

Didascalia est un logiciel local pour écrire et diffuser les surtitres d'un spectacle, en plusieurs langues, depuis la régie. Il fonctionne sans compte, sans internet et sans cloud. Un spectacle est un simple fichier `.dida`, que vous pouvez copier sur une clé USB.

Didascalia s'appelait auparavant Surtitreur : voir « Passer de Surtitreur à Didascalia » plus bas.

## Installation

### Windows

1. Lancez `Didascalia-0.8.1-Windows-installation.exe`.
2. Le logiciel n'est pas signé. Windows affiche « Windows a protégé votre ordinateur ». Cliquez sur **Informations complémentaires**, puis sur **Exécuter quand même**.
3. Choisissez l'installation **pour vous seulement** : les mises à jour s'installeront ensuite sans droits d'administrateur. Installé pour tous les utilisateurs, Didascalia demandera l'autorisation de Windows à chaque mise à jour.
4. Le pare-feu peut demander l'autorisation d'accéder au réseau. Acceptez pour le **réseau privé** : c'est ce qui permet de recevoir l'OSC et d'utiliser la télécommande web.
5. Vous utilisiez une version dézippée (0.7 ou avant) ? Supprimez simplement son dossier : les réglages et les spectacles ne sont pas dedans.

### Mac

Il y a deux versions. Choisissez celle qui correspond à votre Mac (menu  › À propos de ce Mac) :

- `Didascalia-0.8.1-mac-AppleSilicon.zip` pour une puce M1, M2, M3, M4… ;
- `Didascalia-0.8.1-mac-Intel.zip` pour un processeur Intel.

1. Dézippez le fichier, puis glissez `Didascalia.app` dans le dossier **Applications**.
2. L'application n'est pas signée par Apple. Ouvrez le **Terminal** et lancez ces deux commandes :

   ```
   xattr -cr /Applications/Didascalia.app
   codesign --force --deep --sign - /Applications/Didascalia.app
   ```

   La première retire la mise en quarantaine posée sur les fichiers téléchargés. La seconde applique une signature locale (« ad hoc »), sans laquelle un Mac Apple Silicon refuse de lancer l'application. Sur un Mac Intel, la première commande suffit en général.
3. Lancez Didascalia. Si macOS le bloque encore, ouvrez **Réglages Système › Confidentialité et sécurité** et cliquez sur **Ouvrir quand même**.
4. macOS demande l'accès au **réseau local** : acceptez, sinon l'OSC et la télécommande web ne fonctionneront pas.

Ces commandes ne servent qu'à la première installation : les mises à jour suivantes s'installent depuis Didascalia (voir « Mises à jour »).

### Linux (Ubuntu, Debian)

1. Installez le paquet : double-clic sur `Didascalia-0.8.1-Linux.deb`, ou dans un terminal, depuis le dossier du fichier :

   ```
   sudo apt install ./Didascalia-0.8.1-Linux.deb
   ```

   `apt` installe aussi les bibliothèques dont Didascalia a besoin.
2. Lancez Didascalia depuis le menu des applications. Ce raccourci démarre Didascalia en mode X11 (XWayland) : dans une session Wayland, une application ne peut pas choisir l'écran où s'ouvre sa fenêtre, et les sorties ne s'ouvriraient pas en plein écran sur le bon écran. Depuis un terminal, lancez `didascalia --ozone-platform=x11`.
3. Réseau : si le pare-feu (ufw) est activé, ouvrez les ports de l'OSC (UDP 9010 par défaut) et de la télécommande web (TCP 8090). Pour que les autres machines trouvent les sources NDI, le service `avahi-daemon` doit tourner ; c'est le cas par défaut sur Ubuntu.
4. Pour désinstaller : `sudo apt remove didascalia`.

## Mises à jour

Didascalia regarde au démarrage, puis toutes les 6 heures, si une nouvelle version a été publiée sur la page GitHub du projet. Cette recherche ne télécharge qu'une petite liste : rien n'est téléchargé ni installé sans votre clic. Sans internet, rien ne se passe.

- Un **bandeau** l'annonce en mode Édition, jamais en mode Spectacle. **Voir les nouveautés** ouvre la fenêtre des mises à jour ; **Plus tard** ne signale plus cette version. Le menu **Aide › Rechercher une mise à jour…** (sur Mac : menu Didascalia) la retrouve à tout moment.
- **Télécharger**, puis **Installer et redémarrer**. Chaque fichier est vérifié avec la signature de Didascalia (fichier `.minisig`) : un fichier modifié, ou signé par quelqu'un d'autre, est refusé et supprimé.
- Rien ne se télécharge ni ne s'installe tant que les sorties sont affichées ou qu'un REC tourne. Avant de redémarrer, Didascalia demande s'il faut enregistrer le spectacle modifié ; le dernier spectacle enregistré se rouvre ensuite.
- **Mac** : Didascalia remplace l'application et se relance. L'ancienne version est gardée dans `~/Library/Application Support/Didascalia/maj/ancienne version`. Didascalia doit être dans un dossier où votre compte peut écrire (Applications, avec un compte administrateur). macOS peut redemander l'accès au réseau local après une mise à jour.
- **Windows** : l'installateur s'exécute sans fenêtre, puis relance Didascalia.
- **Linux** : le système demande le mot de passe administrateur pour installer le paquet, puis Didascalia se relance.
- La recherche automatique se coupe dans la fenêtre des mises à jour.
- Une version construite à la main (`npm run dist:…`) ne cherche pas de mises à jour : seules les versions publiées par GitHub connaissent l'adresse du dépôt.

## Nouveautés de la 0.8.1

Le format des fichiers ne change pas : la 0.8.0 et la 0.8.1 ouvrent les mêmes spectacles.

- **Toutes les sorties côte à côte** en mode Spectacle. Avec plusieurs sorties (jusqu'à six sans défilement), le bouton **Toutes** les affiche ensemble ; un clic sur une sortie l'agrandit. Une erreur sur la sortie qu'on ne regardait pas ne passe plus inaperçue.
- **État réel de chaque sortie**, sous son aperçu : l'écran où elle s'affiche, « Fenêtre de test », « Écran non branché » ou « Fenêtre fermée », et pour le NDI le nombre de récepteurs connectés ou une taille qui n'est pas une taille vidéo.
- **Mire de réglage** (Réglages › Sorties, sur une sortie ou sur toutes, écrans et NDI) : cadre au bord exact de l'image, quadrillage carré, cercle, marge de 5 %, nom et taille de la sortie. Une image rognée perd un côté du cadre ; une image étirée déforme le cercle. Un GO, un NOIR ou le masquage des sorties arrête la mire, et elle n'apparaît ni dans le REC ni dans l'envoi OSC.
- **Page de chaque version sur GitHub** : le tableau des fichiers et les instructions d'installation y sont ajoutés automatiquement.

L'aperçu d'une sortie montre ce que Didascalia envoie, pas ce que le projecteur ou le récepteur NDI affiche : un câble débranché après l'ordinateur n'y apparaît pas.

## Nouveautés de la 0.8

> Le format des fichiers passe à la version 4 (couleur et taille du texte par sortie). La 0.7 ouvre un spectacle enregistré en 0.8 avec un avertissement, mais l'enregistrer en 0.7 perdrait ces réglages : **installez la 0.8 sur toutes les machines qui ouvrent le spectacle.**

- **Mises à jour depuis Didascalia**, vérifiées par signature : voir « Mises à jour ». Sous Windows, Didascalia s'installe désormais avec un **installateur**.
- **Couleur de l'écran par sortie** (Réglages › Sorties) : elle remplit toute la sortie autour du texte, quel que soit le fond du surtitre. Les surtitres gardent leurs propres couleurs (blanc par défaut).
- **Taille du texte par sortie** (de 20 à 500 %), pour un écran plus petit ou plus grand que les autres.
- **NDI** : un avertissement signale une taille de sortie qui n'est pas une taille vidéo (beaucoup de mélangeurs étirent alors l'image, et le texte sort déformé) ou une taille impaire (une ligne perdue à l'arrivée). Le bouton **Passer en 1920 × 1080** corrige.
- **Import Glypheo**, corrigé sur un vrai fichier de compagnie :
  - le bouton **Importer** accepte aussi les fichiers `.glypheo` ;
  - **taille du texte** : celle des surtitres (et non celle de la piste, que les surtitres remplacent presque toujours) multipliée par le zoom du panneau, en pixels de l'écran ;
  - **sorties** à la taille de l'écran enregistré dans le fichier, sinon 1920 × 1080. Le panneau est placé sur l'écran d'après ses alignements. Quand les zooms diffèrent, chaque sortie reçoit sa propre taille du texte ;
  - le **fond du panneau** devient la couleur de l'écran de sa sortie ;
  - les **teintes presque identiques** se réunissent en une seule couleur de la palette (par exemple 23 jaunes) ;
  - les **espaces** en début et en fin de ligne sont retirés, et les **ligatures** (ﬀ, ﬁ…) remplacées par leurs lettres ;
  - les **pistes vides** ne deviennent pas des langues, et les **limites des alertes** ne tiennent compte que des langues affichées ;
  - le rapport ne signale plus les attributs de texte sans effet (fausses alertes).
- **À vérifier** : l'emplacement du panneau sur l'écran, lu dans ses alignements, reste une hypothèse. Comparez avec Glypheo ; une capture des réglages du panneau dans Glypheo permettrait de le confirmer.

## Nouveautés de la 0.7

Le format des fichiers ne change pas : un spectacle enregistré en 0.7 s'ouvre tel quel dans la 0.6.

- **Version Linux** (Ubuntu, Debian) : un paquet `.deb`, voir « Installation ».
- **Ouvrir un fichier Glypheo** (accueils, captations) : Fichier › Ouvrir… accepte les fichiers `.glypheo`, tout comme Fichier › Ouvrir un fichier Glypheo…. Le fichier devient un nouveau spectacle, à enregistrer en `.dida`. Le fichier Glypheo n'est pas modifié.
  - Avant d'ouvrir, une fenêtre liste les **panneaux**, avec la taille de la sortie que chacun deviendra : décochez ceux qui ne servent pas. Elle montre aussi un **rapport** de ce qui est repris, adapté, perdu et à vérifier. « Copier le rapport » le garde en texte.
  - **Pistes → langues** : le nom (FR, Français, English… sont reconnus), la couleur, la taille relative et l'italique. La police et la taille du spectacle viennent de la première piste.
  - **Panneaux → sorties** aux mêmes proportions. Le panneau le plus large devient une sortie de 1920 px de large et les autres suivent ; le texte garde la même place que dans le panneau. Le zoom de chaque panneau est reporté sur la taille de sa sortie, puisque la taille du texte est la même pour tout le spectacle. Une mise en page « Glypheo » est créée et choisie par défaut. L'écran de chaque sortie reste à choisir (Réglages › Sorties). Gardez la résolution importée : la sortie s'adapte à l'écran, alors que si vous changez la résolution, la taille du texte ne suit pas.
  - **Groupes → repères** (quand il y a plusieurs groupes). Les surtitres **désactivés** restent désactivés. Une **transition** devient un fondu enchaîné de même durée ; si tous les surtitres en ont une, elle devient la transition du spectacle.
  - **Mise en forme** : gras, italique, couleur de quelques mots ou de toute la cellule (les couleurs rejoignent la palette), taille différente sur tout un surtitre (taille de cellule). Le souligné, une autre police ou une taille différente sur quelques mots seulement ne sont pas repris : le rapport donne les numéros concernés.
  - **Numéros** : Didascalia numérote 1, 2, 3… Quand le numéro Glypheo diffère (surtitres intermédiaires), il est écrit dans la note du surtitre (« Glypheo n° 12.1 ») : colonne Notes de la grille, panneau de droite et PDF avec les notes. La colonne Notes s'affiche d'elle-même après l'import.
  - Les limites des alertes (caractères par ligne, nombre de lignes) sont calées sur le plus long du fichier, pour ne pas tout signaler en alerte.
  - **À vérifier sur un vrai fichier** : Glypheo ne documente pas son format. Le zoom (supposé agrandir le texte dans le panneau), la position verticale (0 = au milieu du panneau), le moment des transitions (à l'arrivée du surtitre) et la numérotation des intermédiaires sont des hypothèses, rappelées dans le rapport. Comparez avec Glypheo avant de jouer.

## Nouveautés de la 0.6

> Comme pour la 0.5 : **installez la 0.6 sur toutes les machines qui ouvrent le spectacle.** Un fichier enregistré en 0.6 s'ouvre dans la 0.5 avec un avertissement, mais sans les tailles de cellule ni l'envoi OSC, et l'enregistrer en 0.5 les perdrait.

- **Envoyer de l'OSC** (Réglages › **Envoi OSC**) vers une console (Eos), un logiciel (QLab, Ableton avec AbletonOSC) ou Companion pour relayer vers plusieurs machines.
  - **Destinations** : un nom, une adresse IP, un port. L'état de chaque destination indique les envois et les erreurs visibles de notre côté (adresse introuvable, réseau injoignable). L'UDP ne confirme jamais la réception.
  - **Messages des événements** : surtitre affiché, noir, fin du noir, retour au début, ou tout changement. Adresse et arguments (entier, décimal, texte) au choix, avec des variables : `{numero}`, `{suivant}`, `{texte}` (langue de référence), `{texte:de}` (une langue par son code ou son nom), `{personnage}`, `{noir}`, `{total}`. Exemple : `/eos/cue/1/{numero}/fire` lance le cue d'Eos du même numéro.
  - **Messages attachés à un surtitre** (panneau de droite de l'éditeur) : « quand ce surtitre s'affiche, envoyer ceci ». Ils suivent le surtitre si on en insère d'autres avant lui. Repère ↗ dans le tableau et dans la liste de la régie ; la carte « Suivant » annonce ce qui partira.
  - **Envoi armé / désarmé** : tant que l'envoi est désarmé, rien ne part, sauf les tests (bouton « Tester » de chaque message). Le voyant « ↗ OSC » de la régie montre l'état et passe en rouge si une destination a une erreur.
  - **Seulement au GO** : un message peut ne pas partir avec Précédent ni avec « Aller au n° ». Le suivant automatique compte comme un GO.
  - Rien ne part quand on modifie le texte ni au redémarrage de l'application. Un surtitre dupliqué ne reprend pas les messages OSC de l'original ; une fusion les garde.
  - L'ancien « Renvoyer l'état vers » est devenu une destination et deux messages déjà réglés (`/didascalia/current`, `/didascalia/black`), armés : ce qui marchait continue de marcher.
  - Eos : selon un retour d'utilisateurs, chaque commande OSC reçue efface la ligne de commande de la console. ETC conseille de passer par un utilisateur d'arrière-plan (`/eos/user/<n>/…`).
- **Taille d'une cellule**, à titre d'exception : plus grande pour une réplique importante, plus petite pour qu'une ligne tienne. Dans la ligne de mise en forme, à côté de la couleur de cellule, ou au clic droit, en % de la taille de la langue (70 à 150 %). Repère « 125 % » dans la cellule, en régie et dans le PDF. La limite de caractères des alertes suit la taille de la cellule et celle de la langue. La taille ne passe pas par l'export Excel : elle reste dans le fichier `.dida`.
- **Les 5 lignes les plus longues** d'une langue, dans le menu ▾ de sa colonne, classées par largeur réelle à l'écran (police, taille, italique). Un clic pour y aller, puis Scinder.
- **La ligne la plus large de chaque sortie**, dans Réglages › Texte : la place qu'elle prend dans sa zone (au-delà de 100 %, elle passe à la ligne à l'écran), le nombre de surtitres qui débordent, « Aller » et « Envoyer en direct » pour régler la taille sur le vrai écran.
- **Tableau** : une cellule mise en forme trop longue pour sa case défile, comme les autres.
- Sur les écrans de 1280 à 1366 pixels, « À revoir » et « Désactivé » ne gardent que leur symbole (⚑, ⊘) pour que la ligne de mise en forme tienne.

## Nouveautés de la 0.5.1

- **Le tableau montre le texte comme sur scène** : italique, gras et couleurs (mots, cellule, personnage, langue), sans balises. Les balises n'apparaissent que dans la cellule où l'on écrit ; cliquer dans un texte place le curseur au même endroit. Une couleur trop sombre pour rester lisible sur l'interface est montrée par un soulignement de sa couleur. Un surtitre désactivé reste grisé et barré.
- **« Coupé » devient « Désactivé »**, pour ne pas le confondre avec la transition « Cut ». Rien ne change dans le fonctionnement, et les fichiers de la 0.5.0 s'ouvrent tels quels.
- La transition sans fondu s'appelle **« Cut »**, le mot de la régie (« Franc » dans la 0.5.0).
- Le sélecteur **Édition / Spectacle est centré** sur la fenêtre.
- PDF : la mention « désactivé » tient sur une ligne sous le numéro.

## Nouveautés de la 0.5

> **Installez la 0.5 sur toutes les machines qui ouvrent le spectacle.** Un fichier enregistré en 0.5 et ouvert dans la 0.4 afficherait les balises de couleur en clair à l'écran (`<c=Jaune>…`) et jouerait les surtitres désactivés. La 0.5 ouvre sans problème les fichiers de la 0.4, et préviendra désormais si un fichier vient d'une version plus récente.

- **Langues par sortie.** Réglages › Sorties › **Langues** : chaque sortie choisit ses langues, quelle que soit la mise en page du surtitre. Par exemple Sortie 1 (HDMI) en français, Sortie 2 (NDI) en français et anglais, Sortie 3 (NDI) en allemand. Par défaut, « Toutes les langues », y compris celles ajoutées plus tard. Une sortie garde toujours au moins une langue ; l'ordre à l'écran suit celui des colonnes.
- **Couleurs des surtitres.** Blancs par défaut, comme avant. On peut maintenant colorer :
  - **une langue** : bouton ▾ sur l'en-tête de sa colonne (avec sa taille et l'italique) ;
  - **une cellule** : un surtitre dans une langue (ligne de mise en forme, ou clic droit) ;
  - **des mots** : sélectionnez-les, puis **A▾** dans la ligne de mise en forme (ou clic droit). Dans le texte, cela s'écrit `<c=Jaune>mots</c>`.
  - Le plus précis gagne : **mots › cellule › personnage › langue › couleur générale** (Réglages › Texte).
  - Une **palette** de couleurs nommées (Réglages › Texte) : changer une couleur la change partout ; la renommer met le texte à jour. Une couleur libre (`#ff8800`) reste possible.
- **Éditeur réorganisé.** Tout ce qui se règle surtitre par surtitre est visible au-dessus du tableau, sans ouvrir de menu : une ligne pour la structure (insérer, scinder, déplacer…), une ligne de mise en forme (italique, gras, couleur des mots, couleur de la cellule, personnage, mise en page, fond, transition, suivant auto, à revoir, désactivé). Le panneau de droite ne garde que l'aperçu, l'état du surtitre, la note et les alertes.
- **« À revoir ».** Pendant un filage, **R** (ou OSC `/didascalia/revoir`, ou une touche MIDI à apprendre dans Réglages › Pilotage) marque le surtitre à l'écran, même au noir. En édition, R ou le bouton ⚑ marque la sélection. Le bouton **⚑ n à revoir** de la barre d'outils mène de l'un à l'autre. Rien ne change à l'écran ; une marque s'annule comme toute modification.
- **Surtitres désactivés** (« coupés » dans la 0.5.0). Un surtitre désactivé garde son numéro, mais GO, Précédent et le suivant automatique passent par-dessus. Demandé par son numéro (« Aller au n° »), il s'affiche quand même, et la régie le signale. Le PDF le montre barré, le SRT estimé l'ignore.
- **Clic droit dans un texte** : orthographe (suggestions et ajout au dictionnaire), couper/copier/coller, italique, gras, couleur des mots, couleur de la cellule, à revoir, désactivé.
- **Excel aller-retour avec les couleurs.** L'export garde la couleur des cellules et des mots, et barre les surtitres désactivés ; le réimport les relit. À l'import d'un tableau en couleur, une case permet d'ignorer ses couleurs si ce sont des annotations du traducteur (« à vérifier » en rouge, par exemple).
- La transition « Coupe » s'appelle maintenant **« Cut »** (sans fondu).

## Nouveautés de la 0.4

- **Nouveau nom : Didascalia**, avec sa charte graphique (dossier `charte/`) : symbole, couleurs, polices Space Grotesk et JetBrains Mono intégrées à l'application. La charte ne s'applique qu'à l'interface. **Les surtitres ne changent pas** : blancs par défaut, toutes les couleurs, polices et fonds restent ceux que vous réglez.
- **Ce que veulent dire les couleurs de la régie :**
  - **aplat ambre** (texte foncé, « EN DIRECT ») : le surtitre que le public voit en ce moment, et le bouton des sorties quand elles sont affichées ;
  - **contour ambre** : ce qui est mis en valeur (ligne sélectionnée, onglet actif) ;
  - **aplat lilas** : la position en cours quand le public ne la voit pas (sorties masquées, ou noir) ;
  - **violet** : les boutons et les champs ;
  - **rouge corail avec ⚠** : les alertes. Le REC en cours est aussi en corail, avec « ● REC ».
- **Fichiers `.dida`.** Les fichiers `.surt` s'ouvrent toujours (voir plus bas).
- **PDF régie** aux couleurs de la charte (thème clair « Document »).
- **Télécommande web** aux couleurs de la charte. Le cadre du surtitre en cours n'est ambre que si le public le voit.

## Nouveautés de la 0.3

- **Sortie NDI facultative.** Chaque sortie peut être diffusée à l'écran, à l'écran et en NDI, ou en NDI seulement, avec ou sans fond transparent. Voir la section NDI plus bas.

## Nouveautés de la 0.2

- **Sortie de secours.** Si une sortie recouvre l'écran de la régie, un bandeau bleu indique comment la masquer : **Échap**, **⌘/Ctrl + Maj + P**, ou le bouton « Masquer les sorties ». Quitter le logiciel masque d'abord cette sortie, pour que la question « Enregistrer ? » reste visible.
- **Câble HDMI débranché puis rebranché.** La sortie revient d'elle-même sur l'écran à son rebranchement. Dans la 0.1, elle restait dans une fenêtre de test.
- **Transitions par surtitre.** Coupe, fondu enchaîné ou fondu par le noir, avec une durée réglable dans le panneau de droite de l'éditeur. Sans choix particulier, c'est la transition du spectacle qui s'applique (Réglages › Texte). La touche NOIR a son propre fondu. Un GO pendant un fondu fait arriver le surtitre suivant immédiatement.
- **Enchaînement automatique.** « Suivant auto : X s » sur un surtitre : il passe seul au suivant, avec un compte à rebours dans la régie. GO, Précédent ou NOIR annulent l'attente.
- **REC et export SRT pour la captation.** Voir plus bas.
- **Polices.** Une alerte s'affiche si la police du spectacle n'est pas installée sur l'ordinateur. Une police peut aussi être intégrée au fichier du projet (Réglages › Texte) pour voyager avec le spectacle.

## Passer de Surtitreur à Didascalia

- **Vos réglages suivent.** Au premier lancement, Didascalia copie depuis l'ancien dossier de Surtitreur : réglages, dernier projet ouvert, copies de secours, enregistrements REC en attente et copie de récupération. L'ancien dossier n'est pas modifié.
- **Vos fichiers `.surt` s'ouvrent normalement.** Au premier enregistrement, Didascalia crée `nom.dida` à côté du `.surt`, qui reste intact. Si un `nom.dida` existe déjà, le logiciel demande où enregistrer pour ne rien écraser. Surtitreur 0.3 ne propose pas les `.dida` dans sa fenêtre d'ouverture : installez la 0.4 sur toutes les machines, ou, en dépannage, renommez une copie du `.dida` en `.surt`.
- **OSC :** `/surtitreur/…` fonctionne toujours. Le retour d'état part maintenant sur `/didascalia/current` et `/didascalia/black` : si vous l'utilisiez dans TouchOSC ou QLab, changez ces deux adresses.
- **NDI :** le nom de source par défaut devient « Didascalia - nom de la sortie ». Si Millumin, OBS ou la régie vidéo s'abonnaient à « Surtitreur - … », sélectionnez la nouvelle source, ou tapez l'ancien nom dans **Réglages › Sorties › Nom de la source NDI**.
- **Mac :** c'est une nouvelle application pour macOS (nouvel identifiant). Refaites les deux commandes du Terminal ci-dessus pour `Didascalia.app` et acceptez à nouveau l'accès au réseau local. Vous pouvez ensuite supprimer `Surtitreur.app`.
- **Windows :** le pare-feu redemande l'autorisation pour `Didascalia.exe` : acceptez pour le réseau privé.

## Prise en main

1. **Importer** votre tableau de traductions (Excel `.xlsx`, `.csv`, ou tableau dans un document Word `.docx`). Chaque colonne est associée à une langue, au personnage, à une note ou à un repère. Les titres de colonnes « Français », « Deutsch », « Italiano », « Personnage »… sont reconnus automatiquement. L'italique et le gras d'Excel et de Word sont conservés.
2. Pour un texte dans **une seule langue** (`.txt`, `.docx` sans tableau), le découpage est automatique : nombre de caractères par ligne, nombre de lignes, tolérance pour ne pas laisser un mot seul avant la fin de la phrase. Un aperçu s'affiche avant de valider.
3. **Réglages › Sorties** : choisissez l'écran (vidéoprojecteur, écran LED…). « Fenêtre de test » permet de travailler sans projecteur.
4. **Réglages › Mises en page** : faites glisser les blocs de texte dans l'aperçu, ou saisissez les positions au pixel. Un bloc peut contenir une ou plusieurs langues empilées.
5. **Réglages › Fonds** : couleur et opacité du fond du texte, et couleur de tout l'écran. Un fond peut être choisi pour un surtitre précis, ou forcé en direct pendant le spectacle (par exemple un fond rouge quand la lumière est entièrement rouge).
6. Passez en **mode Spectacle** et cliquez sur **Afficher les sorties**.

## Éditeur

- Une ligne par surtitre, une colonne par langue. Entrée crée un retour à la ligne à l'écran.
- `<i>…</i>` et `<b>…</b>` pour l'italique et le gras (Ctrl/⌘+I et Ctrl/⌘+B), `<c=Nom>…</c>` pour des mots en couleur. Ces balises ne se voient que dans la cellule où l'on écrit. Le plus simple est de passer par la ligne de mise en forme ou le clic droit.
- La ligne de mise en forme s'applique à la sélection : plusieurs surtitres à la fois si vous en sélectionnez plusieurs (Maj ou Cmd/Ctrl + clic sur les numéros). La couleur de cellule concerne la langue de la colonne où se trouve le curseur.
- Les alertes (⚠) signalent les lignes trop longues, le nombre de lignes dépassé et les traductions manquantes.
- Les **repères** (acte, scène, indication) structurent le texte. Ils apparaissent dans la régie et le PDF, jamais à l'écran.
- Annuler et rétablir, jusqu’à 300 étapes pendant la session.
- Rechercher et remplacer, dans une langue ou dans toutes, avec expressions régulières en option.

## Raccourcis (hors saisie de texte)

| Touche | Action |
| --- | --- |
| Espace, →, Page suivante | GO (surtitre suivant) |
| ←, Page précédente | Surtitre précédent |
| B ou point | Noir / rétablir |
| Début | Revenir au début (écran vide) |
| Chiffres puis Entrée | Aller à ce numéro (mode spectacle) |
| R | À revoir : le surtitre à l'écran (spectacle), la sélection (édition) |
| Échap | Quitter un champ de texte |

Les touches sont modifiables dans **Réglages › Pilotage**. Une télécommande de présentation USB fonctionne comme un clavier.

## OSC

Le logiciel écoute en UDP sur le port **9010** (modifiable). Le préfixe `/didascalia` est facultatif. L'ancien préfixe `/surtitreur` fonctionne toujours : vos cues QLab existantes n'ont pas besoin d'être modifiées.

| Message | Action |
| --- | --- |
| `/didascalia/go` | Suivant |
| `/didascalia/back` | Précédent |
| `/didascalia/goto 12` | Aller au surtitre n° 12 |
| `/didascalia/black` | Noir en bascule ; avec `1` ou `0` : noir ou rétablir |
| `/didascalia/black/toggle` | Noir en bascule, sans réagir au relâchement d'un bouton |
| `/didascalia/first` | Revenir au début |
| `/didascalia/layout "Nom"` | Mise en page (par nom ou numéro ; `0` = automatique) |
| `/didascalia/fond "Nom"` | Forcer un fond (par nom ou numéro ; `0` = automatique) |
| `/didascalia/rec 1` / `/didascalia/rec 0` | Démarrer / arrêter l'enregistrement des tops (REC) |
| `/didascalia/rec/toggle` | REC en bascule, sans réagir au relâchement d'un bouton |
| `/didascalia/revoir` | Marquer « à revoir » le surtitre à l'écran |

Les boutons qui envoient `1` à l'appui et `0` au relâchement (TouchOSC) ne déclenchent qu'une seule fois.

Pour **envoyer** de l'OSC (vers Eos, QLab, Companion…), voir Réglages › Envoi OSC et les nouveautés de la 0.6 ci-dessus.

Depuis QLab : utilisez une cue Network, protocole OSC, vers l'adresse IP de la machine de surtitrage, port 9010.

## NDI (facultatif)

NDI envoie l'image des surtitres sur le réseau local, vers Millumin, OBS, vMix, Resolume ou une régie vidéo, sans câble HDMI.

1. Dans **Réglages › Sorties**, réglez **Diffusion** sur :
   - **Écran + NDI** : la sortie s'affiche à l'écran et part aussi en NDI ;
   - **NDI seulement** : aucune fenêtre à l'écran, seulement la source NDI.
2. Réglez les options de la source :
   - **Nom de la source NDI** : c'est le nom qui apparaîtra dans les autres logiciels ;
   - **Images par seconde** : 25, 30, 50 ou 60 ;
   - **Fond transparent** : seuls le texte et son fond sont envoyés, avec le canal alpha, pour être incrustés sur une autre image. La couleur de l'écran est alors ignorée.
3. Cliquez sur **Afficher les sorties**. La source NDI apparaît sur le réseau, et disparaît quand vous masquez les sorties.

**Suivi :** un voyant NDI dans la régie indique l'état et le nombre de récepteurs connectés. Pour vérifier sans autre logiciel, utilisez NDI Studio Monitor, inclus dans les NDI Tools gratuits.

**Réseau :**
- L'ordinateur de surtitrage et le récepteur doivent être sur le même réseau local.
- Sous Windows, autorisez Didascalia dans le pare-feu pour le réseau privé.
- Sur Mac, acceptez l'accès au réseau local.

**Sécurité :** NDI est facultatif. Si la bibliothèque NDI ne peut pas se charger, la régie l'indique, et Didascalia et les sorties HDMI continuent de fonctionner normalement.

NDI® est une marque déposée de Vizrt NDI AB — https://ndi.video. La bibliothèque NDI est fournie sous la licence du NDI SDK ; le texte de cette licence et des licences tierces se trouve dans le dossier de l'application (`libndi_licenses.txt`, `LICENSE.pdf`).

## REC et sous-titres SRT pour la captation

1. Pendant la représentation filmée, appuyez sur **REC** dans la régie, ou envoyez `/didascalia/rec 1` depuis QLab. Chaque GO, chaque noir et chaque retour au début sont notés à la milliseconde.
2. Arrêtez le REC à la fin. L'enregistrement est rangé dans le projet : pensez à enregistrer le projet.
3. Choisissez **Exporter › Sous-titres SRT (captation)**. Vous obtenez un fichier par langue, ou toutes les langues dans un seul fichier.
   - **Point zéro** : soit l'appui sur REC (00:00:00), soit l'heure du jour, pour une caméra en timecode « heure du jour ».
   - **Décalage** : il s'ajoute à tous les horaires.
   - Les surtitres restés moins de 0,2 s à l'écran (passés rapidement) sont ignorés.
   - Les transitions n'apparaissent pas dans le SRT.
4. En postproduction, le monteur cale le premier sous-titre sur la première réplique entendue. Tout le reste suit.

Un enregistrement en cours est écrit sur le disque toutes les secondes. Après un plantage, il est récupéré au redémarrage.

**Enchaînement automatique d'après un enregistrement :** faites les tops d'une chanson une fois en répétition avec REC. Sélectionnez ensuite les surtitres de la chanson, puis cliquez sur **Durées depuis un enregistrement REC…** dans le panneau de droite. Chaque surtitre reprend la durée qu'il avait dans l'enregistrement ; le dernier de la sélection reste manuel.

## MIDI

**Réglages › Pilotage › MIDI** : cliquez sur **Apprendre**, puis appuyez sur la touche ou le contrôleur de votre appareil. Les notes, les contrôleurs (CC) et les changements de programme sont reconnus. Aucun pilote n'est nécessaire.

## Télécommande web

Ouvrez l'adresse affichée dans **Réglages › Pilotage** (par exemple `http://192.168.1.10:8090`) sur une tablette, un téléphone ou un autre ordinateur connecté au même réseau. Elle affiche le surtitre en cours et le suivant, avec GO, Précédent, Noir et Aller au n°. Un code d'accès est possible.

## Sécurité du spectacle

- Les sorties tournent séparément de l'éditeur. Si l'interface plante, elle se recharge et les surtitres restent à l'écran.
- Une copie de récupération est écrite toutes les 30 secondes. Après un arrêt brutal, le logiciel propose de la récupérer.
- À chaque enregistrement, l'ancienne version est copiée dans un dossier de copies de secours (les 30 dernières). Menu **Fichier › Ouvrir le dossier des copies de secours**.
- La position dans le spectacle est mémorisée. Après un redémarrage, elle est restaurée **en noir** : appuyez sur NOIR pour réafficher le surtitre, ou sur GO pour continuer.
- Quitter pendant que les sorties sont affichées demande une confirmation.
- Si une sortie recouvre l'écran de la régie : Échap, ⌘/Ctrl + Maj + P, ou le bouton du bandeau bleu pour la masquer.

## Exports

- **PDF pour la régie** : numéros, langues côte à côte, personnages, repères, notes en option.
- **Tableur Excel** et **CSV** : à envoyer aux traducteurs. Le fichier Excel se réimporte tel quel, avec l'italique, le gras, les couleurs et les surtitres désactivés (barrés). Le CSV ne garde que les balises.
- **Texte** : une langue, pour la relecture.

## Limites connues

- Dans la cellule où l'on écrit, l'italique, le gras et les mots en couleur apparaissent sous forme de balises (`<i>…</i>`, `<c=Jaune>…</c>`), et le texte se remet en page en conséquence. Partout ailleurs (tableau au repos, écran, aperçu, PDF), ils sont rendus ; dans la régie, les mots en couleur sont soulignés de leur couleur. Le premier clic dans une cellule mise en forme place le curseur : pour sélectionner des mots, cliquer d'abord, puis glisser.
- Import Excel : les couleurs « de thème » d'Excel (choisies dans la première rangée de la palette d'Excel) et le noir sont ignorés ; seules les couleurs standard ou personnalisées sont reprises. L'import Word ne reprend pas les couleurs.
- Les suggestions d'orthographe du clic droit dépendent des dictionnaires du système (Mac) ou de Chromium (Windows, téléchargés une première fois). Le menu du clic droit a été testé sous Linux ; il reste à vérifier sur Mac et Windows.
- Le correcteur orthographique est celui du système. Sous Windows, il peut avoir besoin d'internet une première fois pour télécharger les dictionnaires.
- NDI a été testé avec un vrai récepteur NDI, mais seulement sous Linux. Les versions Mac et Windows utilisent les bibliothèques NDI officielles de ces systèmes ; elles sont à vérifier sur votre matériel.
- Viendront ensuite Syphon/Spout, la sortie directe sur carte Blackmagic, l'affichage sur les téléphones des spectateurs, l'import d'un SRT minuté, le réimport d'une traduction mise à jour (mettre à jour une langue depuis un nouveau tableau), les commentaires, l'historique des versions, l'import PDF et le travail à deux.
- Mises à jour : la vérification des signatures (aussi avec l'outil minisign), le téléchargement, le refus des fichiers modifiés et l'installation sous Linux (paquet installé, apt, relance) ont été testés ; la fenêtre du mot de passe administrateur de Linux, elle, n'a pas pu l'être. Le remplacement de l'application sur Mac et l'installateur silencieux de Windows n'ont pas pu être essayés ici : à vérifier lors de la première vraie mise à jour, avec l'ancienne version sous la main.
- Version Linux : testée sur Ubuntu 24.04 (installation, démarrage en utilisateur normal avec le bac à sable de sécurité, import Glypheo, NDI), mais sur un écran virtuel. Les sorties en plein écran sur de vrais écrans restent à vérifier.
- Import Glypheo : testé sur un vrai fichier de compagnie (quatre pistes, un panneau), deux projets d'essai et des fichiers fabriqués d'après le format d'Apple. L'emplacement du panneau d'après ses alignements, les intermédiaires et les transitions restent à comparer avec Glypheo. En mode spectacle, les notes (dont les numéros Glypheo) ne s'affichent pas.

## Construire depuis le code source

Il faut [Node.js](https://nodejs.org) 20 ou plus récent.

```
npm install
npm start            # lance l'application en développement
npm test             # tests du découpage, des couleurs, du SRT, de l'OSC, des fichiers, de l'import Glypheo et des mises à jour
npm run test:electron  # tests des mises à jour dans le Node d'Electron (celui de l'application)
npm run dist:mac     # construit les applications Mac (Apple Silicon et Intel), aussi depuis Linux
npm run icons        # régénère les icônes depuis la charte (rsvg-convert et ImageMagick)
npm run dist:win     # construit l'installateur Windows
npm run dist:linux   # construit le paquet Linux (.deb, Ubuntu et Debian)
```

### Publier une version (mises à jour)

Les versions sont construites, signées et publiées par GitHub (`.github/workflows/publier.yml`). Le dépôt doit être **public** : Didascalia télécharge les versions sans compte GitHub.

Une seule fois :

1. Sur votre ordinateur : `npm run cle-signature`. La clé **publique** est écrite dans `build/minisign.pub` : committez-la, chaque version de Didascalia la contient. La clé **secrète** est écrite dans `~/didascalia-signature/` : elle ne va jamais dans le dépôt.
2. Sur GitHub : **Settings › Secrets and variables › Actions › New repository secret**, nom `DIDASCALIA_CLE_SECRETE`, valeur : tout le contenu du fichier de la clé secrète.
3. Gardez une copie de la clé secrète hors de cet ordinateur (clé USB, gestionnaire de mots de passe). Sans elle, les Didascalia installés ne pourront plus être mis à jour : ils refusent toute version signée avec une autre clé.

À chaque version :

1. Changez `version` dans `package.json` et écrivez la section « Nouveautés de la X.Y » de ce README : elle devient la note de version affichée dans Didascalia.
2. Committez, puis créez et poussez l'étiquette de la version : `git tag v0.8.1` puis `git push origin v0.8.1`.
3. GitHub lance les tests, construit les versions Mac, Windows et Linux, signe chaque fichier et crée la version en **brouillon** (onglet Releases). Vérifiez-la, puis cliquez sur **Publish release** : c'est seulement à ce moment que les Didascalia installés la voient.

Pour vérifier un fichier à la main : `minisign -Vm FICHIER -p build/minisign.pub`, ou `node scripts/signature.mjs verifier FICHIER`.

NDI repose sur la bibliothèque [grandi](https://github.com/tux-tn/grandi) (licence Apache 2.0), qui installe les binaires NDI correspondant au système. Pour construire une version d'un autre système, installez aussi ses binaires, par exemple `npm install --no-save --force @grandi/win32-x64 @grandi/darwin-arm64 @grandi/darwin-x64`.

Organisation du code :

- `src/shared/` : code commun à toutes les fenêtres. On y trouve le modèle de projet (`model.js`), le découpage automatique (`split.js`), le balisage italique/gras (`markup.js`), le moteur de rendu des surtitres et des transitions (`render.js`), le PDF (`print.js`), le SRT (`srt.js`) et la conversion des fichiers Glypheo (`glypheo.js`).
- `src/main/` : le processus principal. On y trouve les fenêtres, le moteur de spectacle et l'enchaînement automatique (`show.js`), l'enregistrement REC (`recorder.js`), la sortie NDI (`ndi.js`), les fichiers (`files.js`), l'OSC (`osc.js`), la télécommande web (`remote.js`), les sorties (`outputs.js`), les imports (dont la lecture des fichiers Glypheo, `glypheo.js`), les exports et les mises à jour (`updater.js`, signatures minisign dans `signature.js` et `blake2b.js`).
- `src/renderer/editor/` : l'interface, en Preact. On y trouve la grille, la régie, les réglages, l'import et les mises à jour (`update.jsx`).
- `scripts/` : construction (`build.mjs`, `package-mac.mjs`), clés et signatures (`signature.mjs`), liste des fichiers d'une version (`manifest.mjs`).
- `src/renderer/output/` : la fenêtre de sortie. `src/renderer/remote/` : la télécommande web. `src/renderer/midi/` : l'écoute MIDI.
- `src/renderer/brand/` et `charte/` : la charte graphique de l'interface (jetons de couleur, polices, symbole, icônes). Les fenêtres de sortie ne l'utilisent jamais.

Polices de l'interface : Space Grotesk et JetBrains Mono, sous licence SIL Open Font License 1.1 (textes dans `dist/fonts/`).
