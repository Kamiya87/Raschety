"use strict";

const STORAGE_KEY = "sales-report-v1";
const PERIOD_KEY = "sales-report-period-v1";
const UNITS = [
  { id: "astana1", name: "Астана1", group: "internal" },
  { id: "astana2", name: "Астана2", group: "internal" },
  { id: "astana3", name: "Астана3", group: "internal" },
  { id: "shymkent", name: "Шымкент", group: "internal" },
  { id: "almaty", name: "Алматы", group: "internal" },
  { id: "external", name: "Внешний отдел продаж", group: "external" }
];
const LEADERS = [
  { id: "north", units: ["astana1", "astana2", "astana3"], rate: 4 },
  { id: "south", units: ["shymkent", "almaty"], rate: 4 },
  { id: "shymkent", units: ["shymkent"], rate: 4 },
  { id: "senior", units: ["astana1", "astana2", "astana3", "shymkent", "almaty"], rate: 2 }
];
const UNIT_IDS = new Set(UNITS.map((unit) => unit.id));
const yearInput = document.getElementById("year");
const quarterSelect = document.getElementById("quarter");
const monthSelect = document.getElementById("month");
const statusElement = document.getElementById("status");
const today = new Date();
let selectedYear = today.getFullYear();
let selectedMonth = today.getMonth() + 1;
let entries = Object.create(null);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validateBackup(value) {
  if (!isRecord(value) || value.version !== 1 || !isRecord(value.entries)) {
    throw new Error("Неверный формат резервной копии.");
  }

  const clean = Object.create(null);
  for (const [period, units] of Object.entries(value.entries)) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period) || !isRecord(units)) {
      throw new Error("В файле есть неверный период.");
    }
    clean[period] = Object.create(null);
    for (const [unitId, amounts] of Object.entries(units)) {
      if (!UNIT_IDS.has(unitId) || !isRecord(amounts)) {
        throw new Error("В файле есть неизвестный отдел или команда.");
      }
      clean[period][unitId] = Object.create(null);
      for (const [field, amount] of Object.entries(amounts)) {
        if ((!["plan", "actual"].includes(field) && !(unitId === "external" && field === "expense")) ||
            !Number.isSafeInteger(amount) || amount < 0) {
          throw new Error("В файле есть неверная сумма.");
        }
        clean[period][unitId][field] = amount;
      }
    }
  }
  return clean;
}

function setStatus(message, error = false) {
  statusElement.textContent = message;
  statusElement.classList.toggle("error", error);
}

function money(amount) {
  const digits = Number.isInteger(amount) ? 0 : 2;
  const formatted = Math.abs(amount).toLocaleString("ru-RU", { minimumFractionDigits: digits, maximumFractionDigits: digits })
    .replace(/[\u00a0\u202f]/g, " ") + " ₸";
  return amount < 0 ? `−${formatted}` : formatted;
}

function inputAmount(amount) {
  return amount === undefined ? "" : money(amount).replace(" ₸", "");
}

function percent(plan, actual) {
  if (plan === undefined || actual === undefined || plan === 0) return "—";
  const value = (actual / plan) * 100;
  return value.toLocaleString("ru-RU", { maximumFractionDigits: 1 }) + "%";
}

function teamPremium(actual) {
  if (actual === undefined) return undefined;
  return actual * (actual > 10000000 ? 20 : 15) / 100;
}

function quarterStart(month) {
  return Math.floor((month - 1) / 3) * 3 + 1;
}

function previousQuarter() {
  const firstMonth = quarterStart(selectedMonth);
  return firstMonth === 1
    ? { year: selectedYear - 1, firstMonth: 10 }
    : { year: selectedYear, firstMonth: firstMonth - 3 };
}

