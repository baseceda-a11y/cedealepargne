/* =========================================================================
   GRAND LIVRE — app.js
   Logique complète de l'application de budget personnel.
   Toutes les fonctions IA sont des heuristiques locales (mots-clés,
   moyennes, détection de motifs) : aucun appel réseau, aucune clé API.
   Tout est stocké dans localStorage.

   SOMMAIRE DES FONCTIONNALITÉS IA :
   1️⃣  Catégorisation automatique  → categorize() / parseImportLine()
   2️⃣  Prévision du solde à 30 j   → computeForecast()
   3️⃣  Détection des abonnements   → detectSubscriptions()
   4️⃣  Alertes intelligentes       → generateAlerts()
   5️⃣  Objectifs & épargne         → renderGoals() / renderSavings()
   6️⃣  Mode enveloppes             → renderEnvelopes()
   7️⃣  Assistant IA intégré        → assistantAnswer()

   ROBUSTESSE : tout le code qui touche au DOM est exécuté après
   l'événement DOMContentLoaded, et chaque accès à un élément passe par
   le helper $() qui n'interrompt jamais le reste du script si un ID
   est introuvable (il logue simplement un avertissement en console).
   Cela évite qu'un seul ID manquant ne fasse planter TOUTE l'appli.
   ========================================================================= */

/* ---------------------------------------------------------------------
   1. CONSTANTES & MÉTADONNÉES
   --------------------------------------------------------------------- */

// Catégories disponibles, avec leur type (dépense / revenu) et une icône.
const CATEGORY_META = {
  "Nourriture":       { type: "depense", icon: "🛒" },
  "Restaurant":       { type: "depense", icon: "🍽️" },
  "Transport":        { type: "depense", icon: "🚗" },
  "Logement":         { type: "depense", icon: "🏠" },
  "Santé":            { type: "depense", icon: "💊" },
  "Loisirs":          { type: "depense", icon: "🎬" },
  "Abonnements":      { type: "depense", icon: "🔁" },
  "Achats en ligne":  { type: "depense", icon: "📦" },
  "Autre":            { type: "depense", icon: "📎" },
  "Salaire":          { type: "revenu",  icon: "💼" },
  "Autre revenu":     { type: "revenu",  icon: "💵" }
};

// Dictionnaire de mots-clés utilisé par l'IA de catégorisation automatique.
// L'ORDRE compte : les libellés plus spécifiques (ex : "uber eats") doivent
// être testés avant les libellés génériques (ex : "uber") pour être bien
// reconnus en priorité.
const KEYWORD_MAP = [
  [["carrefour", "leclerc", "monoprix", "auchan", "lidl", "franprix", "intermarche", "intermarché", "casino", "supermarche", "supermarché", "aldi", "picard"], "Nourriture"],
  [["restaurant", "mcdo", "mcdonald", "burger", "kfc", "deliveroo", "uber eats", "ubereats", "pizza", "sushi", "kebab"], "Restaurant"],
  [["essence", "total energies", "shell", "esso", "sncf", "ratp", "uber", "taxi", "parking", "autoroute", "vinci", "peage", "péage", "blablacar"], "Transport"],
  [["loyer", "edf", "engie", "veolia", "eau de paris", "internet", "free mobile", "free", "orange", "sfr", "bouygues", "assurance habitation"], "Logement"],
  [["pharmacie", "medecin", "médecin", "docteur", "mutuelle", "dentiste", "hopital", "hôpital", "opticien"], "Santé"],
  [["cinema", "cinéma", "concert", "fnac", "jeux", "spectacle", "musee", "musée", "theatre", "théâtre"], "Loisirs"],
  [["netflix", "spotify", "disney", "deezer", "canal+", "amazon prime", "youtube premium", "apple music", "playstation plus", "xbox game pass", "icloud"], "Abonnements"],
  [["amazon", "aliexpress", "cdiscount", "shein", "zalando", "vinted"], "Achats en ligne"],
  [["salaire", "paie", "paye", "virement salaire"], "Salaire"]
];

const STORAGE_KEY = "grand-livre-state-v1";
const THEME_KEY = "grand-livre-theme";

// Fréquences possibles pour une transaction, utilisées par la prévision IA.
const FREQUENCIES = {
  ponctuel:     "Ponctuel / occasionnel",
  journalier:   "Journalier",
  hebdomadaire: "Hebdomadaire",
  mensuel:      "Mensuel"
};

/* ---------------------------------------------------------------------
   2. ÉTAT DE L'APPLICATION & PERSISTANCE (localStorage)
   --------------------------------------------------------------------- */

function defaultState() {
  return {
    transactions: [], // { id, type: 'depense'|'revenu', amount, category, date, description, frequency }
    envelopes: [],    // { category, budget }
    goals: [],        // { id, name, target, deadline }
    savings: { total: 0, history: [] }, // { total, history: [{id, date, amount}] }
    premium: false,   // abonnement "Cèdeàlépargne Plus" — voir section 27 (monétisation)
    // Métadonnées d'abonnement — structure prête pour une vraie intégration
    // serveur (Node.js/Firebase) : un backend renverrait normalement un
    // customerId/subscriptionId Stripe à stocker ici après vérification.
    subscription: { provider: null, status: "inactive", activatedAt: null, stripeCustomerId: null, stripeSubscriptionId: null }
  };
}

function loadState() {
  const base = defaultState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);

    // Fusion défensive et explicite (pas un simple Object.assign superficiel) :
    // chaque champ est vérifié individuellement pour éviter un plantage si
    // les données stockées viennent d'une version antérieure de l'app.
    return {
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions : base.transactions,
      envelopes: Array.isArray(parsed.envelopes) ? parsed.envelopes : base.envelopes,
      goals: Array.isArray(parsed.goals) ? parsed.goals : base.goals,
      savings: {
        total: (parsed.savings && typeof parsed.savings.total === "number") ? parsed.savings.total : base.savings.total,
        history: (parsed.savings && Array.isArray(parsed.savings.history)) ? parsed.savings.history : base.savings.history
      },
      premium: typeof parsed.premium === "boolean" ? parsed.premium : base.premium,
      subscription: (parsed.subscription && typeof parsed.subscription === "object")
        ? { ...base.subscription, ...parsed.subscription }
        : base.subscription
    };
  } catch (e) {
    console.error("Grand Livre : données locales illisibles, réinitialisation.", e);
    return base;
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    console.error("Grand Livre : impossible d'enregistrer dans localStorage.", e);
  }
}

let state = loadState();

/* ---------------------------------------------------------------------
   3. UTILITAIRES
   --------------------------------------------------------------------- */

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function formatCurrency(value) {
  return (Number(value) || 0).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
}

// Échappe le texte saisi par l'utilisateur (description, nom d'objectif...)
// avant de l'insérer dans du innerHTML, pour que des caractères comme < > "
// s'affichent tels quels au lieu d'être interprétés comme du HTML.
function escapeHtml(str) {
  return String(str ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[ch]));
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

// Convertit une chaîne "YYYY-MM-DD" en objet Date en heure LOCALE.
// `new Date("YYYY-MM-DD")` interprète la chaîne en UTC, ce qui peut décaler
// une transaction d'un jour selon le fuseau horaire de l'utilisateur.
function parseLocalDate(dateStr) {
  if (!dateStr) return new Date(NaN);
  if (dateStr instanceof Date) return dateStr;
  const parts = String(dateStr).split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return new Date(dateStr);
  const [y, m, d] = parts;
  return new Date(y, m - 1, d);
}

// Nombre de jours entiers entre deux dates (Date ou chaîne "YYYY-MM-DD").
function daysBetween(d1, d2) {
  const a = d1 instanceof Date ? d1 : parseLocalDate(d1);
  const b = d2 instanceof Date ? d2 : parseLocalDate(d2);
  return Math.round((b - a) / 86400000);
}

// Transactions du mois calendaire en cours.
function transactionsThisMonth() {
  const now = new Date();
  return state.transactions.filter(t => {
    const d = parseLocalDate(t.date);
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  });
}

function sumBy(list, type) {
  return list.filter(t => t.type === type).reduce((s, t) => s + t.amount, 0);
}

function totalRevenus() { return sumBy(state.transactions, "revenu"); }
function totalDepenses() { return sumBy(state.transactions, "depense"); }

// Le solde disponible tient compte de l'argent déjà mis de côté en épargne.
function soldeDisponible() {
  return totalRevenus() - totalDepenses() - state.savings.total;
}

/* ---------------------------------------------------------------------
   4. 1️⃣ IA — CATÉGORISATION AUTOMATIQUE
   --------------------------------------------------------------------- */

function categorize(text) {
  const clean = (text || "").toLowerCase();
  for (const [keywords, category] of KEYWORD_MAP) {
    if (keywords.some(kw => clean.includes(kw))) return category;
  }
  return "Autre"; // catégorie par défaut si rien n'est reconnu
}

/* ---------------------------------------------------------------------
   5. 2️⃣ IA — PRÉVISION DU SOLDE À 30 JOURS
   Chaque transaction porte une fréquence ("ponctuel", "journalier",
   "hebdomadaire", "mensuel"). Seuls les flux récurrents sont reprojetés
   sur 30 jours (un salaire mensuel n'est plus lissé "par jour").
   --------------------------------------------------------------------- */

