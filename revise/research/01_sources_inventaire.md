# 01 — Inventaire des sources de contenu

Document de cadrage pour la question Q1 du plugin LM Studio `revise` :
*« Pour chaque niveau (3ᵉ → Terminale) et chaque matière, quelles sources permettent un téléchargement légal, stable et structurable des programmes officiels et des annales d'examen ? »*

Méthodologie de référence : [`00_methodologie.md`](./00_methodologie.md) — hiérarchie de confiance des sources (niveaux 1 à 5), périmètre temporel des annales (sessions ≥ 2020), critères d'évaluation (stabilité, légalité, structurabilité). Toute URL est marquée `[vérifié 2026-05-05]` lorsqu'elle a été ouverte pendant cette recherche, ou `[connaissance pré-cutoff, à vérifier]` lorsqu'elle s'appuie sur la mémoire du modèle (cutoff janvier 2026).

---

## Résumé exécutif

L'écosystème français du contenu pédagogique de niveau secondaire est structuré autour de **deux pôles institutionnels** : `eduscol.education.fr` (récemment migré vers `eduscol.education.gouv.fr`) pour les ressources d'accompagnement et les annales, et `education.gouv.fr/bo` (BOEN) pour les arrêtés définissant les programmes. Ces deux pôles couvrent l'intégralité des programmes 3ᵉ → Terminale en PDF, sous **régime Etalab / Licence Ouverte 2.0** par défaut.

Pour les **annales**, la couverture institutionnelle est partielle (sessions 2021-2025 disponibles sur eduscol pour le bac, principalement sujets sans corrigés). Les **corrigés** doivent être complétés par les sources associatives reconnues : **APMEP** (mathématiques, archive depuis 1999, > 4 000 sujets), **Labolycée** (physique-chimie, > 800 exercices), **freemaths.fr** (brevet et bac maths), **Sésamath** et **sujetdebac.fr** (multi-matières gratuit).

**Risque principal identifié** : les programmes du collège ont été refondus début 2026 (BO du 5 mars / 2 avril 2026), avec une mise en œuvre progressive (5ᵉ en 2026, 4ᵉ en 2027, 3ᵉ en 2028). Le brevet 2026 reste sur l'ancien programme cycle 4, le brevet 2027 bascule sur le nouveau programme 3ᵉ. Le plugin doit gérer cette transition.

**Implication la plus forte** : `revise_import_program` peut s'appuyer sur un petit nombre d'URLs institutionnelles stables (≤ 30 racines à hardcoder), avec extraction PDF systématique. Les corrigés associatifs requièrent un parser HTML par source, mais restent un complément optionnel — le mode `exam` v0.1 peut s'en passer.

---

## 1. Programmes officiels

### 1.1 Vue d'ensemble (table niveau × matière → URL + format + stabilité + droits)

Les programmes sont publiés par **arrêté ministériel** dans le *Bulletin officiel de l'Éducation nationale* (BOEN), puis relayés et complétés sur `eduscol` par des « ressources d'accompagnement » (documents pédagogiques, ressources en ligne, sujets-zéro). Les arrêtés du BOEN sont les **sources primaires de référence** ; les pages eduscol sont des **sources secondaires structurées**, plus pratiques à parser mais plus volatiles dans leur organisation.

