# Livre dont vous êtes le héros — Philo Bac

*Pourquoi ce dispositif, comment il est construit, et ce que vous
pouvez en attendre — ou pas.*

> Ce document s'adresse aux **parents** et aux **enseignant·e·s** qui
> découvrent le dispositif. Pour la documentation technique, voir
> [`README.md`](./README.md). Pour la liste des risques et limites,
> voir [`WARNING.md`](./WARNING.md).

---

## 1. Le problème pédagogique qu'on essaie de résoudre

La dissertation de philosophie est, pour beaucoup d'élèves de
terminale, une montagne abstraite : on leur demande de
*problématiser*, de *conceptualiser*, d'*illustrer*, d'*objecter*,
de *synthétiser* — sans qu'ils sachent toujours à quoi ces verbes
correspondent dans leur tête. La méthode est enseignée comme un plan
(I/II/III, A/B/C), mais le geste intellectuel reste invisible.

Notre intuition : on apprend mieux ces gestes **en les faisant**
qu'en les écoutant décrire. La fiction interactive — le *« livre
dont vous êtes le héros »* — est un format que les adolescents
connaissent : à chaque tour, on leur propose 3 choix qui engagent
l'histoire différemment. **Ici, chaque tour correspond en réalité à
une opération intellectuelle de la dissertation.** L'élève ne le
sait pas pendant qu'il joue. Il le découvre à la fin, quand on lui
montre que ses choix successifs forment *déjà* le squelette d'une
dissertation argumentée.

> « Tu viens de problématiser : tu as repéré la tension entre
> l'absence de contrainte extérieure et l'exercice véritable de la
> liberté. »
>
> — mise en lien italique, après le premier tour

Le pari : transformer une compétence méta (« faire une
dissertation ») en une suite d'actions concrètes (« faire un choix
dans une scène »), puis révéler la structure méta à la fin. C'est
ce qu'on appelle en sciences de l'éducation un **échafaudage**
(*scaffolding*) : on porte temporairement l'élève au-dessus de ses
moyens, pour qu'il ressente ce qu'on lui demandera bientôt de
produire seul.

---

## 2. Comment ça fonctionne, concrètement

L'élève entre dans une scène (un cadre, des personnages, une
tension liée au sujet de bac choisi — par exemple un tribunal, une
salle de garde médicale, un atelier d'artiste). À chaque tour il a
trois options A / B / C — ou peut répondre librement. Le narrateur
enchaîne précisément **cinq opérations**, dans un ordre choisi par
le serveur au démarrage de la session :

| Tour | Carte | Ce que ça veut dire concrètement |
|------|-------|----------------------------------|
| 1 | **problématiser** ou **conceptualiser** (tirage aléatoire) | Poser la tension philosophique du sujet, ou clarifier précisément les mots-clés |
| 2 | l'autre carte d'ouverture | (la complémentaire du tour 1) |
| 3 | **illustrer** | Donner un exemple concret incarné qui *fait sentir* l'enjeu |
| 4 | **objecter** | Faire porter par un personnage de la scène une position adverse réelle |
| 5 | **synthétiser** | Formuler une position qui tient ensemble les tensions précédentes |

Au tour 5, l'élève voit que toutes les cartes ont été jouées. Le
narrateur l'invite à voir **le squelette de dissertation qu'il
vient d'écrire sans le savoir** : une problématique, un plan en
deux ou trois parties avec une vraie antithèse, et une citation
authentique par partie — accompagnée d'une suggestion de
transposition vers un exemple académique réel.

---

## 3. La garantie centrale : zéro citation hallucinée

C'est le point le plus important pour vous, parents et
enseignant·e·s. Les modèles de langage actuels — y compris les plus
avancés — ont une tendance bien documentée à **inventer des
citations qui sonnent juste mais n'existent nulle part**, ou à
attribuer un texte de Spinoza à Nietzsche. Un élève qui
réutiliserait une telle citation dans une copie de bac perdrait des
points, et pire : il apprendrait à faire confiance à une source qui
ment.

Nous avons construit ce dispositif sur une **règle dure
non-négociable** : le narrateur n'a le droit de mettre entre
guillemets *que* des citations qui figurent dans un corpus fermé de
référence, et il doit les attribuer correctement à leur auteur et à
leur œuvre.

### Statistiques du corpus actuel

| Quantité | Valeur |
|----------|--------|
| Citations vérifiées | **15** |
| Auteurs du programme couverts | **10** |
| Notions du programme touchées | **9** (sur 17) |
| Sources distinctes minimum par citation | **2** (hostnames différents) |