// Nombre d'occurrences attendues d'une fréquence donnée sur une fenêtre de 30 jours.
// - Mensuel      → 1 fois   (une échéance tous les 30 jours)
// - Hebdomadaire → 4 fois   (chiffre rond, ~4 semaines dans 30 jours)
// - Journalier   → 30 fois  (tous les jours)
// - Ponctuel     → 0 fois dans la PROJECTION : une transaction ponctuelle ne
//   se reproduit pas. Elle est déjà comptée une fois dans le solde actuel
//   (soldeDisponible()) ; on ne l'ajoute pas une seconde fois aux 30
//   prochains jours (sinon on prédirait qu'elle va se répéter).
function occurrencesIn30Days(frequency) {
  switch (frequency) {
    case "journalier":   return 30;
    case "hebdomadaire": return 4;
    case "mensuel":      return 1;
    default:              return 0;       // "ponctuel"
  }
}

function computeForecast() {
  if (state.transactions.length < 2) return null;

  // Regroupe les transactions récurrentes par flux (type + fréquence +
  // libellé/catégorie) pour ne compter qu'une fois chaque salaire/abonnement
  // même s'il a été saisi plusieurs fois dans l'historique.
  const recurringGroups = {};
  state.transactions.forEach(t => {
    const freq = t.frequency || "ponctuel";
    if (freq === "ponctuel") return;
    const key = `${t.type}|${freq}|${normalizeDescription(t.description) || t.category}`;
    (recurringGroups[key] = recurringGroups[key] || []).push(t);
  });

  let projected = 0;
  Object.values(recurringGroups).forEach(txs => {
    const latest = [...txs].sort((a, b) => parseLocalDate(b.date) - parseLocalDate(a.date))[0];
    const sign = latest.type === "revenu" ? 1 : -1;
    projected += sign * latest.amount * occurrencesIn30Days(latest.frequency);
  });

  const hasRecurring = Object.keys(recurringGroups).length > 0;
  let delta, method;

  if (hasRecurring) {
    delta = projected;
    method = "frequence";
  } else {
    // Repli : aucun flux récurrent identifié → moyenne quotidienne historique.
    const sorted = [...state.transactions].sort((a, b) => parseLocalDate(a.date) - parseLocalDate(b.date));
    const spanDays = Math.max(daysBetween(sorted[0].date, new Date()), 1);
    const net = sumBy(state.transactions, "revenu") - sumBy(state.transactions, "depense");
    delta = (net / spanDays) * 30;
    method = "moyenne";
  }

  return { forecast: soldeDisponible() + delta, delta, method };
}

/* ---------------------------------------------------------------------
   6. 3️⃣ IA — DÉTECTION DES ABONNEMENTS RÉCURRENTS
   --------------------------------------------------------------------- */

function normalizeDescription(desc) {
  return (desc || "").toLowerCase().replace(/[0-9/\-.,]/g, "").trim();
}

function detectSubscriptions() {
  const groups = {};
  state.transactions
    .filter(t => t.type === "depense")
    .forEach(t => {
      const key = normalizeDescription(t.description) || t.category;
      if (!key) return;
      (groups[key] = groups[key] || []).push(t);
    });

  const subscriptions = [];
  Object.entries(groups).forEach(([key, txs]) => {
    if (txs.length < 2) return;
    const amounts = txs.map(t => t.amount);
    const avg = amounts.reduce((s, a) => s + a, 0) / amounts.length;
    const variance = Math.max(...amounts) - Math.min(...amounts);
    const isStable = avg > 0 && variance / avg < 0.35;
    if (isStable) {
      const sortedTx = [...txs].sort((a, b) => parseLocalDate(a.date) - parseLocalDate(b.date));
      subscriptions.push({
        label: sortedTx[sortedTx.length - 1].description || key,
        category: sortedTx[sortedTx.length - 1].category,
        lastAmount: sortedTx[sortedTx.length - 1].amount,
        previousAmount: sortedTx.length > 1 ? sortedTx[sortedTx.length - 2].amount : null,
        occurrences: txs.length
      });
    }
  });
  return subscriptions;
}

/* ---------------------------------------------------------------------
   7. 4️⃣ IA — ALERTES INTELLIGENTES
   --------------------------------------------------------------------- */

function generateAlerts() {
  const alerts = [];
  const now = new Date();

  const weekAgo = new Date(now); weekAgo.setDate(weekAgo.getDate() - 7);
  const twoWeeksAgo = new Date(now); twoWeeksAgo.setDate(twoWeeksAgo.getDate() - 14);

  const thisWeek = state.transactions.filter(t => t.type === "depense" && parseLocalDate(t.date) >= weekAgo && parseLocalDate(t.date) <= now);
  const lastWeek = state.transactions.filter(t => t.type === "depense" && parseLocalDate(t.date) >= twoWeeksAgo && parseLocalDate(t.date) < weekAgo);

  const thisWeekTotal = thisWeek.reduce((s, t) => s + t.amount, 0);
  const lastWeekTotal = lastWeek.reduce((s, t) => s + t.amount, 0);

  if (lastWeekTotal > 0) {
    const diffPct = ((thisWeekTotal - lastWeekTotal) / lastWeekTotal) * 100;
    if (diffPct >= 15) {
      alerts.push(`📈 Tu dépenses ${diffPct.toFixed(0)}% de plus que la semaine dernière (${formatCurrency(thisWeekTotal)} contre ${formatCurrency(lastWeekTotal)}).`);
    } else if (diffPct <= -15) {
      alerts.push(`📉 Bravo, tu dépenses ${Math.abs(diffPct).toFixed(0)}% de moins que la semaine dernière.`);
    }
  }

  state.envelopes.forEach(env => {
    const spent = transactionsThisMonth()
      .filter(t => t.type === "depense" && t.category === env.category)
      .reduce((s, t) => s + t.amount, 0);
    if (env.budget > 0 && spent > env.budget) {
      alerts.push(`⚠️ Enveloppe « ${env.category} » dépassée : ${formatCurrency(spent)} dépensés pour un budget de ${formatCurrency(env.budget)}.`);
    }
  });

  detectSubscriptions().forEach(sub => {
    if (sub.previousAmount && sub.lastAmount > sub.previousAmount * 1.05) {
      alerts.push(`🔺 Ton abonnement « ${sub.label} » a augmenté : ${formatCurrency(sub.previousAmount)} → ${formatCurrency(sub.lastAmount)}.`);
    }
  });

  const forecast = computeForecast();
  if (forecast && forecast.forecast < 0) {
    alerts.push(`🚨 À ce rythme, ton solde prévu dans 30 jours sera négatif (${formatCurrency(forecast.forecast)}).`);
  }

  state.goals.forEach(goal => {
    const remaining = goal.target - state.savings.total;
    const daysLeft = daysBetween(now, goal.deadline);
    if (remaining > 0 && daysLeft > 0) {
      const neededPerMonth = (remaining / daysLeft) * 30;
      if (neededPerMonth > (forecast ? Math.max(forecast.delta, 0) + 1 : 0) && neededPerMonth > 0) {
        alerts.push(`🎯 Pour atteindre « ${goal.name} » à temps, il faudrait épargner environ ${formatCurrency(neededPerMonth)}/mois.`);
      }
    }
  });

  return alerts;
}

/* ---------------------------------------------------------------------
   8. 7️⃣ IA — ASSISTANT CONVERSATIONNEL
   --------------------------------------------------------------------- */

function topSpendingCategory() {
  const totals = {};
  transactionsThisMonth().filter(t => t.type === "depense").forEach(t => {
    totals[t.category] = (totals[t.category] || 0) + t.amount;
  });
  const entries = Object.entries(totals).sort((a, b) => b[1] - a[1]);
  return entries.length ? { category: entries[0][0], amount: entries[0][1] } : null;
}

function assistantAnswer(question) {
  const q = question.toLowerCase();
  const revenus = totalRevenus();
  const depenses = totalDepenses();
  const top = topSpendingCategory();
  const forecast = computeForecast();

  if (/(r[ée]duire|diminuer|baisser).*(d[ée]pense)/.test(q) || q.includes("dépenses")) {
    if (!top) return "Ajoute quelques dépenses pour que je puisse analyser où tu dépenses le plus.";
    const cible = top.amount * 0.15;
    return `Ce mois-ci, ta plus grosse catégorie de dépenses est « ${top.category} » (${formatCurrency(top.amount)}). En la réduisant de 15%, tu économiserais environ ${formatCurrency(cible)} par mois. Crée une enveloppe pour cette catégorie afin de suivre son évolution.`;
  }

  if (q.includes("optimiser") || q.includes("budget")) {
    const overBudget = state.envelopes.filter(env => {
      const spent = transactionsThisMonth().filter(t => t.type === "depense" && t.category === env.category).reduce((s, t) => s + t.amount, 0);
      return spent > env.budget && env.budget > 0;
    });
    if (overBudget.length) {
      return `Tu dépasses actuellement ${overBudget.length} enveloppe(s) : ${overBudget.map(e => e.category).join(", ")}. Essaie la règle 50/30/20 (50% besoins, 30% envies, 20% épargne) et ajuste ces enveloppes en priorité.`;
    }
    return `Ton budget est plutôt équilibré : ${formatCurrency(revenus)} de revenus pour ${formatCurrency(depenses)} de dépenses. Définis des enveloppes pour chaque catégorie afin de garder ce cap.`;
  }

  if (q.includes("épargne") || q.includes("epargne") || q.includes("augmenter") || q.includes("économiser") || q.includes("economiser")) {
    const rate = revenus > 0 ? (state.savings.total / revenus) * 100 : 0;
    const suggestion = forecast && forecast.delta > 0 ? forecast.delta * 0.2 : 20;
    return `Tu as épargné ${formatCurrency(state.savings.total)}, soit ${rate.toFixed(1)}% de tes revenus totaux. Vise 20% de tes revenus épargnés chaque mois : essaie de virer environ ${formatCurrency(Math.max(suggestion, 10))} vers ton épargne dès que tu reçois un revenu.`;
  }

  return `Je peux t'aider à réduire tes dépenses, optimiser ton budget ou augmenter ton épargne. Peux-tu préciser ta question ? Par exemple : « Comment réduire mes dépenses en ${top ? top.category : "Nourriture"} ? »`;
}

