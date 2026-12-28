/*
 * The web version of the program: the same window as src\MainWindow.xaml.cs, AboutWindow and SplashWindow,
 * with the same behaviour (today, months and days, events, search, settings, colors, digits, copying, shortcuts),
 * and the same way of working as the web version of the Bible.
 */
"use strict";

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
/** Lets the page draw what changed (such as "جارٍ البحث…") before a long step; also works in a background tab. */
const nextFrame = () => new Promise(r => setTimeout(r, 16));

/** The start-up screen stays at least this long (as App.xaml.cs in the Windows program). */
const MinSplashMilliseconds = 5000;
const ResultsPage = 120;

const Developer = {
  arabic: "م. عماد كامل عبده إسكندر",
  english: "Eng. Emad Kamel Abdou Iskander",
  email: "eng.emadkamel@gmail.com",
  phone: "+201551157073",
  credit: "قام بتطوير النسخة البرمجية للسنكسار - باللغة العربية.",
};
const SourceNote = "النص: السنكسار القبطي بالعربية (مجموعة السنكسار بصيغة HTML، المطابقة لسنكسار موقع copticchurch.net)، روجع في ديسمبر ٢٠٢٦ وصُحّحت فيه مواضع وأضيفت إليه أحداث حديثة.";

// Color dots offered in the custom color editor, for each part being colored.
const BackgroundDots = ["#FFFFFF", "#FBF8F2", "#FAF3E3", "#F4EAD5", "#EFF4EA", "#EEF4FA", "#F3F0FA", "#FBEFF1", "#F4F4F4", "#E6E2DA",
  "#2B2C30", "#202227", "#15203A", "#16221B", "#2A2119", "#241A2C", "#121212", "#000000"];
const TextDots = ["#000000", "#1C1C1C", "#2A2420", "#3B2C1F", "#1E2A1B", "#172231", "#3A1F2B", "#4A4038",
  "#FFFFFF", "#F2F2F2", "#E8E4DA", "#ECDDC6", "#DCE8DC", "#E2E8F1", "#F3E6C8", "#D6D1C4"];
const AccentDots = ["#8C1D3D", "#B3261E", "#8A4A1C", "#B85C00", "#3B6B2C", "#00796B", "#1D5A96", "#3F4A8A", "#6A2C8E",
  "#DDB66E", "#F2C14E", "#E58F65", "#9BCF8A", "#6FD0C0", "#7FB2F0", "#B9A2F0", "#E58FA5"];

const App = {
  settings: null,
  current: null,
  targetSection: null,
  highlightTerms: null,
  highlightWholeWord: false,
  colorTarget: "bg",
  appliedDark: false,
  shownToday: "",
  searchVersion: 0,
  searchTimer: 0,
  colorTimer: 0,
  saveTimer: 0,
  scope: "all",
  wholeWord: false,
  results: [],
  resultsShown: 0,
  resultsTerms: null,
  selectedResult: null,
  dayMatches: [],
  suggestions: [],
  lastPointer: "mouse",
  wheelDelta: 0,
};

// ====================================================================== start-up

const Splash = {
  set(percent, status, ms) {
    if (status) $("splashStatus").textContent = status;
    percent = Math.max(0, Math.min(100, percent));
    const bar = $("splashBar");
    // Short steps ease out; the long last run to 100 moves at an even pace.
    bar.style.transition = ms > 0 ? `width ${ms}ms ${ms <= 1000 ? "cubic-bezier(.25,.46,.45,.94)" : "linear"}` : "none";
    bar.style.width = percent + "%";
    $("splash").setAttribute("aria-valuenow", String(Math.round(percent)));
  },
  close() {
    const s = $("splash");
    s.classList.add("closing");
    setTimeout(() => s.remove(), 260);
  },
};

/** Loads a data file; a dropped connection (common on phones) is tried again twice before giving up. */
function loadScript(src, attempt = 1) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = attempt === 1 ? src : src + "?retry=" + attempt;
    s.onload = resolve;
    s.onerror = () => {
      s.remove();
      if (attempt >= 3) { reject(new Error(src)); return; }
      setTimeout(() => loadScript(src, attempt + 1).then(resolve, reject), 800 * attempt);
    };
    document.head.appendChild(s);
  });
}

async function start() {
  const t0 = performance.now();
  const params = new URLSearchParams(location.search);
  // For checking the interface on another day: ?today=2027-03-17
  const fixed = /^(\d{4})-(\d{2})-(\d{2})$/.exec(params.get("today") || "");
  if (fixed) CopticCalendar.todayOverride = new Date(+fixed[1], +fixed[2] - 1, +fixed[3], 12);
  const quick = params.has("quick");    // no waiting on the start-up screen (for checking)

  const firstRun = !hasSavedSettings();
  App.settings = AppSettings.load();
  // A phone's screen is narrow: the first run there starts at a smaller size (36 elsewhere, as in the Windows program).
  if (firstRun && window.innerWidth < 700) App.settings.fontSize = 26;
  Numerals.arabic = App.settings.digits !== "latin";
  const info = window.BUILD_INFO || { version: "1.0", build: 0 };
  $("splashVersion").textContent = "الإصدار " + Numerals.apply(info.version);
  ThemeManager.apply(App.settings.activeScheme());
  Splash.set(4, "جارٍ تحميل نص السنكسار…", 250);

  try {
    const script = loadScript("data/synaxarium.js");
    const fontsReady = Promise.all([
      document.fonts.load('36px "Amiri"'), document.fonts.load('bold 28px "Amiri"'),
    ]).catch(() => null);
    await script;
    await SynaxariumData.load(f => Splash.set(4 + 46 * f, null, 180));
    Splash.set(56, "جارٍ تجهيز الواجهة…", 200);
    await FontCatalog.loadImported();
    await Promise.race([fontsReady, sleep(2500)]);
    buildUi();
    $("app").hidden = false;
    openStartDay();

    const left = quick ? 0 : Math.max(350, MinSplashMilliseconds - (performance.now() - t0));
    Splash.set(100, "جارٍ فتح البرنامج…", left);
    // The search index is built while the screen waits (in small steps, so the bar keeps moving).
    await Promise.all([sleep(left), SynaxariumData.ensureIndexAsync()]);
    Splash.close();
    $("reader").focus({ preventScroll: true });
    setTimeout(warmAboutPicture, 1500);
  } catch (e) {
    $("splashStatus").textContent = "تعذّر تحميل البرنامج: " + (e && e.message ? e.message : e);
    $("splashBar").style.background = "#B3261E";
  }
}

/** The About picture is a CSS background, which the browser fetches only when the window first opens, so the
    frame showed empty for a moment; fetching and decoding it beforehand avoids that. */
let aboutPicture = null;
function warmAboutPicture() {
  if (aboutPicture) return;
  aboutPicture = new Image();
  aboutPicture.src = "img/about.jpg";
  aboutPicture.decode().catch(() => {});
}

function hasSavedSettings() {
  try { return !!localStorage.getItem(AppSettings.Key); } catch (e) { return false; }
}