function quarterSum(unitIds, field, year, firstMonth) {
  let total = 0;
  let filled = 0;
  for (const unitId of unitIds) {
    for (let month = firstMonth; month < firstMonth + 3; month++) {
      const value = amountsFor(year, month, unitId)[field];
      if (value !== undefined) {
        total += value;
        filled++;
      }
    }
  }
  return { total: filled ? total : undefined, complete: filled === unitIds.length * 3 };
}

function leaderSummary(leader) {
  const result = quarterSum(leader.units, "actual", selectedYear, quarterStart(selectedMonth));
  return { base: result.total, complete: result.complete };
}

function externalPremiumFor(year, firstMonth) {
  const incomeResult = quarterSum(["external"], "actual", year, firstMonth);
  const expenseResult = quarterSum(["external"], "expense", year, firstMonth);
  const income = incomeResult.total;
  const expense = expenseResult.total;
  const vat = income === undefined ? undefined : income * 0.16;
  const base = income === undefined || expense === undefined ? undefined : income - vat - expense;
  return {
    income, vat, expense, base,
    premium: base === undefined ? undefined : base * 0.10,
    incomeComplete: incomeResult.complete,
    expenseComplete: expenseResult.complete
  };
}

function premiumChangeExplanation(current, previous) {
  if (current === undefined || previous === undefined) return "";
  if (previous === 0 && current !== 0) return `Премия изменилась с ${money(previous)} до ${money(current)}.`;
  if (previous > 0 && current >= previous * 2) return `Премия резко выросла: было ${money(previous)}, стало ${money(current)} (в 2 раза или больше).`;
  if (previous > 0 && current <= previous / 2) return `Премия резко снизилась: было ${money(previous)}, стало ${money(current)} (в 2 раза или больше).`;
  if (previous < 0 && current >= 0) return `Премия сменила знак: было ${money(previous)}, стало ${money(current)}.`;
  if (previous < 0 && current < 0 && Math.abs(current) >= Math.abs(previous) * 2) return `Отрицательная премия выросла по модулю: было ${money(previous)}, стало ${money(current)} (в 2 раза или больше).`;
  if (previous < 0 && current < 0 && Math.abs(current) <= Math.abs(previous) / 2) return `Отрицательная премия снизилась по модулю: было ${money(previous)}, стало ${money(current)} (в 2 раза или больше).`;
  return "";
}

function showPremiumAnomaly(element, explanations) {
  const message = explanations.filter(Boolean).join(" ");
  element.hidden = !message;
  element.textContent = message ? `Аномалия: ${message}` : "";
}

function renderLeaders() {
  document.getElementById("leaders-period").textContent = `${periodTitle("quarter")}, ${selectedYear}`;
  const previous = previousQuarter();
  for (const leader of LEADERS) {
    const card = document.querySelector(`[data-leader="${leader.id}"]`);
    const result = leaderSummary(leader);
    const currentPremium = result.base === undefined ? undefined : result.base * leader.rate / 100;
    const previousBase = quarterSum(leader.units, "actual", previous.year, previous.firstMonth).total;
    const previousPremium = previousBase === undefined ? undefined : previousBase * leader.rate / 100;
    card.querySelector("[data-value=base]").textContent = result.base === undefined ? "—" : money(result.base);
    card.querySelector("[data-value=premium]").textContent = currentPremium === undefined ? "—" : money(currentPremium);
    card.querySelector(".leader-incomplete").hidden = result.complete;
    showPremiumAnomaly(card.querySelector(".premium-anomaly"), [premiumChangeExplanation(currentPremium, previousPremium)]);
  }
}