> Le corpus actuel couvre surtout la notion **liberté** en
> profondeur (15 citations). Les autres notions (justice, État,
> conscience, devoir, vérité…) sont à peine effleurées. C'est
> volontaire pour la démo : on a préféré couvrir une notion à fond
> plutôt que toutes à moitié. Voir [`README.md`](./README.md)
> section « Vision communautaire » pour l'extension possible.

### Comment chaque citation est qualifiée

Une citation entre dans le corpus seulement si elle est attestée
par **au moins deux sources web distinctes** (hostnames
différents), avec préférence donnée aux **sources canoniques** :
Wikisource, palimpsestes.fr, philolog.fr, hyperspinoza.caute.lautre.net,
éditions universitaires en ligne. Pour chaque citation on conserve :

- le texte français de référence,
- le texte dans la langue originale (latin, grec, allemand…) quand
 applicable,
- le traducteur canonique,
- les variantes de traduction connues,
- les URLs des sources qui attestent la citation.

### Comment chaque réponse du narrateur est vérifiée en direct

À chaque fois que le narrateur produit une réponse, **quatre
niveaux de garde-fous** s'enchaînent côté serveur :

1. **Avant génération** — le serveur injecte dans la consigne du
 narrateur la carte exacte qu'il doit jouer ce tour. Le modèle
 n'a pas le choix.
2. **Pendant la génération** — la réponse est streamée token par
 token vers le navigateur. L'élève voit s'écrire en direct.
3. **Après génération** — un vérificateur extrait toutes les
 phrases entre guillemets, les compare au corpus (avec tolérance
 pour les variantes typographiques et accents — distance de
 Levenshtein normalisée, seuil 18 %), et vérifie l'attribution.
 Si une citation hallucinée ou mal attribuée est détectée, **le
 système rejette la réponse** et redemande au narrateur de la
 réécrire — sans que l'élève voie jamais la version fautive.
4. **En dernier recours** — si le narrateur reste têtu après les
 retries, le serveur **corrige lui-même** ce qui peut l'être
 (numéro d'opération, étiquette de carte) et signale la
 correction dans l'interface.

Tout cela est **visible dans l'interface** : un bandeau orange
signale les révisions automatiques quand elles ont eu lieu, un
badge vert confirme les citations corpus-vérifiées.

### Une garantie supplémentaire au moment du squelette

Le squelette final passe par un **validateur pédagogique
spécifique** qui attrape :

- Les citations correctement attribuées mais **mal placées
 sémantiquement** (par exemple Rousseau « *L'homme est né libre,
 et partout il est dans les fers* », utilisée pour défendre une
 thèse au lieu de la problématiser — bug classique du bac).
- Le **manque de diversité d'auteurs** dans le plan (deux parties
 ne peuvent pas citer le même auteur, même si c'est deux œuvres
 différentes).

Si une de ces deux fautes est détectée, le narrateur doit
réécrire le squelette.

---

## 4. Ce que vous pouvez vérifier vous-mêmes

Tout ce que produit le système est **auditable** :

- **Toutes les sessions jouées** sont conservées sur disque dans
 des fichiers de transcript intégraux (un par session, format
 JSONL append-only). Vous pouvez les relire après coup à
 l'adresse `/admin` — l'enfant tape, le narrateur répond, le
 vérificateur audite, tout est consigné.

- **Le détail de chaque citation** apparaît dans le rapport
 d'audit de chaque tour : citation extraite, auteur détecté,
 statut (vérifiée corpus / hors corpus / décorative), distance
 au texte canonique, et — si vérifiée — la source à laquelle
 elle a été matchée.

- **Le corpus complet** est un fichier texte lisible
 (`src/data/verified.jsonl`) qui inclut, pour chaque citation,
 les URLs des sources qui l'attestent. Vous pouvez les ouvrir
 une par une pour vérifier vous-mêmes.

- **Les diagnostics serveur** sont également visibles : si le
 narrateur a dû s'y reprendre à plusieurs fois, ou si le serveur
 a dû corriger une étiquette, vous voyez les badges
 correspondants dans le transcript.

---

## 5. Ce que ce dispositif n'est pas

> Voir [`WARNING.md`](./WARNING.md) pour la version détaillée.
> Résumé court ici.

- **Ce n'est pas un coach magique.** L'élève qui joue une session
 sans réfléchir n'apprendra rien — c'est un échafaudage, pas un
 téléphérique.

- **Ce n'est pas un remplacement du professeur.** Le dispositif
 révèle la structure d'une dissertation ; il n'enseigne ni la
 nuance d'un auteur, ni la maturité d'un développement, ni la
 pratique de la copie de quatre heures. Le prof reste central.

