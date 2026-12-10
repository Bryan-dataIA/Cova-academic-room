# Academic Room COVA : mise en ligne sur Netlify

Le site est une page unique (`public/index.html`) et quatre fonctions (`netlify/functions`) qui gèrent les comptes, la connexion et la progression. Les données sont dans Netlify Blobs, le stockage intégré de Netlify. Aucune base externe n'est nécessaire.

## Mise en ligne

1. Mettez ce dossier dans un dépôt Git (GitHub, GitLab…) et importez-le sur Netlify (« Add new site » > « Import an existing project »). Les réglages sont dans `netlify.toml`.
   Autre option : `npm i -g netlify-cli`, puis `netlify deploy --prod` dans ce dossier.
   Le glisser-déposer d'un dossier ne suffit pas : Netlify doit installer `@netlify/blobs` pour les fonctions.
2. Dans Netlify : Site configuration > Environment variables, ajoutez :
   - **`ADMIN_KEY`** : un mot de passe long, pour accéder au suivi des apprenants. Obligatoire (sauf si `ADMIN_EMAILS` est renseigné).
   - **`ADMIN_EMAILS`** : e-mails des administrateurs, séparés par des virgules (ex. `bryan@cova.africa, awa@cova.africa`). Chaque administrateur crée d'abord son compte normalement, puis son e-mail est ajouté ici : il voit alors le lien « Suivi » (tableau de bord, sans saisir de clé) et le menu « Voir les formations » pour parcourir les 4 parcours, tous modules déverrouillés, sans que sa progression soit enregistrée. `ADMIN_KEY` reste valable.
   - **`SESSION_SECRET`** : une chaîne aléatoire d'au moins 32 caractères, qui sert à signer les sessions. Recommandé. S'il manque, `ADMIN_KEY` est utilisée à sa place.
   - **`BREVO_API_KEY`** (sans domaine : il suffit de valider une adresse d'expéditeur dans Brevo) ou **`RESEND_API_KEY`** (domaine à valider), avec **`MAIL_FROM`** : pour l'envoi des e-mails (voir plus bas). Recommandé.
   - **`SITE_URL`** : adresse publique du site, utilisée dans les liens des e-mails. Facultatif (Netlify fournit `URL`).
   Redéployez ensuite.
3. Suivi : ouvrez `https://votre-site.netlify.app/#admin` (ou le lien « Espace administrateur » du pied de page) et saisissez `ADMIN_KEY`.

## Connexion des apprenants

- **Inscription** : prénom, nom, e-mail, téléphone, statut (agent indépendant, agent, chef d'agence ou partenaire) et mot de passe (8 à 72 caractères). Le statut ouvre uniquement le parcours correspondant.
- **Parcours** : tous les statuts suivent d'abord le cours général « Les bases de l'assurance » (5 modules de leçons interactives, quiz de module, examen final à 80 % avec attestation). Ensuite, l'agent, le chef d'agence et le partenaire suivent leurs 5 modules dans l'application ; l'agent indépendant n'a que le parcours client par QR code.
- **Leçons interactives** : QCM, vrai ou faux, associations, mise en ordre et exercices à voix haute. La lecture à voix haute utilise la synthèse vocale du navigateur ; la reconnaissance vocale (exercices « à voix haute ») fonctionne surtout sur Chrome et Android, avec une validation manuelle en secours.
- **Connexion** : e-mail et mot de passe, sur n'importe quel appareil. La progression est reprise là où l'apprenant s'était arrêté.
- **Sécurité** : les mots de passe sont stockés hachés avec scrypt et un sel propre à chaque compte, jamais en clair. La session dure 30 jours et est signée. Après 5 échecs de connexion, le compte est bloqué 15 minutes. Les messages d'erreur ne révèlent pas si un e-mail existe. Les appels venant d'un autre site sont refusés.
- **Vérification de l'e-mail** : à l'inscription, un lien de confirmation (valable 48 h, à usage unique) est envoyé. Le compte ne peut pas se connecter tant qu'il n'est pas confirmé. Un bouton permet de renvoyer l'e-mail (une fois par minute).
- **Mot de passe oublié** : « Mot de passe oublié ? » sur l'écran de connexion envoie un lien (valable 1 h, à usage unique) pour choisir un nouveau mot de passe. Les anciennes sessions sont fermées.
- **Secours administrateur** : dans le suivi, « Réinitialiser le mot de passe » génère un mot de passe provisoire et confirme l'adresse.

## Configurer l'envoi d'e-mails (Resend)

1. Créez un compte sur resend.com et ajoutez votre domaine d'envoi (enregistrements DNS à valider).
2. Créez une clé API et ajoutez-la dans Netlify : `RESEND_API_KEY`.
3. Ajoutez `MAIL_FROM`, par exemple `Académie COVA <no-reply@votredomaine.com>` (l'adresse doit appartenir au domaine validé).
4. Redéployez.

Sans `RESEND_API_KEY`, le site reste utilisable : les comptes sont confirmés automatiquement et « Mot de passe oublié » propose une réinitialisation autonome : l'apprenant saisit son e-mail et le numéro de téléphone de son inscription, puis choisit un nouveau mot de passe (5 essais faux = blocage de 15 minutes). Cette voie est désactivée dès que l'envoi d'e-mails est configuré : le lien par e-mail devient alors la seule voie, plus sûre. Le secours administrateur reste possible dans tous les cas.

## Attestation de fin de formation

L'attestation n'est remise qu'à la fin de **toute** la formation : examen des bases réussi et tous les modules du parcours validés (un seul module pour l'agent indépendant).

- **E-mail** : envoyée automatiquement une fois, puis à la demande (une fois par minute au maximum). Le serveur vérifie lui-même que la formation est terminée. Il faut que l'envoi d'e-mails (Resend) soit configuré ; sinon le bouton l'indique.
- **WhatsApp** : sur téléphone, le bouton ouvre le partage du téléphone avec l'image de l'attestation jointe ; sur ordinateur, il télécharge l'image et ouvre WhatsApp avec le message prêt (au numéro de l'apprenant s'il a été saisi au format international, par exemple +237…). L'envoi automatique par WhatsApp n'est pas inclus : il demande l'API WhatsApp Business (compte Meta et modèle de message approuvé).
- L'apprenant peut aussi imprimer l'attestation ou l'enregistrer en PDF.

## Ce qui est enregistré (un enregistrement par e-mail)

- Profil : prénom, nom, e-mail, téléphone, statut, date d'inscription.
- Progression : leçons terminées, score et nombre d'essais de chaque quiz, résultat de l'examen des bases, pourcentage global, modules validés, dernière activité.

## Limites de cette version

- Sans Resend configuré, aucune vérification d'adresse n'est faite.
- Une seule clé administrateur partagée.
- Le blocage après 5 échecs est par compte, pas par adresse IP : ajoutez une règle de limitation Netlify avant un lancement large.
- Le changement de mot de passe par l'apprenant lui-même n'est pas encore proposé.


## Envoi des e-mails avec Brevo (sans domaine)

1. Créez un compte gratuit sur brevo.com.
2. *Expéditeurs, domaines et IP* > *Expéditeurs* > *Ajouter un expéditeur* : saisissez le nom (« Académie COVA ») et une adresse que vous pouvez lire ; cliquez sur le lien de confirmation reçu par mail.
3. *SMTP et API* > *Clés API* > créez une clé et ajoutez-la dans Netlify : `BREVO_API_KEY`.
4. Ajoutez `MAIL_FROM` avec exactement l'adresse validée, par exemple `Académie COVA <votre.adresse@gmail.com>`, ainsi que `SITE_URL`.
5. Redéployez. Les erreurs d'envoi apparaissent dans Netlify > Logs > Functions (`[mail] Brevo a refusé…`).


## Administration : suivi, suppression, export

- **Accès** : les e-mails listés dans `ADMIN_EMAILS` voient « Suivi » et le menu « Voir les autres formations » (les 3 autres statuts, tous modules déverrouillés, sans enregistrer de progression).
- **En ligne / dernière connexion** : le navigateur de l'apprenant signale sa présence toutes les 2 minutes ; « En ligne » = vu il y a moins de 5 minutes. La dernière connexion (date et heure) est enregistrée à chaque ouverture de session.
- **Suppression de compte** : chaque apprenant peut supprimer son compte depuis « Compte » (mot de passe + mot SUPPRIMER). L'administrateur peut aussi supprimer un compte depuis le tableau de bord. Le téléphone, le mot de passe et la progression sont effacés ; une trace (nom, e-mail, statut, dates, auteur de la suppression) reste visible dans le tableau (filtre « Supprimés »). L'e-mail peut ensuite se réinscrire.
- **Filtres et export** : statut, progression, examen, attestation, dernière connexion, dates d'inscription, tri ; « Exporter la sélection » ou « Tout exporter » (CSV pour Excel), « Copier les e-mails » de la sélection.
- L'attestation n'est plus envoyée par e-mail : téléchargement, impression/PDF et partage WhatsApp.
