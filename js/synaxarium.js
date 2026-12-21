/*
 * The Coptic calendar and the text of the Synaxarium, read from the same file as the Windows program
 * (src\CopticCalendar.cs, src\SynaxariumData.cs):
 *   synaxarium.tsv.gz: "#I key value", "#M month name days", "#D month day", "#S intro|event heading", "#P paragraph"
 * It arrives as base64 in data/synaxarium.js (see tools/build_web.py).
 */
"use strict";

/**
 * The Coptic calendar (سنة الشهداء): twelve months of 30 days and النسيء of 5 days, 6 in a leap year
 * (a year whose number leaves 3 when divided by 4, e.g. 1743). 1 توت 1743 = 11 September 2026.
 * Works through Julian day numbers, so it is right for any year. Dates are local dates at noon.
 */
const CopticCalendar = {
  /** Julian day number of 1 توت of the year 1 (29 August 284 in the Julian calendar). */
  Epoch: 1825030,
  /** Julian day number of 1 January 1970. */
  UnixEpoch: 2440588,
  /** For checking the interface: a fixed "today" (from "?today=2027-03-17" in the address). */
  todayOverride: null,

  isLeap(year) { return year % 4 === 3; },
  daysInMonth(year, month) { return month < 13 ? 30 : CopticCalendar.isLeap(year) ? 6 : 5; },

  jdn(date) {
    return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000) + CopticCalendar.UnixEpoch;
  },

  fromDate(date) {
    const E = CopticCalendar.Epoch, jdn = CopticCalendar.jdn(date);
    const year = Math.floor((4 * (jdn - E) + 1463) / 1461);
    const start = E + 365 * (year - 1) + Math.floor(year / 4);
    const month = Math.floor((jdn - start) / 30) + 1;
    return { year, month, day: jdn - start - 30 * (month - 1) + 1 };
  },

  toDate(year, month, day) {
    const jdn = CopticCalendar.Epoch + 365 * (year - 1) + Math.floor(year / 4) + 30 * (month - 1) + day - 1;
    const u = new Date((jdn - CopticCalendar.UnixEpoch) * 86400000);
    return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate(), 12);
  },

  todayDate() {
    if (CopticCalendar.todayOverride) return new Date(CopticCalendar.todayOverride.getTime());
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), n.getDate(), 12);
  },
  today() { return CopticCalendar.fromDate(CopticCalendar.todayDate()); },
  /** The Coptic year that today falls in. */
  currentYear() { return CopticCalendar.today().year; },

  units: ["", "الأول", "الثاني", "الثالث", "الرابع", "الخامس", "السادس", "السابع", "الثامن", "التاسع", "العاشر"],
  compound: ["", "الحادي", "الثاني", "الثالث", "الرابع", "الخامس", "السادس", "السابع", "الثامن", "التاسع"],

  /** 1 → "الأول", 11 → "الحادي عشر", 21 → "الحادي والعشرون", 30 → "الثلاثون". */
  ordinalMasculine(n) {
    const C = CopticCalendar;
    if (n >= 1 && n <= 10) return C.units[n];
    if (n >= 11 && n <= 19) return C.compound[n - 10] + " عشر";
    if (n === 20) return "العشرون";
    if (n >= 21 && n <= 29) return C.compound[n - 20] + " والعشرون";
    if (n === 30) return "الثلاثون";
    return String(n);
  },
};

/** A Coptic month (1 توت … 13 نسيء). */
class Month {
  constructor(number, name) { this.number = number; this.name = name; this.days = []; }
  get dayCount() { return this.days.length; }
  get eventCount() { return this.days.reduce((n, d) => n + d.eventCount, 0); }
  /** "الشهر الثامن" / "الشهر الصغير" (النسيء). */
  get ordinal() { return this.number === 13 ? "الشهر الصغير" : "الشهر " + CopticCalendar.ordinalMasculine(this.number); }
  /** The Gregorian days the month covers in the current Coptic year, e.g. "١٠ مارس – ٨ أبريل". */
  get gregorianRange() {
    const y = CopticCalendar.currentYear();
    const last = CopticCalendar.daysInMonth(y, this.number);
    return Numerals.dayMonth(CopticCalendar.toDate(y, this.number, 1)) + " – " + Numerals.dayMonth(CopticCalendar.toDate(y, this.number, last));
  }
  get toolTip() {
    return this.ordinal + " من السنة القبطية — " + ArabicCount.days(this.dayCount) + "، " + ArabicCount.events(this.eventCount)
      + "\nيوافق " + this.gregorianRange;
  }
  get isCurrent() { return CopticCalendar.today().month === this.number; }
}

/** A day of the Synaxarium and its events. */
class Day {
  constructor(month, number, globalIndex) { this.month = month; this.number = number; this.globalIndex = globalIndex; this.sections = []; }
  get eventCount() { return this.sections.filter(s => !s.isIntro).length; }
  /** "٨ برمهات" */
  get label() { return Numerals.n(this.number) + " " + this.month.name; }
  /** Only in a leap year: the sixth day of النسيء. */
  get leapOnly() { return this.month.number === 13 && this.number === 6; }
  get isToday() {
    const t = CopticCalendar.today();
    return t.month === this.month.number && t.day === this.number;
  }
  /** The Gregorian date of this day in the current Coptic year (null for 6 النسيء in an ordinary year). */
  get gregorian() {
    const y = CopticCalendar.currentYear();
    if (this.number > CopticCalendar.daysInMonth(y, this.month.number)) return null;
    return CopticCalendar.toDate(y, this.month.number, this.number);
  }
  get toolTip() {
    const g = this.gregorian;
    let s = this.label + (g ? " — يوافق " + Numerals.weekdayDate(g) : " — في السنة الكبيسة فقط");
    const events = this.sections.filter(x => !x.isIntro);
    for (const e of events.slice(0, 4)) s += "\n• " + e.heading;
    if (events.length > 4) s += "\n…";
    return s;
  }
}