function renderExternalPremium() {
  document.getElementById("external-premium-period").textContent = `${periodTitle("quarter")}, ${selectedYear}`;
  const result = externalPremiumFor(selectedYear, quarterStart(selectedMonth));
  const previous = previousQuarter();
  const previousPremium = externalPremiumFor(previous.year, previous.firstMonth).premium;
  const card = document.getElementById("external-premium-card");
  for (const field of ["income", "vat", "expense", "base", "premium"]) {
    card.querySelector(`[data-value=${field}]`).textContent = result[field] === undefined ? "—" : money(result[field]);
  }
  const missing = [];
  if (!result.incomeComplete) missing.push("доход");
  if (!result.expenseComplete) missing.push("расход");
  const incomplete = card.querySelector(".external-incomplete");
  incomplete.hidden = missing.length === 0;
  incomplete.textContent = missing.length ? `Не все месяцы заполнены: ${missing.join(" и ")}.` : "";
  const negative = result.base !== undefined && result.base < 0
    ? `Отрицательная итоговая сумма: ${money(result.income)} − ${money(result.vat)} − ${money(result.expense)} = ${money(result.base)}; премия ${money(result.premium)}.`
    : "";
  showPremiumAnomaly(card.querySelector(".premium-anomaly"), [negative, premiumChangeExplanation(result.premium, previousPremium)]);
}

function key(year, month) {
  return `${year}-${String(month).padStart(2, "0")}`;
}

function amountsFor(year, month, unitId) {
  return entries[key(year, month)]?.[unitId] || {};
}

function monthsForPeriod(kind) {
  if (kind === "month") return [selectedMonth];
  if (kind === "year") return Array.from({ length: 12 }, (_, index) => index + 1);
  const first = Math.floor((selectedMonth - 1) / 3) * 3 + 1;
  return [first, first + 1, first + 2];
}

function summary(unitId, kind) {
  const months = monthsForPeriod(kind);
  let plan = 0;
  let actual = 0;
  let expense = 0;
  let planCount = 0;
  let actualCount = 0;
  let expenseCount = 0;
  let completeCount = 0;

  for (const month of months) {
    const item = amountsFor(selectedYear, month, unitId);
    if (item.plan !== undefined) { plan += item.plan; planCount++; }
    if (item.actual !== undefined) { actual += item.actual; actualCount++; }
    if (unitId === "external" && item.expense !== undefined) { expense += item.expense; expenseCount++; }
    if (item.plan !== undefined && item.actual !== undefined) completeCount++;
  }
  return {
    plan: planCount ? plan : undefined,
    actual: actualCount ? actual : undefined,
    expense: expenseCount ? expense : undefined,
    expenseComplete: expenseCount === months.length,
    complete: completeCount === months.length
  };
}

function periodTitle(kind) {
  if (kind === "month") return "Месяц";
  if (kind === "year") return "Год";
  return `${Math.ceil(selectedMonth / 3)} квартал`;
}

function renderSummary(card, unitId) {
  for (const kind of ["month", "quarter", "year"]) {
    const result = summary(unitId, kind);
    const section = card.querySelector(`[data-period="${kind}"]`);
    section.querySelector("h4").textContent = periodTitle(kind);
    section.querySelector("[data-value=plan]").textContent = result.plan === undefined ? "—" : money(result.plan);
    section.querySelector("[data-value=actual]").textContent = result.actual === undefined ? "—" : money(result.actual);
    if (unitId === "external" && kind === "quarter") {
      section.querySelector("[data-value=expense]").textContent = result.expense === undefined ? "—" : money(result.expense);
      section.querySelector(".expense-incomplete").hidden = result.expenseComplete;
    } else if (unitId !== "external" && kind === "quarter") {
      const premium = teamPremium(result.actual);
      section.querySelector("[data-value=premium]").textContent = premium === undefined ? "—" : money(premium);
    }
    section.querySelector("[data-value=percent]").textContent = percent(result.plan, result.actual);
    const incomplete = section.querySelector(".period-incomplete");
    incomplete.hidden = result.complete;
    incomplete.textContent = kind === "month" ? "Не все поля заполнены" : "Не все месяцы заполнены";
  }

  const anomaly = card.querySelector(".anomaly");
  const current = amountsFor(selectedYear, selectedMonth, unitId).actual;
  const previousDate = new Date(selectedYear, selectedMonth - 2, 1);
  const previous = amountsFor(previousDate.getFullYear(), previousDate.getMonth() + 1, unitId).actual;
  anomaly.hidden = true;
  if (current !== undefined && previous !== undefined) {
    let explanation = "";
    if (previous === 0 && current > 0) {
      explanation = `Резкий рост факта: было ${money(previous)}, стало ${money(current)}.`;
    } else if (previous > 0 && current >= previous * 2) {
      explanation = `Резкий рост факта: было ${money(previous)}, стало ${money(current)} (в 2 раза или больше).`;
    } else if (previous > 0 && current <= previous / 2) {
      explanation = `Резкий спад факта: было ${money(previous)}, стало ${money(current)} (в 2 раза или больше).`;
    }
    if (explanation) {
      anomaly.textContent = `Аномалия: ${explanation}`;
      anomaly.hidden = false;
    }
  }
  if (unitId !== "external") {
    const previous = previousQuarter();
    const currentPremium = teamPremium(summary(unitId, "quarter").actual);
    const previousPremium = teamPremium(quarterSum([unitId], "actual", previous.year, previous.firstMonth).total);
    showPremiumAnomaly(card.querySelector(".premium-anomaly"), [premiumChangeExplanation(currentPremium, previousPremium)]);
  }
}