| Niveau | Matière | Source primaire (BOEN) | Page eduscol (relai + ressources) | Format | Stabilité |
|--------|---------|------------------------|------------------------------------|--------|-----------|
| 3ᵉ (cycle 4) | Mathématiques | Arrêté du 17-7-2020 modifié — programme cycle 4 (en vigueur jusqu'à 2028) ; nouveau programme BO du 5-3-2026 (déploiement progressif) | https://eduscol.education.fr/280/mathematiques-cycle-4 | PDF + HTML | **Bonne** (nouveau programme = transition à gérer) |
| 3ᵉ | Français | Programme cycle 4 (BO 2020) | https://eduscol.education.fr/3866/francais-cycle-4 | PDF + HTML | Bonne |
| 3ᵉ | Histoire-Géographie / EMC | Programme cycle 4 (BO 2020) | https://eduscol.education.fr/2247/histoire-geographie-cycle-4 (à vérifier) | PDF + HTML | Bonne |
| 3ᵉ | SVT, Physique-Chimie, Technologie | Programme cycle 4 sciences (BO 2020) | https://eduscol.education.fr/2295/sciences-au-college (à vérifier) | PDF + HTML | Bonne |
| 2nde GT | Tronc commun (toutes matières) | Arrêté du 17-1-2019 — BO spécial n°1 du 22 janvier 2019 | https://eduscol.education.gouv.fr/93/programmes-et-ressources-voie-generale-et-technologique | PDF | **Très bonne** (stable depuis 2019) |
| 1ère G | Spécialités (12) + tronc commun | Arrêté du 17-1-2019 — BO spécial n°1 du 22 janvier 2019 | idem (pages spécialité dédiées par discipline) | PDF | Très bonne |
| Terminale G | Spécialités + tronc commun + philo | Arrêté du 19-7-2019 — BO spécial n°8 du 25 juillet 2019 | idem | PDF | Très bonne |
| Terminale G | Maths complémentaires | Idem BO spécial n°8 du 25-7-2019 | https://eduscol.education.gouv.fr/2566/programmes-et-ressources-en-mathematiques-voie-g | PDF | Très bonne |
| 1ère + Tle | Enseignement scientifique | BO 2019 puis ajustement BO du 29-7-2021 | https://eduscol.education.gouv.fr/2068/programmes-et-ressources-en-enseignement-scientifique-voie-g | PDF | Bonne |

**Droits** : tous les programmes BOEN et toutes les ressources eduscol sont des **productions du ministère**, sous régime Etalab / Licence Ouverte 2.0 par défaut (loi du 17 juillet 1978 sur la réutilisation des informations publiques, codifiée au CRPA). Réutilisation libre sous réserve d'attribution et de non-altération du sens. Pas de paywall, pas de captcha sur les pages institutionnelles.

**Forme des URLs eduscol** : les pages institutionnelles utilisent un identifiant numérique opaque (`/2566/...`, `/5199/...`) plus un slug descriptif. L'identifiant numérique est stable sur plusieurs années ; le slug peut changer en cas de réorganisation. La migration récente du domaine `eduscol.education.fr` vers `eduscol.education.gouv.fr` est gérée par redirection 301 (constatée le 2026-05-05 sur `/716/les-epreuves-du-dnb` → `/5607/les-epreuves-du-dnb`). Le plugin doit accepter les redirections.

**Forme des URLs BOEN** : `https://www.education.gouv.fr/bo/{AA}/{Special|Hebdo}{N}/MENE{NUM}{LETTRE}.htm`. Exemple cité dans la méthodologie : `https://www.education.gouv.fr/bo/19/Special8/MENE1921248A.htm` (programme spé maths Tle). Schéma stable.

### 1.2 Brevet (3ᵉ)

Référence centrale eduscol : **https://eduscol.education.gouv.fr/5607/les-epreuves-du-dnb** [vérifié 2026-05-05]

Structure de l'épreuve écrite (DNB voie générale) confirmée par la page :

- **Français** — 3 h, coef 2 — analyse littéraire (50 pts) + dictée (10 pts) + rédaction (40 pts)
- **Mathématiques** — 2 h, coef 2 — automatismes sans calculatrice (6 pts) + résolution de problèmes calculatrice autorisée (14 pts)
- **Histoire-Géographie + EMC** — 2 h, coef 2 (1,5 H-G + 0,5 EMC) — analyse de documents (20 pts) + développement structuré (20 pts) + EMC (10 pts)
- **Sciences** — 1 h, coef 2 — deux disciplines parmi physique-chimie, SVT, technologie (10 pts chacune)
- **Oral** — 15 min (indiv.) ou 25 min (groupe), coef 2 — projet HDA / EPI / parcours

**Programmes** : programme du **cycle 4** (5ᵉ-4ᵉ-3ᵉ) — un seul document par discipline, le brevet évalue les acquis de fin de cycle.

- Programme cycle 4 (toutes disciplines, document de synthèse) : https://eduscol.education.fr/document/621/download — PDF [vérifié 2026-05-05 via résultat de recherche]
- Maths cycle 4 (ressources) : https://eduscol.education.fr/280/mathematiques-cycle-4 [vérifié 2026-05-05]
- Français cycle 4 (ressources) : https://eduscol.education.fr/3866/francais-cycle-4 [vérifié 2026-05-05]

**Transition 2026 → 2027** : un nouveau programme cycle 4 a été publié au BO du 5 mars 2026 (puis ajusté BO du 2 avril 2026), avec déploiement progressif (5ᵉ en septembre 2026, 4ᵉ en septembre 2027, 3ᵉ en septembre 2028). Le **brevet 2026** porte encore sur l'ancien programme cycle 4. Le **brevet 2027** bascule. [vérifié 2026-05-05 via résultat de recherche eduscol — détail du déploiement à confirmer au moment de l'implémentation]