/** An event of the day (or the introduction to the month, on its first day). */
class Section {
  constructor(day, index, kind, heading) {
    this.day = day; this.index = index; this.kind = kind; this.heading = heading; this.paragraphs = [];
    this.eventNumber = 0;
  }
  get isIntro() { return this.kind === "intro"; }
  /** What the list of the day's events shows before a heading. */
  get numberText() { return this.isIntro ? "•" : Numerals.n(this.eventNumber); }
  /** What a heading shows: the month's introduction is "عن شهر توت". */
  get shownHeading() { return this.isIntro ? "عن شهر " + this.day.month.name : this.heading; }
  /** The heading (index 0) followed by the paragraphs. */
  get texts() { return [this.shownHeading].concat(this.paragraphs); }
}

const SynaxariumData = {
  months: [],
  allDays: [],
  allSections: [],
  /** When the text of the HTML edition was last changed (yyyy-MM-dd HH:mm), from the data file. */
  textChanged: null,
  indexed: false,

  get eventCount() { return SynaxariumData.allSections.filter(s => !s.isIntro).length; },

  async gunzipBase64(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return await new Response(stream).text();
  },

  /** Loads the text; progress (if given) receives 0-1 now and then. */
  async load(progress) {
    const report = f => { if (progress) progress(f); };
    const text = await SynaxariumData.gunzipBase64(window.SYNAXARIUM_GZ);
    report(0.4);
    await new Promise(r => setTimeout(r, 0));
    const months = [], days = [], sections = [];
    let month = null, day = null, section = null;
    const lines = text.split("\n");
    for (let n = 0; n < lines.length; n++) {
      if (n % 800 === 0 && n > 0) { report(0.4 + 0.6 * n / lines.length); await new Promise(r => setTimeout(r, 0)); }
      const line = lines[n].replace(/\r$/, "");
      if (line.length < 3) continue;
      const tab = line.indexOf("\t");
      const tag = line.slice(0, tab);
      if (tag === "#P") {
        section.paragraphs.push(line.slice(3));
      } else if (tag === "#S") {
        const rest = line.slice(3), t2 = rest.indexOf("\t");
        section = new Section(day, day.sections.length, rest.slice(0, t2), rest.slice(t2 + 1));
        if (!section.isIntro) section.eventNumber = day.eventCount + 1;
        day.sections.push(section);
        sections.push(section);
      } else if (tag === "#D") {
        const p = line.split("\t");
        day = new Day(month, +p[2], days.length);
        month.days.push(day);
        days.push(day);
      } else if (tag === "#M") {
        const p = line.split("\t");
        month = new Month(+p[1], p[2]);
        months.push(month);
      } else if (tag === "#I") {
        const p = line.split("\t");
        if (p[1] === "text-changed") SynaxariumData.textChanged = p[2];
      }
    }
    SynaxariumData.months = months;
    SynaxariumData.allDays = days;
    SynaxariumData.allSections = sections;
    report(1);
  },

  indexSection(s) {
    const texts = s.texts;
    s.normJoined = texts.map(t => ArabicText.normalize(t, true, null));
    s.normWords = texts.map(t => ArabicText.normalize(t, false, null));
  },

  /** Builds the normalized search text once (after start-up, or at the first search). */
  ensureIndex() {
    if (SynaxariumData.indexed) return;
    for (const s of SynaxariumData.allSections) if (s.normWords === undefined) SynaxariumData.indexSection(s);
    Vocabulary.build(SynaxariumData.allSections.flatMap(s => s.texts));
    SynaxariumData.indexed = true;
  },

  /** The same as ensureIndex, in small steps so that the page keeps answering meanwhile. */
  ensureIndexAsync() {
    if (SynaxariumData.indexed) return Promise.resolve();
    if (SynaxariumData.indexing) return SynaxariumData.indexing;
    SynaxariumData.indexing = (async () => {
      const all = SynaxariumData.allSections;
      for (let i = 0; i < all.length; i++) {
        if (all[i].normWords === undefined) SynaxariumData.indexSection(all[i]);
        if (i % 60 === 59) await new Promise(r => setTimeout(r, 0));
        if (SynaxariumData.indexed) return;    // a search finished the work meanwhile
      }
      SynaxariumData.ensureIndex();
    })();
    return SynaxariumData.indexing;
  },

  findDay(month, day) {
    if (month < 1 || month > SynaxariumData.months.length) return null;
    const m = SynaxariumData.months[month - 1];
    return day >= 1 && day <= m.days.length ? m.days[day - 1] : null;
  },

  /** Today's day of the Synaxarium. */
  today() {
    const t = CopticCalendar.today();
    return SynaxariumData.findDay(t.month, t.day) || SynaxariumData.allDays[0];
  },

  previous(d) { const a = SynaxariumData.allDays; return d.globalIndex > 0 ? a[d.globalIndex - 1] : a[a.length - 1]; },
  next(d) { const a = SynaxariumData.allDays; return d.globalIndex < a.length - 1 ? a[d.globalIndex + 1] : a[0]; },
};