/* =========================================================================
   9. COUCHE DOM — helper défensif + rendu + événements
   Tout ce qui suit est exécuté uniquement une fois le DOM prêt (voir la
   toute fin du fichier), pour ne jamais dépendre de l'ordre de chargement
   du <script> dans index.html.
   ========================================================================= */

// Raccourci défensif : ne plante jamais si l'élément est introuvable,
// se contente d'avertir en console (aide au diagnostic des ID manquants).
function $(id) {
  const el = document.getElementById(id);
  if (!el) console.warn(`⚠️ Grand Livre : élément #${id} introuvable dans index.html.`);
  return el;
}

function on(id, event, handler) {
  const el = $(id);
  if (el) el.addEventListener(event, handler);
  return el;
}

let chartInstance = null;

function init() {
  // Migration défensive : les transactions sans "frequency" (créées avant
  // l'ajout de ce champ) sont considérées "ponctuelles" par défaut.
  let migrated = false;
  (state.transactions || []).forEach(t => {
    if (!t.frequency) { t.frequency = "ponctuel"; migrated = true; }
  });
  if (migrated) saveState();

  bindTabs();
  bindMobileNav();
  bindTheme();
  bindTransactionForm();
  bindImportIA();
  bindEnvelopeForm();
  bindSavingsForm();
  bindGoalForm();
  bindAssistant();
  bindStatTiles();
  bindAuth();
  bindPremium();

  const dateField = $("tx-date");
  if (dateField) dateField.value = todayISO();

  refreshTransactionCategoryOptions();
  renderAll();

  console.info(`Grand Livre initialisé : ${state.transactions.length} transaction(s) chargée(s) depuis localStorage.`);
}

/* ---------------------------------------------------------------------
   10. ONGLETS
   --------------------------------------------------------------------- */

function bindTabs() {
  document.querySelectorAll(".tab").forEach(tab => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
      document.querySelectorAll(".panel").forEach(p => p.classList.remove("active"));
      tab.classList.add("active");
      const panel = document.getElementById(tab.dataset.tab);
      if (panel) panel.classList.add("active");
    });
  });
}

/* ---------------------------------------------------------------------
   11. THÈME CLAIR / SOMBRE
   --------------------------------------------------------------------- */

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  const icon = $("theme-icon");
  if (icon) icon.textContent = theme === "dark" ? "☀️" : "🌙";
  localStorage.setItem(THEME_KEY, theme);
  if (chartInstance) renderChart();
}

