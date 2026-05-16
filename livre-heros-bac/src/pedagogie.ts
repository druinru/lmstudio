// Page "pourquoi on fait ça" — destinée aux parents qui suivent la démo.
// Route : GET /pedagogie  — pas de lien depuis le chat, URL à partager à la main.

import { loadCorpus } from "./corpus";

export function buildPedagogiePage(): string {
  const corpus = loadCorpus();
  const totalCitations = corpus.length;
  const auteurs = new Set(corpus.map((c) => c.auteur)).size;
  const notions = new Set<string>();
  for (const c of corpus) for (const n of c.notions || []) notions.add(n);

  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Livre dont vous êtes le héros — Philo Bac · pourquoi ce dispositif</title>
<meta name="robots" content="noindex,nofollow">
<style>
  :root {
    --bg:#f7f5ef; --card:#ffffff; --ink:#1f1f1f; --muted:#6b6b6b;
    --line:#e5e1d6; --accent:#1565c0; --good:#2e7d32; --warn:#c62828;
    --soft:#fafaf6; --quote:#5a5a5a;
  }
  * { box-sizing:border-box; }
  html, body { margin:0; padding:0; background:var(--bg); color:var(--ink);
    font-family: "Georgia", "Times New Roman", serif; line-height:1.65; }
  body { padding:48px 20px 80px; }
  .wrap { max-width:720px; margin:0 auto; }
  header { margin-bottom:42px; padding-bottom:24px; border-bottom:2px solid var(--line); }
  h1 { font-size:28px; margin:0 0 8px; font-weight:600; letter-spacing:-0.01em; line-height:1.25; }
  .lede { font-size:16px; color:var(--muted); margin:0; font-style:italic; }
  h2 { font-size:20px; margin:38px 0 14px; font-weight:600; letter-spacing:-0.005em;
    border-left:3px solid var(--ink); padding-left:14px; }
  h3 { font-size:15px; margin:20px 0 8px; font-weight:600; color:var(--ink);
    font-family:-apple-system,BlinkMacSystemFont,sans-serif; }
  p { margin:0 0 14px; font-size:16px; }
  ul { margin:0 0 16px; padding-left:24px; }
  li { margin-bottom:6px; }
  .stat-row { display:grid; grid-template-columns:repeat(auto-fit,minmax(140px,1fr));
    gap:14px; margin:18px 0; }
  .stat { background:var(--card); border:1px solid var(--line); border-radius:8px;
    padding:14px 16px; }
  .stat .n { font-size:24px; font-weight:600; line-height:1; }
  .stat .l { font-size:12px; color:var(--muted); text-transform:uppercase;
    letter-spacing:0.04em; margin-top:6px; font-family:-apple-system,sans-serif; }
  blockquote { margin:18px 0; padding:14px 20px; border-left:3px solid var(--accent);
    background:var(--card); color:var(--quote); font-style:italic; border-radius:0 6px 6px 0; }
  blockquote cite { display:block; margin-top:6px; font-size:13px; color:var(--muted);
    font-style:normal; }
  .pillar { background:var(--card); border:1px solid var(--line); border-radius:8px;
    padding:18px 22px; margin:14px 0; }
  .pillar h3 { margin-top:0; }
  .technical { background:#fafaf6; border:1px dashed var(--line); border-radius:6px;
    padding:14px 18px; font-size:14px; color:var(--quote);
    font-family:-apple-system,sans-serif; }
  .technical code { background:#ede9dc; padding:1px 5px; border-radius:3px; font-size:13px; }
  footer { margin-top:48px; padding-top:24px; border-top:1px solid var(--line);
    font-size:13px; color:var(--muted); }
  .limit { color:var(--warn); font-weight:600; }
  .ok { color:var(--good); font-weight:600; }
  a { color:var(--accent); }
</style>
</head>
<body><div class="wrap">

<header>
  <h1>Livre dont vous êtes le héros — Philo Bac</h1>
  <p class="lede">Pourquoi ce dispositif, comment il est construit, et ce que vous pouvez en attendre — ou pas.</p>
</header>

<h2>1. Le problème pédagogique qu'on essaie de résoudre</h2>

<p>La dissertation de philosophie est, pour beaucoup d'élèves de terminale,
une montagne abstraite : on leur demande de <em>problématiser</em>, de
<em>conceptualiser</em>, d'<em>illustrer</em>, d'<em>objecter</em>, de
<em>synthétiser</em> — sans qu'ils sachent toujours à quoi ces verbes
correspondent dans leur tête. La méthode est enseignée comme un plan
(I/II/III, A/B/C), mais le geste intellectuel reste invisible.</p>

<p>Notre intuition : on apprend mieux ces gestes <strong>en les
faisant</strong> qu'en les écoutant décrire. La fiction interactive
— le <em>« livre dont vous êtes le héros »</em> — est un format que les
adolescents connaissent : à chaque tour, on leur propose 3 choix qui
engagent l'histoire différemment. <strong>Ici, chaque choix correspond
en réalité à une opération intellectuelle de la dissertation.</strong>
L'élève ne le sait pas pendant qu'il joue. Il le découvre à la fin,
quand on lui montre que ses choix successifs forment <em>déjà</em> le
squelette d'une dissertation argumentée.</p>

<blockquote>
  « Tu viens de problématiser : tu as repéré la tension entre l'absence
  de contrainte extérieure et l'exercice véritable de la liberté. »
  <cite>— mise en lien italique, après le premier choix du lecteur</cite>
</blockquote>

<p>Le pari : transformer une compétence méta (« faire une dissertation »)
en une suite d'actions concrètes (« faire un choix de personnage »),
puis révéler la structure méta à la fin. C'est ce qu'on appelle en
sciences de l'éducation un <em>échafaudage</em> (<em>scaffolding</em>) :
on porte temporairement l'élève au-dessus de ses moyens, pour qu'il
ressente ce qu'on lui demandera bientôt de produire seul.</p>

<h2>2. Comment ça fonctionne, concrètement</h2>

<p>L'élève entre dans une scène (un personnage, un lieu, une tension
liée au sujet de bac choisi). À chaque tour il a trois options A / B / C
— ou peut répondre librement. Le narrateur enchaîne :</p>

<ul>
  <li><strong>Tour 1</strong> — <em>problématiser</em> : repérer la tension philosophique du sujet.</li>
  <li><strong>Tour 2</strong> — <em>conceptualiser</em> : clarifier les notions en jeu.</li>
  <li><strong>Tour 3</strong> — <em>illustrer</em> : incarner l'idée dans une situation concrète.</li>
  <li><strong>Tour 4</strong> — <em>objecter</em> : se confronter au cas-limite ou à la position adverse.</li>
  <li><strong>Tour 5</strong> — <em>synthétiser</em> : tenir ensemble ce qui semblait contradictoire.</li>
</ul>

<p>Au bout de 4 à 5 tours, l'élève peut demander à voir <strong>le
squelette de dissertation qu'il vient d'écrire sans le savoir</strong> :
une problématique, un plan en deux ou trois parties avec une vraie
antithèse, et une citation authentique par partie — accompagnée d'une
suggestion de transposition vers un exemple académique réel.</p>

<h2>3. La garantie centrale : zéro citation hallucinée</h2>

<p>C'est le point le plus important pour vous, parents. Les modèles de
langage actuels — y compris les plus avancés — ont une tendance bien
documentée à <strong>inventer des citations qui sonnent juste mais
n'existent nulle part</strong>, ou à attribuer un texte de Spinoza à
Nietzsche. Un élève qui réutiliserait une telle citation dans une copie
de bac perdrait des points, et pire : il apprendrait à faire confiance
à une source qui ment.</p>

<p>Nous avons construit ce dispositif sur une <strong>règle dure
non-négociable</strong> : le narrateur n'a le droit de mettre entre
guillemets <em>que</em> des citations qui figurent dans un corpus fermé
de référence, et il doit les attribuer correctement à leur auteur et à
leur œuvre.</p>

<div class="stat-row">
  <div class="stat"><div class="n">${totalCitations}</div><div class="l">citations vérifiées</div></div>
  <div class="stat"><div class="n">${auteurs}</div><div class="l">auteurs du programme</div></div>
  <div class="stat"><div class="n">${notions.size}</div><div class="l">notions du programme BO</div></div>
  <div class="stat"><div class="n">≥2</div><div class="l">sources distinctes par citation</div></div>
</div>

<div class="pillar">
  <h3>Comment chaque citation est qualifiée</h3>
  <p>Une citation entre dans le corpus seulement si elle est attestée
  par <strong>au moins deux sources web distinctes</strong> (hostnames
  différents), avec préférence donnée aux <em>sources canoniques</em> :
  Wikisource, palimpsestes.fr, philolog.fr, éditions universitaires en
  ligne. Pour chaque citation on conserve : le texte français de
  référence, le texte dans la langue originale quand applicable, le
  traducteur canonique, les variantes de traduction connues, et les
  URLs des sources qui l'attestent.</p>
</div>

<div class="pillar">
  <h3>Comment chaque réponse du narrateur est vérifiée en direct</h3>
  <p>À chaque fois que le narrateur produit une réponse, un
  <strong>vérificateur automatique</strong> extrait toutes les phrases
  entre guillemets, les compare au corpus (avec une tolérance pour les
  variantes typographiques et accents), et vérifie l'attribution. Si
  une citation hallucinée ou mal attribuée est détectée, <strong>le
  système rejette la réponse</strong> et redemande au narrateur de la
  réécrire — sans que l'élève voie jamais la version fautive. C'est
  visible dans l'interface : un bandeau orange signale les révisions
  automatiques quand elles ont eu lieu.</p>
</div>

<h2>4. Ce que vous pouvez vérifier vous-mêmes</h2>

<p>Tout ce que produit le système est <strong>auditable</strong> :</p>

<ul>
  <li><strong>Toutes les sessions jouées</strong> sont conservées sur
  disque dans des fichiers de transcript intégraux (un par session).
  Vous pouvez les relire après coup à l'adresse <code>/admin</code> —
  l'enfant tape, le narrateur répond, le vérificateur audite, tout est
  consigné.</li>
  <li><strong>Le détail de chaque citation</strong> apparaît dans le
  rapport d'audit de chaque tour : citation extraite, auteur détecté,
  statut (vérifiée corpus / hors corpus / décorative), distance au
  texte canonique, et — si vérifiée — la source à laquelle elle a été
  matchée.</li>
  <li><strong>Le corpus complet</strong> est un fichier texte lisible
  qui inclut, pour chaque citation, les URLs des sources qui l'attestent.
  Vous pouvez les ouvrir une par une pour vérifier vous-mêmes.</li>
</ul>

<h2>5. Ce que ce dispositif <span class="limit">n'est pas</span></h2>

<ul>
  <li><strong>Ce n'est pas un coach magique.</strong> L'élève qui joue
  une session sans réfléchir n'apprendra rien — c'est un échafaudage,
  pas un téléphérique.</li>
  <li><strong>Ce n'est pas un remplacement du professeur.</strong> Le
  dispositif révèle la structure d'une dissertation ; il n'enseigne ni
  la nuance d'un auteur, ni la maturité d'un développement, ni la
  pratique de la copie de quatre heures. Le prof reste central.</li>
  <li><strong>Ce n'est pas une encyclopédie de philosophie.</strong>
  Le corpus actuel couvre quelques notions du programme avec une
  poignée de citations bien sourcées par notion. Il n'est pas
  encyclopédique — il est <em>solide</em>, ce qui est différent.</li>
  <li><strong>Le narrateur n'est pas infaillible.</strong> Sur des
  questions de nuance philosophique fine (interprétation, contexte
  historique, comparaison d'auteurs), il reste un outil — l'élève doit
  garder son esprit critique et confronter ce qu'il lit à ses cours et
  à son prof.</li>
</ul>

<h2>6. Pourquoi maintenant, pourquoi nous</h2>

<p>Les outils d'IA générative arrivent dans la vie des lycéens — la
plupart en utilisent déjà, le plus souvent sans cadrage. Notre choix
est d'<strong>assumer cette présence</strong> et de construire des
dispositifs qui en bornent les usages : un cadre, un corpus vérifié,
un mécanisme de garde-fou explicite, une transparence des audits. Pas
de magie cachée ; pas de promesse de remplacer le travail de l'élève ;
pas de monétisation des données.</p>

<p>Si vous voulez creuser n'importe lequel de ces points — la
construction du corpus, le fonctionnement du vérificateur, la
limitation des sujets couverts — n'hésitez pas à demander. Tout le
code est ouvert et tout le contenu est traçable.</p>

<h2>7. Sources et méthodologie</h2>

<ul>
  <li><strong>Programme officiel</strong> : arrêté du 19 juillet 2019,
  NOR MENE1921238A, paru au Bulletin Officiel. Définit les 17 notions
  canoniques de terminale et la liste des ~80 auteurs au programme.</li>
  <li><strong>Sources prioritaires pour les citations</strong> :
  Wikisource (textes en accès libre, éditions historiques),
  palimpsestes.fr, philolog.fr, hyperspinoza.caute.lautre.net,
  rousseauonline.ch, archives.org pour les éditions originales.</li>
  <li><strong>Méthode de vérification</strong> : règle de la double
  source — une citation n'entre dans le corpus que si elle est
  attestée par au moins deux hostnames distincts, avec extraction
  contextuelle conservée pour traçabilité.</li>
  <li><strong>Garde-fous techniques</strong> : extraction par
  expression régulière de toutes les phrases entre guillemets de
  chaque réponse, comparaison par distance de Levenshtein normalisée
  (tolérance 18 %) contre le corpus, détection de l'attribution avant
  ou après la citation, et boucle de retry corrective si la
  vérification échoue.</li>
</ul>

<div class="technical">
  <p><strong>Pour les lecteurs techniques.</strong> Le dispositif est
  un plugin LM Studio en TypeScript qui expose un serveur HTTP local.
  Le narrateur est un modèle de langage qui tourne soit en local soit
  sur une machine dédiée du réseau. Le vérificateur de citations est
  un module Node.js indépendant qui lit un corpus au format JSONL.
  Chaque session est persistée localement dans
  <code>~/.livre-heros-bac/sessions/</code> et peut être relue via la
  vue admin. Aucun appel à une API externe, aucune transmission de
  données hors de la machine.</p>
</div>

<footer>
  <p>Document interne pour les parents qui suivent la démo. Pas de
  diffusion publique tant que le dispositif n'est pas en pilote
  formel.</p>
</footer>

</div></body></html>`;
}