function periodMarkup(kind, external) {
  const periodClasses = external
    ? "p-[14px] max-[600px]:p-3"
    : "p-[10px] max-[600px]:px-[10px] max-[600px]:py-[9px]";
  const paragraphClasses = external ? "mt-[6px] mb-[6px]" : "mt-1 mb-1";
  const percentClasses = external ? "mt-[11px] mb-[6px]" : "mt-[7px] mb-1";
  const incompleteClasses = external ? "mt-[9px] mb-[6px]" : "mt-[9px] mb-1";
  return `<div class="period rounded-md bg-surface-container ${periodClasses}" data-period="${kind}">
    <h4 class="m-0 ${external ? "mb-[11px]" : "mb-[6px]"} text-label-large font-bold text-period-heading"></h4>
    <p class="${paragraphClasses} [overflow-wrap:anywhere] text-label">План: <strong class="text-body" data-value="plan">—</strong></p>
    <p class="${paragraphClasses} [overflow-wrap:anywhere] text-label">Факт: <strong class="text-body" data-value="actual">—</strong></p>
    ${external && kind === "quarter" ? `<p class="${paragraphClasses} [overflow-wrap:anywhere] text-label">Расход: <strong class="text-body" data-value="expense">—</strong></p><p class="incomplete expense-incomplete ${incompleteClasses} [overflow-wrap:anywhere] text-label font-bold text-warning-muted">Не все расходы заполнены</p>` : ""}
    ${!external && kind === "quarter" ? '<p class="premium mt-[7px] mb-1 [overflow-wrap:anywhere] text-label font-bold text-primary">Премия: <strong class="text-body" data-value="premium">—</strong></p>' : ""}
    <p class="percent ${percentClasses} [overflow-wrap:anywhere] text-label font-bold text-primary">Выполнение: <span data-value="percent">—</span></p>
    <p class="incomplete period-incomplete ${incompleteClasses} [overflow-wrap:anywhere] text-label font-bold text-warning-muted"></p>
  </div>`;
}