function bindTheme() {
  on("theme-toggle", "click", () => {
    const current = document.documentElement.getAttribute("data-theme");
    applyTheme(current === "dark" ? "light" : "dark");
  });

  const savedTheme = localStorage.getItem(THEME_KEY) ||
    (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  applyTheme(savedTheme);
}

/* ---------------------------------------------------------------------
   12. FORMULAIRE TRANSACTIONS (+ champ Fréquence injecté dynamiquement)
   --------------------------------------------------------------------- */

function populateCategorySelect(select, type) {
  if (!select) return;
  select.innerHTML = "";
  Object.entries(CATEGORY_META)
    .filter(([, meta]) => meta.type === type)
    .forEach(([name, meta]) => {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = `${meta.icon} ${name}`;
      select.appendChild(opt);
    });
}

function refreshTransactionCategoryOptions() {
  const checked = document.querySelector('input[name="type"]:checked');
  const type = checked ? checked.value : "depense";
  populateCategorySelect($("tx-category"), type);
}

// Injecte le champ "Fréquence" juste avant le bouton d'envoi, pour rester
// compatible avec un index.html qui ne le définit pas encore.
function injectFrequencyField() {
  if ($("tx-frequency")) return;
  const form = $("transaction-form");
  if (!form) return;
  const submitBtn = form.querySelector('button[type="submit"]');

  const field = document.createElement("div");
  field.className = "form__field";
  field.innerHTML = `
    <label for="tx-frequency">Fréquence</label>
    <select id="tx-frequency">
      ${Object.entries(FREQUENCIES).map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}
    </select>`;

  if (submitBtn) form.insertBefore(field, submitBtn);
  else form.appendChild(field);
}

// Logique d'ajout d'une transaction, partagée par le formulaire principal
// (onglet Transactions) ET par les mini-formulaires des fenêtres modales
// ouvertes depuis les tuiles du tableau de bord (voir section 22).
// Retourne true si l'ajout a réussi, false sinon (et affiche une alerte).
function addTransactionFromFields({ type, amount, category, date, description, frequency }) {
  if (!amount || amount <= 0) {
    alert("Merci de saisir un montant valide (supérieur à 0).");
    return false;
  }
  if (!category) {
    alert("Merci de choisir une catégorie.");
    return false;
  }
  state.transactions.push({
    id: generateId(),
    type,
    amount,
    category,
    date: date || todayISO(),
    description: (description || "").trim(),
    frequency: frequency || "ponctuel"
  });
  saveState();
  renderAll(); // met à jour immédiatement solde, prévision, alertes, graphique, enveloppes...
  return true;
}

function bindTransactionForm() {
  const form = $("transaction-form");
  if (!form) return;

  injectFrequencyField();

  document.querySelectorAll('input[name="type"]').forEach(radio => {
    radio.addEventListener("change", refreshTransactionCategoryOptions);
  });

  form.addEventListener("submit", e => {
    e.preventDefault();
    const checked = document.querySelector('input[name="type"]:checked');
    const type = checked ? checked.value : "depense";
    const amount = parseFloat(($("tx-amount") || {}).value);
    const category = ($("tx-category") || {}).value;
    const date = ($("tx-date") || {}).value || todayISO();
    const description = ($("tx-desc") || {}).value || "";
    const frequencyEl = $("tx-frequency");
    const frequency = frequencyEl ? frequencyEl.value : "ponctuel";

    const success = addTransactionFromFields({ type, amount, category, date, description, frequency });
    if (!success) return;

    form.reset();
    const dateField = $("tx-date");
    if (dateField) dateField.value = todayISO();
    refreshTransactionCategoryOptions();
    if (frequencyEl) frequencyEl.value = "ponctuel";
  });
}

function deleteTransaction(id) {
  const before = state.transactions.length;
  state.transactions = state.transactions.filter(t => t.id !== id);
  if (state.transactions.length === before) {
    console.warn("Transaction introuvable, rien à supprimer :", id);
    return;
  }
  saveState();
  renderAll();
}

/* ---------------------------------------------------------------------
   13. IMPORT IA — CATÉGORISATION AUTOMATIQUE DE TEXTE COLLÉ
   --------------------------------------------------------------------- */

function parseImportLine(line) {
  const dateMatch = line.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
  let date = todayISO();
  if (dateMatch) {
    let [, d, m, y] = dateMatch;
    if (y.length === 2) y = "20" + y;
    date = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }

  const withoutDate = line.replace(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/, "");
  const amountMatch = withoutDate.match(/(\d+(?:[.,]\d{1,2})?)\s*(?:€|eur)?\s*$/i) || withoutDate.match(/(\d+(?:[.,]\d{1,2})?)/);
  let amount = 0;
  let description = withoutDate.trim();
  if (amountMatch) {
    amount = parseFloat(amountMatch[1].replace(",", "."));
    description = (withoutDate.slice(0, amountMatch.index) + withoutDate.slice(amountMatch.index + amountMatch[0].length)).trim();
  }
  description = description.replace(/[-–,]+$/, "").trim() || "Dépense importée";

  return { description, amount, date, category: categorize(description) };
}

let importedRows = [];

function bindImportIA() {
  on("import-analyze", "click", () => {
    const textarea = $("import-textarea");
    const text = textarea ? textarea.value : "";
    const lines = text.split("\n").map(l => l.trim()).filter(Boolean);
    importedRows = lines.map(parseImportLine).filter(r => r.amount > 0);
    renderImportResults();
  });
}

function renderImportResults() {
  const container = $("import-results");
  if (!container) return;
  container.innerHTML = "";

  if (!importedRows.length) {
    container.innerHTML = '<p class="table-empty">Aucune ligne valide détectée. Vérifiez le format.</p>';
    return;
  }

  const addAllBtn = document.createElement("button");
  addAllBtn.className = "btn btn--primary";
  addAllBtn.textContent = `Ajouter les ${importedRows.length} dépense(s) au budget`;
  addAllBtn.addEventListener("click", () => {
    importedRows.forEach(row => {
      state.transactions.push({ id: generateId(), type: "depense", amount: row.amount, category: row.category, date: row.date, description: row.description, frequency: "ponctuel" });
    });
    saveState();
    importedRows = [];
    const textarea = $("import-textarea");
    if (textarea) textarea.value = "";
    renderImportResults();
    renderAll();
  });
  container.appendChild(addAllBtn);

  importedRows.forEach((row, idx) => {
    const div = document.createElement("div");
    div.className = "import-row";

    const info = document.createElement("div");
    info.innerHTML = `<div class="import-row__desc">${escapeHtml(row.description)}</div><div class="import-row__meta">${row.date} · ${formatCurrency(row.amount)}</div>`;

    const select = document.createElement("select");
    populateCategorySelect(select, "depense");
    select.value = row.category;
    select.addEventListener("change", () => { importedRows[idx].category = select.value; });

    div.appendChild(info);
    div.appendChild(select);
    container.appendChild(div);
  });
}

/* ---------------------------------------------------------------------
   14. 6️⃣ MODE ENVELOPPES
   --------------------------------------------------------------------- */

function bindEnvelopeForm() {
  populateCategorySelect($("env-category"), "depense");

  const form = $("envelope-form");
  if (!form) return;

  form.addEventListener("submit", e => {
    e.preventDefault();
    const category = ($("env-category") || {}).value;
    const budget = parseFloat(($("env-amount") || {}).value);
    if (!budget || budget <= 0 || !category) return;

    const existing = state.envelopes.find(env => env.category === category);
    if (existing) existing.budget = budget;
    else state.envelopes.push({ category, budget });

    saveState();
    renderAll();
    form.reset();
  });
}

function renderEnvelopes() {
  const list = $("envelopes-list");
  if (!list) return;
  list.innerHTML = "";

  if (!state.envelopes.length) {
    list.innerHTML = '<li class="envelopes-empty">Aucune enveloppe définie.</li>';
    return;
  }

  const monthly = transactionsThisMonth();

  state.envelopes.forEach(env => {
    // Recalculé à chaque rendu : c'est ce qui met l'enveloppe à jour
    // automatiquement dès qu'une transaction est ajoutée ou supprimée.
    const spent = monthly
      .filter(t => t.type === "depense" && t.category === env.category)
      .reduce((s, t) => s + t.amount, 0);
    const remaining = env.budget - spent;
    const pct = env.budget > 0 ? Math.min((spent / env.budget) * 100, 100) : 0;
    const over = spent > env.budget;

    const li = document.createElement("li");
    li.className = "envelope-item";
    li.innerHTML = `
      <div class="envelope-item__head">
        <span>${CATEGORY_META[env.category]?.icon || ""} ${env.category}</span>
        <span>${formatCurrency(spent)} / ${formatCurrency(env.budget)}</span>
      </div>
      <div class="envelope-item__bar"><div class="envelope-item__bar-fill ${over ? "over" : ""}" style="width:${pct}%"></div></div>
      <div class="envelope-item__foot">
        <span>${over ? `Dépassement de ${formatCurrency(Math.abs(remaining))}` : `Restant : ${formatCurrency(remaining)}`}</span>
        <span>${pct.toFixed(0)}%</span>
      </div>`;
    list.appendChild(li);
  });
}

/* ---------------------------------------------------------------------
   15. 5️⃣ ÉPARGNE
   --------------------------------------------------------------------- */

// Ajoute un montant à l'épargne — partagé par le formulaire principal
// (onglet Épargne) et la fenêtre modale ouverte depuis la tuile "Épargné".
function addSavingsEntry(amount) {
  if (!amount || amount <= 0) return false;
  if (amount > soldeDisponible()) {
    alert("Ce montant dépasse votre solde disponible.");
    return false;
  }
  state.savings.total += amount;
  state.savings.history.push({ id: generateId(), date: todayISO(), amount });
  saveState();
  renderAll();
  return true;
}

// Supprime une entrée d'épargne (ex. erreur de saisie) et recalcule le total
// à partir de l'historique restant, pour éviter tout écart cumulé.
function deleteSavingsEntry(id) {
  const before = state.savings.history.length;
  state.savings.history = state.savings.history.filter(h => h.id !== id);
  if (state.savings.history.length === before) return false;
  state.savings.total = state.savings.history.reduce((s, h) => s + h.amount, 0);
  saveState();
  renderAll();
  return true;
}

function bindSavingsForm() {
  const form = $("savings-form");
  if (!form) return;

  form.addEventListener("submit", e => {
    e.preventDefault();
    const amount = parseFloat(($("savings-amount") || {}).value);
    if (addSavingsEntry(amount)) form.reset();
  });
}

function renderSavings() {
  const el = $("savings-total");
  if (el) el.textContent = formatCurrency(state.savings.total);
}

/* ---------------------------------------------------------------------
   16. 5️⃣ OBJECTIFS FINANCIERS
   --------------------------------------------------------------------- */

function bindGoalForm() {
  const form = $("goal-form");
  if (!form) return;

  form.addEventListener("submit", e => {
    e.preventDefault();
    const name = (($("goal-name") || {}).value || "").trim();
    const target = parseFloat(($("goal-target") || {}).value);
    const deadline = ($("goal-deadline") || {}).value;
    if (!name || !target || !deadline) return;

    state.goals.push({ id: generateId(), name, target, deadline });
    saveState();
    renderAll();
    form.reset();
  });
}

function deleteGoal(id) {
  state.goals = state.goals.filter(g => g.id !== id);
  saveState();
  renderAll();
}

function renderGoals() {
  const list = $("goals-list");
  if (!list) return;
  list.innerHTML = "";

  if (!state.goals.length) {
    list.innerHTML = '<li class="goals-empty">Aucun objectif défini.</li>';
    return;
  }

  state.goals.forEach(goal => {
    const pct = Math.min((state.savings.total / goal.target) * 100, 100);
    const li = document.createElement("li");
    li.className = "goal-item";
    li.innerHTML = `
      <div class="goal-item__head">
        <span class="goal-item__name">🎯 ${escapeHtml(goal.name)}</span>
        <button class="delete-btn" title="Supprimer" data-id="${goal.id}">🗑️</button>
      </div>
      <div class="goal-item__deadline">Échéance : ${parseLocalDate(goal.deadline).toLocaleDateString("fr-FR")}</div>
      <div class="goal-item__bar"><div class="goal-item__bar-fill" style="width:${pct}%"></div></div>
      <div class="goal-item__foot">
        <span>${formatCurrency(state.savings.total)} / ${formatCurrency(goal.target)}</span>
        <span class="pct">${pct.toFixed(0)}%</span>
      </div>`;
    const btn = li.querySelector(".delete-btn");
    if (btn) btn.addEventListener("click", () => deleteGoal(goal.id));
    list.appendChild(li);
  });
}

/* ---------------------------------------------------------------------
   17. ASSISTANT IA — INTERFACE
   --------------------------------------------------------------------- */

function addAssistantMessage(text, from) {
  const log = $("assistant-log");
  if (!log) return;
  const div = document.createElement("div");
  div.className = `assistant-msg assistant-msg--${from}`;
  div.textContent = text;
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
}

function bindAssistant() {
  const form = $("assistant-form");
  if (form) {
    form.addEventListener("submit", e => {
      e.preventDefault();
      const input = $("assistant-input");
      const question = input ? input.value.trim() : "";
      if (!question) return;
      addAssistantMessage(question, "user");
      addAssistantMessage(assistantAnswer(question), "bot");
      if (input) input.value = "";
    });
  }

  document.querySelectorAll(".chip").forEach(chip => {
    chip.addEventListener("click", () => {
      const question = chip.dataset.question;
      addAssistantMessage(question, "user");
      addAssistantMessage(assistantAnswer(question), "bot");
    });
  });
}

/* ---------------------------------------------------------------------
   18. GRAPHIQUE CIRCULAIRE (Chart.js)
   --------------------------------------------------------------------- */

function chartColors() {
  const isDark = document.documentElement.getAttribute("data-theme") === "dark";
  return isDark
    ? ["#7FC0B8", "#E3BE5A", "#E38B72", "#86CBA3", "#9FA9A4", "#5FA8D3", "#C98BD1", "#D68A4C"]
    : ["#2D5D5A", "#B8901E", "#B4432D", "#2F7452", "#5B645F", "#3A78A6", "#8A5FA6", "#C06B2A"];
}

function renderChart() {
  const canvas = $("category-chart");
  const emptyMsg = $("chart-empty");
  if (!canvas) return;

  if (typeof Chart === "undefined") {
    console.warn("⚠️ Grand Livre : Chart.js n'est pas chargé (vérifiez la connexion / le CDN dans index.html).");
    return;
  }

  const totals = {};
  transactionsThisMonth().filter(t => t.type === "depense").forEach(t => {
    totals[t.category] = (totals[t.category] || 0) + t.amount;
  });

  const labels = Object.keys(totals);
  const data = Object.values(totals);

  if (!labels.length) {
    canvas.style.display = "none";
    if (emptyMsg) emptyMsg.style.display = "block";
    if (chartInstance) { chartInstance.destroy(); chartInstance = null; }
    return;
  }

  canvas.style.display = "block";
  if (emptyMsg) emptyMsg.style.display = "none";

  if (chartInstance) chartInstance.destroy();
  chartInstance = new Chart(canvas, {
    type: "doughnut",
    data: { labels, datasets: [{ data, backgroundColor: chartColors(), borderWidth: 0 }] },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: "bottom", labels: { color: getComputedStyle(document.documentElement).getPropertyValue("--ink") || "#333" } }
      }
    }
  });
}

/* ---------------------------------------------------------------------
   19. RENDU — TABLEAU DE BORD & TRANSACTIONS
   --------------------------------------------------------------------- */

function renderBalance() {
  const solde = soldeDisponible();
  const set = (id, value) => { const el = $(id); if (el) el.textContent = value; };
  set("solde-value", formatCurrency(solde));
  set("stat-revenus", formatCurrency(sumBy(transactionsThisMonth(), "revenu")));
  set("stat-depenses", formatCurrency(sumBy(transactionsThisMonth(), "depense")));
  set("stat-epargne", formatCurrency(state.savings.total));
  set("stat-solde", formatCurrency(solde));
}

