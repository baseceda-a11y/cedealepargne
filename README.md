# Cèdeàlépargne

Application web de suivi de budget personnel — 100% statique, sans backend, avec des fonctionnalités d'IA locale (catégorisation automatique, prévision à 30 jours, détection d'abonnements, alertes intelligentes, assistant conversationnel).

**Maîtrise ton budget, augmente ton épargne.**

## Fonctionnalités

- Suivi des transactions (revenus / dépenses) avec catégorie, date et fréquence (ponctuel, journalier, hebdomadaire, mensuel)
- Catégorisation automatique par mots-clés (Carrefour, Uber, Netflix, Amazon, EDF...)
- Prévision de solde à 30 jours, tenant compte de la fréquence de chaque flux
- Détection automatique des abonnements récurrents
- Alertes intelligentes (hausse des dépenses, dépassement d'enveloppe, abonnement plus cher...)
- Système d'enveloppes budgétaires par catégorie
- Objectifs financiers avec suivi de l'épargne
- Assistant IA conversationnel basé sur vos propres données
- Mode sombre / clair, design responsive (mobile, tablette, PC)

## Stack technique

- HTML / CSS / JavaScript vanilla — aucun framework, aucune étape de build
- [Chart.js](https://www.chartjs.org/) (CDN) pour le graphique de répartition par catégorie
- [Font Awesome](https://fontawesome.com/) (CDN) pour les icônes
- Police [Manrope](https://fonts.google.com/specimen/Manrope) + [Inter](https://fonts.google.com/specimen/Inter) (Google Fonts, CDN)
- Stockage des données en local via `localStorage` du navigateur — **aucune donnée n'est envoyée à un serveur**

## Lancer le projet en local

Aucune installation ni compilation n'est nécessaire.

**Option 1 — ouverture directe**
Double-cliquez sur `index.html` (ou clic droit → Ouvrir avec → votre navigateur).

**Option 2 — via un petit serveur local** *(recommandé pour un comportement identique à la production)*
```bash
# Avec Python 3
python3 -m http.server 8000
# puis ouvrez http://localhost:8000

# Ou avec Node.js
npx serve .
```

## Structure du projet

```
.
├── index.html   # Structure de la page
├── style.css    # Design (thème clair/sombre, responsive)
├── app.js       # Logique de l'application (transactions, IA locale, localStorage)
└── README.md
```

## Déploiement

Ce projet est prêt pour un hébergement statique (Cloudflare Pages, GitHub Pages, Netlify, Vercel...). Aucune commande de build n'est requise : le répertoire de sortie est la racine du dépôt.

## Confidentialité

Toutes les données (transactions, enveloppes, objectifs, épargne) sont stockées uniquement dans le `localStorage` de votre navigateur. Rien n'est transmis à un serveur externe.
