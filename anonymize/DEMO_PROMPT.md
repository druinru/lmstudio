# Démo live — `anonymize` plugin avec modèle ML

## Avant de démarrer

1. Ouvrir LM Studio.
2. Charger un modèle qui supporte le tool-calling (Qwen, Llama, Mistral…).
3. Activer le plugin `zexigh/anonymize` dans le panneau de droite.
4. Dans la config du plugin, cocher :
   - ☑ **Detect PII with ML model (experimental)**
   - ☑ **Names → [NOM_N]**
   - ☑ **Addresses → [ADDRESS_N]**
   - ☑ **Dates → [DATE_N]**
   - ☑ **ID documents → [IDDOC_N]**
5. Démarrer une nouvelle conversation.

> Le cache HF du modèle a été renommé `multilang-pii-ner-ONNX.bak` —
> donc le premier appel va re-télécharger ~1 GB (tokenizer + onnx).
> Tu vas voir la barre de progression apparaître dans le statut du
> tool, sous la bulle d'appel.

---

## Prompt à coller dans le chat

```
Anonymise ce texte stp :

Compte-rendu — Marie Dupont, née le 14/03/1985 à Lille. Adresse : 27 rue de la République, 69002 Lyon. Contact : marie.dupont@example.fr, +33 6 12 34 56 78. Passeport n° 19FH84235, NIR 2 89 04 78 342 163 49. Virement reçu sur FR14 2004 1010 0505 0001 3M02 606 ; carte 4111 1111 1111 1111. Le dossier a été confirmé par Pierre Martin lors de la réunion du 12/05/2025.
```

## Ce que tu dois voir dans le statut du tool

Pendant que le tool tourne, le statut sous l'appel va défiler dans cet ordre :

```
Anonymizing 366 chars…
Loading PII model…
Preparing tokenizer.json…
Downloading tokenizer.json: 0% (0.1/16.3 MB)
Downloading tokenizer.json: 10% (1.7/16.3 MB)
Downloading tokenizer.json: 20% (3.3/16.3 MB)
…
Downloading tokenizer.json: 100% (16.3/16.3 MB)
Loaded tokenizer.json
Preparing config.json…
Downloading config.json…
Loaded config.json
Preparing onnx/model.onnx…
Downloading onnx/model.onnx: 0% (8.4/1058.8 MB)
Downloading onnx/model.onnx: 10% (105.9/1058.8 MB)
Downloading onnx/model.onnx: 20% (211.8/1058.8 MB)
…
Downloading onnx/model.onnx: 100% (1058.8/1058.8 MB)
Loaded onnx/model.onnx
Model ready
Running PII inference…
Done — 14 item(s) redacted in 87234 ms.
```

Le download du `model.onnx` (~1 GB) est le plus long. Compte ~30 s à 2 min
selon ta connexion.

## Résultat attendu

Le texte renvoyé par le tool doit ressembler à :

```
Compte-rendu — [NOM_1], née le [DATE_1] à [ADDRESS_1]. Adresse :
[ADDRESS_2] rue [ADDRESS_3], [ADDRESS_4]. Contact : [EMAIL_1], [TEL_1].
Passeport n° [IDDOC_1], NIR [NIR_1]. Virement reçu sur [IBAN_1] ;
carte [CB_1]. Le dossier a été confirmé par [NOM_2] lors de la
réunion du [DATE_2].
```

Avec un mapping de 14 entrées (les valeurs originales).

## Deuxième passe — démontrer le cache

Sans rien toucher, lance le **même prompt** une seconde fois.

Cette fois, le statut sera :

```
Anonymizing 366 chars…
Using cached PII model
Model ready
Running PII inference…
Done — 14 item(s) redacted in 287 ms.
```

C'est le cache HF qui rend l'appel sub-second.

## Pour restaurer le cache après la démo

```bash
mv node_modules/@huggingface/transformers/.cache/onnx-community/multilang-pii-ner-ONNX.bak \
   node_modules/@huggingface/transformers/.cache/onnx-community/multilang-pii-ner-ONNX
```