function renderForecast() {
  const result = computeForecast();
  const valueEl = $("forecast-value");
  const explainEl = $("forecast-explain");
  if (!valueEl || !explainEl) return;

  if (!result) {
    valueEl.textContent = "—";
    explainEl.textContent = "Ajoutez au moins deux transactions pour obtenir une prévision.";
    return;
  }

  valueEl.textContent = formatCurrency(result.forecast);
  valueEl.style.color = result.forecast >= 0 ? "var(--success)" : "var(--danger)";

  explainEl.textContent = result.method === "frequence"
    ? `Basé sur vos revenus/dépenses récurrents (fréquence renseignée) : ${result.delta >= 0 ? "+" : ""}${formatCurrency(result.delta)} attendu(s) sur 30 jours.`
    : `Aucun flux récurrent identifié (transactions ponctuelles uniquement) : estimation basée sur la moyenne quotidienne historique (${result.delta >= 0 ? "+" : ""}${formatCurrency(result.delta)} sur 30 jours). Renseignez une fréquence sur vos transactions régulières pour affiner cette prévision.`;
}

function renderAlerts() {
  const list = $("alerts-list");
  if (!list) return;
  const alerts = generateAlerts();
  list.innerHTML = "";
  if (!alerts.length) {
    list.innerHTML = '<li class="alerts-empty">Aucune alerte pour le moment. Tout va bien ! ✅</li>';
    return;
  }
  alerts.forEach(text => {
    const li = document.createElement("li");
    li.textContent = text;
    list.appendChild(li);
  });
}

function renderSubscriptions() {
  const list = $("subs-list");
  if (!list) return;
  const subs = detectSubscriptions();
  list.innerHTML = "";
  if (!subs.length) {
    list.innerHTML = '<li class="subs-empty">Aucun abonnement détecté pour l\'instant.</li>';
    return;
  }
  subs.forEach(sub => {
    const li = document.createElement("li");
    li.innerHTML = `<span>${CATEGORY_META[sub.category]?.icon || "🔁"} ${escapeHtml(sub.label)}</span><span class="subs-amount">${formatCurrency(sub.lastAmount)}/mois</span>`;
    list.appendChild(li);
  });
}

function renderTransactionsTable() {
  const tbody = $("transactions-body");
  const emptyMsg = $("table-empty");
  if (!tbody) return;
  tbody.innerHTML = "";

  const sorted = [...state.transactions].sort((a, b) => parseLocalDate(b.date) - parseLocalDate(a.date));

  if (!sorted.length) {
    if (emptyMsg) emptyMsg.style.display = "block";
    return;
  }
  if (emptyMsg) emptyMsg.style.display = "none";

  sorted.forEach(t => {
    const tr = document.createElement("tr");
    const sign = t.type === "depense" ? "-" : "+";
    const cls = t.type === "depense" ? "value--danger" : "value--success";
    const freqLabel = FREQUENCIES[t.frequency || "ponctuel"];
    tr.innerHTML = `
      <td>${parseLocalDate(t.date).toLocaleDateString("fr-FR")}</td>
      <td>${t.description ? escapeHtml(t.description) : "—"}</td>
      <td><span class="tag">${CATEGORY_META[t.category]?.icon || ""} ${t.category}</span> <span class="tag" title="Fréquence">⏱ ${freqLabel}</span></td>
      <td class="amount ${cls}">${sign}${formatCurrency(t.amount)}</td>
      <td><button class="delete-btn" title="Supprimer cette transaction" data-id="${t.id}">🗑️ Supprimer</button></td>`;
    const btn = tr.querySelector(".delete-btn");
    if (btn) btn.addEventListener("click", () => deleteTransaction(t.id));
    tbody.appendChild(tr);
  });
}

/* ---------------------------------------------------------------------
   20. RENDU GLOBAL — appelé après CHAQUE ajout/suppression
   --------------------------------------------------------------------- */

function renderAll() {
  renderBalance();
  renderForecast();
  renderChart();
  renderAlerts();
  renderSubscriptions();
  renderTransactionsTable();
  renderEnvelopes();
  renderSavings();
  renderGoals();
}

/* ---------------------------------------------------------------------
   21. MENU MOBILE (hamburger)
   Corrige le bug précédent : l'ancienne astuce CSS "case à cocher" ne
   fonctionnait pas car la case n'était pas un frère direct de <nav
   class="tabs"> dans le DOM (elle était imbriquée dans le header). Ici,
   l'ouverture/fermeture est pilotée en JS via une classe "nav-open" sur
   <body>, ce qui fonctionne quelle que soit la structure du DOM.
   --------------------------------------------------------------------- */

function bindMobileNav() {
  const toggleBtn = $("nav-toggle");
  const nav = $("tabs-nav");
  if (!toggleBtn || !nav) return;

  function openNav() {
    document.body.classList.add("nav-open");
    toggleBtn.setAttribute("aria-expanded", "true");
  }
  function closeNav() {
    document.body.classList.remove("nav-open");
    toggleBtn.setAttribute("aria-expanded", "false");
  }
  function isOpen() { return document.body.classList.contains("nav-open"); }

  // Ouverture/fermeture au clic sur le bouton hamburger.
  toggleBtn.addEventListener("click", e => {
    e.stopPropagation(); // évite que le clic soit aussi vu comme "clic extérieur"
    isOpen() ? closeNav() : openNav();
  });

  // Fermeture automatique quand on choisit un onglet du menu.
  nav.querySelectorAll(".tab").forEach(tab => tab.addEventListener("click", closeNav));

  // Fermeture au clic/tap en dehors du menu (overlay implicite).
  document.addEventListener("click", e => {
    if (!isOpen()) return;
    if (nav.contains(e.target) || toggleBtn.contains(e.target)) return;
    closeNav();
  });

  // Fermeture au clavier (accessibilité).
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && isOpen()) closeNav();
  });
}

/* ---------------------------------------------------------------------
   22. FENÊTRE MODALE GÉNÉRIQUE
   Utilisée à la fois par le détail des tuiles du tableau de bord et par
   la fenêtre de connexion/inscription. Plein écran ("bottom sheet") sur
   mobile, carte centrée sur desktop (voir style.css section 23).
   --------------------------------------------------------------------- */

let lastFocusedBeforeModal = null;

function openModal(title, bodyHtml, onMount) {
  const root = $("modal-root");
  if (!root) return;

  lastFocusedBeforeModal = document.activeElement;

  root.innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title-text">
        <div class="modal__header">
          <h3 id="modal-title-text">${escapeHtml(title)}</h3>
          <button type="button" class="modal__close" aria-label="Fermer"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="modal__body">${bodyHtml}</div>
      </div>
    </div>`;

  document.body.classList.add("modal-open");

  const backdrop = $("modal-backdrop");
  if (backdrop) {
    // Ferme uniquement si on clique sur le fond, pas sur le contenu de la modale.
    backdrop.addEventListener("click", e => { if (e.target === backdrop) closeModal(); });
  }
  const closeBtn = root.querySelector(".modal__close");
  if (closeBtn) closeBtn.addEventListener("click", closeModal);

  if (typeof onMount === "function") onMount(root);
}

function closeModal() {
  const root = $("modal-root");
  if (root) root.innerHTML = "";
  document.body.classList.remove("modal-open");
  if (lastFocusedBeforeModal && typeof lastFocusedBeforeModal.focus === "function") {
    lastFocusedBeforeModal.focus();
  }
}

// Fermeture au clavier, valable pour n'importe quelle modale ouverte.
document.addEventListener("keydown", e => {
  const root = $("modal-root");
  if (e.key === "Escape" && root && root.innerHTML.trim() !== "") closeModal();
});

/* ---------------------------------------------------------------------
   23. DÉTAIL INTERACTIF DES TUILES DU TABLEAU DE BORD
   Cliquer sur "Revenus", "Dépenses", "Épargné" ou "Solde disponible"
   ouvre une fenêtre détaillée avec ajout/suppression, au lieu de rester
   sur un simple affichage statique.
   --------------------------------------------------------------------- */

function bindStatTiles() {
  document.querySelectorAll(".stat-tile[data-stat]").forEach(tile => {
    tile.addEventListener("click", () => openStatDetail(tile.dataset.stat));
  });
}

function openStatDetail(kind) {
  if (kind === "revenus") openTransactionTypeModal("revenu", "Revenus de ce mois-ci");
  else if (kind === "depenses") openTransactionTypeModal("depense", "Dépenses de ce mois-ci");
  else if (kind === "epargne") openSavingsModal();
  else if (kind === "solde") openSoldeModal();
}

// --- Revenus / Dépenses : liste du mois + mini-formulaire d'ajout ---
function openTransactionTypeModal(type, title) {
  const items = transactionsThisMonth()
    .filter(t => t.type === type)
    .sort((a, b) => parseLocalDate(b.date) - parseLocalDate(a.date));

  const listHtml = items.length
    ? items.map(t => `
        <li>
          <span>${CATEGORY_META[t.category]?.icon || ""} ${escapeHtml(t.description) || t.category}
            <span class="modal-list__meta">${parseLocalDate(t.date).toLocaleDateString("fr-FR")} · ${t.category}</span>
          </span>
          <span class="amount ${type === "depense" ? "value--danger" : "value--success"}">${formatCurrency(t.amount)}</span>
          <button type="button" class="delete-btn" data-id="${t.id}" aria-label="Supprimer">🗑️</button>
        </li>`).join("")
    : `<li class="modal-list__empty">Aucune transaction ce mois-ci.</li>`;

  const bodyHtml = `
    <ul class="modal-list" id="modal-tx-list">${listHtml}</ul>
    <form id="modal-tx-form" class="form">
      <div class="form__field">
        <label for="modal-tx-amount">Montant (€)</label>
        <input type="number" id="modal-tx-amount" step="0.01" min="0.01" required placeholder="0,00">
      </div>
      <div class="form__field">
        <label for="modal-tx-category">Catégorie</label>
        <select id="modal-tx-category" required></select>
      </div>
      <div class="form__field">
        <label for="modal-tx-desc">Description</label>
        <input type="text" id="modal-tx-desc" placeholder="Ex : Carrefour, Salaire...">
      </div>
      <button type="submit" class="btn btn--primary"><i class="fa-solid fa-plus"></i> Ajouter</button>
    </form>`;

  openModal(title, bodyHtml, () => {
    populateCategorySelect($("modal-tx-category"), type);

    document.querySelectorAll("#modal-tx-list .delete-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        deleteTransaction(btn.dataset.id);
        openTransactionTypeModal(type, title); // rouvre la modale avec la liste à jour
      });
    });

    const form = $("modal-tx-form");
    if (form) {
      form.addEventListener("submit", e => {
        e.preventDefault();
        const amount = parseFloat(($("modal-tx-amount") || {}).value);
        const category = ($("modal-tx-category") || {}).value;
        const description = ($("modal-tx-desc") || {}).value || "";
        const success = addTransactionFromFields({ type, amount, category, date: todayISO(), description, frequency: "ponctuel" });
        if (success) openTransactionTypeModal(type, title); // rafraîchit la modale
      });
    }
  });
}

// --- Épargné : historique des versements + ajout/suppression ---
function openSavingsModal() {
  const history = [...state.savings.history].sort((a, b) => parseLocalDate(b.date) - parseLocalDate(a.date));

  const listHtml = history.length
    ? history.map(h => `
        <li>
          <span>Versement <span class="modal-list__meta">${parseLocalDate(h.date).toLocaleDateString("fr-FR")}</span></span>
          <span class="amount value--accent">${formatCurrency(h.amount)}</span>
          <button type="button" class="delete-btn" data-id="${h.id}" aria-label="Supprimer">🗑️</button>
        </li>`).join("")
    : `<li class="modal-list__empty">Aucun versement pour l'instant.</li>`;

  const bodyHtml = `
    <div class="modal-summary__row" style="border:none; padding:0 0 4px;">
      <span>Total épargné</span><span>${formatCurrency(state.savings.total)}</span>
    </div>
    <ul class="modal-list" id="modal-savings-list">${listHtml}</ul>
    <form id="modal-savings-form" class="form form--inline">
      <input type="number" id="modal-savings-amount" step="0.01" min="0.01" placeholder="Montant (€)" required>
      <button type="submit" class="btn btn--secondary"><i class="fa-solid fa-sack-dollar"></i> Épargner</button>
    </form>`;

  openModal("Épargne", bodyHtml, () => {
    document.querySelectorAll("#modal-savings-list .delete-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        deleteSavingsEntry(btn.dataset.id);
        openSavingsModal();
      });
    });
    const form = $("modal-savings-form");
    if (form) {
      form.addEventListener("submit", e => {
        e.preventDefault();
        const amount = parseFloat(($("modal-savings-amount") || {}).value);
        if (addSavingsEntry(amount)) openSavingsModal();
      });
    }
  });
}

