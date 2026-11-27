# Staifi Grill · Menu et commandes

Menu numérique bilingue en français et en arabe pour Chouwai Stayfi, aux Eucalyptus à Alger. Le client compose son ticket depuis le QR de sa table. Le personnel le vérifie, suit la préparation et le service par article, puis enregistre le règlement.

## Démarrage rapide

**Prérequis** · Node.js 22.13 ou plus récent et npm.

```sh
git clone https://github.com/NOUNOU199/staifi-grill.git
cd staifi-grill
npm run local
```

La commande installe les dépendances si nécessaire et démarre la démonstration en arrière-plan. Si elle tourne déjà, la commande affiche directement les liens.

| Interface | Adresse |
| --- | --- |
| Menu client | [localhost:4173](http://localhost:4173/) |
| Espace équipe | [localhost:4173/admin](http://localhost:4173/admin) |

Pour arrêter le serveur lancé en arrière-plan, utiliser `npm run local -- stop`. Pour travailler avec les journaux dans le terminal, lancer `npm ci` puis `npm run dev` et arrêter avec `Ctrl+C`. La commande `npm run build` compile les deux interfaces React.

## Tester une commande

La démonstration initialise une salle de 30 tables, le catalogue de 60 articles et des comptes de salle, de cuisine, de caisse et de gestion. Les boutons de connexion permettent d’essayer chaque profil. Pour utiliser plusieurs profils en parallèle, ouvrir des sessions de navigateur distinctes.

| Profil | Parcours |
| --- | --- |
| **Client** | Cliquer sur **Essayer la table 01**, ajouter des plats et créer un ticket. Présenter son QR ou son code de secours au serveur. |
| **Salle** | Scanner le ticket ou saisir son code, relire le récapitulatif avec le client et corriger les articles si besoin. Cliquer sur **Lancer la commande** pour l’envoyer en cuisine. Confirmer ensuite le service des quantités prêtes. |
| **Cuisine** | Ouvrir une commande en attente et marquer une quantité précise ou toute une ligne comme prête. |
| **Caisse** | Retrouver la commande par table, numéro ou ticket. En cas d’article non reçu, renseigner la quantité et le motif pour déduire le prix correspondant, suppléments compris. Confirmer le paiement une fois les articles restants servis. |
| **Gérant** | Consulter les ventes, gérer l’équipe et les disponibilités, et imprimer les QR des tables depuis **Réglages → Tables et QR**. |

Le suivi distingue les commandes **Partiellement prête** et **Partiellement servie** et indique les quantités par article. Le paiement est enregistré dans l’application. Les règlements de démonstration sont fictifs.

## Organisation du projet

| Dossier | Contenu |
| --- | --- |
| `frontend/` | Menu bilingue et back-office React |
| `shared/` | Règles de préparation, de service et de calcul partagées |
| `server/` | API HTTP Node.js, stockage SQLite et catalogue |
| `public/` | Pages d’entrée, feuille de styles, photos et polices |
| `scripts/` | Compilation esbuild et démarrage local |

Le catalogue et les suppléments sont définis dans [server/catalog.json](server/catalog.json). Les photos des plats proviennent de la [carte publiée de Staifi Grill](https://staifigrill.my.canva.site/).

## Configuration du serveur

Le mode démonstration écoute uniquement sur la boucle locale et stocke ses données dans `data/demo.sqlite`. Pour démarrer le mode service, définir le compte gérant dans l’environnement ou dans un fichier `.env`, puis lancer `npm ci` et `npm start`.

| Variable | Usage |
| --- | --- |
| `STAIFI_MANAGER_EMAIL` | Adresse du premier compte gérant |
| `STAIFI_MANAGER_PASSWORD` | Mot de passe initial du gérant, au moins 12 caractères |
| `STAIFI_HOST` | Adresse d’écoute, `127.0.0.1` par défaut |
| `STAIFI_PORT` | Port HTTP, `4173` par défaut |
| `STAIFI_DB` | Chemin de la base SQLite, `data/staifi.sqlite` en mode service |
| `STAIFI_PUBLIC_URL` | Adresse publique du menu utilisée lors de la génération des QR |

L’accès à la caméra fonctionne sur localhost ou via HTTPS. Pour utiliser les QR sur les téléphones du restaurant, servir l’application derrière un accès HTTPS et renseigner `STAIFI_PUBLIC_URL` avant l’impression.