function buildUi() {
  const s = App.settings;
  FontCatalog.build();
  if (!FontCatalog.find(s.fontFamily) && !FontCatalog.isAvailable(s.fontFamily)) s.fontFamily = "Amiri";
  setPreviewText();

  wireEvents();
  wireAppStore();
  applyNumerals(false);
  applyDisplaySettings(false);
  applyColors(true);
  showColorDots();
  setScope("all", false);
  $("listDeviceFonts").hidden = !FontCatalog.canListDevice();
  refreshToday();
  // At midnight "today" moves to the next day of the Synaxarium.
  setInterval(() => { if (todayKey() !== App.shownToday) refreshToday(); }, 30000);

  if ("serviceWorker" in navigator && (location.protocol === "https:" || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname))) {
    navigator.serviceWorker.register("sw.js").catch(() => { /* works without the offline copy */ });
  }
}

/** The sample in the custom color editor: the first event of the year. */
function setPreviewText() {
  const first = SynaxariumData.findDay(1, 1);
  const s = first ? first.sections.find(x => !x.isIntro && x.paragraphs.length > 0) : null;
  if (!s) return;
  $("customPreviewHeading").textContent = s.heading;
  let text = s.paragraphs[0];
  if (text.length > 120) {
    const cut = text.lastIndexOf(" ", 120);
    text = text.slice(0, cut > 60 ? cut : 120) + " …";
  }
  $("customPreviewBody").textContent = Numerals.apply(text);
}

/** The day in the address (#m=7&d=8, and &e=2 for an event), else today or the last day read. */
function openStartDay() {
  const fromLink = dayFromHash();
  if (fromLink) { showDay(fromLink.day, fromLink.section); return; }
  const last = App.settings.startWith === "last" ? SynaxariumData.findDay(App.settings.month, App.settings.day) : null;
  App.homeDay = last || SynaxariumData.today();
  showDay(App.homeDay, null);
}

function dayFromHash() {
  const p = new URLSearchParams(location.hash.replace(/^#/, ""));
  const m = parseInt(p.get("m"), 10), d = parseInt(p.get("d"), 10), e = parseInt(p.get("e"), 10);
  const day = m ? SynaxariumData.findDay(m, d || 1) : null;
  if (!day) return null;
  const section = e >= 1 ? day.sections.find(s => s.eventNumber === e) || null : null;
  return { day, section };
}

function updateHash() {
  if (!App.current) return;
  let h = "#m=" + App.current.month.number + "&d=" + App.current.number;
  if (App.targetSection && !App.targetSection.isIntro) h += "&e=" + App.targetSection.eventNumber;
  if (location.hash !== h) {
    try { history.replaceState(null, "", h); } catch (e) { /* file:// in some browsers */ }
  }
}

function saveSoon() {
  clearTimeout(App.saveTimer);
  App.saveTimer = setTimeout(() => App.settings.save(), 300);
}

const isNarrow = () => window.matchMedia("(max-width: 1000px)").matches;
/** Below this width the results float over the reading area (and give way to it after a choice). */
const resultsFloat = () => window.matchMedia("(max-width: 1199px)").matches;

// ====================================================================== events

function wireEvents() {
  $("todayCard").addEventListener("click", () => { goToday(); if (isNarrow()) closeDrawer(); });
  $("monthList").addEventListener("click", e => {
    const item = e.target.closest(".month-item");
    if (item) selectMonth(SynaxariumData.months[+item.dataset.m - 1]);
  });
  $("monthList").addEventListener("keydown", e => listArrows(e, ".month-item", el => selectMonth(SynaxariumData.months[+el.dataset.m - 1])));
  $("dayList").addEventListener("click", e => {
    const item = e.target.closest(".day-item");
    if (!item) return;
    const d = App.current.month.days[+item.dataset.d - 1];
    if (d !== App.current) showDay(d, null);
    if (isNarrow()) closeDrawer();
  });
  $("dayList").addEventListener("keydown", dayArrows);
  $("prevButton").addEventListener("click", goPrevious);
  $("nextButton").addEventListener("click", goNext);
  $("eventsList").addEventListener("click", e => {
    const b = e.target.closest("[data-s]");
    if (b) goToSection(App.current.sections[+b.dataset.s]);
  });

  const box = $("searchBox");
  if (window.ResizeObserver) new ResizeObserver(fitSearchHint).observe(box);
  box.addEventListener("input", onSearchInput);
  box.addEventListener("keydown", onSearchKeyDown);
  $("clearSearch").addEventListener("click", () => { box.value = ""; onSearchInput(); box.focus(); });
  $("closeResults").addEventListener("click", closeResults);
  $("resultsList").addEventListener("click", e => {
    const item = e.target.closest(".result-item");
    if (item) chooseResult(+item.dataset.i);
  });
  $("resultsList").addEventListener("keydown", e => listArrows(e, ".result-item", el => chooseResult(+el.dataset.i, true)));
  $("resultsList").addEventListener("scroll", () => {
    const l = $("resultsList");
    if (l.scrollTop + l.clientHeight > l.scrollHeight - 800) renderMoreResults();
  });
  document.querySelectorAll("[data-scope]").forEach(b => b.addEventListener("click", () => setScope(b.dataset.scope, true)));
  $("wholeWord").addEventListener("click", () => {
    App.wholeWord = !App.wholeWord;
    $("wholeWord").setAttribute("aria-pressed", String(App.wholeWord));
    startSearch();
  });
  $("dayMatchesList").addEventListener("click", e => {
    const b = e.target.closest("[data-match]");
    if (!b) return;
    const m = App.dayMatches[+b.dataset.match];
    if (m) { showDay(m.day, null); if (resultsFloat()) collapseResults(); }
  });
  $("suggestionsList").addEventListener("click", e => {
    const b = e.target.closest("[data-suggestion]");
    if (b) useSuggestion(App.suggestions[+b.dataset.suggestion]);
  });
  $("showResults").addEventListener("click", () => {
    $("resultsPanel").classList.remove("collapsed");
    $("showResults").hidden = true;
  });

  $("fontLarger").addEventListener("click", () => setFontSize(App.settings.fontSize + 2));
  $("fontSmaller").addEventListener("click", () => setFontSize(App.settings.fontSize - 2));
  $("fontSizeSlider").addEventListener("input", e => setFontSize(+e.target.value));
  $("fontList").addEventListener("click", e => {
    const item = e.target.closest(".font-item");
    if (!item || item.dataset.name.toLowerCase() === App.settings.fontFamily.toLowerCase()) return;
    App.settings.fontFamily = item.dataset.name;
    applyDisplaySettings(true);
    saveSoon();
  });
  $("fontFilter").addEventListener("input", renderFontList);
  $("addFontButton").addEventListener("click", () => $("fontFile").click());
  $("fontFile").addEventListener("change", addFontsFromFiles);
  $("listDeviceFonts").addEventListener("click", listDeviceFonts);
  document.querySelectorAll("[data-mode]").forEach(b => b.addEventListener("click", () => setMode(b.dataset.mode)));
  $("schemeList").addEventListener("click", e => {
    const item = e.target.closest(".scheme-item");
    if (!item) return;
    const dark = App.settings.effectiveDark();
    App.settings.setSchemeId(dark, item.dataset.id);
    applyColors(true);
    saveSoon();
  });
  $("customizeToggle").addEventListener("click", () => {
    const open = $("customizeToggle").getAttribute("aria-expanded") !== "true";
    $("customizeToggle").setAttribute("aria-expanded", String(open));
    $("customPanel").hidden = !open;
  });
  document.querySelectorAll("[data-target]").forEach(b => b.addEventListener("click", () => setColorTarget(b.dataset.target)));
  $("colorDots").addEventListener("click", e => {
    const dot = e.target.closest("[data-hex]");
    if (!dot) return;
    const c = ColorMath.hex(dot.dataset.hex);
    editCustom(s => setTarget(s, c), true);
  });
  for (const id of ["hueSlider", "satSlider", "lightSlider"]) $(id).addEventListener("input", onHslChanged);
  $("hexBox").addEventListener("input", onHexChanged);
  $("hexBox").addEventListener("blur", () => updateColorEditor(false));
  $("fixContrast").addEventListener("click", () => editCustom(s => { s.text = ColorMath.ensureContrast(s.text, s.background, 7.05); }, true));
  document.querySelectorAll("[data-start]").forEach(b => b.addEventListener("click", () => {
    App.settings.startWith = b.dataset.start;
    applyDisplaySettings(false);
    saveSoon();
  }));
  document.querySelectorAll("[data-digits]").forEach(b => b.addEventListener("click", () => setDigits(b.dataset.digits)));
  $("aboutButton").addEventListener("click", showAbout);
  $("settingsButton").addEventListener("click", () => (settingsOpen() ? closeSettings() : openSettings()));

  $("menuButton").addEventListener("click", () => ($("sidebar").classList.contains("open") ? closeDrawer() : openDrawer()));
  $("sidebarScrim").addEventListener("click", closeDrawer);

  $("copyInfo").addEventListener("click", async () => {
    if (await copyText(aboutSummary())) $("copyInfoText").textContent = "نُسخت المعلومات";
  });
  $("closeAbout").addEventListener("click", () => $("aboutDialog").close());
  $("aboutDialog").addEventListener("click", e => { if (e.target === $("aboutDialog")) $("aboutDialog").close(); });

  const reader = $("reader");
  reader.addEventListener("wheel", onReaderWheel, { passive: false });
  reader.addEventListener("contextmenu", onReaderContextMenu);
  document.addEventListener("pointerdown", e => {
    App.lastPointer = e.pointerType || "mouse";
    if (!$("contextMenu").hidden && !e.target.closest("#contextMenu")) hideContextMenu();
    if (settingsOpen() && !e.target.closest("#settingsPanel") && !e.target.closest("#settingsButton")) closeSettings();
  }, true);
  $("contextMenu").addEventListener("click", e => {
    const b = e.target.closest("[data-cmd]");
    if (!b) return;
    hideContextMenu();
    if (b.dataset.cmd === "copy") copyText(window.getSelection().toString());
    else if (b.dataset.cmd === "selectAll") selectReader();
    else copyDay();
  });
  window.addEventListener("keydown", onWindowKeyDown, true);
  window.addEventListener("resize", () => { if (settingsOpen()) positionSettings(); hideContextMenu(); });
  window.addEventListener("hashchange", () => {
    const link = dayFromHash();
    if (link && (link.day !== App.current || link.section !== App.targetSection)) showDay(link.day, link.section);
  });
  window.addEventListener("pagehide", () => App.settings.save());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") App.settings.save();
    else if (todayKey() !== App.shownToday) refreshToday();
  });
  if (window.matchMedia) {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      if (App.settings.mode === "system" && App.settings.effectiveDark() !== App.appliedDark) applyColors(true);
    });
  }
}