// --- Solde disponible : résumé (valeur calculée, pas éditable directement) ---
function openSoldeModal() {
  const bodyHtml = `
    <div class="modal-summary">
      <div class="modal-summary__row"><span>Revenus (mois)</span><span>${formatCurrency(sumBy(transactionsThisMonth(), "revenu"))}</span></div>
      <div class="modal-summary__row"><span>Dépenses (mois)</span><span>${formatCurrency(sumBy(transactionsThisMonth(), "depense"))}</span></div>
      <div class="modal-summary__row"><span>Épargné (total)</span><span>${formatCurrency(state.savings.total)}</span></div>
      <div class="modal-summary__row"><span>Solde disponible</span><span>${formatCurrency(soldeDisponible())}</span></div>
    </div>
    <p class="card__hint" style="margin:0">Le solde disponible est une valeur calculée (revenus − dépenses − épargne) : pour le faire varier, ajoutez ou supprimez des transactions ou des versements d'épargne ci-dessous.</p>
    <div class="modal-shortcuts">
      <button type="button" class="btn btn--secondary" id="modal-shortcut-revenus"><i class="fa-solid fa-arrow-trend-up"></i> Voir les revenus</button>
      <button type="button" class="btn btn--secondary" id="modal-shortcut-depenses"><i class="fa-solid fa-arrow-trend-down"></i> Voir les dépenses</button>
    </div>`;

  openModal("Solde disponible", bodyHtml, () => {
    const btnR = $("modal-shortcut-revenus");
    const btnD = $("modal-shortcut-depenses");
    if (btnR) btnR.addEventListener("click", () => openTransactionTypeModal("revenu", "Revenus de ce mois-ci"));
    if (btnD) btnD.addEventListener("click", () => openTransactionTypeModal("depense", "Dépenses de ce mois-ci"));
  });
}

/* ---------------------------------------------------------------------
   24. NOTIFICATIONS (toasts)
   --------------------------------------------------------------------- */

function showToast(message, icon) {
  const root = $("toast-root");
  if (!root) return;
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.innerHTML = `<i class="fa-solid ${icon || "fa-circle-check"}"></i><span>${escapeHtml(message)}</span>`;
  root.appendChild(toast);
  // Le CSS anime l'apparition/disparition ; on retire l'élément du DOM une fois fini.
  setTimeout(() => toast.remove(), 4200);
}

/* ---------------------------------------------------------------------
   25. AUTHENTIFICATION LOCALE (connexion / inscription)
   Structure "prête" pour une future intégration API (Firebase, Supabase...).
   ⚠️ IMPORTANT : ceci n'est PAS un système sécurisé. Les mots de passe sont
   simplement encodés en base64 (pas hachés) et tout est stocké dans le
   localStorage du navigateur — n'importe qui ayant accès à l'appareil peut
   les lire. C'est un GABARIT fonctionnel pour prototyper l'UI de connexion,
   pas une solution de production. Pour une vraie authentification,
   remplacez le contenu des fonctions signup()/login()/logout() ci-dessous
   par des appels à un service dédié (Firebase Auth, Supabase Auth, Auth0...)
   qui gère la sécurité côté serveur — le reste de l'app (renderAuthUI,
   openAuthModal) n'a pas besoin de changer tant que ces fonctions renvoient
   la même forme : { ok: boolean, message?: string, user?: {email} }.
   --------------------------------------------------------------------- */

const AUTH_KEY = "cedealepargne-auth-v1";

function loadAuth() {
  try {
    const raw = localStorage.getItem(AUTH_KEY);
    if (!raw) return { users: [], session: null };
    const parsed = JSON.parse(raw);
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      session: parsed.session || null
    };
  } catch (e) {
    console.error("Impossible de lire les données de connexion :", e);
    return { users: [], session: null };
  }
}

function saveAuth() {
  localStorage.setItem(AUTH_KEY, JSON.stringify(auth));
}

let auth = loadAuth();

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || "").trim());
}

// ⚠️ Encodage réversible, PAS un hachage sécurisé — voir avertissement ci-dessus.
function obfuscatePassword(pwd) {
  try { return btoa(unescape(encodeURIComponent(pwd))); }
  catch (e) { return pwd; }
}

function signup(email, password) {
  email = String(email || "").trim();
  if (!isValidEmail(email)) return { ok: false, message: "Adresse e-mail invalide." };
  if (!password || password.length < 6) return { ok: false, message: "Le mot de passe doit contenir au moins 6 caractères." };
  if (auth.users.some(u => u.email.toLowerCase() === email.toLowerCase())) {
    return { ok: false, message: "Un compte existe déjà avec cet e-mail." };
  }
  // TODO (intégration API) : remplacer ce bloc par ex. `createUserWithEmailAndPassword`
  // (Firebase) ou `supabase.auth.signUp` (Supabase).
  const user = { id: generateId(), email, passwordObfuscated: obfuscatePassword(password) };
  auth.users.push(user);
  auth.session = { userId: user.id, email: user.email, loggedInAt: new Date().toISOString() };
  saveAuth();
  return { ok: true, user: { email: user.email } };
}

function login(email, password) {
  email = String(email || "").trim();
  const user = auth.users.find(u => u.email.toLowerCase() === email.toLowerCase());
  // TODO (intégration API) : remplacer ce bloc par ex. `signInWithEmailAndPassword`
  // (Firebase) ou `supabase.auth.signInWithPassword` (Supabase).
  if (!user || user.passwordObfuscated !== obfuscatePassword(password)) {
    return { ok: false, message: "E-mail ou mot de passe incorrect." };
  }
  auth.session = { userId: user.id, email: user.email, loggedInAt: new Date().toISOString() };
  saveAuth();
  return { ok: true, user: { email: user.email } };
}

function logout() {
  auth.session = null;
  saveAuth();
  renderAuthUI();
  showToast("Vous êtes déconnecté(e).", "fa-circle-check");
}

function currentUser() {
  if (!auth.session) return null;
  return auth.users.find(u => u.id === auth.session.userId) || null;
}

// Met à jour l'icône de connexion dans l'en-tête selon l'état de session.
function renderAuthUI() {
  const btn = $("auth-toggle");
  if (!btn) return;
  const user = currentUser();
  if (user) {
    btn.classList.add("is-authenticated");
    btn.innerHTML = `<span aria-hidden="true">${escapeHtml(user.email.charAt(0).toUpperCase())}</span>`;
    btn.setAttribute("aria-label", `Connecté(e) en tant que ${user.email} — cliquer pour se déconnecter`);
  } else {
    btn.classList.remove("is-authenticated");
    btn.innerHTML = `<i class="fa-solid fa-user"></i>`;
    btn.setAttribute("aria-label", "Connexion");
  }
}