function createCard(unit) {
  const card = document.createElement("article");
  const internal = unit.group === "internal";
  card.className = internal
    ? "card team-card rounded-lg border border-outline-variant bg-surface p-[14px] shadow-level-2 max-[600px]:p-3"
    : "card rounded-lg border border-outline-variant bg-surface p-5 shadow-level-2 max-[600px]:p-4";
  card.dataset.unit = unit.id;
  card.innerHTML = `<h3 class="m-0 ${internal ? "mb-[10px]" : "mb-[18px]"} text-title-medium font-bold">${unit.name}</h3>
    <div class="card-layout grid grid-cols-[minmax(230px,.85fr)_minmax(0,1.6fr)] ${internal ? "gap-[14px]" : "gap-6"} max-[800px]:grid-cols-1">
      <div class="entry-fields">
        <label for="${unit.id}-plan">План за месяц
          <span class="money-input"><input id="${unit.id}-plan" data-field="plan" type="text" inputmode="numeric" autocomplete="off" placeholder="0" aria-describedby="${unit.id}-plan-error"><span>₸</span></span>
          <span class="field-error" id="${unit.id}-plan-error"></span>
        </label>
        <label for="${unit.id}-actual">Факт за месяц
          <span class="money-input"><input id="${unit.id}-actual" data-field="actual" type="text" inputmode="numeric" autocomplete="off" placeholder="0" aria-describedby="${unit.id}-actual-error"><span>₸</span></span>
          <span class="field-error" id="${unit.id}-actual-error"></span>
        </label>
        ${unit.group === "external" ? `<label for="${unit.id}-expense">Расход за месяц
          <span class="money-input"><input id="${unit.id}-expense" data-field="expense" type="text" inputmode="numeric" autocomplete="off" placeholder="0" aria-describedby="${unit.id}-expense-error"><span>₸</span></span>
          <span class="field-error" id="${unit.id}-expense-error"></span>
        </label>` : ""}
      </div>
      <div class="periods grid grid-cols-3 ${internal ? "gap-[7px]" : "gap-[10px]"} max-[600px]:grid-cols-1">${["month", "quarter", "year"].map((kind) => periodMarkup(kind, unit.group === "external")).join("")}</div>
    </div>
    <p class="anomaly mt-4 mb-0 rounded-md border-2 border-warning-outline bg-warning-container px-[14px] py-3 font-bold leading-[1.4] text-warning" role="alert" hidden></p>
    ${internal ? '<p class="anomaly premium-anomaly mt-4 mb-0 rounded-md border-2 border-warning-outline bg-warning-container px-[14px] py-3 font-bold leading-[1.4] text-warning" role="alert" hidden></p>' : ""}`;
  card.querySelectorAll("input[data-field]").forEach((input) => {
    input.addEventListener("input", () => updateAmount(unit.id, input));
    input.addEventListener("blur", () => {
      if (input.getAttribute("aria-invalid") !== "true") {
        input.value = inputAmount(amountsFor(selectedYear, selectedMonth, unit.id)[input.dataset.field]);
      }
    });
  });
  return card;
}

function parseAmount(raw) {
  const compact = raw.replace(/[\s\u00a0\u202f]/g, "");
  if (compact === "") return undefined;
  if (!/^\d+$/.test(compact)) throw new Error("Введите целую неотрицательную сумму.");
  const value = Number(compact);
  if (!Number.isSafeInteger(value)) throw new Error("Сумма слишком велика.");
  return value;
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, entries }));
    setStatus("Сохранено в браузере.");
  } catch {
    setStatus("Не удалось сохранить данные в браузере. Выгрузите резервную копию.", true);
  }
}

function updateAmount(unitId, input) {
  const error = document.getElementById(`${unitId}-${input.dataset.field}-error`);
  let value;
  try {
    value = parseAmount(input.value);
    error.textContent = "";
    input.removeAttribute("aria-invalid");
  } catch (cause) {
    error.textContent = cause.message;
    input.setAttribute("aria-invalid", "true");
    setStatus("Исправьте неверную сумму.", true);
    return;
  }

  const period = key(selectedYear, selectedMonth);
  if (!entries[period]) entries[period] = Object.create(null);
  if (!entries[period][unitId]) entries[period][unitId] = Object.create(null);
  if (value === undefined) delete entries[period][unitId][input.dataset.field];
  else entries[period][unitId][input.dataset.field] = value;
  if (Object.keys(entries[period][unitId]).length === 0) delete entries[period][unitId];
  if (Object.keys(entries[period]).length === 0) delete entries[period];
  persist();
  renderSummary(input.closest(".card"), unitId);
  if (unitId !== "external" && input.dataset.field === "actual") renderLeaders();
  if (unitId === "external" && ["actual", "expense"].includes(input.dataset.field)) renderExternalPremium();
}