/** Up and down arrows move through a list and open the item, as in the Windows lists. */
function listArrows(e, selector, open) {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  const items = [...e.currentTarget.querySelectorAll(selector)];
  const i = items.indexOf(document.activeElement);
  const next = items[Math.max(0, Math.min(items.length - 1, i < 0 ? 0 : i + (e.key === "ArrowDown" ? 1 : -1)))];
  if (!next) return;
  e.preventDefault();
  next.focus();
  open(next);
}

function dayArrows(e) {
  const items = [...$("dayList").querySelectorAll(".day-item")];
  const i = items.indexOf(document.activeElement);
  if (i < 0) return;
  let j = i;
  const perRow = Math.max(1, items.filter(x => x.offsetTop === items[0].offsetTop).length);
  if (e.key === "ArrowLeft") j = i + 1;          // right to left: the next number is on the left
  else if (e.key === "ArrowRight") j = i - 1;
  else if (e.key === "ArrowDown") j = i + perRow;
  else if (e.key === "ArrowUp") j = i - perRow;
  else return;
  e.preventDefault();
  j = Math.max(0, Math.min(items.length - 1, j));
  items[j].focus();
  const d = App.current.month.days[+items[j].dataset.d - 1];
  if (d !== App.current) showDay(d, null, true);
}

// ====================================================================== navigation

function todayKey() {
  const t = CopticCalendar.todayDate();
  return t.getFullYear() + "-" + t.getMonth() + "-" + t.getDate();
}

/** Shows today's Coptic date on the card at the top of the sidebar, and marks today in the lists. */
function refreshToday() {
  App.shownToday = todayKey();
  const t = CopticCalendar.today();
  const today = SynaxariumData.today();
  $("todayCoptic").textContent = Numerals.apply(t.day + " " + today.month.name + " " + t.year) + " للشهداء";
  $("todayGregorian").textContent = Numerals.weekdayDate(CopticCalendar.todayDate());
  $("monthsCount").textContent = ArabicCount.months(SynaxariumData.months.length);
  renderMonthList();
  if (App.current) {
    renderDayList(true);
    updateDayHeader();
  }
}

function goToday() { showDay(SynaxariumData.today(), null); }

function selectMonth(m) {
  if (!m || (App.current && m === App.current.month)) return;
  // The same day of the chosen month (the first, from a month with fewer days).
  const day = App.current ? Math.min(App.current.number, m.dayCount) : 1;
  showDay(m.days[day - 1], null);
}

function goPrevious() { if (App.current) showDay(SynaxariumData.previous(App.current), null); }
function goNext() { if (App.current) showDay(SynaxariumData.next(App.current), null); }

function goMonth(step) {
  if (!App.current) return;
  const n = SynaxariumData.months.length;
  const m = SynaxariumData.months[(App.current.month.number - 1 + step + n) % n];
  showDay(m.days[Math.min(App.current.number, m.dayCount) - 1], null);
}

function showDay(d, target, keepFocus) {
  App.current = d;
  App.targetSection = target || null;
  App.settings.month = d.month.number;
  App.settings.day = d.number;
  saveSoon();

  syncNavigation(keepFocus);
  updateDayHeader();
  updateWindowTitle();
  updateHash();
  renderEvents();
  renderDay(false);
}

function updateDayHeader() {
  const d = App.current;
  $("dayTitle").textContent = d.label;
  $("dayOrdinal").textContent = d.month.ordinal;
  $("todayBadge").hidden = !d.isToday;
  const g = d.gregorian;
  const info = [g ? "يوافق " + Numerals.weekdayDate(g) : "يأتي في السنة الكبيسة فقط",
    d.eventCount === 0 ? "تعريف بالشهر" : ArabicCount.events(d.eventCount)];
  $("dayInfo").textContent = info.join("  ·  ");
  $("dayInfo").title = info.join("  ·  ");
}