- **Ce n'est pas une encyclopédie de philosophie.** Le corpus
 actuel couvre quelques notions du programme avec une poignée de
 citations bien sourcées par notion. Il n'est pas
 encyclopédique — il est *solide*, ce qui est différent.

- **Le narrateur n'est pas infaillible.** Sur des questions de
 nuance philosophique fine (interprétation, contexte historique,
 comparaison d'auteurs), il reste un outil — l'élève doit garder
 son esprit critique et confronter ce qu'il lit à ses cours et à
 son prof.

- **Ce n'est pas un produit.** Pas de support utilisateur, pas
 d'engagement de disponibilité, pas de garantie pédagogique.
 C'est une démonstration ouverte, livrée telle quelle.

---

## 6. Pourquoi maintenant, pourquoi nous

Les outils d'IA générative arrivent dans la vie des lycéens — la
plupart en utilisent déjà, le plus souvent sans cadrage. Notre
choix est d'**assumer cette présence** et de construire des
dispositifs qui en bornent les usages :

- un cadre dramaturgique fort,
- un corpus vérifié,
- un mécanisme de garde-fou explicite et auditable,
- une transparence totale des audits.

Pas de magie cachée ; pas de promesse de remplacer le travail de
l'élève ; pas de monétisation des données.

Concrètement, le narrateur et la session de jeu **ne font aucun
appel à une API externe** — tout tourne en local sur LM Studio.
Seul l'écran d'enrichissement du corpus (`/corpus`) fait des
requêtes sortantes ciblées vers Wikisource (recherche et lecture
de page) et vers les URLs que vous fournissez manuellement comme
2ᵉ source — pour vérifier qu'une citation y figure bien avant
qu'elle entre dans le corpus actif. Ces appels sont visibles dans
l'interface ; aucun ne se déclenche pendant qu'un enfant joue.

Si vous voulez creuser n'importe lequel de ces points — la
construction du corpus, le fonctionnement du vérificateur, les
limitations du dispositif — n'hésitez pas à demander. Tout le code
est ouvert et tout le contenu est traçable.

---

## 7. Sources et méthodologie

- **Programme officiel** : arrêté du 19 juillet 2019, NOR
 MENE1921238A, paru au Bulletin Officiel. Définit les 17 notions
 canoniques de terminale et la liste des ~80 auteurs au
 programme.

- **Sources prioritaires pour les citations** :
 [Wikisource](https://fr.wikisource.org) (textes en accès libre,
 éditions historiques), [palimpsestes.fr](http://palimpsestes.fr),
 [philolog.fr](https://www.philolog.fr),
 hyperspinoza.caute.lautre.net, rousseauonline.ch,
 [archive.org](https://archive.org) pour les éditions originales.

- **Méthode de vérification du corpus** : règle de la double
 source — une citation n'entre dans le corpus actif que si elle
 est attestée par au moins deux hostnames distincts, avec
 extraction contextuelle conservée pour traçabilité.

- **Garde-fous techniques** : extraction par expression régulière
 de toutes les phrases entre guillemets de chaque réponse,
 comparaison par distance de Levenshtein normalisée (tolérance
 18 %) contre le corpus, détection de l'attribution avant ou
 après la citation, boucle de retry corrective si la
 vérification échoue, et patch défensif côté serveur si le
 modèle persiste dans l'erreur après les retries.

- **Validation pédagogique du squelette** : module séparé
 (`src/skeleton-validator.ts`) qui détecte les misuses
 sémantiques connus (Rousseau « né libre dans les fers » placé
 dans une partie de développement, Descartes « indifférence »
 utilisée pour défendre la liberté arbitraire…) et le manque de
 diversité d'auteurs.

---

## Pour les lecteurs techniques

Le dispositif est un plugin LM Studio en TypeScript qui expose un
serveur HTTP local. Le narrateur est un modèle de langage qui
tourne soit en local soit sur une machine dédiée du réseau. Le
vérificateur de citations et le validateur pédagogique du squelette
sont des modules Node.js indépendants qui lisent un corpus au
format JSONL.

Chaque session est persistée localement dans
`~/.livre-heros-bac/sessions/` et peut être relue via la vue admin.

Pour les détails d'architecture, d'installation et de
contribution : [`README.md`](./README.md).

---

*Document maintenu en synchronisation avec la page web
`/pedagogie` du dispositif (générée par
`src/pedagogie.ts`). Si vous trouvez une incohérence entre ce
fichier et la page web, c'est probablement que le code a évolué et
que ce document n'a pas suivi — signalez-le.*
