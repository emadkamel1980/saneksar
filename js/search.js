/*
 * Search: the same rules as the Windows program (src\SearchEngine.cs: SearchEngine, DayFinder; src\ArabicText.cs: Vocabulary).
 */
"use strict";

/** Every distinct word of the text, with its spelling as printed, for suggestions. */
const Vocabulary = {
  words: null,       // norm → {norm, count, display}
  bySkeleton: null,  // skeleton → [entry]
  keys: null,

  build(texts) {
    if (Vocabulary.words) return;
    const all = new Map();
    for (const text of texts) {
      let start = -1;
      for (let i = 0; i <= text.length; i++) {
        const c = i < text.length ? text.charCodeAt(i) : 32;
        if (ArabicText.isLetter(c) || ArabicText.isDiacritic(c)) { if (start < 0) start = i; continue; }
        if (start < 0) continue;
        const original = text.slice(start, i);
        start = -1;
        const norm = ArabicText.normalize(original, false, null);
        if (norm.length === 0) continue;
        let e = all.get(norm);
        if (!e) { e = { norm, count: 0, forms: new Map() }; all.set(norm, e); }
        e.count++;
        e.forms.set(original, (e.forms.get(original) || 0) + 1);
      }
    }
    const skel = new Map();
    for (const e of all.values()) {
      let best = null, bestN = -1;
      for (const [form, n] of e.forms) if (n > bestN) { best = form; bestN = n; }
      e.display = best;
      e.forms = null;
      const s = ArabicText.skeleton(e.norm);
      if (s.length === 0) continue;
      if (!skel.has(s)) skel.set(s, []);
      skel.get(s).push(e);
    }
    Vocabulary.keys = [...all.keys()];
    Vocabulary.bySkeleton = skel;
    Vocabulary.words = all;
  },

  contains(variants, wholeWord) {
    for (const v of variants) {
      if (wholeWord) { if (Vocabulary.words.has(v)) return true; continue; }
      for (const k of Vocabulary.keys) if (k.includes(v)) return true;
    }
    return false;
  },

  /** Words of the text spelled like norm apart from ا و ي ء; failing that, words one letter apart. */
  similar(norm, original, max) {
    const s = ArabicText.skeleton(norm);
    const bucket = s.length ? Vocabulary.bySkeleton.get(s) : null;
    let found = [];
    if (bucket) {
      const limit = Math.max(2, Math.floor(norm.length / 3));
      found = bucket
        .map(e => ({ e, d: ArabicText.editDistance(norm, e.norm) }))
        .filter(x => x.d > 0 && x.d <= limit)
        .sort((a, b) => a.d - b.d || b.e.count - a.e.count)
        .slice(0, max)
        .map(x => ({ original, word: x.e.display, count: x.e.count }));
    }
    // Names are spelled in many ways (شنوتة / شنودة).
    if (found.length === 0 && norm.length >= 4) {
      found = [...Vocabulary.words.values()]
        .filter(e => Math.abs(e.norm.length - norm.length) <= 1 && ArabicText.editDistance(norm, e.norm) === 1)
        .sort((a, b) => b.count - a.count)
        .slice(0, max)
        .map(e => ({ original, word: e.display, count: e.count }));
    }
    return found;
  },
};

const SearchScope = { All: "all", Month: "month", Headings: "headings" };