function syncNavigation(keepFocus) {
  const list = $("monthList");
  list.querySelectorAll(".month-item").forEach(el => {
    const on = +el.dataset.m === App.current.month.number;
    el.setAttribute("aria-selected", String(on));
    el.tabIndex = on ? 0 : -1;
  });
  const sel = list.querySelector('[aria-selected="true"]');
  if (sel) scrollIntoList(list, sel, false);
  renderDayList(false);
  const selDay = $("dayList").querySelector('[aria-selected="true"]');
  if (selDay && keepFocus) selDay.focus();
  $("daysHeader").textContent = "أيام شهر " + App.current.month.name;
  $("dayCount").textContent = ArabicCount.days(App.current.month.dayCount);
}

function renderMonthList() {
  const cur = App.current ? App.current.month : null;
  $("monthList").innerHTML = SynaxariumData.months.map(m => {
    const sel = m === cur;
    const dot = m.isCurrent ? `<span class="month-dot" title="الشهر الحالي"></span>` : "";
    return `<button class="month-item book-item" type="button" role="option" data-m="${m.number}" aria-selected="${sel}" tabindex="${sel ? 0 : -1}" title="${esc(m.toolTip)}">`
      + `<span class="book-num">${Numerals.n(m.number)}</span><span class="month-name"><span class="book-name">${esc(m.name)}</span>${dot}</span>`
      + `<span class="month-range">${esc(m.gregorianRange)}</span></button>`;
  }).join("");
}

function renderDayList(force) {
  const list = $("dayList"), cur = App.current;
  const key = cur.month.number + "/" + Numerals.arabic + "/" + App.shownToday;
  if (force || list.dataset.key !== key) {
    list.innerHTML = cur.month.days.map(d =>
      `<button class="day-item${d.isToday ? " today" : ""}" type="button" role="option" data-d="${d.number}" aria-selected="false" title="${esc(d.toolTip)}">${Numerals.n(d.number)}</button>`).join("");
    list.dataset.key = key;
  }
  list.querySelectorAll(".day-item").forEach(el => {
    const on = +el.dataset.d === cur.number;
    el.setAttribute("aria-selected", String(on));
    el.tabIndex = on ? 0 : -1;
  });
}

/** Scrolls a list so that an item is in view (centered when asked), without moving the page. */
function scrollIntoList(list, item, center) {
  const top = item.offsetTop - list.offsetTop, bottom = top + item.offsetHeight;
  if (center) { list.scrollTop = top - (list.clientHeight - item.offsetHeight) / 2; return; }
  if (top < list.scrollTop) list.scrollTop = top - 4;
  else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight + 4;
}

function setChecked(el, on) { el.setAttribute("aria-checked", String(!!on)); }

function openDrawer() {
  $("sidebar").classList.add("open");
  $("sidebarScrim").hidden = false;
  $("menuButton").setAttribute("aria-expanded", "true");
  const sel = $("monthList").querySelector('[aria-selected="true"]');
  if (sel) scrollIntoList($("monthList"), sel, true);
}

function closeDrawer() {
  $("sidebar").classList.remove("open");
  $("sidebarScrim").hidden = true;
  $("menuButton").setAttribute("aria-expanded", "false");
}

// ====================================================================== reading area

/** The chips of the day's events, above the text (shown when the day has two sections or more). */
function renderEvents() {
  const sections = App.current.sections;
  $("eventsBar").hidden = sections.length < 2;
  $("eventsList").innerHTML = sections.map((s, i) =>
    `<button class="event-chip" type="button" data-s="${i}" title="${esc(s.shownHeading)}"><b>${esc(s.numberText)}</b><span>${esc(s.shownHeading)}</span></button>`).join("");
}

/**
 * The App Store card (the website only): above the text when the site opens, and below it once another day is opened,
 * so it never stands between the reader and the next text. Closing it is remembered; its row in the settings stays.
 */
function wireAppStore() {
  const card = $("getApp"), row = $("appStoreLink");
  if (!card || !row) return;   // the phone apps are built from these files without it
  const android = /Android/i.test(navigator.userAgent);
  row.hidden = android;
  let closed = false;
  try { closed = localStorage.getItem("getAppClosed") === "1"; } catch (e) { /* private window */ }
  if (android || closed) { card.remove(); return; }
  $("closeGetApp").addEventListener("click", () => {
    card.remove();
    try { localStorage.setItem("getAppClosed", "1"); } catch (e) { /* private window */ }
    $("reader").focus({ preventScroll: true });
  });
}

function renderDay(keepScrollPosition) {
  const cur = App.current;
  if (!cur) return;
  const reader = $("reader"), doc = $("doc"), card = $("getApp");
  if (card && App.firstShown && App.firstShown !== cur) doc.after(card);
  App.firstShown = App.firstShown || cur;
  const ratio = reader.scrollHeight > 0 ? reader.scrollTop / reader.scrollHeight : 0;
  const size = App.settings.fontSize;
  doc.style.setProperty("--reader-size", size + "px");
  doc.style.setProperty("--line-h", Math.round(size * 1.8) + "px");
  doc.style.setProperty("--para-gap", Math.round(size * 0.55) + "px");
  doc.style.setProperty("--head-size", Math.round(size * 1.04) + "px");
  doc.style.setProperty("--intro-size", Math.round(size * 0.82) + "px");
  doc.style.setProperty("--head-line", Math.round(size * 1.75) + "px");
  doc.style.setProperty("--sep-size", Math.max(14, Math.round(size * 0.62)) + "px");
  doc.style.setProperty("--sep-top", Math.round(size * 0.35) + "px");
  doc.style.setProperty("--sep-bottom", Math.round(size * 0.7) + "px");

  const target = App.targetSection;
  doc.innerHTML = cur.sections.map((s, i) =>
    (i > 0 ? `<p class="sep" aria-hidden="true">✠</p>` : "")
    + `<section data-s="${i}"><h2 class="ev-head${s.isIntro ? " intro" : ""}${s === target ? " target" : ""}">${textHtml(s.shownHeading)}</h2>`
    + s.paragraphs.map(p => `<p>${textHtml(p)}</p>`).join("") + "</section>").join("");

  // From a search result: go to the first word found in the event's text, else to its heading.
  let el = null;
  if (target) {
    const section = doc.querySelector(`section[data-s="${cur.sections.indexOf(target)}"]`);
    if (section) el = section.querySelector("p mark") || section.querySelector("h2");
  }
  if (el) {
    reader.scrollTop += el.getBoundingClientRect().top - reader.getBoundingClientRect().top - reader.clientHeight * 0.28;
  } else {
    reader.scrollTop = keepScrollPosition ? ratio * reader.scrollHeight : 0;
  }
}

/** A text of the Synaxarium as shown: the chosen digits, and the searched words marked. */
function textHtml(text) {
  if (!App.highlightTerms || App.highlightTerms.length === 0) return esc(Numerals.apply(text));
  return segmentsHtml(SearchEngine.highlight(text, App.highlightTerms, App.highlightWholeWord));
}

function segmentsHtml(segments) {
  if (!segments) return "";
  return segments.map(s => (s.match ? `<mark>${esc(Numerals.apply(s.text))}</mark>` : esc(Numerals.apply(s.text)))).join("");
}