function bindAuth() {
  const btn = $("auth-toggle");
  if (!btn) return;
  renderAuthUI();
  btn.addEventListener("click", () => {
    if (currentUser()) openAccountModal();
    else openAuthModal("login");
  });
}

// Modale "Connexion / Inscription" avec bascule entre les deux onglets.
function openAuthModal(initialMode) {
  const bodyHtml = `
    <div class="auth-tabs">
      <button type="button" class="auth-tab ${initialMode === "login" ? "active" : ""}" data-mode="login">Connexion</button>
      <button type="button" class="auth-tab ${initialMode === "signup" ? "active" : ""}" data-mode="signup">Inscription</button>
    </div>
    <div id="auth-error-zone"></div>
    <form id="auth-form" class="form">
      <div class="form__field">
        <label for="auth-email">E-mail</label>
        <input type="email" id="auth-email" required placeholder="vous@exemple.com">
      </div>
      <div class="form__field">
        <label for="auth-password">Mot de passe</label>
        <input type="password" id="auth-password" required minlength="6" placeholder="6 caractères minimum">
      </div>
      <button type="submit" class="btn btn--primary" id="auth-submit-btn"><i class="fa-solid fa-right-to-bracket"></i> Se connecter</button>
    </form>
    <p class="auth-note"><i class="fa-solid fa-circle-info"></i> Compte stocké uniquement sur cet appareil (localStorage), à titre de démonstration. Aucune donnée n'est envoyée à un serveur pour l'instant — cette structure est prête pour une future connexion à un vrai service (Firebase, Supabase...).</p>`;

  let mode = initialMode;

  openModal(mode === "signup" ? "Créer un compte" : "Connexion", bodyHtml, () => {
    const submitBtn = $("auth-submit-btn");
    const errorZone = $("auth-error-zone");

    function setMode(newMode) {
      mode = newMode;
      document.querySelectorAll(".auth-tab").forEach(t => t.classList.toggle("active", t.dataset.mode === mode));
      if (submitBtn) submitBtn.innerHTML = mode === "signup"
        ? `<i class="fa-solid fa-user-plus"></i> Créer mon compte`
        : `<i class="fa-solid fa-right-to-bracket"></i> Se connecter`;
      if (errorZone) errorZone.innerHTML = "";
    }

    document.querySelectorAll(".auth-tab").forEach(tab => {
      tab.addEventListener("click", () => setMode(tab.dataset.mode));
    });

    const form = $("auth-form");
    if (form) {
      form.addEventListener("submit", e => {
        e.preventDefault();
        const email = ($("auth-email") || {}).value;
        const password = ($("auth-password") || {}).value;
        const result = mode === "signup" ? signup(email, password) : login(email, password);

        if (!result.ok) {
          if (errorZone) errorZone.innerHTML = `<p class="auth-error"><i class="fa-solid fa-triangle-exclamation"></i> ${escapeHtml(result.message)}</p>`;
          return;
        }
        renderAuthUI();
        closeModal();
        showToast(`Bienvenue, ${result.user.email} 👋`, "fa-circle-check");
      });
    }
  });
}

// Petite fenêtre "Mon compte" affichée quand un utilisateur déjà connecté reclique.
function openAccountModal() {
  const user = currentUser();
  if (!user) return;
  const bodyHtml = `
    <div class="user-badge">
      <span class="user-badge__avatar">${escapeHtml(user.email.charAt(0).toUpperCase())}</span>
      <span>${escapeHtml(user.email)}</span>
    </div>
    <button type="button" class="btn btn--secondary" id="logout-btn"><i class="fa-solid fa-right-from-bracket"></i> Se déconnecter</button>`;

  openModal("Mon compte", bodyHtml, () => {
    const btn = $("logout-btn");
    if (btn) btn.addEventListener("click", () => { logout(); closeModal(); });
  });
}

/* ---------------------------------------------------------------------
   26. MONÉTISATION — Cèdeàlépargne Plus
   Système de verrouillage des fonctions avancées. AUCUN paiement réel :
   activerPremium() bascule juste un booléen local (state.premium), pour
   que vous puissiez brancher un vrai système de paiement plus tard sans
   toucher au reste de l'app.

   🔌 INTÉGRATION FUTURE (Stripe recommandé / PayPal en option) :
   Remplacez le corps de startStripeCheckout() / startPayPalCheckout() par :
     1. un appel à votre backend pour créer une session de paiement
        (ex. Stripe Checkout Session via stripe.checkout.sessions.create,
        ou un ordre PayPal via l'API Orders v2),
     2. une redirection vers la page de paiement du prestataire
        (Stripe renvoie une `url` de session à utiliser avec
        `window.location.href = session.url`),
     3. côté serveur (jamais côté client), un webhook confirme le paiement
        puis met à jour le statut d'abonnement de l'utilisateur en base,
     4. au retour sur l'app, appelez applyPremiumState(true) UNIQUEMENT
        après confirmation du serveur — jamais en se fiant au seul
        navigateur, sans quoi n'importe qui pourrait s'auto-activer.
   Le reste du code (verrous, overlays, écran Plus) n'a pas besoin de
   changer : il ne dépend que de state.premium et de isPremium().
   --------------------------------------------------------------------- */

// Emplacement pour vos futures clés API. Ne JAMAIS y mettre de clé secrète
// (clé privée Stripe, etc.) : seules les clés PUBLIQUES ont leur place ici,
// car ce fichier est visible par n'importe qui dans le navigateur. Toute
// création de session de paiement doit être faite côté serveur.
const PAYMENT_CONFIG = {
  stripe: {
    // Clé PUBLIQUE Stripe (commence par "pk_"), jamais la clé secrète "sk_".
    publishableKey: "pk_test_REPLACE_ME",
    // Identifiant du prix créé dans le dashboard Stripe (ex. "price_1AbC...").
    priceId: "price_REPLACE_ME",
    // URL de votre endpoint backend qui crée la session de paiement.
    checkoutEndpoint: "/api/create-stripe-checkout-session"
  },
  paypal: {
    // Client ID PUBLIC de votre application PayPal (developer.paypal.com).
    clientId: "REPLACE_ME_PAYPAL_CLIENT_ID",
    checkoutEndpoint: "/api/create-paypal-order"
  }
};

// Liste des fonctions verrouillées : chaque entrée correspond à un
// data-premium-feature posé dans index.html sur la carte concernée.
const PREMIUM_FEATURES = {
  "forecast":            { label: "Prévision IA avancée",        icon: "fa-magnifying-glass-chart" },
  "chart":               { label: "Analyse IA des dépenses",     icon: "fa-chart-pie" },
  "subs":                { label: "Analyse IA des abonnements",  icon: "fa-rotate" },
  "envelopes-advanced":  { label: "Mode enveloppes avancé",      icon: "fa-chart-column" },
  "assistant":           { label: "Assistant IA avancé",         icon: "fa-robot" }
};

const PREMIUM_LOCK_MESSAGE = "Fonction Premium — disponible dans la version Cèdeàlépargne Plus.";

// Renvoie true si l'utilisateur a un abonnement Cèdeàlépargne Plus actif.
// À utiliser partout dans le code plutôt que de lire state.premium directement,
// pour que le jour où la logique change (ex. date d'expiration d'abonnement),
// un seul endroit soit à modifier.
function isPremium() {
  return !!state.premium;
}

// Injecte (ou retire) l'overlay de verrouillage sur chaque carte premium,
// selon l'état d'abonnement. Idempotent : peut être appelé à chaque render.
function applyPremiumLocks() {
  document.body.classList.toggle("is-premium", isPremium());

  document.querySelectorAll("[data-premium-feature]").forEach(card => {
    const key = card.dataset.premiumFeature;
    const meta = PREMIUM_FEATURES[key] || { label: card.dataset.premiumLabel || "Fonction Premium", icon: "fa-lock" };

    let overlay = card.querySelector(".locked-overlay");
    if (isPremium()) {
      if (overlay) overlay.remove(); // plus besoin de l'overlay une fois débloqué
      return;
    }
    if (overlay) return; // déjà en place, rien à refaire

    overlay = document.createElement("div");
    overlay.className = "locked-overlay";
    overlay.innerHTML = `
      <span class="locked-overlay__icon"><i class="fa-solid ${meta.icon}"></i></span>
      <span class="locked-overlay__title">${escapeHtml(meta.label)}</span>
      <span class="locked-overlay__text">${escapeHtml(PREMIUM_LOCK_MESSAGE)}</span>
      <button type="button" class="btn btn--premium">Découvrir Plus</button>`;
    card.appendChild(overlay);

    const btn = overlay.querySelector("button");
    if (btn) btn.addEventListener("click", () => goToPremiumScreen(meta.label));
  });
}

// Ouvre l'écran Premium (utile depuis un overlay ou la bannière) et affiche
// le message de verrouillage en toast, pour renforcer visuellement l'info.
function goToPremiumScreen(featureLabel) {
  const premiumTab = document.querySelector('.tab[data-tab="premium"]');
  if (premiumTab) premiumTab.click(); // réutilise la logique d'onglets déjà en place
  if (featureLabel) showToast(`${featureLabel} — ${PREMIUM_LOCK_MESSAGE}`, "fa-crown");
}

// Bascule réellement l'état premium (utilisée par activerPremium()/
// desactiverPremium() ET par un futur retour de paiement confirmé côté serveur).
function applyPremiumState(premiumActif) {
  state.premium = !!premiumActif;
  saveState();
  applyPremiumLocks();
  renderPremiumScreen();
}