const SearchEngine = {
  /**
   * Every word of the query must appear in the event, its heading or its text (in any order).
   * A query in quotes ("..." or «...») is searched as one exact phrase.
   * Results: [{section, headingSegments, segments}].
   */
  search(o) {
    SynaxariumData.ensureIndex();
    const outcome = { options: o, results: [], terms: [], groups: [], dayCount: 0, tooShort: false, wordsExistApart: false, suggestions: [] };
    // A date ("٨ برمهات", "١٧ مارس") is looked for as written, not as two separate words.
    const isDate = DayFinder.match(o.query).some(m => m.isDate);
    const primary = SearchEngine.parseQuery(o.query, o.wholeWord, isDate);
    if (primary.length === 0 || primary.reduce((n, t) => n + t.length, 0) < 2) {
      outcome.tooShort = true;
      return outcome;
    }
    outcome.groups = primary.map(ArabicText.variants);
    outcome.terms = [...new Set(outcome.groups.flat())].sort((a, b) => b.length - a.length);

    const days = new Set();
    for (const s of SynaxariumData.allSections) {
      if (o.scope === SearchScope.Month && s.day.month !== o.currentMonth) continue;
      const hay = o.wholeWord ? s.normWords : s.normJoined;
      const texts = o.scope === SearchScope.Headings ? 1 : hay.length;
      let all = true;
      for (const group of outcome.groups) {
        let found = false;
        for (let i = 0; i < texts && !found; i++) found = SearchEngine.matchesAny(hay[i], group, o.wholeWord);
        if (!found) { all = false; break; }
      }
      if (!all) continue;

      const result = { section: s, headingSegments: SearchEngine.highlight(s.shownHeading, outcome.terms, o.wholeWord), segments: null };
      let first = -1;
      for (let i = 1; i < texts && first < 0; i++) {
        for (const group of outcome.groups) if (SearchEngine.matchesAny(hay[i], group, o.wholeWord)) { first = i; break; }
      }
      if (first > 0) result.segments = SearchEngine.excerpt(SearchEngine.highlight(s.paragraphs[first - 1], outcome.terms, o.wholeWord), 70, 250);
      else if (s.paragraphs.length > 0) result.segments = SearchEngine.excerpt([{ text: s.paragraphs[0], match: false }], 0, 170);
      outcome.results.push(result);
      days.add(s.day);
    }
    outcome.dayCount = days.size;
    if (outcome.results.length === 0) SearchEngine.addSuggestions(outcome);
    return outcome;
  },

  matchesAny(hay, variants, wholeWord) {
    for (const t of variants) if (SearchEngine.indexOf(hay, t, 0, wholeWord) >= 0) return true;
    return false;
  },

  stripQuotes(q) { return (q || "").replace(/["«»“”]/g, " "); },

  parseQuery(query, wholeWord, asPhrase) {
    let q = ArabicText.cleanQuery(Numerals.toLatin(query || "")).trim();
    let phrase = asPhrase;
    if (q.length >= 2 && ((q[0] === '"' && q[q.length - 1] === '"') || (q[0] === "«" && q[q.length - 1] === "»")
                          || (q[0] === "“" && q[q.length - 1] === "”"))) {
      phrase = true;
      q = q.slice(1, -1);
    }
    const norm = ArabicText.normalize(SearchEngine.stripQuotes(q), !wholeWord, null).trim();
    if (norm.length === 0) return [];
    const terms = phrase ? [norm] : norm.split(" ").filter(t => t.length > 0);
    return [...new Set(terms)].sort((a, b) => b.length - a.length);
  },

  /** For each typed word that the text does not contain, offers the closest words it does. */
  addSuggestions(outcome) {
    let allExist = true;
    const seen = new Set();
    const typed = SearchEngine.stripQuotes(ArabicText.cleanQuery(outcome.options.query)).split(/[ \t\r\n]+/).filter(Boolean);
    for (const raw of typed) {
      const norm = ArabicText.normalize(raw, false, null).trim();
      if (norm.length < 2 || seen.has(norm)) continue;
      seen.add(norm);
      if (Vocabulary.contains(ArabicText.variants(norm), outcome.options.wholeWord)) continue;
      allExist = false;
      for (const s of Vocabulary.similar(norm, raw, 5))
        if (outcome.suggestions.length < 8 && !outcome.suggestions.some(x => x.word === s.word)) outcome.suggestions.push(s);
    }
    outcome.wordsExistApart = allExist && seen.size > 1;
  },

  indexOf(hay, term, start, wholeWord) {
    let i = start;
    while (true) {
      i = hay.indexOf(term, i);
      if (i < 0) return -1;
      if ((!wholeWord || SearchEngine.isBoundary(hay, i, term.length)) && SearchEngine.wholeNumbers(hay, i, term.length)) return i;
      i++;
    }
  },

  isDigit(ch) { return ch !== undefined && /[0-9\u0660-\u0669]/.test(ch); },

  /** A number is found only as a whole number: 8 is not found in 1688, nor 17 in 1728. */
  wholeNumbers(s, start, length) {
    const end = start + length, D = SearchEngine.isDigit;
    if (D(s[start]) && start > 0 && D(s[start - 1])) return false;
    if (D(s[end - 1]) && end < s.length && D(s[end])) return false;
    return true;
  },

  isBoundary(s, start, length) {
    const end = start + length;
    const before = start === 0 || !ArabicText.isWordChar(s[start - 1]);
    const after = end >= s.length || !ArabicText.isWordChar(s[end]);
    return before && after;
  },

  /** Moves the end of a match past the tashkeel of its last letter (a letter and its marks stay together). */
  endWithMarks(s, end) {
    while (end < s.length && (ArabicText.isDiacritic(s.charCodeAt(end)) || ArabicText.isFormatMark(s.charCodeAt(end)))) end++;
    return end;
  },

  /** Splits the original text into plain and matching segments for display: [{text, match}]. */
  highlight(original, terms, wholeWord) {
    if (!terms || terms.length === 0) return [{ text: original, match: false }];
    const map = [];
    const norm = ArabicText.normalize(original, !wholeWord, map);
    const ranges = [];
    for (const t of terms) {
      if (t.length === 0) continue;
      let i = 0;
      while ((i = SearchEngine.indexOf(norm, t, i, wholeWord)) >= 0) {
        ranges.push([map[i], SearchEngine.endWithMarks(original, map[i + t.length - 1] + 1)]);
        i += t.length;
      }
    }
    if (ranges.length === 0) return [{ text: original, match: false }];

    ranges.sort((a, b) => a[0] - b[0]);
    const segments = [];
    let pos = 0, curStart = ranges[0][0], curEnd = ranges[0][1];
    for (let k = 1; k <= ranges.length; k++) {
      if (k < ranges.length && ranges[k][0] <= curEnd) { curEnd = Math.max(curEnd, ranges[k][1]); continue; }
      if (curStart > pos) segments.push({ text: original.slice(pos, curStart), match: false });
      segments.push({ text: original.slice(curStart, curEnd), match: true });
      pos = curEnd;
      if (k < ranges.length) { curStart = ranges[k][0]; curEnd = ranges[k][1]; }
    }
    if (pos < original.length) segments.push({ text: original.slice(pos), match: false });
    return segments;
  },

  /**
   * A passage of at most about total characters that starts a little (before) before the first match,
   * cut at spaces, with "…" where text is left out.
   */
  excerpt(segments, before, total) {
    const full = segments.map(s => s.text).join("");
    if (full.length <= total) return segments;
    let match = 0, pos = 0;
    for (const s of segments) {
      if (s.match) { match = pos; break; }
      pos += s.text.length;
    }
    let start = Math.max(0, match - before);
    if (start > 0) {
      const space = full.indexOf(" ", start);
      start = space >= 0 && space < match ? space + 1 : start;
    }
    let end = Math.min(full.length, start + total);
    if (end < full.length) {
      const space = full.lastIndexOf(" ", end);
      if (space > start + total / 2) end = space;
    }
    const result = [];
    if (start > 0) result.push({ text: "… ", match: false });
    pos = 0;
    for (const s of segments) {
      const a = Math.max(pos, start), b = Math.min(pos + s.text.length, end);
      if (b > a) result.push({ text: s.text.slice(a - pos, b - pos), match: s.match });
      pos += s.text.length;
    }
    if (end < full.length) result.push({ text: " …", match: false });
    return result;
  },
};

/** Finds days by their Coptic or Gregorian date: "٨ برمهات"، "برمهات ٨"، "17 مارس" or a month alone. */
const DayFinder = {
  copticNames: [
    ["توت"],
    ["بابه", "بابة"],
    ["هاتور", "هتور"],
    ["كيهك", "كياك", "كيهاك"],
    ["طوبه", "طوبة"],
    ["أمشير", "امشير"],
    ["برمهات"],
    ["برموده", "برمودة"],
    ["بشنس", "بشنص"],
    ["بؤونه", "بؤونة", "بئونة", "بئونه", "بوونه", "بونه"],
    ["أبيب", "ابيب"],
    ["مسرى", "مسري"],
    ["نسيء", "نسئ", "النسيء", "النسئ", "نسى", "الشهر الصغير"],
  ],
  gregorianNames: [
    ["يناير"], ["فبراير"], ["مارس"], ["أبريل", "ابريل", "إبريل"], ["مايو"], ["يونيو", "يونية"], ["يوليو", "يولية"],
    ["أغسطس", "اغسطس"], ["سبتمبر"], ["أكتوبر", "اكتوبر"], ["نوفمبر"], ["ديسمبر"],
  ],
  coptic: null,
  gregorian: null,

  norm(s) {
    return ArabicText.normalize(ArabicText.cleanQuery(Numerals.toLatin(s || "")), false, null).replace(/\s+/g, " ").trim();
  },

  table(names) {
    const m = new Map();
    names.forEach((list, i) => { for (const n of list) m.set(DayFinder.norm(n), i + 1); });
    return m;
  },

  lookup(table, name) {
    name = name.trim();
    if (name.startsWith("شهر ")) name = name.slice(4).trim();
    return table.get(name) || 0;
  },

  dayFirst: /^(\d{1,2})\s*(?:من\s+)?(?:شهر\s+)?(\D+?)(?:\s+(\d{3,4}))?$/,
  monthFirst: /^(?:شهر\s+)?(\D+?)\s*(\d{1,2})$/,

  /** [{day, isDate, label, toolTip}]: isDate when the text names a day (not only a month): Enter opens it. */
  match(query) {
    const list = [];
    if (!DayFinder.coptic) {
      DayFinder.coptic = DayFinder.table(DayFinder.copticNames);
      DayFinder.gregorian = DayFinder.table(DayFinder.gregorianNames);
    }
    const q = DayFinder.norm(query).replace(/^"+|"+$/g, "");
    if (q.length < 3) return list;

    let name, number = 0;
    let m = DayFinder.dayFirst.exec(q);
    if (m) { number = +m[1]; name = m[2]; }
    else if ((m = DayFinder.monthFirst.exec(q))) { name = m[1]; number = +m[2]; }
    else name = q;

    const month = DayFinder.lookup(DayFinder.coptic, name);
    if (month > 0) {
      const mo = SynaxariumData.months[month - 1];
      if (number === 0) {
        list.push({
          day: mo.days[0], isDate: false, label: "شهر " + mo.name,
          toolTip: "افتح أول شهر " + mo.name + " — " + mo.ordinal + " من السنة القبطية، يوافق " + mo.gregorianRange,
        });
      } else if (number >= 1 && number <= mo.dayCount) {
        const d = mo.days[number - 1];
        const g = d.gregorian;
        list.push({ day: d, isDate: true, label: d.label, toolTip: "افتح سنكسار " + d.label + (g ? " — يوافق " + Numerals.weekdayDate(g) : "") });
      }
      return list;
    }

    const gm = DayFinder.lookup(DayFinder.gregorian, name);
    if (gm > 0 && number >= 1 && number <= 31) {
      // The Gregorian date that falls in the current Coptic year (September to September).
      const startYear = CopticCalendar.toDate(CopticCalendar.currentYear(), 1, 1).getFullYear();
      const year = gm >= 9 ? startYear : startYear + 1;
      if (number > new Date(year, gm, 0).getDate()) return list;
      const date = new Date(year, gm - 1, number, 12);
      const c = CopticCalendar.fromDate(date);
      const d = SynaxariumData.findDay(c.month, c.day);
      if (d) {
        list.push({
          day: d, isDate: true,
          label: Numerals.dayMonth(date) + "  ←  " + d.label,
          toolTip: Numerals.weekdayDate(date) + " يوافق " + d.label + " " + Numerals.n(c.year) + " للشهداء",
        });
      }
    }
    return list;
  },
};