function goToSection(s) {
  const reader = $("reader");
  const el = $("doc").querySelector(`section[data-s="${App.current.sections.indexOf(s)}"] h2`);
  if (el) reader.scrollTop += el.getBoundingClientRect().top - reader.getBoundingClientRect().top - reader.clientHeight * 0.04;
}

function copyDay() {
  const cur = App.current;
  if (!cur) return;
  const g = cur.gregorian;
  const lines = ["السنكسار — " + cur.label + (g ? " (" + Numerals.dayMonthYear(g) + ")" : "")];
  for (const s of cur.sections) {
    lines.push("");
    lines.push(s.shownHeading);
    for (const p of s.paragraphs) lines.push(p);
  }
  copyText(Numerals.apply(lines.join("\r\n") + "\r\n")).then(ok => { if (ok) toast("نُسخ سنكسار " + cur.label); });
}

async function copyText(text) {
  if (!text) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (e2) { /* nothing to do */ }
    area.remove();
    return ok;
  }
}

function selectReader() {
  const range = document.createRange();
  range.selectNodeContents($("doc"));
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

function onReaderContextMenu(e) {
  if (App.lastPointer === "touch") return;     // a finger keeps the device's own menu
  e.preventDefault();
  const menu = $("contextMenu");
  const sel = window.getSelection();
  menu.querySelector('[data-cmd="copy"]').disabled = !(sel && sel.toString().trim() && $("doc").contains(sel.anchorNode));
  menu.hidden = false;
  const w = menu.offsetWidth, h = menu.offsetHeight;
  // Right to left: the menu opens toward the left of the pointer, as in the Windows program.
  menu.style.left = Math.max(4, Math.min(e.clientX - w, window.innerWidth - w - 4)) + "px";
  menu.style.top = Math.min(e.clientY, window.innerHeight - h - 4) + "px";
  menu.querySelector("button:not(:disabled)").focus({ preventScroll: true });
}

function hideContextMenu() { $("contextMenu").hidden = true; }

function toast(text) {
  const t = $("toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, Math.max(2200, text.length * 60));
}

// ====================================================================== search

/** The full hint when it fits the search box, a shorter one on narrow screens (rather than a cut-off one). */
const SearchHints = ["ابحث في السنكسار، أو اكتب تاريخاً مثل ٨ برمهات…", "ابحث في جميع نصوص السنكسار…", "ابحث في السنكسار…", "ابحث…"];

function fitSearchHint() {
  const box = $("searchBox");
  const room = box.clientWidth - 4;
  if (room <= 0) return;
  const ctx = fitSearchHint.ctx || (fitSearchHint.ctx = document.createElement("canvas").getContext("2d"));
  const cs = getComputedStyle(box);
  ctx.font = cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
  const hints = SearchHints.map(h => (Numerals.arabic ? h : Numerals.toLatin(h)));
  const hint = hints.find(h => ctx.measureText(h).width <= room) || hints[hints.length - 1];
  if (box.placeholder !== hint) box.placeholder = hint;
}

function onSearchInput() {
  const box = $("searchBox");
  $("clearSearch").hidden = box.value.length === 0;
  clearTimeout(App.searchTimer);
  if (box.value.trim().length === 0) { closeResults(); return; }
  App.searchTimer = setTimeout(startSearch, 450);
}

async function onSearchKeyDown(e) {
  if (e.key !== "Enter" || e.isComposing) return;
  e.preventDefault();
  const days = DayFinder.match($("searchBox").value);
  const jump = days.length === 1 && days[0].isDate;
  if (jump) showDay(days[0].day, null);
  clearTimeout(App.searchTimer);
  await startSearch();
  // A phone's keyboard hides half the screen: put it away once the search is done.
  if (App.lastPointer === "touch") $("searchBox").blur();
  if (jump && resultsFloat()) collapseResults();
}

async function startSearch() {
  const query = $("searchBox").value;
  if (query.trim().length === 0) { closeResults(); return; }
  const options = { query, scope: App.scope, wholeWord: App.wholeWord, currentMonth: App.current ? App.current.month : null };
  const version = ++App.searchVersion;
  if (!SynaxariumData.indexed) {
    openResultsPanel();
    $("resultsSummary").textContent = "جارٍ البحث…";
    await SynaxariumData.ensureIndexAsync();
  }
  await nextFrame();
  if (version !== App.searchVersion) return;
  const outcome = SearchEngine.search(options);
  if (version !== App.searchVersion) return;
  showResults(outcome);
}

function openResultsPanel() {
  const panel = $("resultsPanel");
  panel.hidden = false;
  panel.classList.remove("collapsed");
  $("showResults").hidden = true;
}

function showResults(outcome) {
  openResultsPanel();
  App.results = outcome.results;
  App.resultsTerms = outcome.terms;
  App.resultsWholeWord = outcome.options.wholeWord;
  App.resultsShown = 0;
  // The same search again (other digits or scope): the chosen event stays chosen.
  if (!outcome.results.some(r => r.section === App.selectedResult)) App.selectedResult = null;
  const list = $("resultsList");
  list.innerHTML = "";
  list.scrollTop = 0;
  renderMoreResults();

  let scope = "";
  if (outcome.options.scope === SearchScope.Month && outcome.options.currentMonth) scope = " في شهر " + outcome.options.currentMonth.name;
  else if (outcome.options.scope === SearchScope.Headings) scope = " في عناوين الأحداث";
  let summary, noText;
  if (outcome.tooShort) {
    summary = "اكتب حرفين على الأقل للبحث";
    noText = "اكتب كلمة أطول للبحث";
  } else {
    summary = outcome.results.length === 0
      ? "لا توجد نتائج" + scope
      : ArabicCount.events(outcome.results.length) + " في " + ArabicCount.days(outcome.dayCount) + scope;
    noText = outcome.wordsExistApart
      ? "كل كلمة موجودة في النص، لكن لا يوجد حدث يجمعها معاً" + scope
      : outcome.suggestions.length > 0 ? "لم ترد هذه الكلمة بهذه الكتابة في النص" : "لا توجد نتائج مطابقة";
  }
  $("noResultsText").textContent = noText;
  let noResults = outcome.results.length === 0;

  // A date typed in the box ("٨ برمهات", "١٧ مارس", "برمهات"): offer to open it.
  const days = DayFinder.match(outcome.options.query);
  App.dayMatches = days;
  $("dayMatchesList").innerHTML = days.map((m, i) =>
    `<button class="chip-button" type="button" data-match="${i}" title="${esc(m.toolTip)}"><svg class="icon tiny"><use href="#i-calendar"/></svg><span class="label">${esc(m.label)}</span></button>`).join("");
  $("dayMatches").hidden = days.length === 0;
  const isDate = days.length > 0 && days[0].isDate;
  if (outcome.results.length === 0 && days.length > 0) {
    noResults = false;
    summary = "انقر التاريخ لفتحه، أو اضغط Enter";
  }
  $("resultsSummary").textContent = summary;
  $("noResults").hidden = !noResults;

  App.suggestions = outcome.suggestions;
  $("suggestionsList").innerHTML = outcome.suggestions.map((s, i) =>
    `<button class="chip-button" type="button" data-suggestion="${i}"><span class="chip-word">${esc(s.word)}</span><span class="chip-count">${esc(ArabicCount.times(s.count))}</span></button>`).join("");
  $("suggestions").hidden = outcome.suggestions.length === 0;

  // A date is not words to look for in the text: nothing to highlight.
  App.highlightTerms = outcome.tooShort || (isDate && outcome.results.length === 0) ? null : outcome.terms;
  App.highlightWholeWord = outcome.options.wholeWord;
  renderDay(true);
  updateResultsChip();
}

function renderMoreResults() {
  const list = $("resultsList");
  if (App.resultsShown >= App.results.length) return;
  const end = Math.min(App.results.length, App.resultsShown + ResultsPage);
  let html = "";
  for (let i = App.resultsShown; i < end; i++) {
    const r = App.results[i];
    const sel = r.section === App.selectedResult;
    html += `<button class="result-item" type="button" role="option" data-i="${i}" aria-selected="${sel}" tabindex="${i === 0 ? 0 : -1}">`
      + `<div class="result-ref">${esc(r.section.day.label)}</div>`
      + `<div class="result-head">${segmentsHtml(r.headingSegments)}</div>`
      + (r.segments ? `<div class="result-text">${segmentsHtml(r.segments)}</div>` : "") + `</button>`;
  }
  list.insertAdjacentHTML("beforeend", html);
  App.resultsShown = end;
}

function chooseResult(i, byKeyboard) {
  const r = App.results[i];
  if (!r) return;
  App.selectedResult = r.section;
  $("resultsList").querySelectorAll(".result-item").forEach(el => {
    const on = +el.dataset.i === i;
    el.setAttribute("aria-selected", String(on));
    el.tabIndex = on ? 0 : -1;
  });
  showDay(r.section.day, r.section);
  if (resultsFloat() && !byKeyboard) collapseResults();
}

/** Phones and smaller windows: the results make way for the reading, with a button to bring them back. */
function collapseResults() {
  $("resultsPanel").classList.add("collapsed");
  updateResultsChip();
}

function updateResultsChip() {
  const panel = $("resultsPanel");
  const show = !panel.hidden && panel.classList.contains("collapsed");
  $("showResults").hidden = !show;
  $("showResultsText").textContent = App.results.length > 0 ? "نتائج البحث (" + Numerals.n(App.results.length) + ")" : "نتائج البحث";
}

function useSuggestion(s) {
  if (!s) return;
  const box = $("searchBox");
  const text = box.value;
  const i = s.original ? text.indexOf(s.original) : -1;
  box.value = i >= 0 ? text.slice(0, i) + s.word + text.slice(i + s.original.length) : s.word;
  box.setSelectionRange(box.value.length, box.value.length);
  clearTimeout(App.searchTimer);
  startSearch();
}

function closeResults() {
  App.searchVersion++;
  clearTimeout(App.searchTimer);
  $("resultsPanel").hidden = true;
  $("resultsPanel").classList.remove("collapsed");
  $("showResults").hidden = true;
  $("resultsList").innerHTML = "";
  App.results = [];
  if (App.highlightTerms || App.targetSection) {
    App.highlightTerms = null;
    App.targetSection = null;
    renderDay(true);
    updateHash();
  }
}

function setScope(scope, search) {
  App.scope = scope;
  document.querySelectorAll("[data-scope]").forEach(b => setChecked(b, b.dataset.scope === scope));
  if (search && !$("resultsPanel").hidden) startSearch();
}

// ====================================================================== display settings

function setFontSize(size) {
  size = Math.round(Math.max(AppSettings.MinFontSize, Math.min(AppSettings.MaxFontSize, size)));
  if (size === App.settings.fontSize) return;
  App.settings.fontSize = size;
  applyDisplaySettings(true);
  saveSoon();
}

function applyDisplaySettings(render) {
  const s = App.settings;
  const size = Numerals.n(s.fontSize);
  $("fontSizeLabel").textContent = size;
  $("fontSizeValue").textContent = size;
  const slider = $("fontSizeSlider");
  slider.value = s.fontSize;
  slider.style.setProperty("--fill", ((s.fontSize - AppSettings.MinFontSize) / (AppSettings.MaxFontSize - AppSettings.MinFontSize) * 100) + "%");
  $("fontLarger").disabled = s.fontSize >= AppSettings.MaxFontSize;
  $("fontSmaller").disabled = s.fontSize <= AppSettings.MinFontSize;
  document.querySelectorAll("[data-start]").forEach(b => setChecked(b, (b.dataset.start === "last") === (s.startWith === "last")));
  const choice = FontCatalog.find(s.fontFamily);
  const root = document.documentElement.style;
  root.setProperty("--reader-font", choice ? choice.family : FontCatalog.cssFamily(s.fontFamily));
  root.setProperty("--result-size", Math.max(17, Math.round(s.fontSize * 0.6)) + "px");
  renderFontList();
  if (render) renderDay(true);
}

function setDigits(digits) {
  if (digits === App.settings.digits) return;
  App.settings.digits = digits;
  Numerals.arabic = digits !== "latin";
  applyNumerals(true);
  saveSoon();
}

/** Shows every number in the chosen digits. */
function applyNumerals(refresh) {
  document.querySelectorAll("[data-digits]").forEach(b => setChecked(b, (b.dataset.digits === "arabic") === Numerals.arabic));
  fitSearchHint();
  if (!refresh) return;
  setPreviewText();
  applyDisplaySettings(false);
  refreshColorControls(false);
  if (App.current) {
    refreshToday();                       // the lists, the card and the day's header
    syncNavigation();
    renderEvents();
    updateWindowTitle();
  }
  if (!$("resultsPanel").hidden) startSearch();
  else renderDay(true);
  if ($("aboutDialog").open) fillAbout();
}

/** "السنكسار - (شهر برمهات - اليوم ٨)" */
function updateWindowTitle() {
  const cur = App.current;
  if (!cur) return;
  // Opened from the site's own address: the page keeps the site's title (the one search engines show) until another day is opened.
  if (App.homeDay === cur) return;
  App.homeDay = null;
  // The right-to-left marks keep the parts in order in the tab and the task bar.
  document.title = "\u200F" + "السنكسار - (شهر " + cur.month.name + " - اليوم " + Numerals.n(cur.number) + ")" + "\u200F";
}

// ====================================================================== fonts

function renderFontList() {
  const q = $("fontFilter").value.trim();
  const ql = q.toLowerCase();
  const items = FontCatalog.choices.filter(f => q.length === 0
    || f.name.toLowerCase().includes(ql) || f.display.includes(q) || f.groupName.includes(q));
  let html = "", group = null;
  const current = App.settings.fontFamily.toLowerCase();
  for (const f of items) {
    if (f.groupName !== group) { group = f.groupName; html += `<div class="font-group" role="presentation">${esc(group)}</div>`; }
    const sel = f.name.toLowerCase() === current;
    html += `<button class="font-item" type="button" role="option" data-name="${esc(f.name)}" aria-selected="${sel}">`
      + `<span class="font-sample" style="font-family:${esc(f.family)}">${esc(f.display)}</span><span class="font-name">${esc(f.name)}</span></button>`;
  }
  $("fontList").innerHTML = html;
  $("noFontMatch").hidden = items.length > 0;
  $("fontCount").textContent = "(" + ArabicCount.fonts(FontCatalog.choices.length) + ")";
}

function scrollToSelectedFont() {
  const sel = $("fontList").querySelector('[aria-selected="true"]');
  if (sel) scrollIntoList($("fontList"), sel, true);
}

async function addFontsFromFiles(e) {
  const files = [...e.target.files];
  e.target.value = "";
  if (files.length === 0) return;
  let added = null;
  const messages = [];
  for (const f of files) {
    const r = await FontCatalog.importFile(f);
    if (r.name) added = r.name;
    if (r.message) messages.push(r.message);
  }
  FontCatalog.build();
  if (added) {
    $("fontFilter").value = "";
    App.settings.fontFamily = added;
    applyDisplaySettings(true);
    scrollToSelectedFont();
    saveSoon();
  } else {
    renderFontList();
  }
  if (messages.length > 0) toast(messages.join("  "));
}

async function listDeviceFonts() {
  try {
    const n = await FontCatalog.listDevice();
    FontCatalog.build();
    renderFontList();
    $("listDeviceFonts").hidden = true;
    toast(n > 0 ? "أُضيف إلى القائمة " + ArabicCount.fonts(n) + " من خطوط الجهاز" : "لا توجد على الجهاز خطوط عربية أخرى");
  } catch (e) {
    toast("لم يُسمح للمتصفح بعرض خطوط الجهاز.");
  }
}

// ====================================================================== settings panel

const settingsOpen = () => !$("settingsPanel").hidden;

function openSettings() {
  hideContextMenu();
  $("settingsPanel").hidden = false;
  $("settingsButton").setAttribute("aria-expanded", "true");
  positionSettings();
  scrollToSelectedFont();
  warmAboutPicture();     // «عن البرنامج» is opened from here
}

function positionSettings() {
  const panel = $("settingsPanel"), r = $("settingsButton").getBoundingClientRect();
  const width = Math.min(424, window.innerWidth - 16);
  const top = r.bottom + 8;
  let left = r.left;
  left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
  panel.style.top = top + "px";
  panel.style.left = left + "px";
  panel.style.maxHeight = Math.max(320, window.innerHeight - top - 16) + "px";
}

function closeSettings() {
  $("settingsPanel").hidden = true;
  $("settingsButton").setAttribute("aria-expanded", "false");
}

// ====================================================================== colors

/** Applies the active color scheme to the page; refresh also syncs the settings controls. */
function applyColors(refresh) {
  ThemeManager.apply(App.settings.activeScheme());
  App.appliedDark = App.settings.effectiveDark();
  refreshColorControls(refresh);
}

function setMode(mode) {
  if (mode === App.settings.mode) return;
  App.settings.mode = mode;
  applyColors(true);
  saveSoon();
}

function refreshColorControls(syncSliders) {
  const s = App.settings, dark = s.effectiveDark();
  const custom = s.custom(dark);
  const isCustom = s.schemeId(dark) === "custom";
  document.querySelectorAll("[data-mode]").forEach(b => setChecked(b, b.dataset.mode === s.mode));
  $("modeHint").textContent = s.mode === "system"
    ? "يتبع وضع الجهاز، وهو الآن " + (dark ? "داكن، فتُستخدم ألوان الليل." : "فاتح، فتُستخدم ألوان النهار.")
    : "لكلٍّ من النهار والليل ألوانه المحفوظة؛ اختر منها ما يريحك.";
  $("schemeLabel").textContent = dark ? "ألوان الوضع الليلي" : "ألوان الوضع النهاري";

  const presets = dark ? ThemeManager.nightPresets : ThemeManager.dayPresets;
  const selectedId = isCustom ? "custom" : ThemeManager.findPreset(s.schemeId(dark), dark).id;
  $("schemeList").innerHTML = presets.concat([custom]).map(c => {
    const id = c.isCustom ? "custom" : c.id;
    const edit = c.isCustom ? `<svg class="icon scheme-edit" style="color:${ColorMath.toHex(c.text)}"><use href="#i-edit"/></svg>` : "";
    return `<button class="scheme-item" type="button" role="radio" data-id="${id}" aria-checked="${id === selectedId}" title="${esc(Numerals.apply(c.toolTip))}">`
      + `<span class="scheme-card" style="background:${ColorMath.toHex(c.background)}">`
      + `<span class="scheme-letters" style="color:${ColorMath.toHex(c.text)}">أ ب ج</span>`
      + `<span class="scheme-bar" style="background:${ColorMath.toHex(c.accent)}"></span>${edit}</span>`
      + `<span class="scheme-name">${esc(c.name)}</span></button>`;
  }).join("");
  $("customizeHint").textContent = isCustom ? "(مخصص)" : "";
  updateColorEditor(syncSliders);
}

function targetColor(s) {
  return App.colorTarget === "bg" ? s.background : App.colorTarget === "fg" ? s.text : s.accent;
}

/** Shows the active colors in the custom editor. */
function updateColorEditor(syncSliders) {
  const s = App.settings.activeScheme();
  const c = targetColor(s);
  const hsl = ColorMath.toHsl(c);
  if (syncSliders) {
    if (hsl.s > 0.001) $("hueSlider").value = hsl.h;   // grays have no hue: keep the slider where it is
    $("satSlider").value = hsl.s * 100;
    $("lightSlider").value = hsl.l * 100;
  }
  if (document.activeElement !== $("hexBox")) $("hexBox").value = ColorMath.toHex(c);
  $("currentSwatch").style.background = ColorMath.toHex(c);
  updateSliderTracks();
  document.querySelectorAll("[data-target]").forEach(b => setChecked(b, b.dataset.target === App.colorTarget));

  $("customPreview").style.background = ColorMath.toHex(s.background);
  $("customPreviewBody").style.color = ColorMath.toHex(s.text);
  $("customPreviewHeading").style.color = ColorMath.toHex(ColorMath.ensureContrast(s.accent, s.background, 3.0));
  const ratio = s.contrast;
  $("contrastBadge").style.background = ColorMath.ratingColor(ratio);
  $("contrastBadge").textContent = Numerals.apply("التباين " + ColorMath.formatRatio(ratio) + " · " + ColorMath.rating(ratio));
  $("contrastText").textContent = ratio >= 7 ? "مريح للقراءة الطويلة." : ratio >= 4.5 ? "مقبول، والأفضل 7:1 فأكثر." : "النص صعب القراءة على هذه الخلفية.";
  $("fixContrast").hidden = ratio >= 7;
}

function updateSliderTracks() {
  const h = +$("hueSlider").value, s = +$("satSlider").value / 100, l = +$("lightSlider").value / 100;
  const hs = Math.max(0.55, s), hl = Math.max(0.35, Math.min(0.65, l));
  const hue = [];
  for (let i = 0; i <= 6; i++) hue.push(ColorMath.toHex(ColorMath.fromHsl(i * 60, hs, hl)) + " " + (i / 6 * 100).toFixed(1) + "%");
  // Right to left, as the sliders run (their lowest value is on the right).
  $("hueSlider").style.setProperty("--track", `linear-gradient(to left, ${hue.join(", ")})`);
  $("satSlider").style.setProperty("--track",
    `linear-gradient(to left, ${ColorMath.toHex(ColorMath.fromHsl(h, 0, l))}, ${ColorMath.toHex(ColorMath.fromHsl(h, 1, l))})`);
  $("lightSlider").style.setProperty("--track",
    `linear-gradient(to left, #000000, ${ColorMath.toHex(ColorMath.fromHsl(h, s, 0.5))}, #FFFFFF)`);
}

function showColorDots() {
  const dots = App.colorTarget === "bg" ? BackgroundDots : App.colorTarget === "fg" ? TextDots : AccentDots;
  $("colorDots").innerHTML = dots.map(hex =>
    `<button class="color-dot" type="button" data-hex="${hex}" title="${hex}" aria-label="${hex}"><span style="background:${hex}"></span></button>`).join("");
}

function setTarget(s, c) {
  if (App.colorTarget === "bg") s.background = c;
  else if (App.colorTarget === "fg") s.text = c;
  else s.accent = c;
}

/**
 * Changes the custom colors of the current mode. The first change starts from the selected preset,
 * so the user adjusts what they see rather than starting over.
 */
function editCustom(change, syncSliders) {
  const s = App.settings, dark = s.effectiveDark();
  const custom = s.custom(dark);
  if (s.schemeId(dark) !== "custom") {
    const from = ThemeManager.findPreset(s.schemeId(dark), dark);
    custom.background = from.background;
    custom.text = from.text;
    custom.accent = from.accent;
    s.setSchemeId(dark, "custom");
  }
  change(custom);
  updateColorEditor(syncSliders);
  // Dragging a color slider changes the whole page; apply at most every 70 ms.
  clearTimeout(App.colorTimer);
  App.colorTimer = setTimeout(() => { applyColors(false); saveSoon(); }, 70);
}

function onHslChanged() {
  const c = ColorMath.fromHsl(+$("hueSlider").value, +$("satSlider").value / 100, +$("lightSlider").value / 100);
  editCustom(s => setTarget(s, c), false);
}

function onHexChanged() {
  const t = $("hexBox").value.trim().replace(/^#/, "");
  const c = t.length === 6 ? ColorMath.parseHex(t) : null;
  if (c) editCustom(s => setTarget(s, c), true);
}

function setColorTarget(target) {
  App.colorTarget = target;
  showColorDots();
  updateColorEditor(true);
}

// ====================================================================== about

function showAbout() {
  closeSettings();
  fillAbout();
  $("copyInfoText").textContent = "نسخ المعلومات";
  if (!$("aboutDialog").open) $("aboutDialog").showModal();
  $("aboutDialog").scrollTop = 0;
  $("closeAbout").focus({ preventScroll: true });   // as the Windows window: Enter or Esc closes it
}

function aboutRows() {
  const info = window.BUILD_INFO || { version: "1.0", build: 0, created: "", updated: "" };
  const rows = [
    ["رقم الإصدار", Numerals.apply(info.version)],
    ["رقم البناء", Numerals.n(info.build)],
    ["تاريخ ووقت إنشاء النسخة", Numerals.date(info.created)],
    ["تاريخ ووقت التحديث", Numerals.date(info.updated)],
    ["محتوى النص", ArabicCount.months(SynaxariumData.months.length) + "، " + ArabicCount.days(SynaxariumData.allDays.length)
      + "، " + ArabicCount.events(SynaxariumData.eventCount)],
  ];
  if (SynaxariumData.textChanged) rows.push(["آخر تعديل في النص", Numerals.date(SynaxariumData.textChanged)]);
  return rows;
}

function fillAbout() {
  $("devArabic").textContent = Developer.arabic;
  $("devEnglish").textContent = Developer.english;
  $("devEmail").textContent = Developer.email;
  $("devEmail").href = "mailto:" + Developer.email;
  $("devPhone").textContent = Developer.phone;
  $("devPhone").href = "tel:" + Developer.phone;
  $("aboutInfo").innerHTML = aboutRows().map(([k, v]) => `<span class="k">${esc(k)}</span><span class="v">${esc(v)}</span>`).join("");
  $("aboutSource").textContent = Numerals.arabic ? SourceNote : Numerals.toLatin(SourceNote);
}

function aboutSummary() {
  const lines = ["السنكسار - باللغة العربية", Developer.credit, Developer.arabic, Developer.english,
    "E-mail: " + Developer.email, "Phone: " + Developer.phone];
  for (const [k, v] of aboutRows()) lines.push(k + ": " + v);
  return lines.join("\r\n") + "\r\n";
}

// ====================================================================== input

function onReaderWheel(e) {
  if (!e.ctrlKey) return;
  e.preventDefault();
  // Touchpads send many small steps: change the size once per notch's worth of movement.
  App.wheelDelta += e.deltaY;
  if (Math.abs(App.wheelDelta) < 40) return;
  setFontSize(App.settings.fontSize + (App.wheelDelta < 0 ? 2 : -2));
  App.wheelDelta = 0;
}

function onWindowKeyDown(e) {
  const ctrl = e.ctrlKey || e.metaKey;
  const key = e.key;
  const active = document.activeElement;
  const inSearch = active === $("searchBox");
  const inText = active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA");
  const aboutOpen = $("aboutDialog").open;
  const handled = () => { e.preventDefault(); e.stopPropagation(); };

  if (aboutOpen) return;        // the About window answers Esc and Enter itself
  if (ctrl && (key === "f" || key === "F" || e.code === "KeyF")) { closeSettings(); $("searchBox").focus(); $("searchBox").select(); handled(); }
  // Ctrl+T as in the Windows program where the browser lets it through; Alt+T everywhere.
  else if ((ctrl || e.altKey) && !e.shiftKey && e.code === "KeyT") { goToday(); handled(); }
  else if (key === "F1") { showAbout(); handled(); }
  else if (key === "F3") { $("searchBox").focus(); $("searchBox").select(); handled(); }
  else if (key === "Escape") {
    if (!$("contextMenu").hidden) hideContextMenu();
    else if (settingsOpen()) { closeSettings(); $("settingsButton").focus(); }
    else if ($("sidebar").classList.contains("open")) closeDrawer();
    else if (!$("resultsPanel").hidden) closeResults();
    else if (inSearch && $("searchBox").value) { $("searchBox").value = ""; onSearchInput(); }
    else return;
    handled();
  }
  else if (ctrl && (key === "+" || key === "=" || e.code === "NumpadAdd")) { setFontSize(App.settings.fontSize + 2); handled(); }
  else if (ctrl && (key === "-" || key === "_" || e.code === "NumpadSubtract")) { setFontSize(App.settings.fontSize - 2); handled(); }
  else if (ctrl && (key === "0" || e.code === "Numpad0" || e.code === "Digit0")) { setFontSize(AppSettings.DefaultFontSize); handled(); }
  else if (ctrl && !inText && key === "ArrowLeft") { goNext(); handled(); }
  else if (ctrl && !inText && key === "ArrowRight") { goPrevious(); handled(); }
  // The months: Ctrl+PageDown/PageUp as in the Windows program (browsers keep these for their tabs), and Ctrl+↓/↑.
  else if (ctrl && !inText && (key === "PageDown" || key === "ArrowDown")) { goMonth(1); handled(); }
  else if (ctrl && !inText && (key === "PageUp" || key === "ArrowUp")) { goMonth(-1); handled(); }
  else if (ctrl && !inText && (key === "a" || key === "A") && !settingsOpen()) { selectReader(); handled(); }
}

document.addEventListener("DOMContentLoaded", start);