function render() {
  monthSelect.value = selectedMonth;
  quarterSelect.value = Math.ceil(selectedMonth / 3);
  for (const unit of UNITS) {
    const card = document.querySelector(`[data-unit="${unit.id}"]`);
    const item = amountsFor(selectedYear, selectedMonth, unit.id);
    for (const field of unit.group === "external" ? ["plan", "actual", "expense"] : ["plan", "actual"]) {
      const input = card.querySelector(`[data-field="${field}"]`);
      input.value = inputAmount(item[field]);
      input.removeAttribute("aria-invalid");
      document.getElementById(`${unit.id}-${field}-error`).textContent = "";
    }
    renderSummary(card, unit.id);
  }
  renderLeaders();
  renderExternalPremium();
}

function loadStored() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    entries = validateBackup(JSON.parse(raw));
  } catch {
    setStatus("Не удалось прочитать сохранённые данные. Загрузите резервную копию.", true);
  }
}

function loadSelectedPeriod() {
  try {
    const raw = localStorage.getItem(PERIOD_KEY);
    if (!raw) return;
    const period = JSON.parse(raw);
    if (Number.isInteger(period.year) && period.year >= 2000 && period.year <= 9999 &&
        Number.isInteger(period.month) && period.month >= 1 && period.month <= 12) {
      selectedYear = period.year;
      selectedMonth = period.month;
    }
  } catch {
    // Повреждённый сохранённый период не мешает открытию отчёта.
  }
}

function saveSelectedPeriod() {
  try {
    localStorage.setItem(PERIOD_KEY, JSON.stringify({ year: selectedYear, month: selectedMonth }));
    return true;
  } catch {
    setStatus("Не удалось сохранить выбранный период в браузере.", true);
    return false;
  }
}

for (const unit of UNITS) {
  const target = document.getElementById(unit.group === "internal" ? "internal-cards" : "external-cards");
  target.appendChild(createCard(unit));
}
loadStored();
loadSelectedPeriod();
yearInput.value = selectedYear;
render();

yearInput.addEventListener("change", () => {
  const year = Number(yearInput.value);
  if (!Number.isInteger(year) || year < 2000 || year > 9999) {
    setStatus("Введите год от 2000 до 9999.", true);
    yearInput.value = selectedYear;
    return;
  }
  selectedYear = year;
  if (saveSelectedPeriod()) setStatus("");
  render();
});

monthSelect.addEventListener("change", () => {
  selectedMonth = Number(monthSelect.value);
  if (saveSelectedPeriod()) setStatus("");
  render();
});

quarterSelect.addEventListener("change", () => {
  selectedMonth = (Number(quarterSelect.value) - 1) * 3 + 1;
  if (saveSelectedPeriod()) setStatus("");
  render();
});

document.getElementById("export").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify({ version: 1, entries }, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `prodazhi-${selectedYear}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  setStatus("Резервная копия выгружена.");
});

const importFile = document.getElementById("import-file");
document.getElementById("import-button").addEventListener("click", () => importFile.click());
importFile.addEventListener("change", async () => {
  const file = importFile.files[0];
  if (!file) return;
  try {
    const imported = validateBackup(JSON.parse(await file.text()));
    if (confirm("Заменить текущие данные данными из файла?")) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, entries: imported }));
      entries = imported;
      render();
      setStatus("Данные загружены из файла.");
    }
  } catch (cause) {
    setStatus(`Не удалось загрузить данные: ${cause.message}`, true);
  }
  importFile.value = "";
});
