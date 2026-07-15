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
    savings: { total: 0, history: [] } // { total, history: [{id, date, amount}] }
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
      }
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
  bindTheme();
  bindTransactionForm();
  bindImportIA();
  bindEnvelopeForm();
  bindSavingsForm();
  bindGoalForm();
  bindAssistant();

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
    const description = (($("tx-desc") || {}).value || "").trim();
    const frequencyEl = $("tx-frequency");
    const frequency = frequencyEl ? frequencyEl.value : "ponctuel";

    if (!amount || amount <= 0) {
      alert("Merci de saisir un montant valide (supérieur à 0).");
      return;
    }
    if (!category) {
      alert("Merci de choisir une catégorie.");
      return;
    }

    state.transactions.push({ id: generateId(), type, amount, category, date, description, frequency });
    saveState();
    renderAll(); // met à jour immédiatement solde, prévision, alertes, graphique, enveloppes...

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

function bindSavingsForm() {
  const form = $("savings-form");
  if (!form) return;

  form.addEventListener("submit", e => {
    e.preventDefault();
    const amount = parseFloat(($("savings-amount") || {}).value);
    if (!amount || amount <= 0) return;
    if (amount > soldeDisponible()) {
      alert("Ce montant dépasse votre solde disponible.");
      return;
    }
    state.savings.total += amount;
    state.savings.history.push({ id: generateId(), date: todayISO(), amount });
    saveState();
    renderAll();
    form.reset();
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
   21. DÉMARRAGE
   Attend que le DOM soit prêt avant de toucher à quoi que ce soit,
   quel que soit l'endroit où <script src="app.js"> est placé dans
   index.html (tête ou fin de page).
   --------------------------------------------------------------------- */

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