// ⚠️ DÉMO UNIQUEMENT — n'active PAS un vrai abonnement.
// `meta` permet de renseigner les infos renvoyées par un futur serveur
// (ex. { provider: "stripe", stripeCustomerId, stripeSubscriptionId }).
// En production, n'appelez JAMAIS cette fonction directement depuis un clic :
// passez par le flux de paiement (openStripeCheckoutModal → confirmation
// serveur), qui n'appellera applyPremiumState(true, meta) qu'après
// vérification réelle du paiement.
function activerPremium(meta) {
  state.subscription = {
    ...state.subscription,
    provider: (meta && meta.provider) || "demo",
    status: "active",
    activatedAt: new Date().toISOString(),
    stripeCustomerId: (meta && meta.stripeCustomerId) || null,
    stripeSubscriptionId: (meta && meta.stripeSubscriptionId) || null
  };
  applyPremiumState(true);
  showToast("Bienvenue dans Cèdeàlépargne Plus 👑", "fa-crown");
}

// Utilitaire de test pour repasser en gratuit sans devoir vider le localStorage.
function desactiverPremium() {
  state.subscription = { ...state.subscription, status: "inactive" };
  applyPremiumState(false);
  showToast("Retour à la version gratuite.", "fa-circle-check");
}

/* ---------------------------------------------------------------------
   Intégration Stripe — Checkout simulé
   Pour l'instant, aucune vraie fenêtre Stripe n'est ouverte : on affiche
   une modale qui EN REPRODUIT L'APPARENCE (résumé de commande + champs de
   carte factices), afin de pouvoir démontrer le parcours complet sans
   toucher à une vraie API de paiement ni collecter de vraies données
   bancaires.

   🔌 POUR BRANCHER LA VRAIE INTÉGRATION STRIPE CHECKOUT (la plus simple) :
   1. Créez un petit backend (Node.js/Express, ou une Cloud Function
      Firebase) exposant PAYMENT_CONFIG.stripe.checkoutEndpoint, qui fait :
        const session = await stripe.checkout.sessions.create({
          mode: "subscription",
          line_items: [{ price: PRICE_ID, quantity: 1 }],
          success_url: "https://votre-app.com/?checkout=success",
          cancel_url: "https://votre-app.com/?checkout=cancel",
        });
        res.json({ url: session.url });
   2. Remplacez le corps de openStripeCheckoutModal() ci-dessous par :
        const res = await fetch(PAYMENT_CONFIG.stripe.checkoutEndpoint, { method: "POST", ... });
        const { url } = await res.json();
        window.location.href = url; // redirige vers la vraie page Stripe Checkout
      → Stripe gère alors lui-même la saisie de carte, dans SA page hébergée
      (vous n'avez plus besoin des champs factices ci-dessous).
   3. Sur success_url, un webhook Stripe (`checkout.session.completed`) déjà
      reçu côté serveur aura confirmé le paiement ; votre backend renvoie
      alors le customerId/subscriptionId à l'app (ex. via un appel à
      /api/me), et VOUS appelez alors :
        activerPremium({ provider: "stripe", stripeCustomerId, stripeSubscriptionId });
      Ne faites jamais confiance à un simple retour d'URL sans vérification
      serveur : n'importe qui pourrait sinon appeler activerPremium() lui-même.
   --------------------------------------------------------------------- */

function startStripeCheckout() {
  console.info("[Stripe] Configuration actuelle (clés à remplacer) :", PAYMENT_CONFIG.stripe);
  openStripeCheckoutModal();
}

// Construit et affiche la fenêtre de paiement simulée (réutilise le
// système de modale déjà utilisé ailleurs dans l'app pour rester cohérent
// visuellement — mêmes cartes, mêmes boutons, mêmes animations).
function openStripeCheckoutModal() {
  const bodyHtml = `
    <div class="stripe-sim__summary">
      <span>Cèdeàlépargne Plus — mensuel</span>
      <strong>4,99&nbsp;€</strong>
    </div>
    <form id="stripe-sim-form" class="form">
      <div class="form__field">
        <label for="stripe-sim-card">Numéro de carte</label>
        <input type="text" id="stripe-sim-card" inputmode="numeric" placeholder="4242 4242 4242 4242" maxlength="19" required autocomplete="off">
      </div>
      <div class="stripe-sim__field-row">
        <div class="form__field">
          <label for="stripe-sim-expiry">Expiration</label>
          <input type="text" id="stripe-sim-expiry" placeholder="MM / AA" maxlength="7" required autocomplete="off">
        </div>
        <div class="form__field">
          <label for="stripe-sim-cvc">CVC</label>
          <input type="text" id="stripe-sim-cvc" inputmode="numeric" placeholder="123" maxlength="4" required autocomplete="off">
        </div>
      </div>
      <button type="submit" class="btn btn--premium btn--large" id="stripe-sim-submit">Payer par carte bancaire</button>
      <p class="payment-options__secure"><i class="fa-solid fa-lock"></i> Paiement sécurisé</p>
      <p class="stripe-sim__disclaimer">Démonstration uniquement — aucune donnée bancaire n'est envoyée ni conservée.</p>
    </form>`;

  openModal("Paiement — Cèdeàlépargne Plus", bodyHtml, () => {
    const form = $("stripe-sim-form");
    if (!form) return;
    form.addEventListener("submit", e => {
      e.preventDefault();
      simulateStripePayment($("stripe-sim-submit"));
    });
  });
}

// Simule le délai de traitement d'un vrai paiement (retour du serveur de
// paiement), avec un état de chargement sur le bouton, puis active Premium.
function simulateStripePayment(submitBtn) {
  if (submitBtn) {
    submitBtn.classList.add("btn--loading");
    submitBtn.innerHTML = `<span class="btn__spinner"></span> Traitement...`;
  }

  // TODO (intégration réelle) : ce setTimeout représente l'attente de la
  // confirmation serveur (webhook Stripe). Remplacez-le par un vrai appel
  // réseau — voir le commentaire au-dessus de openStripeCheckoutModal().
  setTimeout(() => {
    closeModal();
    activerPremium({
      provider: "stripe",
      // Identifiants factices, uniquement pour illustrer la structure
      // attendue une fois un vrai backend Stripe branché.
      stripeCustomerId: "cus_demo_" + generateId(),
      stripeSubscriptionId: "sub_demo_" + generateId()
    });
  }, 900);
}

// --- Point d'entrée PayPal (structure prête, non connectée) ---
function startPayPalCheckout() {
  console.info("[PayPal] Configuration actuelle :", PAYMENT_CONFIG.paypal);
  // TODO (intégration réelle) :
  //   Charger le SDK PayPal (<script src="https://www.paypal.com/sdk/js?client-id=...">)
  //   puis utiliser paypal.Buttons({ createOrder, onApprove }).render(...)
  //   onApprove doit appeler votre backend pour vérifier la capture du
  //   paiement AVANT d'appeler activerPremium({ provider: "paypal" }).
  showToast("PayPal n'est pas encore connecté — activation en mode démonstration.", "fa-paypal");
  activerPremium({ provider: "paypal" });
}

// Met à jour l'écran "Cèdeàlépargne Plus" (statut + boutons visibles selon l'état).
// Met à jour l'écran "Cèdeàlépargne Plus" (statut, confirmation, boutons
// visibles selon l'état). Purement visuel : ne modifie jamais state.premium.
function renderPremiumScreen() {
  const statusEl = $("premium-status");
  const confirmationEl = $("premium-confirmation");
  const stripeBtn = $("pay-stripe-btn");
  const paypalBtn = $("pay-paypal-btn");
  const downgradeBtn = $("premium-downgrade-btn");

  if (statusEl) {
    statusEl.innerHTML = isPremium()
      ? `<i class="fa-solid fa-circle-check"></i> Abonnement actif`
      : "";
  }

  // Message de confirmation après activation (demandé) : affiché uniquement
  // quand l'abonnement est actif, avec l'animation d'entrée définie en CSS.
  if (confirmationEl) confirmationEl.hidden = !isPremium();

  if (stripeBtn) stripeBtn.hidden = isPremium();
  if (paypalBtn) paypalBtn.hidden = isPremium();
  if (downgradeBtn) downgradeBtn.hidden = !isPremium();
}

function bindPremium() {
  const bannerBtn = $("upgrade-banner-btn");
  const heroCta = $("premium-hero-cta");
  const stripeBtn = $("pay-stripe-btn");
  const paypalBtn = $("pay-paypal-btn");
  const downgradeBtn = $("premium-downgrade-btn");

  if (bannerBtn) bannerBtn.addEventListener("click", () => goToPremiumScreen());

  // Bouton "Passer en Premium" du bloc héro : fait défiler en douceur
  // jusqu'au bloc de paiement, pour laisser le choix entre carte et
  // PayPal (pas d'appel direct à un moyen de paiement en particulier).
  if (heroCta) {
    heroCta.addEventListener("click", () => {
      const plan = $("premium-plan");
      if (plan && typeof plan.scrollIntoView === "function") {
        plan.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  }

  if (stripeBtn) stripeBtn.addEventListener("click", startStripeCheckout);
  if (paypalBtn) paypalBtn.addEventListener("click", startPayPalCheckout);
  if (downgradeBtn) downgradeBtn.addEventListener("click", desactiverPremium);

  applyPremiumLocks();
  renderPremiumScreen();
}

/* ---------------------------------------------------------------------
   27. DÉMARRAGE
   Attend que le DOM soit prêt avant de toucher à quoi que ce soit,
   quel que soit l'endroit où <script src="app.js"> est placé dans
   index.html (tête ou fin de page).
   --------------------------------------------------------------------- */

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