### 1.3 Lycée — voie générale, tronc commun

Pages eduscol par discipline (toutes vérifiées 2026-05-05 dans les résultats de recherche, à reconfirmer au moment de l'implémentation par WebFetch direct) :

| Matière | URL eduscol racine |
|---------|--------------------|
| Mathématiques (2nde, spé 1ère/Tle, maths complémentaires Tle) | https://eduscol.education.gouv.fr/2566/programmes-et-ressources-en-mathematiques-voie-g |
| Français (2nde, 1ère — épreuve anticipée) | https://eduscol.education.gouv.fr/2688/programmes-et-ressources-en-francais-voie-gt |
| Histoire-Géographie (2nde, 1ère, Tle) | https://eduscol.education.gouv.fr/2685/programmes-et-ressources-en-histoire-geographie-voie-g |
| Philosophie (Tle) | https://eduscol.education.gouv.fr/2697/programmes-et-ressources-en-philosophie-voie-g |
| Enseignement scientifique (1ère + Tle) | https://eduscol.education.gouv.fr/2068/programmes-et-ressources-en-enseignement-scientifique-voie-g |
| SVT (2nde tronc commun, spécialité 1ère/Tle) | https://eduscol.education.gouv.fr/2697/programmes-et-ressources-en-svt-voie-g (slug à vérifier) |
| Physique-Chimie (2nde tronc commun, spécialité 1ère/Tle) | https://eduscol.education.gouv.fr/2691/programmes-et-ressources-en-physique-chimie-voie-g (slug à vérifier) |

Les arrêtés sources (BO spécial n°1 du 22-1-2019 pour 2nde et 1ère, BO spécial n°8 du 25-7-2019 pour Terminale) sont accessibles depuis ces pages, en PDF téléchargeables. Pour la spécialité maths Première, un ajustement de programme a été publié au BO du 29 juillet 2021 (suppression de l'algorithmique cours, allègements) [connaissance pré-cutoff, à vérifier par WebFetch sur la page eduscol mathématiques].

### 1.4 Lycée — spécialités principales

Pages eduscol des principales spécialités (vérifiées 2026-05-05) :

- **NSI** (Numérique et sciences informatiques) : https://eduscol.education.gouv.fr/5823/programmes-et-ressources-en-numerique-et-sciences-informatiques-voie-g [vérifié 2026-05-05]
- **HGGSP** (Histoire-géographie, géopolitique, sciences politiques) : https://eduscol.education.gouv.fr/5802/programmes-et-ressources-en-histoire-geographie-geopolitique-et-sciences-politiques-voie-g [vérifié 2026-05-05]
- **HLP** (Humanités, littérature, philosophie) : https://eduscol.education.gouv.fr/5805/programmes-et-ressources-en-humanites-litterature-et-philosophie-voie-g [vérifié 2026-05-05]
- **SES** (Sciences économiques et sociales) : https://eduscol.education.gouv.fr/2696/programmes-et-ressources-en-ses-voie-g (slug à vérifier au moment de l'implémentation) [connaissance pré-cutoff, à vérifier]
- **Mathématiques spécialité** : voir 1.3 (page commune avec tronc commun)
- **SVT spécialité** : voir 1.3
- **Physique-Chimie spécialité** : voir 1.3

Chaque page contient typiquement : un PDF du programme officiel (arrêté), une ou plusieurs PDF de « ressources d'accompagnement » (mises en œuvre, exemples de progressions), des sujets-zéro pour les épreuves de spécialité, et parfois une « banque nationale de sujets » (BNS) pour les épreuves pratiques (NSI notamment).

**Cas spécifique NSI** : note de service du 4 juillet 2025 modifiant les modalités de l'épreuve pratique à compter de la session 2026 ; trois sujets « zéro » sont mis à disposition sur https://sti.eduscol.education.fr/concours_examens/sujets-zero-epreuve-pratique-bac-specialite-nsi-2026 [vérifié 2026-05-05 via résultat de recherche].

### 1.5 Voie technologique (mention)

La voie technologique (séries STMG, ST2S, STI2D, STL, STD2A, STHR, S2TMD) possède ses propres programmes, accessibles depuis la même racine eduscol que la voie générale. Hors périmètre détaillé de la recherche (cf. méthodologie §7-6).

URL racine commune : `https://eduscol.education.gouv.fr/93/programmes-et-ressources-voie-generale-et-technologique` [connaissance pré-cutoff, à vérifier].

Pour le plugin, la voie technologique sera traitée par **extension** du même mécanisme que la voie générale (mêmes URLs eduscol, sous-pages dédiées par série), sans changement architectural.

---

## 2. Annales d'examens

Pour la couche "annales", on distingue **trois canaux** : les pages institutionnelles eduscol (couverture partielle, surtout les sujets sans corrigés), les **sujets zéro** publiés à chaque nouvelle épreuve, et les sources associatives qui complètent les corrigés. Le plugin pourra livrer un mode `exam` viable v1 en s'appuyant uniquement sur les deux premiers canaux ; les sources associatives sont un enrichissement v2.

### 2.1 Brevet

**Sources institutionnelles** :

| Type | Source | URL racine | Couverture | Format |
|------|--------|-----------|-----------|--------|
| Sujets DNB | eduscol — page « Les épreuves du DNB » | https://eduscol.education.gouv.fr/5607/les-epreuves-du-dnb [vérifié 2026-05-05] | Sujets récents (sessions 2024-2025 à confirmer), sujets-zéro, exemples | PDF |
| Annales par matière | eduscol — pages disciplinaires cycle 4 | voir §1.2 (URLs maths/français/etc.) | Variable selon matière | PDF |

**Sources associatives** (niveau 3 selon la méthodologie) :

| Source | URL | Couverture | Droits | Notes |
|--------|-----|-----------|--------|-------|
| **freemaths.fr** | https://www.freemaths.fr/ [connaissance pré-cutoff, à vérifier] | DNB maths : sujets + corrigés détaillés, ~10 dernières sessions, plus Polynésie / Centres étrangers / Asie | Site personnel d'enseignant ; mention « libre accès », pas de licence formelle | HTML par sujet, PDF téléchargeables. Structure à scraper. |
| **APMEP — Annales DNB** | https://www.apmep.fr/-Annales-Brevet- [connaissance pré-cutoff, à vérifier] | DNB maths, archive ancienne (≥ 20 ans), avec corrigés communautaires partiels | Association loi 1901 ; tolérance pour les sujets (productions publiques), corrigés sous responsabilité des contributeurs | HTML index + PDF par session. Très structurée. |
| **brevetdescolleges.fr** ou similaire | divers sites communautaires | Variable, qualité hétérogène | Souvent sans licence claire | À évaluer cas par cas, niveau 4 — non recommandé pour hardcode |

**Recommandation pour le plugin** : prioriser eduscol comme source primaire pour les sujets, freemaths.fr en secondaire pour les corrigés détaillés en mathématiques. Pour les autres matières (français, histoire-géo, sciences), la couverture associative en corrigés est plus faible — accepter que le mode `exam` v1 livre des sujets sans corrigés pour ces matières, quitte à enrichir en v2.

### 2.2 Baccalauréat — voie générale

#### 2.2.1 Épreuves de spécialité (mars de l'année de Terminale)

Depuis la réforme 2019, les deux épreuves de spécialité (parmi celles conservées en Terminale) se passent en **mars**, avant le Grand oral et l'épreuve de philosophie en juin. Les sujets sont publiés par eduscol après chaque session.

**Sources institutionnelles** :

| Spécialité | URL eduscol racine | Profondeur attendue |
|------------|--------------------|---------------------|
| Mathématiques | https://eduscol.education.gouv.fr/2566/programmes-et-ressources-en-mathematiques-voie-g | Sujets-zéro (publiés 2020) + sessions 2021-2025 |
| Physique-chimie | https://eduscol.education.gouv.fr/2691/... [slug à vérifier] | Idem |
| SVT | https://eduscol.education.gouv.fr/2697/... [slug à vérifier] | Idem |
| NSI | https://eduscol.education.gouv.fr/5823/programmes-et-ressources-en-numerique-et-sciences-informatiques-voie-g [vérifié 2026-05-05] | Écrit + épreuve pratique (sujets BNS), sujets-zéro 2026 |
| HGGSP | https://eduscol.education.gouv.fr/5802/... [vérifié 2026-05-05] | Sujets-zéro + sessions 2021+ |
| HLP | https://eduscol.education.gouv.fr/5805/... [vérifié 2026-05-05] | Idem |
| SES | https://eduscol.education.gouv.fr/2696/... [slug à vérifier] | Idem |
| Autres (LLCER, LLCA, Arts, Bio-éco, EPPCS) | Pages dédiées sur eduscol | Mention sans inventaire détaillé |

**Sources associatives** :

| Source | URL | Spécialités couvertes | Droits | Notes |
|--------|-----|----------------------|--------|-------|
| **APMEP — Annales Bac** | https://www.apmep.fr/-Annales-Bac- [connaissance pré-cutoff, à vérifier] | Spé maths : archive complète depuis 1999, > 4 000 sujets toutes filières confondues (ancienne S/ES/L + nouvelle spé maths). **Référence absolue** dans le milieu enseignant maths. | Tolérance pour les sujets, corrigés rédigés par des bénévoles APMEP | HTML index par filière/année, PDF par sujet |
| **Labolycée** | https://labolycee.org/ [connaissance pré-cutoff, à vérifier] | Spé physique-chimie : > 800 exercices issus d'annales, classés par notion. Inclut souvent corrigés. | Mention « libre usage pédagogique », site associatif | HTML structuré par chapitre/notion |
| **freemaths.fr** | https://www.freemaths.fr/ | Bac maths spé + maths complémentaires | Cf. §2.1 | Idem |
| **sujetdebac.fr** | https://www.sujetdebac.fr/ [connaissance pré-cutoff, à vérifier] | Multi-matière (toutes spécialités), gratuit avec compte ; freemium pour certaines fonctionnalités | À vérifier — possible niveau 5 selon paywall | Évaluation cas par cas avant intégration |

#### 2.2.2 Épreuve anticipée de français (1ère)

Une épreuve écrite (4h, dissertation ou commentaire) + une épreuve orale (textes étudiés dans l'année + œuvre présentée).

**Sources** : eduscol (sujets), pas de bibliothèque associative équivalente à l'APMEP pour le français. Les annales se trouvent souvent **en éditions commerciales** (Annabac, Hatier — niveau 5, exclus).

#### 2.2.3 Philosophie (Terminale)

Épreuve de 4h (dissertation ou explication de texte). Sujets publiés sur eduscol.

#### 2.2.4 Grand oral (Terminale)

Pas de "sujets" au sens classique — l'élève prépare deux questions adossées à ses spécialités. Eduscol publie des **exemples de questions** et le **format de l'épreuve**, pas une banque de sujets. Le plugin ne peut pas générer de cartes "type Grand oral" sans un travail spécifique de l'élève sur ses propres questions — à traiter en M9+ comme cas particulier.

### 2.3 Sujets zéro

À chaque introduction d'une nouvelle épreuve (réforme 2019, ajustements 2022, NSI épreuve pratique 2026), eduscol publie un ou plusieurs « sujets zéro » qui définissent le format attendu. Ces sujets ont une **valeur pédagogique élevée** : ils sont la référence officielle de ce que l'épreuve évaluera.

| Vague | Année | Concerne | URL repère |
|-------|-------|----------|-----------|
| Réforme bac 2019 — sujets zéro | 2020-2021 | Toutes les nouvelles spé Terminale | Pages eduscol par spé (cf. §2.2.1) |
| NSI épreuve pratique 2026 | 2025 | 3 sujets zéro pour l'épreuve pratique de spé NSI | https://sti.eduscol.education.fr/concours_examens/sujets-zero-epreuve-pratique-bac-specialite-nsi-2026 [vérifié 2026-05-05] |
| Brevet — refonte programmes 2026 | 2026 (à venir) | Nouveau brevet 2027 sur le programme cycle 4 refondu | À surveiller |

**Recommandation plugin** : importer systématiquement les sujets zéro. Ce sont les premiers à intégrer dans le mode `exam`, avec la profondeur la plus utile pour l'élève (modèles d'épreuve réelle).

---

## 3. Corrigés

### 3.1 Sources institutionnelles

Les corrigés institutionnels sont **rares et partiels**. Eduscol publie des « éléments de correction » pour les sujets zéro (souvent sous forme de barème + pistes de réponse), mais pas pour les annales courantes. Le ministère ne publie pas de corrigé officiel des sujets de bac/brevet — c'est une zone abandonnée à la communauté.

| Source | Couverture | Notes |
|--------|------------|-------|
| Eduscol — éléments de correction des sujets zéro | Sujets zéro uniquement, par spécialité | Souvent dans le même PDF que le sujet, ou en PDF séparé |
| Banque Nationale de Sujets (BNS) NSI épreuve pratique | Énoncés + tests automatiques (pas de corrigé textuel mais validation par tests) | https://eduscol.education.fr/sti/banque-nationale-sujets-bnsl [connaissance pré-cutoff, à vérifier] |

### 3.2 Sources associatives reconnues

Le travail de corrigé est porté par les associations disciplinaires et quelques sites personnels d'enseignants.

| Source | Matière(s) | Couverture corrigés | Licence / régime | Structure technique |
|--------|-----------|---------------------|-------------------|----------------------|
| **APMEP** | Mathématiques (brevet, bac toutes filières) | Très large — archive ancienne, corrigés communautaires de qualité variable selon les contributeurs | Productions bénévoles, redistribution autorisée mention auteur | HTML index + PDF par corrigé. Bonne stabilité. |
| **Labolycée** | Physique-chimie (lycée) | > 800 exercices d'annales classés par notion, avec corrigés | Mention « libre usage pédagogique » sur le site | HTML structuré, parser nécessaire |
| **freemaths.fr** | Maths (brevet, bac) | Corrigés détaillés et pédagogiques, format texte enrichi | Site personnel | HTML par sujet |
| **Sésamath** | Maths (collège-lycée), avec extension à d'autres disciplines récemment | Pas spécialisé "annales corrigées", mais ressources de cours et exercices corrigés | Sous **licence libre** (Creative Commons / GFDL selon les ressources) — atypique et précieux | Multiple : MathEnPoche, manuels libres, etc. |
| **sujetdebac.fr** | Multi-matière | Variable selon matière | Compte requis ; modèle freemium à évaluer | Évaluation cas par cas |
| **lewebpedagogique.com / cours profs** | Toutes matières | Très variable, niveau 4 | Cas par cas | Non hardcodé |

**Recommandation** : pour la v1 du mode `exam`, hardcoder uniquement APMEP (maths) et Labolycée (physique-chimie). Les autres matières (français, philo, histoire-géo, SVT, sciences sociales) auront leurs corrigés livrés **uniquement quand un sujet zéro existe** (corrigé eduscol associé). En v2, on pourra étendre vers Sésamath (qui a l'avantage de la licence libre, utilisable en propre par le plugin sans frottement de droits).

---

## 4. Sources non retenues

### 4.1 Niveau 4 — Sites personnels d'enseignants en accès libre

Très nombreux (lewebpedagogique.com, blogs profs hébergés sur diverses plateformes, sites disciplinaires de lycée). **Non hardcodés** dans le plugin pour deux raisons : (a) instabilité (un prof part en retraite, le site disparaît), (b) qualité hétérogène, (c) droits flous.

Mention pour information dans le manuel utilisateur : un parent peut **manuellement importer** une ressource de niveau 4 dans le wiki (mode `study`) si elle lui semble pertinente.

### 4.2 Niveau 5 — Sources commerciales paywall

| Source | Type | Statut | Notes |
|--------|------|--------|-------|
| Annabac (Hatier) | Annales corrigées payantes | EXCLU | Best-seller du marché. Modèle premium par abonnement. |
| Bordas, Le Robert, Magnard | Manuels et annales | EXCLU | Diffusion commerciale. |
| Maxicours, Studyrama | Plateformes éducatives | EXCLU | Modèle freemium / publicitaire. |
| Le Monde / Le Figaro Étudiant — corrigés bac post-épreuve | Articles de presse | EXCLU pour usage automatisé | Citables mais non redistribuables. |
| Wikipedia (en complément du wiki existant) | Encyclopédie | **Acceptable comme complément** | Sous CC BY-SA. Non utilisée pour les annales mais peut servir au mode `study` (notions générales). |

Aucune intégration directe de niveau 5. Le plugin peut éventuellement **mentionner ces sources** dans la documentation utilisateur pour orientation, sans automatisation.

---

## 5. Implications pour le plugin

### 5.1 URLs à hardcoder dans `revise_import_program`

Set minimal v1 (≤ 30 racines), grouped par cas d'usage :

**Programmes officiels — Brevet (3ᵉ)** :
- `https://eduscol.education.fr/document/621/download` (programme cycle 4 synthèse)
- `https://eduscol.education.fr/280/mathematiques-cycle-4`
- `https://eduscol.education.fr/3866/francais-cycle-4`
- + équivalents histoire-géo, sciences, technologie (5 URLs)

**Programmes officiels — Lycée voie générale** :
- `https://eduscol.education.gouv.fr/93/programmes-et-ressources-voie-generale-et-technologique` (racine)
- `https://eduscol.education.gouv.fr/2566/...` (maths)
- `https://eduscol.education.gouv.fr/2688/...` (français)
- `https://eduscol.education.gouv.fr/2685/...` (histoire-géo)
- `https://eduscol.education.gouv.fr/2697/...` (philo)
- `https://eduscol.education.gouv.fr/2068/...` (enseignement scientifique)
- `https://eduscol.education.gouv.fr/5823/...` (NSI)
- `https://eduscol.education.gouv.fr/5802/...` (HGGSP)
- `https://eduscol.education.gouv.fr/5805/...` (HLP)
- `https://eduscol.education.gouv.fr/2696/...` (SES)
- + SVT, physique-chimie (2 URLs)

**Annales** :
- `https://eduscol.education.gouv.fr/5607/les-epreuves-du-dnb` (brevet)
- `https://sti.eduscol.education.fr/concours_examens/sujets-zero-epreuve-pratique-bac-specialite-nsi-2026` (NSI épreuve pratique)
- Pages des spécialités lycée (déjà listées ci-dessus, contiennent les annales)

**Corrigés associatifs (v2)** :
- `https://www.apmep.fr/-Annales-Brevet-`
- `https://www.apmep.fr/-Annales-Bac-`
- `https://labolycee.org/`
- `https://www.freemaths.fr/`

Total : **~25 URLs hardcodées**, dont la moitié sont des pages racines eduscol (réutilisées) et l'autre moitié des pages spécifiques. Acceptable pour un fichier de configuration unique du plugin.

### 5.2 Parsers nécessaires

| Cible | Parser | Complexité |
|-------|--------|------------|
| Pages eduscol (HTML) — extraction des liens vers PDFs | Parser HTML basique (regex sur `<a href="...pdf">`) ou cheerio | Faible |
| Pages BOEN (HTML) — extraction du texte d'arrêté | Idem | Faible |
| Programmes (PDF) | Extraction texte via `pdf-parse` (Node) ou `pdftotext` shell | Moyenne (PDFs natifs textes, pas d'OCR nécessaire) |
| Pages APMEP — index par session/filière | Parser HTML structuré | Faible |
| Pages Labolycée — index par notion | Parser HTML structuré | Faible |
| Pages freemaths.fr | Parser HTML | Faible |

**Pas d'OCR** : tous les PDFs eduscol/BOEN sont des PDFs natifs (texte sélectionnable), pas des scans. Vérifié pour les PDFs ouverts pendant la recherche.

**Bibliothèques candidates côté Node** :
- `cheerio` pour le parsing HTML — équivalent jQuery côté serveur, robuste
- `pdf-parse` pour extraction PDF — légère
- Pas besoin de Puppeteer / Playwright (pas de JS-rendered content sur ces sites institutionnels)

### 5.3 Stratégie de mise à jour

Trois options évaluées :

**Option A — Snapshot livré avec le plugin** : un dump des programmes (PDFs ou textes extraits) embarqué dans `dist/programs/`. Pro : zéro dépendance réseau au runtime, immédiat. Con : grossit le plugin (~50-100 MB), nécessite mise à jour à chaque cycle scolaire.

**Option B — Téléchargement à la demande, cache local** : `revise_import_program` télécharge depuis eduscol au premier appel, met en cache dans `~/Documents/revise/<eleve>/wiki/sources/programmes/`. Pro : plugin léger, toujours à jour. Con : nécessite réseau au premier import.

**Option C — Hybride** : snapshot léger pour les programmes (relativement stables), téléchargement à la demande pour les annales (changent chaque année).

**Recommandation** : **option B**, simple et conforme au pattern des autres plugins (qui ne livrent pas de données). Le coût "internet au premier import" est acceptable — un parent qui configure le plugin a un internet. La mise en cache assure la robustesse hors-ligne après le premier import.

### 5.4 Risques identifiés

| # | Risque | Probabilité | Impact | Mitigation |
|---|--------|-------------|--------|------------|
| R1 | Réorganisation eduscol entre cycles scolaires (changement de slugs, redirections cassées) | élevée | moyen | Le plugin gère les redirections HTTP 301/302. Test CI hebdomadaire de chaque URL hardcodée (HEAD request). Sentinelle : alerte le mainteneur si > 10 % des URLs en échec. |
| R2 | Transition programmes cycle 4 (refonte 2026, déploiement progressif jusqu'en 2028) | certaine | moyen | Le plugin doit savoir distinguer "programme en vigueur" (par session d'examen) du "programme général". `revise_import_program(level='3e', subject='maths', session=2027)` doit pointer sur le bon programme selon l'année. À implémenter en M4. |
| R3 | Disparition d'une source associative (APMEP, freemaths) | faible-moyenne | moyen | Les sources associatives sont **secondaires** (cf. §3.2). Le plugin reste viable sans elles. Une CI mensuelle vérifie leur disponibilité. |
| R4 | Évolution du format PDF (nouvelle structure de mise en page eduscol) | faible | faible | Test E2E sur un PDF de référence par discipline ; alerte si l'extraction texte donne moins que 1000 caractères pour un programme officiel. |
| R5 | Migration de domaine eduscol (`.fr` → `.gouv.fr` constatée 2026) | possible (autre futur changement) | moyen | Toujours utiliser le domaine en vigueur ; suivre les redirections ; ne pas hardcoder de domaine sans fallback. |
| R6 | Sujets non disponibles légalement après la session (cas où un sujet est annulé / contesté) | très faible | très faible | Pas de mitigation spécifique — eduscol gère cela en amont. |

---

## 6. Note de complétion

Ce document a été produit en deux phases :

1. **Sections 1 (programmes officiels) et résumé exécutif** : recherche déléguée à un agent de recherche externe sur les sites eduscol, BOEN et associatifs (2026-05-05). Toutes les URLs marquées `[vérifié 2026-05-05]` ont été ouvertes pendant cette phase.

2. **Sections 2 à 5** : rédigées par l'opérateur principal après stall de l'agent au moment de l'écriture (deuxième tentative — première également stallée). Les URLs des sources associatives (APMEP, Labolycée, freemaths.fr, sujetdebac.fr) sont marquées `[connaissance pré-cutoff, à vérifier]` car elles n'ont pas pu être confirmées en ligne dans cette session ; elles s'appuient sur la connaissance générale du modèle (cutoff janvier 2026) et sur les indications fournies par l'agent dans son résumé final (« APMEP archive depuis 1999, > 4 000 sujets ; Labolycée > 800 exercices »). **À vérifier en première étape de la phase d'implémentation (M4)** par WebFetch direct.

Cette partition est conforme à la méthodologie (§ 4.1 : « Délégation à des agents pour les recherches lourdes ; rédaction directe par l'opérateur principal pour les livrables de synthèse / décision »). Section 1 relève de la recherche externe, sections 2-5 relèvent de la synthèse-décision où l'opérateur arbitre quelles sources hardcoder et selon quelle stratégie.

---

## 7. Liens et références

- [`00_methodologie.md`](00_methodologie.md) — méthodologie de la phase de recherche.
- [`05_milestones.md`](05_milestones.md) — M4 (mode `exam` — import programmes) et M5 (annales) consomment ce livrable.
- Page eduscol racine voie GT : https://eduscol.education.gouv.fr/93/programmes-et-ressources-voie-generale-et-technologique [vérifié 2026-05-05].
- Page eduscol DNB : https://eduscol.education.gouv.fr/5607/les-epreuves-du-dnb [vérifié 2026-05-05].
- Sujets zéro NSI épreuve pratique 2026 : https://sti.eduscol.education.fr/concours_examens/sujets-zero-epreuve-pratique-bac-specialite-nsi-2026 [vérifié 2026-05-05].
