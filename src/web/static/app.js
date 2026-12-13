/* =========================================================================
 * app.js — שכבת השאלות והתשובות של SlotWise, בדפדפן.
 * The whole client. Vanilla ES2020. No framework, no build step, no CDN.
 *
 * ארכיטקטורה (architecture) בשלוש שורות:
 *   1. אובייקט מצב אחד (``state``). כל שינוי עובר דרך setState().
 *   2. setState() שומר ל-localStorage, מרנדר מחדש, ומזמן solve בהשהיה קצרה.
 *   3. כל בקשה מסומנת במספר רץ; תשובה ישנה שמגיעה באיחור — מושלכת.
 *
 * אבטחה (security): אין בקובץ הזה אף שימוש ב-innerHTML. כל טקסט שמגיע
 * מהידיעון (שמות קורסים, מרצים, הערות) נכנס ל-DOM דרך textContent או
 * setAttribute בלבד, ולכן לא יכול להתפרש כ-HTML.
 *
 * הקובץ הזה מפעיל את ה-DOM ש-``templates/index.html`` מגדיר, לפי חוזה
 * המזהים שכתוב שם. הוא לא בונה מבנה משלו ולא מזריק CSS: אם אלמנט חסר,
 * החלק שתלוי בו פשוט לא מצויר — ושאר העמוד ממשיך לעבוד.
 * ========================================================================= */

(function () {
  "use strict";

  /* =====================================================================
   * 0. נוסח
   * =====================================================================
   * כל הטקסט שהמשתמש/ת רואים מגיע מ-``src/strings.json``. השרת מזרים אותו
   * לעמוד כ-``window.STRINGS`` (ראו ‏index.html), ומכאן קוראים אותו בשתי
   * פונקציות שמחקות בכוונה את ``strings.py`` שבצד השרת — אותו נתיב מנוקד
   * ואותה הצבת ‎{שם}‎, כדי שאותו מפתח ייקרא אותו דבר בשני הצדדים.
   * ===================================================================== */

  var STRINGS = window.STRINGS || {};

  /**
   * ‏?debug=1 מחזיר למסך את מה שנועד למפתח/ת: ספירות, זמני חישוב
   * וספירת הקטלוג. בלעדיו הם יושבים מקופלים תחת "פרטים טכניים".
   */
  var DEBUG = /[?&]debug=1(&|$)/.test(window.location.search);

  /**
   * מפתחות נוסח שלא נמצאו. נאסף כדי שבדיקה בדפדפן תוכל לשאול את העמוד
   * "מה חסר לך", במקום לנחש מהמראה.
   */
  var MISSING_STRINGS = [];

  /**
   * ‏מקור הנוסח לא הגיע בכלל — כלומר ``window.STRINGS`` ריק. זו לא תקלה
   * של מפתח בודד אלא של כל העמוד, והיא מקבלת הודעה משלה כי היא זו
   * שקורית בפועל כששרת ישן עדיין רץ או שהדפדפן מגיש index.html מהמטמון.
   */
  var STRINGS_EMPTY =
    !STRINGS || typeof STRINGS !== "object" || !Object.keys(STRINGS).length;
  if (STRINGS_EMPTY && window.console) {
    window.console.error(
      "[SlotWise] window.STRINGS ריק — אף טקסט בממשק לא ייטען. " +
        "בדרך כלל זה שרת שעלה לפני שהנוסח נוסף (strings.py מחזיק מטמון " +
        "לכל חיי התהליך) או index.html מהמטמון של הדפדפן. " +
        "יש להפעיל מחדש את השרת ולטעון מחדש בלי מטמון."
    );
  }

  /**
   * רושם מפתח חסר: פעם אחת ליומן, ולתוך ``MISSING_STRINGS``.
   *
   * למה בקול רם: עד כאן מפתח חסר יצא כמחרוזת ריקה בחלק מהקריאות וכשם
   * המפתח באחרות, ושתי הצורות נראות על המסך כמו עיצוב — תווית ריקה או
   * המילה "compactness". דף שלם יכול היה להישלח ככה בלי שאיש ישים לב.
   */
  function missingString(path) {
    if (MISSING_STRINGS.indexOf(path) === -1) {
      MISSING_STRINGS.push(path);
      if (window.console) {
        window.console.error("[SlotWise] מפתח נוסח חסר: " + path);
      }
    }
  }

  /**
   * שליפה לפי נתיב מנוקד: ``T("app.header.refresh")``.
   *
   * מפתח חסר **אינו** מוחזר בשקט. הוא נרשם ליומן, נצבר ל-MISSING_STRINGS,
   * ומוחזר מסומן — ``⟦app.header.refresh⟧`` — כדי שייראה על המסך כתקלה
   * ולא כטקסט. ``fallback`` מפורש עדיין מכובד, לשימושים שבהם היעדר ערך
   * הוא מצב לגיטימי.
   */
  function T(path, fallback) {
    var node = STRINGS;
    var parts = String(path).split(".");
    for (var i = 0; i < parts.length; i++) {
      if (!node || typeof node !== "object" || !(parts[i] in node)) {
        node = undefined;
        break;
      }
      node = node[parts[i]];
    }
    if (node === undefined || node === null) {
      if (fallback !== undefined) return fallback;
      missingString(path);
      // \u05D1\u05E4\u05D9\u05EA\u05D5\u05D7 \u05D4\u05EA\u05E7\u05DC\u05D4 \u05D6\u05D5\u05E2\u05E7\u05EA; \u05D1\u05DE\u05E6\u05D1 \u05E8\u05D2\u05D9\u05DC \u05D4\u05D9\u05D0 \u05E0\u05E9\u05D0\u05E8\u05EA \u05D1\u05D9\u05D5\u05DE\u05DF \u05D1\u05DC\u05D1\u05D3. \u05E1\u05D8\u05D5\u05D3\u05E0\u05D8/\u05D9\u05EA
      // \u05E9\u05D1\u05D0\u05D5 \u05DC\u05D1\u05E0\u05D5\u05EA \u05DE\u05E2\u05E8\u05DB\u05EA \u05D0\u05D9\u05E0\u05DD \u05E6\u05E8\u05D9\u05DB\u05D9\u05DD \u05DC\u05E8\u05D0\u05D5\u05EA \u05E9\u05DD \u05E9\u05DC \u05DE\u05E4\u05EA\u05D7 \u05E4\u05E0\u05D9\u05DE\u05D9 \u2014 \u05D6\u05D4 \u05DE\u05D1\u05D4\u05D9\u05DC,
      // \u05D5\u05D0\u05D9\u05DF \u05DC\u05D4\u05DD \u05DE\u05D4 \u05DC\u05E2\u05E9\u05D5\u05EA \u05E2\u05DD \u05D4\u05DE\u05D9\u05D3\u05E2.
      return DEBUG ? "\u27E6" + path + "\u27E7" : "";
    }
    return node;
  }

  /**
   * שליפה + הצבת פרמטרים: ``Tf("app.scrape.refreshing", { count: 6 })``.
   * המשפט נשמר שלם ב-JSON ולא מפוצל לשברים, כדי שמי שעורך נוסח יראה
   * משפט ולא פאזל.
   */
  function Tf(path, params) {
    var text = T(path);
    if (typeof text !== "string") return text;
    if (!params) return text;
    Object.keys(params).forEach(function (key) {
      text = text.split("{" + key + "}").join(String(params[key]));
    });
    return text;
  }

  /* =====================================================================
   * 1. קבועים
   * ===================================================================== */

  /**
   * שם ישן, בכוונה. השם הזה **לא** משתנה עם שינוי שם המוצר ל-SlotWise,
   * משתי סיבות שכל אחת מהן מספיקה:
   *   1. ‏tests/test_recommended_defaults_browser.py קורא בדיוק את המפתח הזה.
   *   2. מפתח חדש פירושו מצב שמור שלא נמצא — כלומר מחיקה שקטה של הקורסים
   *      שנבחרו, הנעיצות, דירוג המרצים וחובות הנוכחות של מי שכבר משתמש/ת.
   * שינוי שלו מחייב מסלול הגירה שקורא את הישן וכותב לחדש, ולא החלפת מחרוזת.
   */
  var STORAGE_KEY = "braude_schedule_builder_v1";

  //: אחרי כמה ימים קטלוג נחשב ישן מספיק כדי לומר עליו משהו.
  //:
  //: לא 24 שעות כמו הסף של המסד הפרטי. קטלוג שנשלח עם התוכנה הוא **אותו
  //: קטלוג** לכל המשתמשים, והוא מתיישן לאט: לוח השעות של סמסטר משתנה
  //: בשוליים אחרי פרסומו. ‏45 יום הם בערך אמצע סמסטר — מספיק זמן כדי
  //: שכדאי לבדוק, ולא כל כך קצר שההודעה תהפוך לרעש קבוע.
  var CATALOG_STALE_DAYS = 45;
  var STORAGE_SCHEMA = 1;

  /**
   * ערכת הצבעים. מפתח נפרד מ-``STORAGE_KEY`` בכוונה: זו העדפת תצוגה ולא
   * חלק מהבחירה הסמסטריאלית, ואיפוס של האחת לא אמור לגרור את השנייה.
   * ‏static/theme.js קורא את אותו מפתח לפני הציור הראשון — שינוי כאן מחייב
   * שינוי גם שם.
   */
  var THEME_KEY = "slotwise_theme";
  var THEME_CHOICES = ["system", "light", "dark"];

  var SOLVE_DEBOUNCE_MS = 150;
  var SEARCH_DEBOUNCE_MS = 250;
  /** כמה שורות קטלוג להביא בכל עיון. מספיק כדי לגלול, מעט מספיק כדי לטעון מיד. */
  var BROWSE_LIMIT = 60;
  var TOAST_MS = 5000;

  /**
   * ‏כפתור "סילבוס" שעל כל כרטיס קורס (docs/SPEC_LINKS.md, Feature 2). כל
   * ‏כתובת סילבוס נבנית ב-``syllabusUrl`` בלבד, מהקבוע הזה בלבד.
   *
   * ‏הקישור הולך לשרת שלנו, לא ישר למכללה: ``/api/syllabus/<code>`` בונה את
   * ‏כתובת ה-PDF משנת הקטלוג ומפנה אליה (‏302) — אלא אם הבדיקה הלילית
   * ‏(scripts/check_syllabi.py) מצאה שהקובץ עוד לא הועלה, ואז הוא מחזיר דף
   * ‏קורס קצר עם קישור לידיעון. השרת עצמו לא פונה למכללה. ‏src/syllabus.py.
   */
  var SYLLABUS_BASE_URL = "/api/syllabus/";

  function syllabusUrl(code) {
    return SYLLABUS_BASE_URL + encodeURIComponent(txt(code));
  }

  /** רזולוציית הרשת השבועית: שורה לכל רבע שעה (כמו בחוזה שב-index.html). */
  var SLOT_MINUTES = 15;
  var GRID_DEFAULT_START = 8 * 60; // 08:00
  var GRID_DEFAULT_END = 20 * 60; // 20:00

  var DAY_LETTERS = T("app.terms.dayLetters", {});
  var DAY_NAMES = T("app.terms.dayNames", {});
  var DAYS = [1, 2, 3, 4, 5, 6];
  var FRIDAY = 6;

  /**
   * סדר תצוגה של סוגי רכיב — זהה ל-models.KIND_ORDER.
   *
   * המחרוזות האלה **אינן** עוברות ל-strings.json למרות שהן מוצגות על המסך:
   * הן מגיעות מהשרת בשדה ``kind`` ומשמשות כאן להשוואה, למיון ולמפתח
   * במפות הנוכחות והנעיצות. עריכת נוסח בקובץ הנוסח הייתה מנתקת בשקט את
   * ההתאמה לנתונים. אותו נימוק תקף לקודי הסמסטר ("א"/"ב"/"קיץ") שלמטה.
   */
  var KIND_ORDER = ["הרצאה", "תרגול", "מעבדה", "פרויקט", 'שו"ת', "אחר"];

  /**
   * ‏המצב "קבוצה מלאה", כפי שהידיעון כותב אותו ב-``status_note``. אותו נימוק
   * כמו KIND_ORDER: זה ערך שמגיע מהשרת ומשמש להשוואה, ולכן הוא כאן ולא ב-
   * strings.json — הנוסח המוצג ("קבוצה מלאה") הוא שם. ‏``status_note`` הוא
   * הטקסט של ה-span האדום של הידיעון, שהפרסר מפריד מהשם (CLAUDE.md,
   * ‏_visible_text); ההשוואה היא על השדה הנקי כולו, לא חיפוש ביטויים בטקסט.
   *
   * ‏רק "מלאה" מסומן על הבלוק ובשורת "ללא מועד קבוע" (DESIGN.md, "Results
   * page", 5, 2026-10-02). שני המצבים האחרים — "מיועד לחוזרים" ו"בקורס זה קיימת
   * רשימת המתנה" — הם מידע ולא סיבה שקבוצה אינה זמינה: הם מופיעים רק בפאנל
   * הפרטים, במילים של הידיעון, בלי נוסח קצר ובלי סימון.
   * ‏tests/test_results_status_browser.py בודק שהערך עדיין מופיע בקטלוג.
   */
  var FULL_STATUS = "הקורס מלא";

  function isFullGroup(rec) {
    return txt(rec && rec.status_note) === FULL_STATUS;
  }

  /**
   * ‏תמרור האזהרה שליד כל "קבוצה מלאה" (DESIGN.md, Tokens, Color, "Warning
   * sign"): משולש צהוב, "!" שחור וקו מתאר שחור דק. הצבעים ב-style.css
   * ‏(‎--warn-sign-*‎), זהים בכל ערכה ובהדפסה. ‏aria-hidden — הטקסט שלידו נושא
   * את המשמעות. אין בו ‎<title>‎ ואין רווח: ה-textContent של מה שמכיל אותו
   * נשאר בדיוק כפי שהיה, והמרווח הוא margin ב-CSS.
   */
  var SVG_NS = "http://www.w3.org/2000/svg";

  function warnSign() {
    var svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "warn-sign");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    [
      ["path", { class: "warn-sign-tri", d: "M8 1.6 15.2 14.4H.8z" }],
      ["path", { class: "warn-sign-mark", d: "M7.05 5.4h1.9l-.4 5H7.45z" }],
      ["circle", { class: "warn-sign-mark", cx: "8", cy: "12.2", r: "1" }],
    ].forEach(function (spec) {
      var node = document.createElementNS(SVG_NS, spec[0]);
      Object.keys(spec[1]).forEach(function (k) {
        node.setAttribute(k, spec[1][k]);
      });
      svg.appendChild(node);
    });
    return svg;
  }

  /**
   * ‏מוסיף את התמרור בתחילת node — בצד הימני ב-RTL, לפני הטקסט. התמרור והמילה
   * ‏הראשונה יושבים יחד ב-span עם nowrap: אחרת השורה נשברה ביניהם, והתמרור נשאר
   * ‏לבד בסוף שורה (נמדד בבלוק של 151px). שאר הטקסט נשבר כרגיל, וה-textContent
   * ‏אינו משתנה — רק מתפצל צומת הטקסט.
   */
  function withWarnSign(node) {
    var join = el("span", { class: "warn-sign-join" }, [warnSign()]);
    var text = document.createTreeWalker(node, NodeFilter.SHOW_TEXT).nextNode();
    if (!text) {
      node.insertBefore(join, node.firstChild);
      return node;
    }
    var word = /^\s*\S+/.exec(text.data);
    if (word && word[0].length < text.data.length) text.splitText(word[0].length);
    text.parentNode.insertBefore(join, text);
    join.appendChild(text);
    return node;
  }

  var TERMS_FALLBACK = [
    { value: "א", label: T("app.terms.fallbackTerms.winter", "") },
    { value: "ב", label: T("app.terms.fallbackTerms.spring", "") },
    { value: "קיץ", label: T("app.terms.fallbackTerms.summer", "") },
  ];

  var YEAR_LABELS = T("app.terms.yearLabels", {});

  /**
   * אילו שלבים אפשר לקפל ביד. שלב 5 (המערכת) אינו ברשימה בכוונה: הוא הפלט,
   * והוא גם היחיד שנשלח למדפסת — שלב מקופל היה מדפיס דף ריק.
   */
  var COLLAPSIBLE_STEPS = ["year", "courses", "days", "lecturers"];

  /**
   * קורסים צמודים — רשת ביטחון בלבד.
   * המקור האמיתי הוא ``tied_with`` שמגיע מהשרת (מתוך curriculum.json);
   * זה נכנס לפעולה רק אם השדה חסר.
   */
  var TIED_FALLBACK = [["61756", "61757", "62027"]];

  var PALETTE_SIZE = 10; // ‏c0..c9, בדיוק כמו הפלטה ב-render.py

  /**
   * שמות עבריים לרכיבי הניקוד. ‏scheduler.py מייצר חמישה קבועים
   * (‏lecturer, days, gaps, compactness, late_finish) ורכיב שישי מותנה
   * (‏soft_conflict, רק כשיש חפיפה מכוונת בפועל). כל מפתח חייב להופיע כאן —
   * מפתח חסר היה דולף למסך בשמו הפנימי, וכך בדיוק "late_finish" הופיע
   * לסטודנט/ית כתווית.
   */
  var BREAKDOWN_HE = T("app.score.breakdown", {});

  /**
   * רכיבי ניקוד שכבר מוצגים כמדידה משלהם בשורת המדדים.
   * ‏"חורים 3:00" (זמן בפועל) ו-"חורים ‎-12" (תרומה לניקוד) הם שני דברים
   * שונים בתכלית שנשאו אותה תווית בדיוק, זה לצד זה. המדידה נשארת על המסך,
   * והתרומה לניקוד עוברת לתיאור של "ניקוד" — שם היא מובנת בהקשר.
   */
  var BREAKDOWN_HAS_OWN_FACT = {
    lecturer: true,
    days: true,
    gaps: true,
  };

  var PHASE_HE = T("app.phases.names", {});

  /* =====================================================================
   * 2. עזרי יסוד
   * ===================================================================== */

  /** כל טקסט שנכנס ל-DOM עובר כאן: null/undefined הופכים למחרוזת ריקה. */
  function txt(value) {
    if (value === null || value === undefined) return "";
    return String(value);
  }

  function num(value, fallback) {
    var n = typeof value === "number" ? value : parseFloat(value);
    return isFinite(n) ? n : fallback;
  }

  function clamp(n, lo, hi) {
    return Math.min(hi, Math.max(lo, n));
  }

  /** "08:30" / 510 -> 510 דקות מחצות. */
  function toMinutes(value) {
    if (typeof value === "number" && isFinite(value)) return Math.round(value);
    var s = txt(value).trim();
    var m = /^(\d{1,2}):(\d{2})$/.exec(s);
    if (m) return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
    var n = parseFloat(s);
    return isFinite(n) ? Math.round(n) : 0;
  }

  /** 510 -> "08:30". */
  function fmtTime(minutes) {
    var m = toMinutes(minutes);
    var h = Math.floor(m / 60);
    var mm = m % 60;
    return (h < 10 ? "0" : "") + h + ":" + (mm < 10 ? "0" : "") + mm;
  }

  /**
   * משך כטקסט אחד לכל המסך: ‏"3:00 שעות".
   *
   * ‏fmtSpan מחזיר "3:00" בלבד, וזה מספר בלי יחידה — ליד "19:50" של שעת
   * הסיום אי אפשר לדעת מי מהם משך ומי שעה ביום. היחידה נוספת כאן, פעם
   * אחת, וכל מקום שמציג משך עובר דרך הפונקציה הזאת.
   */
  function fmtDuration(minutes) {
    return Tf("app.schedule.duration", { span: fmtSpan(minutes) });
  }

  /** 410 -> "6:50". */
  function fmtSpan(minutes) {
    var m = Math.max(0, Math.round(num(minutes, 0)));
    var h = Math.floor(m / 60);
    var mm = m % 60;
    return h + ":" + (mm < 10 ? "0" : "") + mm;
  }

  /** מספר "יפה": 19 ולא 19.0, אבל 2.5 נשאר 2.5. */
  function fmtNumber(value) {
    var n = num(value, 0);
    var rounded = Math.round(n * 10) / 10;
    return String(rounded);
  }

  function dayLetter(day) {
    return DAY_LETTERS[day] || "?";
  }

  function dayName(day) {
    return DAY_NAMES[day] || "";
  }

  /**
   * CRC32 — אותו אלגוריתם ש-``render.py`` משתמש בו למיפוי צבעים,
   * כדי שאותו קורס יקבל את אותו גוון גם בדפדפן וגם בקובץ ה-HTML שנוצר במסוף.
   */
  var CRC_TABLE = (function () {
    var table = new Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(str) {
    var c = 0xffffffff;
    var s = txt(str);
    for (var i = 0; i < s.length; i++) {
      var code = s.charCodeAt(i);
      // הקודים הם ספרות ASCII; בכל זאת מקודדים UTF-8 כדי להתאים ל-Python.
      var bytes =
        code < 0x80
          ? [code]
          : code < 0x800
          ? [0xc0 | (code >> 6), 0x80 | (code & 0x3f)]
          : [0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f)];
      for (var b = 0; b < bytes.length; b++) {
        c = CRC_TABLE[(c ^ bytes[b]) & 0xff] ^ (c >>> 8);
      }
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  /**
   * ‏{קוד קורס: אינדקס צבע} — העתק מדויק של ``render.build_color_map``:
   * ‏crc32 לבחירה ראשונית, ואז "דילוג" לגוון הפנוי הבא לפי סדר קודים ממוין.
   */
  function buildColorMap(codes) {
    var sorted = uniq(codes.map(txt)).sort();
    var used = Object.create(null);
    var usedCount = 0;
    var map = Object.create(null);
    sorted.forEach(function (code) {
      var idx = crc32(code.trim()) % PALETTE_SIZE;
      if (usedCount < PALETTE_SIZE) {
        for (var step = 0; step < PALETTE_SIZE; step++) {
          var candidate = (idx + step) % PALETTE_SIZE;
          if (!used[candidate]) {
            idx = candidate;
            break;
          }
        }
      }
      map[code] = idx;
      if (!used[idx]) {
        used[idx] = true;
        usedCount++;
      }
    });
    return map;
  }

  /** גיל בעברית, ניטרלי מגדרית. נכנס לפעולה רק כשהשרת לא שלח טקסט משלו. */
  function agoHebrew(isoOrEpoch) {
    var t = null;
    if (typeof isoOrEpoch === "number" && isFinite(isoOrEpoch)) {
      t = isoOrEpoch > 1e12 ? isoOrEpoch : isoOrEpoch * 1000;
    } else if (isoOrEpoch) {
      var parsed = Date.parse(txt(isoOrEpoch));
      if (!isNaN(parsed)) t = parsed;
    }
    if (t === null) return "";
    var secs = Math.max(0, (Date.now() - t) / 1000);
    if (secs < 60) return T("app.age.lessThanMinute", "");
    var mins = Math.floor(secs / 60);
    if (mins < 60)
      return mins === 1
        ? T("app.age.oneMinute", "")
        : Tf("app.age.minutes", { count: mins });
    var hours = Math.floor(mins / 60);
    if (hours < 24)
      return hours === 1
        ? T("app.age.oneHour", "")
        : Tf("app.age.hours", { count: hours });
    var days = Math.floor(hours / 24);
    if (days === 1) return T("app.age.oneDay", "");
    if (days < 30) return Tf("app.age.days", { count: days });
    var months = Math.floor(days / 30);
    return months === 1
      ? T("app.age.oneMonth", "")
      : Tf("app.age.months", { count: months });
  }

  /** בניית אלמנט. כל טקסט עובר דרך textContent — לעולם לא innerHTML. */
  function el(tag, opts, kids) {
    var node = document.createElement(tag);
    opts = opts || {};
    if (opts.class) node.className = opts.class;
    if (opts.text !== undefined && opts.text !== null) {
      node.textContent = txt(opts.text);
    }
    if (opts.attrs) {
      Object.keys(opts.attrs).forEach(function (k) {
        var v = opts.attrs[k];
        if (v !== null && v !== undefined && v !== false && v !== "") {
          node.setAttribute(k, txt(v));
        }
      });
    }
    if (opts.data) {
      Object.keys(opts.data).forEach(function (k) {
        var v = opts.data[k];
        if (v !== null && v !== undefined) node.dataset[k] = txt(v);
      });
    }
    if (opts.style) {
      Object.keys(opts.style).forEach(function (k) {
        node.style.setProperty(k, opts.style[k]);
      });
    }
    if (opts.on) {
      Object.keys(opts.on).forEach(function (k) {
        node.addEventListener(k, opts.on[k]);
      });
    }
    (kids || []).forEach(function (kid) {
      if (kid) node.appendChild(kid);
    });
    return node;
  }

  function clear(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  function setText(node, value) {
    if (node) node.textContent = txt(value);
  }

  function setHidden(node, hidden) {
    if (node) node.hidden = !!hidden; // ‏[hidden] מטופל ב-CSS, בלי style.display
  }

  /** תווית הצפה. ריק = **מסירים** את המאפיין, ולא ``title=""``: תווית
   *  ריקה עדיין נחשבת תווית, וחלק מהקוראים הקוליים מכריזים עליה. */
  function setTitle(node, value) {
    if (!node) return;
    var text = txt(value);
    if (text) node.setAttribute("title", text);
    else node.removeAttribute("title");
  }

  function setClass(node, name, on) {
    if (!node) return;
    var parts = txt(node.className).split(/\s+/).filter(Boolean);
    var i = parts.indexOf(name);
    if (on && i === -1) parts.push(name);
    if (!on && i !== -1) parts.splice(i, 1);
    node.className = parts.join(" ");
  }

  /**
   * ‏הלחיצה שבתהליך: ‏pointerdown, או רווח על פקד, שעוד לא שוחררו. כל עוד
   * ‏היא קיימת ‏rebuild() לא מחליף את המכולה שמכילה אותה (‏deferred = דולגה
   * ‏בנייה, ו-render() יחזור אחרי השחרור). ‏timer: רשת ביטחון לשחרור שלא הגיע.
   */
  var press = { target: null, deferred: false, timer: 0 };
  //: ‏לחיצה ארוכה מזה כבר אינה לחיצה; מעבר לה המסך חוזר להתעדכן.
  var PRESS_HOLD_MAX_MS = 3000;

  /**
   * בנייה מחדש של מכולה תוך שמירת הפוקוס.
   * לכל פקד אינטראקטיבי יש data-fk ייחודי; אחרי הבנייה מחזירים אליו פוקוס.
   */
  function rebuild(container, build) {
    if (!container) return;
    // ‏לחיצה שעוד לא שוחררה בתוך המכולה: בנייה עכשיו מחליפה את הצומת שנלחץ,
    // ‏והדפדפן לא שולח click כשהלחיצה והשחרור נפלו על צמתים שונים. הלחיצה
    // ‏נבלעת בשקט. ‏render() חוזר כשהיא משתחררת (wirePressGuard).
    if (press.target && container.contains && container.contains(press.target)) {
      press.deferred = true;
      return;
    }
    var key = null;
    var active = document.activeElement;
    if (active && container.contains && container.contains(active)) {
      key = active.dataset ? active.dataset.fk || null : null;
    }
    // ‏מכולה ריקה מקצרת את העמוד, והדפדפן מצמיד את הגלילה ל-0 ונשאר שם גם
    // ‏אחרי הבנייה (Scroll behaviour, 3). הגובה נשמר עד שהתוכן חוזר.
    container.style.minHeight = container.offsetHeight + "px";
    clear(container);
    build(container);
    container.style.minHeight = "";
    if (!key) return;
    var candidates = container.querySelectorAll("[data-fk]");
    for (var i = 0; i < candidates.length; i++) {
      if (candidates[i].dataset.fk === key) {
        try {
          candidates[i].focus();
        } catch (e) {
          /* פוקוס נכשל — לא סיבה להפיל רינדור */
        }
        return;
      }
    }
  }

  /** רשימה מנורמלת: מערך, או אובייקט {code: rec}, או null. */
  function asList(value, keyField) {
    if (Array.isArray(value)) return value.slice();
    if (value && typeof value === "object") {
      return Object.keys(value).map(function (k) {
        var rec = value[k];
        if (rec && typeof rec === "object") {
          var copy = Object.assign({}, rec);
          if (keyField && copy[keyField] === undefined) copy[keyField] = k;
          return copy;
        }
        var made = {};
        if (keyField) made[keyField] = k;
        made.value = rec;
        return made;
      });
    }
    return [];
  }

  /** שולף רשימה מהתשובה, לא משנה באיזה שדה השרת שם אותה. */
  function pickList(data, names, keyField) {
    if (!data) return [];
    for (var i = 0; i < names.length; i++) {
      var v = data[names[i]];
      if (v !== undefined && v !== null) return asList(v, keyField);
    }
    return Array.isArray(data) ? data.slice() : [];
  }

  function deepCopy(value) {
    try {
      return JSON.parse(JSON.stringify(value));
    } catch (e) {
      return value;
    }
  }

  function uniq(list) {
    var seen = Object.create(null);
    var out = [];
    list.forEach(function (item) {
      var k = txt(item);
      if (!seen[k]) {
        seen[k] = true;
        out.push(item);
      }
    });
    return out;
  }

  function byId(id) {
    return document.getElementById(id);
  }

  /** ‏"קורס אחד" / "3 קורסים" — ניטרלי מגדרית, כמו שאר הטקסטים. */
  function coursesHe(n) {
    var count = Math.max(0, Math.round(num(n, 0)));
    return count === 1
      ? T("app.age.oneCourse", "")
      : Tf("app.age.manyCourses", { count: count });
  }

  /** ‏"קורס אחד ... אינו מעודכן" מול "3 קורסים ... אינם מעודכנים". */
  function notUpdatedHe(n, middle) {
    var count = Math.max(0, Math.round(num(n, 0)));
    return Tf(count === 1 ? "app.age.notUpdatedOne" : "app.age.notUpdatedMany", {
      courses: coursesHe(count),
      middle: txt(middle),
    });
  }

  /* =====================================================================
   * 3. מצב + שמירה מקומית
   * ===================================================================== */

  function defaultState() {
    return {
      schema: STORAGE_SCHEMA,
      // ‏זהות, לא העדפה: מי הסטודנט/ית. אין לזה ברירת מחדל סבירה, כי
      // ‏האפליקציה אינה יודעת. ‏null / "" פירושם "עוד לא נבחר", וכל השלבים
      // שאחריהם נעולים עד שיש שלושתם — ראו identityChosen().
      studyYear: null, // שנה בתוכנית (1..4), או null כשעוד לא נבחרה
      term: "", // סמסטר בידיעון: א / ב / קיץ, או "" כשעוד לא נבחר
      semester: "5", // סמסטר בתוכנית הלימודים (1..8), "" אם אין
      academicYear: "", // שנה"ל (למשל תשפ"ז) — מגיע מהשרת
      codes: [], // קודי הקורסים שנבחרו, לפי סדר הוספה
      // מקור הבחירה. ‏codes נשאר מקור האמת היחיד לציור; שלושת אלה רק זוכרים
      // *מי* סימן כל קורס, כדי שהחלפת שנה/סמסטר תחליף את ההמלצה בלי לגעת
      // במה שנבחר ידנית, וכדי שביטול ידני של קורס מומלץ לא יבוטל על ידי
      // משיכה מאוחרת של אותה רשימה.
      autoSemester: "", // הסמסטר שההמלצה שלו מוחלת כרגע. "" = אין המלצה מוחלת
      // והמסלול שלו. מספר הסמסטר לבדו אינו מזהה המלצה: החלפת מסלול אינה
      // משנה אותו, וסטודנט/ית שעברו מהנדסת תוכנה לאזרחית נשארו עם רשימת
      // התוכנה מסומנת מתחת לקורסי האזרחית.
      autoProgram: "",
      // ‏ומועד הכניסה שלו. אותו מספר סמסטר מציין קורסים אחרים בכל מועד,
      // ולכן מסלול+סמסטר לבדם אינם מזהים המלצה במסלול עם מועדי כניסה.
      autoIntake: "",
      // ‏וההתמחות+המסלול שלו: בחירה אחרת מחליפה את רשימת ההמלצה.
      autoTrack: "",
      autoCodes: [], // מה שסומן אוטומטית עבור autoSemester
      manualCodes: [], // מה שנוסף ידנית (חיפוש/קטלוג/בחירה) — שורד החלפת סמסטר
      autoDropped: [], // קורסים מומלצים שבוטלו ידנית — לא לסמן שוב
      // האם כבר קבענו מקור לכל קוד שנבחר. ‏autoSemester ריק אינו סימן טוב
      // מספיק לשאלה הזאת: הוא ריק גם לפני ההחלה הראשונה וגם אחרי מעבר
      // לקיץ, ובלי הבחנה ביניהם חזרה מקיץ הייתה מסמנת את כל ההמלצה
      // כ"בוטלה" ומשאירה את הרשימה ריקה.
      provenanceReady: false,
      known: {}, // מטמון שמות/נ"ז: {code: {name, credits, semester}}
      // ‏null = עוד לא נבחר יעד. הפותר מקבל 6, שהוא קנס אפס — "בלי
      // העדפה" הוא מצב אמיתי, לא ניחוש של 4 שמעניש מערכות בנות 5 ימים.
      targetDays: null,
      forbidFriday: false,
      // {code: {kind: האם יש חובת נוכחות}} — מפתח חסר פירושו חובה, בדיוק כמו בשרת.
      attendance: {},
      // מתג כללי: לאפשר חפיפה כשלפחות צד אחד בלי חובת נוכחות. כבוי כברירת מחדל.
      // תמיד true: אין מתג נפרד "לאפשר חפיפות" שאפשר לשכוח להדליק, וזו
      // בדיוק התקלה שדווחה. מי שלא רוצה חפיפות עונה ``overlaps: "none"``
      // למטה, ו-buildSolveBody שולח false בלי לגעת בשדה הזה.
      allowSoftConflicts: true,
      // ‏"האם לאפשר חפיפה?" — תשובה אחת לכל הקורסים. ‏null = טרם נענתה,
      // ‏"allow" = כן (ומתגי חובת הנוכחות קובעים, כמו תמיד), ‏"none" = לא:
      // ‏allow_soft_conflicts נשלח false, ומתגי חובת הנוכחות בשלב 4 מושבתים.
      // הפקד היחיד הוא ‎#overlap-ask‎ מתחת לתיבת החפיפות (renderOverlapAsk).
      overlaps: null,
      // המסלול שנבחר בשלב 1. ‏rec.pdf הוא פרק הנדסת תוכנה בלבד, ולכן רשימת
      // הקורסים של שלב 2 רלוונטית רק למי שלומד/ת אותו. לכל השאר — הקטלוג.
      program: "",
      // מועד הכניסה, למסלול שהשנתון מדפיס לו תוכנית לכל מועד. ריק לכל
      // מסלול אחר, ושם גם התיבה עצמה מוסתרת. ‏**זה חלק מהזהות**: מספר
      // הסמסטר מציין דבר אחר בכל מועד, ולכן בלי בחירה כאן אין למסלול
      // תוכנית ולא לוח סמסטרים.
      intake: "",
      // ‏ההתמחות, מסלול ההתמחות (סוג תכן הנדסי / התנסות מעשית) וההתמחות
      // המשנית — רק למסלול שיש לו אותם, ורק מהסמסטר שהתוכנית בוחרת בו
      // (``specialization`` ברשימת ``programs``). ריק = לא נבחר.
      specialization: "",
      route: "",
      secondarySpecialization: "",
      earliest: null, // דקות מחצות, או null
      latest: null,
      blocked: [], // [[יום, התחלה, סוף], ...]
      // ‏נעיצות שנשמרו לפני 2026-10-09. אין עוד נעיצה: ``migratePins`` הופך כל
      // אחת לדירוג 1 ומרוקן את השדה. הוא נשאר ריק ולא נמחק, כדי שמצב ישן
      // וחדש ייקראו באותה צורה.
      pinned: {}, // {code: {kind: group_id}}
      // ‏{code: {kind: [שם מרצה, ...]}} — דירוג לכל סוג בנפרד. רשימה שטוחה
      // ‏{code: [...]} מלפני השינוי נשארת כפי שנשמרה (ראי ``rankingFor``).
      ranked: {},
      topN: 5,
      activeSchedule: 0,
      // ‏אילו שלבים הסטודנט/ית אישרו ב"המשך": {מפתח שלב: true}. ‏DESIGN.md,
      // ‏"Completion is remembered" (2026-10-05): שדה חדש תחת אותו
      // ‏STORAGE_KEY. ערכים תקינים לבדם לעולם אינם משלימים שלב.
      completed: {},
    };
  }

  var state = defaultState();

  /** מה שלא נשמר בין רענונים: תשובות שרת, סטטוס, שגיאות. */
  var runtime = {
    // ‏שלב 6 של העיצוב: מיון החלופות ("fit" = סדר השרת), הקורס שמודגש
    // מהמקרא בלחיצה (טלפון), והשיעור שפרטיו פתוחים — לפי מפתח שיעור, כדי
    // שהבחירה תעבור עם השיעור כשמחליפים חלופה. כולם בזיכרון בלבד.
    altSort: "fit",
    legendPinned: "",
    legendHover: "",
    detailEl: null,
    detailSig: "",
    // ‏איזו חלופה הרשת מציגה, ומאיזו תשובה של השרת — כדי לדעת אם הציור
    // הבא הוא החלפת חלופה (שזזה) או חישוב חדש (שמצויר במקום).
    gridShown: { solve: null, idx: -1 },
    // שלב 4: הקורס הפתוח באקורדיון (null = ברירת מחדל, "" = הכול סגור),
    // אילו ⓘ פתוחים, האם גלולת "ללא חובת נוכחות" פתוחה, והדירוג האחרון.
    openCourse: null,
    attInfoOpen: {},
    attOffOpen: false,
    popRank: null,
    restored: false,
    ready: false,
    bootstrap: null,
    bootstrapError: null,
    semesterCourses: [],
    // ‏למי שייכת הרשימה: סמסטר|מסלול|מועד|התמחות — כדי לא לספור בשבב של
    // ‏שלב 1 רשימה של בחירה קודמת בזמן שהחדשה עוד בדרך.
    semesterCoursesFor: "",
    // ‏``semester_notes`` מהשרת: {placed: [...], anywhere: [...]}.
    semesterNotes: null,
    semesterError: null,
    catalogQuery: "",
    catalogResults: [],
    catalogError: null,
    catalogBusy: false,
    // ‏התוצאה שהחצים סימנו בשדה החיפוש (‏-1: אף אחת), ולאיזה חיפוש היא שייכת.
    searchActive: -1,
    searchActiveQuery: "",
    // ‏features.fetch_on_demand מ-/api/bootstrap: האם לשרת הזה מותר בכלל
    // לפנות לידיעון. ‏false הוא המצב המאורח — שם כל הנתונים באים מהקטלוג
    // שנבנה בלילה, ולכן "ניסיון חוזר מהידיעון" הוא כפתור שאין מאחוריו
    // רשת. ברירת המחדל ``true`` שומרת על ההתנהגות המקומית עד שהשרת עונה.
    canFetch: true,
    // ‏SPEC §4 — מצב קטלוג. תוכנית הלימודים היא העשרה, לא תנאי: כשאין ממנה
    // קורסים, שלב 2 עובר לעיון בקטלוג המלא במקום להישאר מסך ריק בלי הסבר.
    curriculumAvailable: null, // מ-/api/bootstrap. null = השרת לא אמר
    programs: [], // רשימת המסלולים מ-/api/bootstrap
    // קבוצות קורסי הבחירה של המסלול, מ-/api/program/electives.
    // null = עוד לא נשאל; available:false = אין מה להציג, ומסתירים.
    electives: null,
    electivesFor: "",
    electivesBusy: false,
    semesterCurriculumAvailable: null, // מ-/api/semester/<n>/courses
    // כמה קורסים יש בקטלוג שנמשך. ‏null = השרת עוד לא ענה, 0 = הקטלוג באמת
    // ריק (התקנה טרייה). בשני המקרים אסור להסיק מ-``offered: false`` שקורס
    // אינו נפתח — אין נתונים, וזה לא אותו דבר.
    semesterCatalogCount: null,
    // ‏false = הנ"ז שחולצה מהשנתון אינה שווה לסה"כ שהשנתון מדפיס.
    // ‏null = אין בדיקה כזאת לתוכנית הזאת.
    semesterReconciles: null,
    // הסמסטר שהבחירה השמורה שייכת לו, כפי שנקרא ב-boot. ריק = אין מצב שמור.
    adoptSemester: "",
    // ‏limits.max_codes מהשרת. חורגים ממנו ⇒ כל /api/courses ו-/api/solve
    // מחזירים 400 והאפליקציה נראית שבורה לגמרי, ולכן ההמלצה נחתכת מראש.
    maxCodes: 0,
    semesterBusy: false,
    semesterFetched: false, // האם כבר יש תשובה על רשימת הסמסטר
    browseQuery: "",
    browseResults: [],
    browseTotal: null,
    browseError: null,
    browseBusy: false,
    browseLoaded: false,
    browseFor: "", // ‏"מסלול|מועד" שהעיון האחרון נטען בשבילו (planKey)
    courses: [],
    notOffered: [],
    coursesError: null,
    coursesBusy: false,
    solve: null,
    solveError: null,
    solveBusy: false,
    solveAbort: null,       // ‏AbortController של החישוב הרץ
    solveCancelled: false,  // בוטל ביודעין — לא תקלה
    // ‏429 של מגן הקצב (‏rate_limit.py): השגיאה מוצגת כאזהרה ולא כתקלה.
    solveRateLimited: false,
    coursesRateLimited: false,
    // גיל הקטלוג מ-/api/catalog/meta. ‏null = עוד לא נטען, או שאין קטלוג.
    catalogMeta: null,
    // ההיפוך של הוויתור האחרון — ממוקד, לא צילום מצב. ראי undoRelaxation.
    lastRelax: null,
    // ‏"הוספת יום" (השורה שמתחת לשבבי הנתונים): האם ה-ⓘ פתוח, הביטול
    // ‏{old, to, key}, מה שהיה על הרשת לפני הלחיצה {from, before, hits}, ומתי
    // ‏הגלולה קפצה.
    dayWhyOpen: false,
    // ‏מתי הופיע הכפתור לראשונה בעמוד הזה (לקפיצה היחידה), או 0.
    dayAddSeen: 0,
    dayUndo: null,
    dayMotion: null,
    hitsPop: null,
    colors: Object.create(null),
    dismissed: Object.create(null),
    // ‏האם המשתמש/ת כבר נגעו במשהו בעמוד. הקיפול האוטומטי פועל רק לפני
    // הנגיעה הראשונה: שלב שנסגר מתחת לאצבע באמצע עבודה הוא הפרעה, לא עזרה.
    userActed: false,
    // ‏הסרגל התחתון (צר): האם כפתור הבנייה שבעמוד, או התוצאה, על המסך.
    // ‏‎true‎ עד שה-IntersectionObserver עונה — עד אז הסרגל אינו מופיע.
    buildRowSeen: true,
    resultsSeen: true,
    // ‏רגע הנחיתה (DESIGN.md, Scroll behaviour, 6): האם המערכת הבאה שתוצג
    // ‏מתשובה חדשה של השרת נוחתת. ‏true בטעינה, אחרי "בנה מערכות", ואחרי
    // ‏שלא הייתה מערכת להציג.
    landPending: true,
    // ‏השלב שנפתח ב"שינוי" — ‏null פירושו "השלב הראשון שעוד לא הושלם".
    // ‏לא נשמר: מי שחוזר/ת לעמוד רואה את השלבים שהשלים/ה מקופלים.
    openStep: null,
    // ‏מצב הזרימה מהציור האחרון: {open, frontier, status: {מפתח: ...}}.
    stepFlow: null,
    // איזה ‏<details> בתוך באנר פתוח כרגע, לפי מפתח הבאנר.
    // ‏renderBanners בונה את #banners מחדש בכל ציור — וגם כל שתי שניות בזמן
    // רענון — ולכן מצב "פתוח" של אלמנט חייב לחיות כאן ולא ב-DOM, אחרת הרשימה
    // נסגרת מתחת לאצבע בכל סיבוב.
    bannerOpen: Object.create(null),
    // ‏SPEC_V2 §1 — משיכה לפי דרישה: קודים שנמשכים ממש עכשיו, והמקור שחזר לכל קוד.
    fetching: Object.create(null),
    sources: Object.create(null),
    fetchSkipped: [],
    // ‏attendance_info מהשרת: {קוד: {סוג: {required, from_yedion, note, source, text}}}
    attendanceInfo: Object.create(null),
    // ‏ה-attendance של הבקשה האחרונה ל-/api/solve, כ-JSON; ‏null = טרם נשלחה.
    solvedAttendance: null,
  };

  function saveState() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      /* חלון פרטי / אחסון חסום — האפליקציה חייבת להמשיך לעבוד */
    }
  }

  function loadState() {
    var raw = null;
    try {
      raw = window.localStorage.getItem(STORAGE_KEY);
    } catch (e) {
      return false;
    }
    if (!raw) return false;
    var parsed = null;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      return false;
    }
    if (!parsed || typeof parsed !== "object") return false;
    if (num(parsed.schema, 0) !== STORAGE_SCHEMA) return false;

    var base = defaultState();
    Object.keys(base).forEach(function (k) {
      if (parsed[k] !== undefined && parsed[k] !== null) base[k] = parsed[k];
    });
    if (!Array.isArray(base.codes)) base.codes = [];
    base.codes = uniq(base.codes.map(txt).filter(Boolean));
    // ‏STORAGE_SCHEMA לא עולה בגלל השדות האלה: ההשוואה ב-loadState היא שוויון
    // מוחלט בלי מסלול הגירה, והעלאה הייתה מוחקת לכל משתמש קיים את הנעיצות,
    // דירוג המרצים, החלונות החסומים וחובות הנוכחות. הוספת שדות אינה דורשת זאת.
    base.autoSemester = txt(base.autoSemester);
    base.autoProgram = txt(base.autoProgram);
    base.autoIntake = txt(base.autoIntake);
    base.autoTrack = txt(base.autoTrack);
    base.specialization = txt(base.specialization);
    base.route = txt(base.route);
    base.secondarySpecialization = txt(base.secondarySpecialization);
    ["autoCodes", "manualCodes", "autoDropped"].forEach(function (k) {
      if (!Array.isArray(base[k])) base[k] = [];
      base[k] = uniq(base[k].map(txt).filter(Boolean));
    });
    // מצב שנשמר לפני שהשדות האלה היו קיימים מגיע בלי הדגל, ולכן בלי מקור
    // ידוע לקודים שבו — בדיוק המקרה שהאימוץ ב-applyRecommendedDefaults נועד לו.
    base.provenanceReady = base.provenanceReady === true;
    // ‏הגירה ממצב שנשמר כשהסימון היה אוטומטי. שם ``codes`` הוא מה שהיה
    // מסומן ו-``manualCodes`` ריק, כי ההבחנה אז הייתה בין "המערכת סימנה"
    // ל"היא הוסיפה". מרגע שאין סימון אוטומטי כל מה שמסומן הוא שלה, ובלי
    // השורה הזאת ``applyRecommendedDefaults`` היה כותב ``codes: manual``
    // ומוחק לסטודנט/ית קיימת את כל הבחירה בטעינה הראשונה אחרי השדרוג.
    if (base.codes.length && !base.manualCodes.length) {
      base.manualCodes = base.codes.slice();
    }
    if (!base.known || typeof base.known !== "object") base.known = {};
    if (!base.pinned || typeof base.pinned !== "object") base.pinned = {};
    if (!base.ranked || typeof base.ranked !== "object") base.ranked = {};
    if (!base.attendance || typeof base.attendance !== "object") base.attendance = {};
    if (!base.completed || typeof base.completed !== "object") base.completed = {};
    base.allowSoftConflicts = true;  // גם מצב ישן שנשמר ב-localStorage מיושר
    if (base.overlaps !== "allow" && base.overlaps !== "none") base.overlaps = null;
    if (!Array.isArray(base.blocked)) base.blocked = [];
    base.targetDays =
      base.targetDays === null || base.targetDays === undefined
        ? null
        : clamp(Math.round(num(base.targetDays, 4)), 2, 6);
    base.topN = clamp(Math.round(num(base.topN, 5)), 1, 20);
    // ‏null שורד: הוא "עוד לא נבחרה שנה", ולא ערך פגום. ‏clamp אל 3 היה
    // ממציא זהות למי שלא בחר/ה — בדיוק מה שהמסך הזה בא להפסיק.
    base.studyYear =
      base.studyYear === null || base.studyYear === undefined || base.studyYear === ""
        ? null
        : clamp(Math.round(num(base.studyYear, 3)), 1, 4);
    base.term = txt(base.term);
    base.activeSchedule = Math.max(0, Math.round(num(base.activeSchedule, 0)));
    if (base.earliest !== null) base.earliest = num(base.earliest, null);
    if (base.latest !== null) base.latest = num(base.latest, null);
    state = base;
    return true;
  }

  function clearSavedState() {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch (e) {
      /* אין אחסון — אין מה למחוק */
    }
  }

  var solveTimer = null;

  /**
   * שער יחיד לכל שינוי מצב.
   * ‏patch הוא אובייקט או פונקציה שמקבלת את המצב ומשנה אותו.
   */
  function setState(patch, opts) {
    opts = opts || {};
    if (typeof patch === "function") {
      patch(state);
    } else if (patch) {
      Object.keys(patch).forEach(function (k) {
        state[k] = patch[k];
      });
    }
    saveState();
    render();
    if (opts.solve !== false) syncData();
  }

  /* =====================================================================
   * 4. שכבת ה-HTTP
   * ===================================================================== */

  function request(path, options) {
    var opts = Object.assign({}, options || {});
    opts.headers = Object.assign(
      { Accept: "application/json" },
      (options && options.headers) || {}
    );
    if (opts.body) opts.headers["Content-Type"] = "application/json";
    return fetch(path, opts).then(function (res) {
      return res.text().then(function (raw) {
        var data = null;
        if (raw) {
          try {
            data = JSON.parse(raw);
          } catch (e) {
            data = null;
          }
        }
        if (!res.ok || !data || data.ok === false) {
          var msg =
            (data && (data.error || data.message)) ||
            Tf("app.errors.badResponse", { status: res.status });
          var err = new Error(txt(msg));
          err.status = res.status;
          // ‏Retry-After בשניות, או 0 כשאין. נקרא רק ב-429.
          err.retryAfter = num(parseInt(res.headers.get("Retry-After"), 10), 0);
          err.detail = data ? data.detail : raw ? raw.slice(0, 400) : "";
          err.data = data;
          throw err;
        }
        return data;
      });
    });
  }

  function getJSON(path) {
    return request(path, { method: "GET" });
  }

  function postJSON(path, body, signal) {
    return request(path, {
      method: "POST",
      body: JSON.stringify(body || {}),
      signal: signal,
    });
  }

  /**
   * ‏האם העמוד מוגש מהאתר המתארח. ‏``mode`` מ-/api/bootstrap כשהוא ידוע; אחרת
   * — למשל כש-bootstrap עצמו נכשל — לפי הכתובת: ‏webapp.py מאזין ל-127.0.0.1
   * בלבד.
   */
  function isHostedPage() {
    var boot = runtime.bootstrap;
    if (boot && boot.mode) return boot.mode === "hosted";
    return !/^(127\.0\.0\.1|localhost|\[::1\])$/.test(window.location.hostname || "");
  }

  /**
   * שגיאה בשפה של מי שקורא אותה: מה קרה, ומה אפשר לעשות עכשיו.
   *
   * ‏"טעינת נתוני הקורסים נכשלה: TypeError: Failed to fetch" אומר למי
   * שכתב את הקוד מה קרה, ולסטודנט/ית לא אומר דבר — ובעיקר לא אומר
   * שהבחירות שלהם לא אבדו, שזו השאלה הראשונה שעולה.
   */
  function errorText(err) {
    if (!err) return T("app.errors.unknown", "");
    if (err.name === "AbortError") return T("app.schedule.solvingCancelled");
    var status = num(err.status, 0);
    // ‏fetch נכשל בלי סטטוס = לא הגענו לשרת בכלל. מקומית זה כמעט תמיד שרת
    // שנסגר, ולכן ההצעה היא להריץ אותו שוב; באתר המתארח אין מה להריץ.
    if (!status) return T(isHostedPage() ? "app.errors.networkHosted" : "app.errors.network");
    if (status >= 500) return Tf("app.errors.serverFault", { status: status });
    // ‏429 משני מקורות: מגן הקצב של האפליקציה (JSON עם ``reason``), או
    // ‏Cloud Run עצמו כשאין מופע פנוי (בלי JSON). אף אחד מהם אינו "הבקשה
    // נדחתה, כדאי לשנות את הבחירה" — הבחירה תקינה, צריך רק לחכות.
    // ‏כאן בלי הבטחה לניסיון חוזר: רק ‏/api/courses ו-/api/solve מנסים שוב
    // לבד, והם קוראים ל-``rateLimitedText`` במקום לזה.
    if (status === 429) {
      return isRateLimited(err)
        ? T("app.errors.rateLimitedManual")
        : T("app.errors.serverBusy");
    }
    if (status >= 400) {
      return Tf("app.errors.badRequest", {
        error: txt(err.message) || T("app.errors.unknown", ""),
      });
    }
    return txt(err.message) || T("app.errors.unknown", "");
  }

  /** ‏429 ממגן הקצב של האפליקציה, ולא מ-Cloud Run. */
  function isRateLimited(err) {
    return (
      !!err &&
      num(err.status, 0) === 429 &&
      !!err.data &&
      err.data.reason === "rate_limited"
    );
  }

  /**
   * ניסיון חוזר אוטומטי אחרי 429 של מגן הקצב.
   *
   * ‏Retry-After הוא התשובה של worker אחד בלבד (``rate_limit.py``), ולכן
   * ‏מחכים לו ולא מנחשים פחות. כל שינוי של הסטודנט/ית מבטל את הניסיון
   * ‏(``syncData`` מנקה את הטיימר), ואחרי ``RATE_LIMIT_RETRIES`` ניסיונות
   * ‏ברצף עוצרים ומחכים ללחיצה — דף שנשאר פתוח לא ידפוק על השרת לנצח.
   */
  var RATE_LIMIT_RETRIES = 3;
  var RATE_LIMIT_RETRY_MIN_S = 2;
  var RATE_LIMIT_RETRY_MAX_S = 30;
  var rateLimitRetry = { timer: null, count: 0 };

  /** ‏true = נקבע ניסיון חוזר; ‏false = נגמרו הניסיונות. */
  function scheduleRateLimitRetry(err) {
    if (rateLimitRetry.timer) return true; // כבר נקבע — ‏/api/courses ו-/api/solve יחד
    if (rateLimitRetry.count >= RATE_LIMIT_RETRIES) return false;
    rateLimitRetry.count += 1;
    var wait = clamp(
      num(err && err.retryAfter, 0) || RATE_LIMIT_RETRY_MIN_S,
      RATE_LIMIT_RETRY_MIN_S,
      RATE_LIMIT_RETRY_MAX_S
    );
    rateLimitRetry.timer = setTimeout(function () {
      rateLimitRetry.timer = null;
      syncData(false, true);
    }, wait * 1000);
    return true;
  }

  function cancelRateLimitRetry() {
    if (rateLimitRetry.timer) clearTimeout(rateLimitRetry.timer);
    rateLimitRetry.timer = null;
  }

  /** שגיאת 429 של מגן הקצב: מה לכתוב, ואם לנסות שוב לבד. */
  function rateLimitedText(err) {
    return scheduleRateLimitRetry(err)
      ? T("app.errors.rateLimited")
      : T("app.errors.rateLimitedManual");
  }

  /** מספרים רצים — תשובה שמגיעה אחרי בקשה חדשה יותר נזרקת. */
  var seq = { semester: 0, courses: 0, solve: 0, catalog: 0, browse: 0, electives: 0 };

  /* =====================================================================
   * 5. נגזרות מהמצב
   * ===================================================================== */

  /** הרשומה של המסלול שנבחר ברשימת ``programs`` של ‏/api/bootstrap. */
  function programEntry() {
    var chosen = txt(state.program);
    var list = runtime.programs || [];
    for (var i = 0; i < list.length; i++) {
      if (txt(list[i].id) === chosen) return list[i];
    }
    return null;
  }

  /**
   * מועדי הכניסה של המסלול שנבחר, או רשימה ריקה. ריק = מסלול רגיל,
   * והתיבה כולה מוסתרת.
   */
  function programIntakes() {
    var entry = programEntry();
    var list = entry && entry.intakes;
    return Array.isArray(list) ? list : [];
  }

  /**
   * המסלול דורש מועד כניסה, ועוד לא נבחר אחד. זה **אינו** "אין תוכנית":
   * יש שתיים, והשאלה פתוחה — ולכן הנוסח מבקש לבחור ולא מציע את הקטלוג.
   */
  function intakeMissing() {
    return programIntakes().length > 0 && !txt(state.intake);
  }

  /**
   * ‏המסלול נשאל על מספר סמסטר במקום על שנה+סמסטר.
   *
   * ‏לתוכנית שנבחרת לפי מועד כניסה אין לוח של שנה×סמסטר: מי שמתקבל/ת
   * באביב מתחיל/ה בסמסטר ב', כך שהמשבצת "שנה א' · סמסטר א'" ריקה, ומספר
   * השנה עצמו היה ניחוש. מה שידוע הוא מספר הסמסטר בתוכנית — ולכן הוא
   * הדבר היחיד שנשאל, והסמסטר הקלנדרי נגזר ממנו.
   */
  function usesPlanSemester() {
    return programIntakes().length > 0;
  }

  /**
   * ‏הסמסטר הקלנדרי (א/ב) שמספר הסמסטר נופל בו, **מתוך התוכנית עצמה**.
   *
   * ‏הכלל הוא "מועד חורף: אי-זוגי=א, זוגי=ב; מועד אביב: הפוך", והוא כבר
   * מיושם בקובץ התוכנית של כל מועד. קריאה ממנו ולא חישוב מחדש כאן היא מה
   * ששומר על מקור אמת אחד: קובץ שיתוקן פעם אחת מתקן גם את הממשק, ואין
   * עותק שני של הכלל שיכול להיפרד ממנו בשקט.
   *
   * ‏זה **הסמסטר שנשלח לשרת** בכל /api/courses ו-/api/solve, ולכן טעות
   * כאן אינה תצוגתית: היא בונה מערכת מקבוצות של הסמסטר הלא נכון.
   */
  function planTermFor(semester) {
    var rec = semesterInfo(semester);
    return rec ? txt(rec.term) : "";
  }

  /** התווית של המועד שנבחר ("חורף"), או ה-id שלו אם אין תווית. */
  function intakeLabel() {
    var list = programIntakes();
    for (var i = 0; i < list.length; i++) {
      if (txt(list[i].id) === txt(state.intake)) {
        return txt(list[i].label) || txt(list[i].id);
      }
    }
    return txt(state.intake);
  }

  /** ‏"סמסטר 4 · סמסטר א׳ (חורף)" — מה שהשרת גזר לסמסטר שנבחר. */
  function planSemesterLabel() {
    var rec = semesterInfo(state.semester);
    return (
      (rec && txt(rec.label)) ||
      Tf("app.year.summaryPlanNoCount", { n: txt(state.semester) })
    );
  }

  /**
   * לוח הסמסטרים של המסלול שנבחר. ‏semesterOf() ממפה שנה+סמסטר למספר
   * סמסטר לפני כל משיכה מהשרת, ולכן הוא חייב את הלוח הנכון כבר כאן:
   * מתמטיקה שימושית היא תוכנית תלת-שנתית בת שישה סמסטרים, ולוח של שמונה
   * היה מציע לה סמסטר 7 שאינו קיים — ומאז שיש לה תוכנית לכל מועד כניסה,
   * גם *איזה* לוח מבין השניים נקבע כאן.
   * בלי לוח למסלול — הלוח הראשי, כפי שהיה קודם.
   */
  function bootSemesters() {
    if (!runtime.bootstrap) return [];
    // מסלול עם מועדי כניסה: הלוח הוא של המועד שנבחר, ובלי מועד אין לוח
    // כלל. הוא אינו מופיע ב-``semesters_by_program``, ולכן הענף הזה קודם.
    if (programIntakes().length) {
      if (!txt(state.intake)) return [];
      var byIntake = runtime.bootstrap.semesters_by_program_intake || {};
      var forProgram = byIntake[txt(state.program)] || {};
      var rows = forProgram[txt(state.intake)];
      return rows && rows.length
        ? pickList({ semesters: rows }, ["semesters"], "semester")
        : [];
    }
    var byProgram = runtime.bootstrap.semesters_by_program;
    if (byProgram && txt(state.program)) {
      var mine = byProgram[txt(state.program)];
      // מסלול שאין לו תוכנית מקבל רשימה ריקה, ולא את הלוח של מסלול אחר.
      // בלי זה סטודנט/ית לביוטכנולוגיה — שלמחלקה שלהם אין בכלל פרק שנתון —
      // היו רואים "סמסטר 5 בתוכנית הלימודים" שנלקח מהנדסת תוכנה.
      return mine && mine.length
        ? pickList({ semesters: mine }, ["semesters"], "semester")
        : [];
    }
    return pickList(runtime.bootstrap, ["semesters"], "semester");
  }

  /** האם לשרת יש בכלל לוח סמסטרים למסלול שנבחר. */
  function programHasPlan() {
    // עם מועדי כניסה התשובה היא של המועד שנבחר, ו-``bootSemesters`` כבר
    // יודע לבחור אותו. בלי מועד אין לוח, וזה מצב תקין ולא שרת ישן.
    if (programIntakes().length) return bootSemesters().length > 0;
    var byProgram = runtime.bootstrap && runtime.bootstrap.semesters_by_program;
    if (!byProgram || !txt(state.program)) return true; // שרת ישן — לא מכריעים
    var mine = byProgram[txt(state.program)];
    return !!(mine && mine.length);
  }

  function semesterOf(studyYear, term) {
    var list = bootSemesters();
    for (var i = 0; i < list.length; i++) {
      var rec = list[i];
      var y = num(rec.year !== undefined ? rec.year : rec.study_year, null);
      var t = txt(rec.term || rec.term_letter || "");
      if (y === studyYear && t === term) {
        return txt(rec.semester !== undefined ? rec.semester : rec.number);
      }
    }
    // הרשימה שהשרת שלח היא הקובעת. צירוף שאין לו שורה בה פשוט
    // אינו סמסטר בתוכנית — תוכנית בת 6 סמסטרים, קיץ, או מחלקה שהתוכנית
    // שלה איננה טעונה כלל. ניחוש אריתמטי שם היה שולח בקשה לסמסטר
    // שאינו קיים, מקבל 404, ומציג באנר אדום על בחירה לגיטימית.
    // ‏SPEC_MULTIFACULTY §5.
    if (list.length) return "";
    // אין לוח למסלול הזה ⇒ אין לו סמסטר בתוכנית. הניחוש האריתמטי שלמטה
    // שייך רק לשרת ישן שלא שלח לוח בכלל.
    if (!programHasPlan()) return "";
    if (runtime.curriculumAvailable === false) return "";
    // רק כשהשרת לא אמר כלום (שרת ישן): 8 סמסטרים, שניים בשנה.
    if (term === "א") return String(studyYear * 2 - 1);
    if (term === "ב") return String(studyYear * 2);
    return "";
  }

  /**
   * האם מותר לדבר על "סמסטר בתוכנית הלימודים". בלי תוכנית טעונה
   * המשפט הזה מצהיר על השתייכות שאינה קיימת — SPEC_MULTIFACULTY §5 אוסר.
   */
  function curriculumSemesterKnown() {
    return runtime.curriculumAvailable !== false && !!txt(state.semester);
  }

  function semesterInfo(sem) {
    var list = bootSemesters();
    for (var i = 0; i < list.length; i++) {
      if (txt(list[i].semester) === txt(sem)) return list[i];
    }
    return null;
  }

  /**
   * האם המסלול הוא בכלל שאלה. שרת בלי רשימת מסלולים מסתיר את התיבה
   * (‏renderProgramSelect), ואז אין מה לדרוש — דרישה כזאת הייתה נועלת את
   * כל המסך בלי דרך לפתוח אותו.
   */
  function programRequired() {
    return !!(runtime.programs && runtime.programs.length);
  }

  /**
   * ‏האם ידוע מי הסטודנט/ית: מסלול, שנה וסמסטר — שלושתם.
   *
   * ‏זה השער לכל מה שאחריו. רשימת הקורסים המומלצת, ה-‎semester‎ שנשלח
   * לשרת והפתרון עצמו כולם נגזרים מהשלושה האלה, ולכן לפניהם אין מה
   * לשאול ואין מה להציג. השלבים 2..5 נעולים, כל אחד עם שורה שאומרת למה —
   * אותו דפוס שכבר קיים ל"אין עדיין קורסים".
   */
  function identityChosen() {
    if (!(!programRequired() || !!txt(state.program))) return false;
    // מסלול עם מועדי כניסה נשאל שלוש שאלות אחרות: מסלול, מועד, ומספר
    // סמסטר. ‏``studyYear`` נשאר ריק שם לנצח, ודרישה שלו הייתה נועלת את
    // כל המסך על שאלה שלא נשאלה.
    if (usesPlanSemester()) {
      return !!txt(state.intake) && !!txt(state.semester) && !!txt(state.term);
    }
    return num(state.studyYear, null) !== null && !!txt(state.term);
  }

  /* --- התמחות ומסלול (DESIGN.md, "Program, year and semester") ----- */

  /**
   * ‏בלוק ``specialization`` של המסלול, מרשימת ``programs`` של
   * ‏/api/bootstrap. ‏null = למסלול אין התמחויות, ואין מה להציג.
   * ‏``s`` אופציונלי: המטפלים בשינוי שואלים על המצב שהם עומדים לכתוב.
   */
  function programSpec(s) {
    var chosen = txt((s || state).program);
    var list = runtime.programs || [];
    for (var i = 0; i < list.length; i++) {
      if (txt(list[i].id) === chosen) {
        var spec = list[i].specialization;
        return spec && Array.isArray(spec.options) && spec.options.length ? spec : null;
      }
    }
    return null;
  }

  /** מספר הסמסטר בתוכנית, או 0 כשאין (קיץ, מסלול בלי תוכנית). */
  function planNumber(s) {
    return Math.round(num(txt((s || state).semester), 0)) || 0;
  }

  /** תיבת ההתמחות מוצגת: יש התמחויות, ומהסמסטר שבו בוחרים אותן. */
  function specializationShown(s) {
    var spec = programSpec(s);
    var n = planNumber(s);
    return !!spec && n > 0 && n >= num(spec.choose_from_semester, 0);
  }

  /** ההתמחות שנבחרה, רק אם היא תקפה לסמסטר ולמסלול הנוכחיים. */
  function chosenSpecialization(s) {
    var spec = programSpec(s);
    var value = txt((s || state).specialization);
    return specializationShown(s) && spec.options.indexOf(value) !== -1 ? value : "";
  }

  /**
   * ‏קבוצת המסלולים שחלה עכשיו, או null. בחשמל ("סוג תכן הנדסי") היא
   * ‏חלה על כולם מסמסטר 7; בתעשייה וניהול ("התנסות מעשית") רק למי שבחר/ה
   * ‏תכן ותפעול — ולכן היא נשאלת רק אחרי ההתמחות.
   */
  function routeGroup(s) {
    var spec = programSpec(s);
    if (!spec) return null;
    var n = planNumber(s);
    var mine = chosenSpecialization(s);
    var groups = spec.routes || [];
    for (var i = 0; i < groups.length; i++) {
      var g = groups[i];
      var wanted = (g.applies_to && g.applies_to.specialization) || [];
      if (n <= 0 || n < num(g.from_semester, 0)) continue;
      if (wanted.length && wanted.indexOf(mine) === -1) continue;
      return g;
    }
    return null;
  }

  function chosenRoute(s) {
    var g = routeGroup(s);
    var value = txt((s || state).route);
    return g && (g.options || []).indexOf(value) !== -1 ? value : "";
  }

  /** ‏"התמחות משנית" — בחשמל, רק כשסוג התכן הוא מחקרי או פרויקט גמר. */
  function secondaryShown(s) {
    var spec = programSpec(s);
    var sec = spec && spec.secondary;
    if (!sec) return false;
    var n = planNumber(s);
    if (n <= 0 || n < num(sec.from_semester, 0)) return false;
    return (sec.when_route || []).indexOf(chosenRoute(s)) !== -1;
  }

  function secondaryOptions(s) {
    var spec = programSpec(s);
    var primary = chosenSpecialization(s);
    return spec
      ? spec.options.filter(function (o) {
          return o !== primary;
        })
      : [];
  }

  function chosenSecondary(s) {
    var value = txt((s || state).secondarySpecialization);
    return secondaryShown(s) && secondaryOptions(s).indexOf(value) !== -1 ? value : "";
  }

  /** התווית של תיבת המסלול: "סוג תכן הנדסי", "התנסות מעשית". */
  function routeLabel(g) {
    var labels = T("ui.fields.routeLabels", {}) || {};
    return txt(labels[txt(g && g.id)]) || T("ui.fields.route");
  }

  /**
   * ‏מה עוד חסר בבחירה, בשם התיבה ("התמחות", "סוג תכן הנדסי"), או "".
   * ‏כשהתיבה מוצגת היא חובה (DESIGN.md) — השלב אינו מושלם בלעדיה. שאר
   * ‏השלבים נשארים פתוחים, ובלי בחירה רשימת הקורסים היא זו של היום.
   */
  function trackMissing() {
    var g = routeGroup();
    var spec = programSpec();
    if (g && !chosenRoute()) return routeLabel(g);
    if (specializationShown() && !chosenSpecialization()) {
      return spec && spec.secondary ? T("ui.fields.specializationPrimary") : T("ui.fields.specialization");
    }
    if (secondaryShown() && !chosenSecondary()) return T("ui.fields.specializationSecondary");
    return "";
  }

  /** מה שנשלח לשרת ומה שההמלצה שייכת לו: ההתמחות והמסלול התקפים. */
  function trackSig() {
    // ‏"" בלי בחירה, ולא "|": מצב שמור מלפני התיבות נושא ``autoTrack: ""``,
    // ‏וחתימה אחרת הייתה מחליפה לכולם את ההמלצה בטעינה הראשונה.
    var spec = chosenSpecialization();
    var route = chosenRoute();
    return spec || route ? spec + "|" + route : "";
  }

  /**
   * ‏מנקה בחירה שכבר אינה חלה — אחרי החלפת מסלול או סמסטר. סמסטר ריק
   * ‏(קיץ) אינו מנקה: שם פשוט אין תוכנית, וההתמחות לא השתנתה.
   */
  function pruneTrackChoices(s) {
    if (!programSpec(s)) {
      s.specialization = "";
      s.route = "";
      s.secondarySpecialization = "";
      return;
    }
    if (planNumber(s) <= 0) return;
    s.specialization = chosenSpecialization(s);
    s.route = chosenRoute(s);
    s.secondarySpecialization = chosenSecondary(s);
  }

  /**
   * ‏האפשרות הריקה שבראש כל תיבה. ‏disabled ולא רק ריקה: אחרי שבחרו,
   * חזרה אל "בחר/י…" אינה בחירה אלא מחיקה, ואין לה משמעות כאן.
   */
  /**
   * ‏בוחר ערך, או מציג את ה-placeholder כשאין ערך.
   *
   * ‏value = "" אינו מספיק: האפשרות הריקה היא ``disabled``, ולכן הדפדפן
   * אינו יכול לבחור אותה — ‎selectedIndex‎ יוצא ‎-1‎ והתיבה מצוירת **ריקה**,
   * בלי ההזמנה לבחור. ‏selectedIndex = 0 מציג אותה, ואפשרות מושבתת עדיין
   * אינה ניתנת לבחירה ידנית.
   */
  function selectOrPlaceholder(sel, value) {
    if (!sel) return;
    if (value === "" || value === null || value === undefined) {
      sel.selectedIndex = 0;
      return;
    }
    sel.value = value;
    if (sel.selectedIndex < 0) sel.selectedIndex = 0;
  }

  function placeholderOption(label) {
    var opt = el("option", { attrs: { disabled: "disabled" }, text: label });
    // ‏כתכונה ולא דרך attrs: ‏el() מדלג על ערך ריק (‎v !== ""‎), ובלי זה
    // ערך האפשרות היה נופל לטקסט שלה — כלומר ‎select.value‎ היה מחזיר
    // "בחר/י מסלול" במקום "".
    opt.value = "";
    return opt;
  }

  function yearOptions() {
    var list = runtime.bootstrap ? pickList(runtime.bootstrap, ["years"], null) : [];
    var out = [];
    list.forEach(function (rec) {
      var y = num(rec.year, null);
      if (y === null) return;
      out.push({
        value: y,
        label:
          txt(rec.label) || YEAR_LABELS[y] || Tf("app.year.yearFallback", { year: y }),
      });
    });
    if (out.length) return out;

    var years = [];
    bootSemesters().forEach(function (rec) {
      var y = num(rec.year, null);
      if (y !== null && years.indexOf(y) === -1) years.push(y);
    });
    if (!years.length) years = [1, 2, 3, 4];
    years.sort(function (a, b) {
      return a - b;
    });
    return years.map(function (y) {
      return {
        value: y,
        label: YEAR_LABELS[y] || Tf("app.year.yearFallback", { year: y }),
      };
    });
  }

  function termOptions() {
    var list = runtime.bootstrap ? pickList(runtime.bootstrap, ["terms"], "term") : [];
    var out = [];
    list.forEach(function (rec) {
      var v = txt(rec.term);
      if (!v) return;
      out.push({
        value: v,
        label: txt(rec.label) || Tf("app.year.termFallback", { term: v }),
      });
    });
    return out.length ? out : TERMS_FALLBACK;
  }

  /* --- מצב הקטלוג: יש רשימת קורסים מהתוכנית, או בוחרים ישירות? ------- */

  /**
   * ‏``curriculum_available`` מהשרת. השדה חדש, ושרת שאינו מכיר אותו פשוט
   * לא שולח אותו — ואז התשובה היא ``null`` ("לא ידוע") והממשק מסיק מהרשימה.
   */
  /**
   * ‏למה אין תוכנית לימודים למסלול הנוכחי, לפי ``curriculum_absence``
   * שהשרת מחזיר. מוחזר כמפתח של ``app.terms.fallbackNote``.
   *
   * ‏הערך מגיע פר-מסלול ברשימת ``programs`` של ‏/api/bootstrap, כי החלפת
   * מסלול אינה מביאה את ‏bootstrap מחדש. בלי זה, מסלול שהמכללה כן מפרסמת
   * לו תוכנית — אבל לא בצורה שאפשר להציג — היה נראה בדיוק כמו מסלול שאין
   * לו תוכנית בכלל.
   */
  function curriculumAbsenceKey() {
    // ‏הבחירה בדפדפן מקדימה את ``programs``, שנקראה פעם אחת ב-bootstrap:
    // שם מתמטיקה שימושית תמיד ``intake_required``, כי בזמן הבקשה עוד לא
    // נבחר מועד. אחרי שבוחרים, המצב המקומי הוא שיודע.
    if (intakeMissing()) return "intake-required";
    var chosen = txt(state.program);
    var list = runtime.programs || [];
    for (var i = 0; i < list.length; i++) {
      if (txt(list[i].id) === chosen) {
        if (txt(list[i].curriculum_absence) === "intake_required") return "";
        return txt(list[i].curriculum_absence).replace(/_/g, "-");
      }
    }
    var boot = runtime.bootstrap || {};
    return txt(boot.curriculum_absence).replace(/_/g, "-");
  }

  /**
   * ‏האם השרת הזה שולף מהידיעון. ‏``features.fetch_on_demand`` הוא התשובה;
   * היעדרו פירושו "לא נאמר", ואז נשארים על ברירת המחדל המקומית.
   */
  function readFetchOnDemand(data) {
    var features = data && data.features;
    if (!features || typeof features !== "object") return runtime.canFetch;
    if (typeof features.fetch_on_demand === "boolean") return features.fetch_on_demand;
    return runtime.canFetch;
  }

  function readCurriculumAvailable(data) {
    if (!data || typeof data !== "object") return null;
    if (typeof data.curriculum_available === "boolean") return data.curriculum_available;
    var holders = [data.curriculum, data.features, data.info];
    for (var i = 0; i < holders.length; i++) {
      var h = holders[i];
      if (!h || typeof h !== "object") continue;
      if (typeof h.available === "boolean") return h.available;
      if (typeof h.curriculum_available === "boolean") return h.curriculum_available;
    }
    return null;
  }

  /**
   * למה שלב 2 עובר לקטלוג. מחרוזת ריקה = לא עובר.
   * ‏SPEC §4: אסור שסטודנט/ית מחוץ למחלקה יישאר/תישאר מול רשימה ריקה בלי הסבר.
   */
  function catalogFallbackReason() {
    if (!runtime.ready) return "";
    // בלי שתי השורות האלה מסך הפתיחה היה מהבהב במצב קטלוג לרגע, לפני
    // שרשימת הסמסטר הספיקה לחזור — ואז נעלם. הבהוב כזה נראה כמו תקלה.
    if (!runtime.semesterFetched) return "";
    if (runtime.semesterBusy) return "";
    if (runtime.semesterCourses.length) return "";
    // לפני "אין תוכנית": יש שתיים, ורק לא נבחר מועד כניסה.
    if (intakeMissing()) return "intake-required";
    if (runtime.curriculumAvailable === false) return "no-curriculum";
    if (runtime.semesterCurriculumAvailable === false) return "no-curriculum";
    if (runtime.semesterError) return "no-list";
    return "empty-semester";
  }

  function catalogFallbackActive() {
    return catalogFallbackReason() !== "";
  }

  /**
   * ‏/api/catalog/browse לא ענה (שרת ישן, או תקלה).
   * במצב הזה חוזרים לרשימה הנפתחת של /api/catalog/search — אחרת מצב הקטלוג
   * היה *מונע* הוספת קורסים במקום לאפשר אותה.
   */
  function catalogBrowseBroken() {
    return !!runtime.browseError && !runtime.browseResults.length;
  }

  /** האם תיבת החיפוש מזינה כרגע את רשימת הקטלוג (ולא את הרשימה הנפתחת). */
  function browseDrivesSearchBox() {
    return catalogFallbackActive() && !catalogBrowseBroken();
  }

  /** שורה אחת קצרה לכל סיבה. לא באנר, לא פסקה — שורה. */
  var FALLBACK_NOTE = T("app.terms.fallbackNote", {});

  var BROWSE_PLACEHOLDER = T("app.catalog.browsePlaceholder");

  function semesterCourseByCode(code) {
    for (var i = 0; i < runtime.semesterCourses.length; i++) {
      if (txt(runtime.semesterCourses[i].code) === txt(code)) {
        return runtime.semesterCourses[i];
      }
    }
    return null;
  }

  function courseDataByCode(code) {
    for (var i = 0; i < runtime.courses.length; i++) {
      if (txt(runtime.courses[i].code) === txt(code)) return runtime.courses[i];
    }
    return null;
  }

  function nameOf(code) {
    var c = courseDataByCode(code);
    if (c && txt(c.name)) return txt(c.name);
    var s = semesterCourseByCode(code);
    if (s && txt(s.name)) return txt(s.name);
    var k = state.known[txt(code)];
    if (k && txt(k.name)) return txt(k.name);
    return Tf("app.courses.unnamedCourse", { code: txt(code) });
  }

  /**
   * ערך נ"ז יחיד, או ``null`` כשאין נתון.
   * ‏0 שהגיע מהשרת הוא **אפס אמיתי**, לא "לא ידוע": חמישה קורסים
   * בתוכנית (‏11063 אנגלית בסיסי, 11064, 11360, 11361, 61179) הם באמת 0 נ"ז,
   * ו-``api.py`` מבחין בעצמו בין הצהרה לבורות (``_stated_credits`` מול
   * ``_known_credits``): לא ידוע מגיע כ-``null`` עם ``credits_text: "—"``, ואפס
   * מוצהר מגיע כ-``0`` עם ``credits_source: "curriculum"``. להפוך כאן 0 למקף
   * היה היפוך כלל המפרט — ולכן נדחים כאן רק לא-מספר וערך שלילי.
   */
  function creditsNumber(value) {
    if (value === null || value === undefined || value === "") return null;
    var n = num(value, null);
    if (n === null || !isFinite(n) || n < 0) return null;
    return n;
  }

  /** נ"ז מרשומת שרת אחת, מנורמלת ל-``number | null``. */
  function creditsFromRecord(rec) {
    return rec && typeof rec === "object" ? creditsNumber(rec.credits) : null;
  }

  /** הראשון מבין השניים שיש לו ערך (שניהם כבר מנורמלים), או ``null``. */
  function pickCredits(preferred, fallback) {
    var v = creditsNumber(preferred);
    return v !== null ? v : creditsNumber(fallback);
  }

  /**
   * נ"ז לקורס, או ``null``, לפי סדר SPEC_MULTIFACULTY §3: תוכנית הלימודים
   * (רשימת הסמסטר) קודמת, ואחריה הרשומה שהשרת החזיר — כולל נ"ז
   * מדף פרטי הקורס בידיעון.
   *
   * ``state.known`` אחרון בכוונה: הוא מטמון מקומי (localStorage) שנזרע גם
   * ממספרים שנכתבו ביד ב-``profile.json``. כשהוא קדם לשרת הוא נעל את
   * הערך הראשון שנשמר — ואז אותו מסך הציג שני סכומים שונים לאותם
   * קורסים, כי ``scheduleCredits`` כן מעדיף את תשובת השרת.
   */
  function creditsOf(code) {
    var s = semesterCourseByCode(code);
    var v = s ? creditsNumber(s.credits) : null;
    if (v !== null) return v;
    var c = courseDataByCode(code);
    v = c ? creditsNumber(c.credits) : null;
    if (v !== null) return v;
    var k = state.known[txt(code)];
    return k ? creditsNumber(k.credits) : null;
  }

  /** "—" לכל נ"ז שאינה ידועה. אף פעם לא "0" במקום חוסר. */
  function fmtCredits(value) {
    var v = creditsNumber(value);
    return v === null ? "—" : fmtNumber(v);
  }

  /** סיכום נ"ז על רשימת קודים: הסכום הידוע, וכמה קורסים אין להם נתון. */
  function creditsSummary(codes) {
    var total = 0;
    var known = 0;
    var unknown = 0;
    (codes || []).forEach(function (code) {
      var v = creditsOf(code);
      if (v === null) unknown++;
      else {
        total += v;
        known++;
      }
    });
    return { total: total, known: known, unknown: unknown };
  }

  /**
   * טקסט הסכום. סכום ששותק על קורסים בלי נתון הוא מספר בטוח ושגוי — ולכן
   * מספר החסרים נאמר לצידו, ולא מוסתר.
   */
  function creditsText(summary, opts) {
    opts = opts || {};
    var head = summary.known ? fmtNumber(summary.total) : "—";
    if (opts.unit) head = Tf("app.credits.withUnit", { value: head });
    if (!summary.unknown) return head;
    return Tf("app.credits.withMissing", {
      value: head,
      missing: missingCreditsText(summary.unknown, opts.short),
    });
  }

  function missingCreditsText(count, short) {
    if (short) return Tf("app.credits.missingShort", { count: count });
    return count === 1
      ? T("app.credits.missingOne", "")
      : Tf("app.credits.missingMany", { count: count });
  }

  function totalCreditsText(opts) {
    return creditsText(creditsSummary(state.codes), opts);
  }

  /** סגירה טרנזיטיבית של קורסים צמודים סביב קוד אחד. */
  function tiedGroupFor(code) {
    var group = Object.create(null);
    group[txt(code)] = true;

    var families = [];
    runtime.semesterCourses.forEach(function (rec) {
      if (rec.tied_with && rec.tied_with.length) {
        families.push([txt(rec.code)].concat(rec.tied_with.map(txt)));
      }
    });
    runtime.courses.forEach(function (rec) {
      if (rec.tied_with && rec.tied_with.length) {
        families.push([txt(rec.code)].concat(rec.tied_with.map(txt)));
      }
    });
    TIED_FALLBACK.forEach(function (family) {
      families.push(family.slice());
    });

    var changed = true;
    var guard = 0;
    while (changed && guard < 12) {
      changed = false;
      guard++;
      families.forEach(function (family) {
        var touches = family.some(function (x) {
          return group[x];
        });
        if (!touches) return;
        family.forEach(function (x) {
          if (x && !group[x]) {
            group[x] = true;
            changed = true;
          }
        });
      });
    }
    return Object.keys(group);
  }

  /* =====================================================================
   * 5א. רשימת ההמלצה של הסמסטר
   *
   * הבחירה בשלב 1 — שנה וסמסטר — היא שקובעת מה מסומן בשלב 2: הקורסים
   * שתוכנית הלימודים ממליצה עליהם בסמסטר הזה מסומנים מראש, וקורס שצריך
   * להשלים מסמסטר קודם מתווסף ידנית דרך תיבת החיפוש.
   *
   * מה שהמערכת *לא* עושה כאן, בכוונה: היא לא יודעת מה כבר נלמד, לא מה
   * עבר ולא מה נכשל, ולכן היא לא מנחשת השלמות ולא מציעה אותן. "מומלץ"
   * פירושו "זה מה שכתוב בתוכנית לסמסטר הזה" — לא "זה מה שמתאים לך".
   * ===================================================================== */

  /**
   * חלופות הדדיות: קורסים שהתוכנית מציעה כמה מהם ובוחרים אחד. סימון
   * אוטומטי של כולם היה מרכיב מערכת שאיש לא לומד, ולכן הם נשארים ריקים
   * עם הסבר. מחזירה טקסט הסבר בעברית, או "" כשהקורס אינו חלופה.
   */
  function alternativeReason(rec) {
    if (!rec) return "";
    // אנגלית/עברית לפי ציון פסיכומטרי או יע"ל. בסמסטר 1 יש שתי רמות
    // אנגלית באותה רשימה, ורק אחת מהן שייכת לסטודנט/ית מסוימים.
    if (rec.placement === true) {
      return T("app.courses.alternatives.placement");
    }
    // ‏61179+61180 למי שאין פטור מפיזיקה אקדמית, 61181 למי שיש. אחד מהשניים.
    if (txt(rec.physicsTrack)) {
      return T("app.courses.alternatives.physicsTrack");
    }
    // קורס ששייך למסלול התמחות מסוים. חלק מהמחלקות מפצלות סמסטרים לפי
    // מסלול, והכלי אינו יודע באיזה מסלול הסטודנט/ית — באזרחית הוא נקבע
    // לפי ציונים. מציגים, מסבירים, ולא מסמנים.
    // ‏מרגע שנבחרו התמחות או מסלול בשלב 1, השרת מסמן את הקורסים שלהם
    // ‏(``track_chosen``) ומוריד את אלה של האחרים.
    if (txt(rec.track) && !rec.trackChosen) {
      return Tf("app.courses.alternatives.track", { track: txt(rec.track) });
    }
    return "";
  }

  /**
   * האם ל-``offered`` יש בכלל משמעות. קטלוג ריק מחזיר ``offered: false``
   * לכל שורה, וזה "אין נתונים" — לא "שום קורס לא נפתח". להסיק מזה היה
   * משאיר התקנה טרייה עם רשימה ריקה ובלי הסבר.
   */
  function offeredIsKnown() {
    return runtime.semesterCatalogCount !== null && runtime.semesterCatalogCount > 0;
  }

  /** האם קורס בודד ראוי לסימון אוטומטי. */
  function isRecommendable(rec) {
    if (!rec || !txt(rec.code)) return false; // "קורס כללי", "ספורט" — אין קוד לסמן
    if (alternativeReason(rec)) return false;
    if (offeredIsKnown() && rec.offered === false) return false;
    return true;
  }

  /**
   * הקודים שיסומנו אוטומטית, בסדר שבו התוכנית מונה אותם.
   * קורסים צמודים נבחנים כחבילה: אם חבר אחד נפסל, כל החבילה יוצאת —
   * חצי חבילה היא בדיוק מה שהידיעון דוחה.
   */
  function recommendedCodes() {
    var decided = Object.create(null);
    runtime.semesterCourses.forEach(function (rec) {
      var code = txt(rec.code);
      if (!code || decided[code] !== undefined) return;
      // רק חברים שנמצאים ברשימת הסמסטר הזה: ‏TIED_FALLBACK עלול להביא קוד
      // שאינו בה, ואין לסמן קורס על סמך רשימה שלא מכילה אותו.
      var family = tiedGroupFor(code).filter(function (c) {
        return !!semesterCourseByCode(c);
      });
      if (family.indexOf(code) === -1) family.push(code);
      var ok = family.every(function (c) {
        return isRecommendable(semesterCourseByCode(c));
      });
      family.forEach(function (c) {
        decided[c] = ok;
      });
    });
    return uniq(
      runtime.semesterCourses
        .map(function (rec) {
          return txt(rec.code);
        })
        .filter(function (c) {
          return c && decided[c] === true;
        })
    );
  }

  /** השוואת רשימות קודים לפי סדר — כדי לא לצייר מחדש בלי שינוי. */
  function sameCodes(a, b) {
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (txt(a[i]) !== txt(b[i])) return false;
    }
    return true;
  }

  /**
   * חיתוך לפי ``limits.max_codes``. חריגה ממנו מחזירה 400 בכל בקשת
   * ‏/api/courses ו-/api/solve, כלומר האפליקציה נראית שבורה לגמרי ולא
   * "קצת עמוסה". מה שנבחר ידנית שורד; ההמלצה נחתכת, ותמיד בחבילות שלמות.
   */
  function capRecommended(rec, manual) {
    var limit = num(runtime.maxCodes, 0);
    var kept = rec.slice();
    var dropped = [];
    while (limit > 0 && kept.length && uniq(kept.concat(manual)).length > limit) {
      var family = tiedGroupFor(kept[kept.length - 1]);
      var before = kept.length;
      kept = kept.filter(function (c) {
        return family.indexOf(c) === -1;
      });
      family.forEach(function (c) {
        if (rec.indexOf(c) !== -1 && dropped.indexOf(c) === -1) dropped.push(c);
      });
      if (kept.length === before) break; // הגנה: חבילה שלא הסירה כלום
    }
    return { recommended: kept, dropped: dropped };
  }

  /**
   * מחילה את רשימת ההמלצה של ``sem`` על הבחירה.
   *
   * נקראת רק מתוך התשובה של ``fetchSemesterCourses``, אחרי שומר
   * ה-``seq.semester`` ואחרי ש-``runtime.semesterCourses`` כבר עודכן.
   * כל יציאה מוקדמת כאן היא הבטחה שנשמרת:
   *   • משיכה חוזרת של אותו סמסטר לא מסמנת מחדש מה שבוטל ידנית;
   *   • מסלול בלי תוכנית לימודים לא מאבד את מה שנבחר בו ביד;
   *   • רק מה שהמערכת סימנה — המערכת מסירה.
   */
  function applyRecommendedDefaults(sem) {
    var target = txt(sem);
    var owned = txt(state.autoSemester);
    // הבעלות היא על השלישייה מסלול+מועד+סמסטר. ראו ההערה ליד ``autoProgram``.
    var sameOwner =
      owned === target &&
      txt(state.autoProgram) === txt(state.program) &&
      txt(state.autoIntake) === txt(state.intake) &&
      txt(state.autoTrack) === trackSig();

    // 1. אימוץ בחירה קיימת, פעם אחת בלבד. מצב שנשמר לפני שהתכונה הזאת
    //    הייתה קיימת מגיע בלי מקור לקודים שבו; הוא לא נמחק ולא מוחלף, רק
    //    מקבל שיוך: מה שברשימת ההמלצה נחשב מומלץ, מה שמחוצה לה נחשב ידני,
    //    ומה שההמלצה כוללת ולא סומן נחשב "בוטל" ולא יחזור מעצמו. אף תיבה
    //    לא משנה כאן את מצבה — זה כל העניין.
    //    האימוץ תקף רק לסמסטר שהבחירה השמורה **שייכת** לו. סטודנט/ית
    //    ששמרו בקיץ, ואז בחרו שנה ג' סמסטר א', היו מקבלים אחרת את כל
    //    המלצת סמסטר 5 רשומה כ"בוטלה" ורשימה ריקה — בדיוק ההפך ממה
    //    שביקשו. במקרה כזה הבחירה הישנה נחשבת ידנית, וההמלצה מוחלת עליה.
    var manual = state.manualCodes;
    var claimAsManual = false;
    if (!state.provenanceReady && state.codes.length) {
      if (!target || !runtime.semesterCourses.length) return;
      if (target === txt(runtime.adoptSemester)) {
        var adopted = recommendedCodes();
        var picked = selectedSet();
        setState(
          {
            provenanceReady: true,
            autoSemester: target,
            autoProgram: txt(state.program),
            autoIntake: txt(state.intake),
            autoTrack: trackSig(),
            autoCodes: adopted.slice(),
            // ‏הכול שלה. מרגע שאין סימון אוטומטי, אין "מומלץ שבוטל" —
            // יש רק מה שסומן ומה שלא.
            autoDropped: [],
            manualCodes: state.codes.slice(),
          },
          { solve: false }
        );
        return;
      }
      manual = state.codes.slice();
      claimAsManual = true;
    }

    // 2. אותו סמסטר שכבר הוחל, ועדיין יש לו רשימה — לא נוגעים. זה מה
    //    שמחזיק ביטול ידני גם אחרי רענון מהידיעון, בנייה מחדש, או ניסיון
    //    חוזר אחרי שגיאה.
    //    התנאי על הרשימה אינו קישוט: החלפת **מסלול** אינה משנה את מספר
    //    הסמסטר, ובלעדיו סטודנט/ית שעברו להנדסה אזרחית נשארו עם שישה
    //    קורסי תוכנה מסומנים עד שיחליפו גם שנה או סמסטר.
    if (owned && sameOwner && runtime.semesterCourses.length) return;

    // 3. החלפה: ההמלצה החדשה במקום הישנה, והבחירה הידנית נשארת.
    //    בלי רשימה (קיץ, צירוף שאינו בתוכנית, מסלול בלי תוכנית) ההמלצה
    //    ריקה — כלומר מסירים את מה שסימנו, ורק אותו.
    var recommended = [];
    var over = [];
    if (target && runtime.semesterCourses.length) {
      var capped = capRecommended(recommendedCodes(), manual);
      recommended = capped.recommended;
      over = capped.dropped;
    }
    var next = uniq(recommended.concat(manual));
    var nextSemester = target && runtime.semesterCourses.length ? target : "";
    if (
      sameCodes(manual, state.codes) &&
      nextSemester === owned &&
      txt(state.autoProgram) === txt(state.program) &&
      txt(state.autoIntake) === txt(state.intake) &&
      txt(state.autoTrack) === trackSig() &&
      state.provenanceReady &&
      !claimAsManual
    ) {
      return;
    }

    // ‏החלפת התמחות או מסלול בלבד — אותו מסלול, מועד וסמסטר: מה שסומן
    // ‏מההמלצה הקודמת ונשאר מומלץ (קורסי הליבה) נשאר מסומן, וכך גם
    // ‏ה"בוטל" שלו. רק הקורסים של הבחירה הקודמת יורדים.
    var trackOnly =
      !!owned &&
      owned === nextSemester &&
      !claimAsManual &&
      txt(state.autoProgram) === txt(state.program) &&
      txt(state.autoIntake) === txt(state.intake) &&
      txt(state.autoTrack) !== trackSig();
    var stillRecommended = function (c) {
      return recommended.indexOf(c) !== -1 && state.autoCodes.indexOf(c) !== -1;
    };
    var keep = trackOnly
      ? state.codes.filter(function (c) {
          return manual.indexOf(c) !== -1 || stillRecommended(c);
        })
      : manual;

    // ‏codes: manual ולא next — ההמלצה **מוצגת** ואינה מסומנת. סטודנט/ית
    // שלא סימנה דבר לא בחרה דבר, ולכן אין לה מה לרשת. ``autoCodes`` נשאר
    // רשימת ההמלצה, כי ממנה מסומן הכול בלחיצה אחת.
    setState({
      codes: keep,
      provenanceReady: true,
      manualCodes: manual,
      autoSemester: nextSemester,
      autoProgram: nextSemester ? txt(state.program) : "",
      autoIntake: nextSemester ? txt(state.intake) : "",
      autoTrack: nextSemester ? trackSig() : "",
      autoCodes: recommended.slice(),
      autoDropped: trackOnly ? state.autoDropped.filter(stillRecommended) : [],
      activeSchedule: 0,
    });
    if (over.length) {
      toast(
        Tf("app.courses.tooManyCodes", {
          max: num(runtime.maxCodes, 0),
          codes: over.join(", "),
        }),
        "warn"
      );
    }
  }

  /** "החזרת הרשימה המומלצת" — מבטל את הביטולים הידניים ומסמן מחדש. */
  function restoreRecommended() {
    var target = txt(state.semester);
    if (!target || !runtime.semesterCourses.length) return;
    var capped = capRecommended(recommendedCodes(), state.manualCodes);
    setState({
      codes: uniq(capped.recommended.concat(state.manualCodes)),
      provenanceReady: true,
      autoSemester: target,
      autoProgram: txt(state.program),
      autoIntake: txt(state.intake),
      autoTrack: trackSig(),
      autoCodes: capped.recommended.slice(),
      autoDropped: [],
      activeSchedule: 0,
    });
  }

  /* --- חובת נוכחות (SPEC_V2 §2) ------------------------------------- */

  /**
   * ברירת המחדל של המתג (docs/DESIGN.md, Lecturers, "The switch starts off"):
   * דלוק רק כשהשרת אומר שהידיעון כותב שיש חובת נוכחות (``from_yedion`` של
   * ‏``attendance_info``). זה המקור היחיד לכלל — לדף אין עותק משלו.
   */
  function attendanceDefault(code, kind) {
    var info = attendanceInfoFor(code, kind);
    return !!info && info.from_yedion === true;
  }

  /** בחירה שמורה גוברת; מפתח חסר = ברירת המחדל של הרכיב. */
  function attendanceRequired(code, kind) {
    var byCourse = state.attendance[txt(code)];
    var value = byCourse ? byCourse[txt(kind)] : undefined;
    if (value === true || value === false) return value;
    return attendanceDefault(code, kind);
  }

  /** מפתח חסר = ברירת המחדל, ולכן בחירה ששווה לה נשמרת כמחיקה. */
  function setAttendance(code, kind, required) {
    var att = deepCopy(state.attendance) || {};
    var c = txt(code);
    var k = txt(kind);
    var byKind = att[c] || {};
    if (required === attendanceDefault(c, k)) delete byKind[k];
    else byKind[k] = required;
    if (Object.keys(byKind).length) att[c] = byKind;
    else delete att[c];
    setState({ attendance: att, activeSchedule: 0 });
  }

  /**
   * מה שנשלח ל-/api/solve: רק קורסים שנבחרו. בשרת מפתח חסר = חובה, ולכן כל
   * רכיב שהמתג שלו כבוי נשלח כ-``false`` מפורש — גם כשזו רק ברירת המחדל.
   * קורס שהנתונים שלו טרם הגיעו שולח רק את מה שנשמר, והשאר נחשב חובה.
   */
  function attendanceBody() {
    var out = {};
    var selected = selectedSet();
    function put(code, kind, required) {
      if (!out[code]) out[code] = {};
      out[code][kind] = required;
    }
    Object.keys(state.attendance).forEach(function (code) {
      if (!selected[code]) return;
      var byKind = state.attendance[code] || {};
      Object.keys(byKind).forEach(function (kind) {
        put(code, kind, byKind[kind] !== false);
      });
    });
    runtime.courses.forEach(function (course) {
      var code = txt(course.code);
      if (!selected[code]) return;
      kindsOf(course).forEach(function (kind) {
        if (!attendanceRequired(code, kind)) put(code, kind, false);
      });
    });
    return out;
  }

  /** סוגי הרכיבים של קורס שהמתג שלהם כבוי — בבחירה או בברירת המחדל. */
  function optionalKindsOf(course) {
    return kindsOf(course).filter(function (kind) {
      return !attendanceRequired(course.code, kind);
    });
  }

  /** סוגי הרכיבים של קורס, בסדר התצוגה של KIND_ORDER. */
  function kindsOf(course) {
    var kinds = uniq(
      (course.groups || []).map(function (g) {
        return txt(g.kind);
      })
    ).filter(Boolean);
    return kinds.sort(function (a, b) {
      var ka = KIND_ORDER.indexOf(a);
      var kb = KIND_ORDER.indexOf(b);
      if (ka === -1) ka = KIND_ORDER.length;
      if (kb === -1) kb = KIND_ORDER.length;
      if (ka !== kb) return ka - kb;
      return a < b ? -1 : a > b ? 1 : 0;
    });
  }

  /** רשומת ה-attendance_info של השרת לרכיב אחד, אם הגיעה. */
  function attendanceInfoFor(code, kind) {
    var byCourse = runtime.attendanceInfo[txt(code)];
    if (!byCourse) return null;
    var rec = byCourse[txt(kind)];
    return rec && typeof rec === "object" ? rec : null;
  }

  function viabilityOf(code, kind, groupId) {
    var v = runtime.solve && runtime.solve.viability;
    if (!v) return { ok: true, reason: "" };
    var byKind = v[txt(code)];
    if (!byKind) return { ok: true, reason: "" };
    var byGroup = byKind[txt(kind)];
    if (!byGroup) return { ok: true, reason: "" };
    var rec = byGroup[txt(groupId)];
    if (rec === undefined || rec === null) return { ok: true, reason: "" };
    if (typeof rec === "boolean") {
      return {
        ok: rec,
        reason: rec ? "" : T("app.lecturers.deadEndReason"),
      };
    }
    return {
      ok: rec.ok !== false,
      reason: txt(rec.reason || T("app.lecturers.deadEndReason")),
    };
  }

  /**
   * הדירוג של רכיב אחד — קורס וסוג — כפי שהשרת קורא אותו
   * ‏(scheduler.rankings_by_kind; ‏DESIGN.md → Lecturers, 2026-10-09).
   * רשימה שטוחה שנשמרה לפני כן נקראת לכל סוג שהמרצים שבה מלמדים בו, בסדר
   * שלה — כמו שלחיצה אחת דירגה מרצה בכל סוג שהוא מלמד.
   */
  function rankingFor(code, kind) {
    var entry = state.ranked[txt(code)];
    if (!entry) return [];
    if (Array.isArray(entry)) {
      var data = courseDataByCode(code);
      if (!data) return entry.slice();
      var teaching = Object.create(null);
      (data.groups || []).forEach(function (g) {
        if (txt(g.kind) === txt(kind)) teaching[normLecturer(g.lecturer)] = true;
      });
      return entry.filter(function (name) {
        return teaching[normLecturer(name)];
      });
    }
    var list = entry[txt(kind)];
    return Array.isArray(list) ? list.slice() : [];
  }

  /** ‏{סוג: [שמות]} לקורס אחד, בלי סוגים ריקים. */
  function rankingByKind(code) {
    var entry = state.ranked[txt(code)];
    var out = {};
    if (!entry) return out;
    if (!Array.isArray(entry)) {
      Object.keys(entry).forEach(function (kind) {
        if (Array.isArray(entry[kind]) && entry[kind].length) out[kind] = entry[kind].slice();
      });
      return out;
    }
    var data = courseDataByCode(code);
    uniq(
      ((data && data.groups) || []).map(function (g) {
        return txt(g.kind);
      })
    ).forEach(function (kind) {
      var list = rankingFor(code, kind);
      if (list.length) out[kind] = list;
    });
    return out;
  }

  function rankOf(code, kind, lecturer) {
    var i = rankingFor(code, kind).indexOf(txt(lecturer));
    return i === -1 ? 0 : i + 1;
  }

  /** האם לרשומת דירוג אחת יש שם כלשהו — בכל אחת משתי הצורות. */
  function rankingHasNames(entry) {
    if (Array.isArray(entry)) return entry.length > 0;
    return !!entry && typeof entry === "object" && Object.keys(entry).some(function (k) {
      return Array.isArray(entry[k]) && entry[k].length > 0;
    });
  }

  /**
   * עותק של מפת {קוד: ...} עם הקורסים שנבחרו בלבד.
   * רשומה רדומה של קורס שירד מהרשימה נשמרת במצב (‏migratePins לא מוחק
   * אותה), ולכן כל מי שמדווח או שולח חייב לסנן — אחרת יוצהר על נעיצות
   * שאינן שייכות לשום קורס שעל המסך.
   */
  function pickedFor(map) {
    var selected = selectedSet();
    var out = {};
    Object.keys(map || {}).forEach(function (code) {
      if (selected[txt(code)]) out[code] = deepCopy(map[code]);
    });
    return out;
  }

  function rankedCount() {
    var n = 0;
    var picked = pickedFor(state.ranked);
    Object.keys(picked).forEach(function (code) {
      var entry = picked[code];
      if (Array.isArray(entry)) {
        n += entry.length;
        return;
      }
      Object.keys(entry || {}).forEach(function (kind) {
        n += (entry[kind] || []).length;
      });
    });
    return n;
  }

  /** קורסים בלי נתוני קבוצות — מ-/api/courses ומ-/api/solve, בלי כפילויות. */
  function notOfferedList() {
    var out = [];
    var seen = Object.create(null);
    var add = function (rec) {
      var code = txt(rec.code);
      if (!code || seen[code]) return;
      seen[code] = true;
      out.push({
        code: code,
        name: txt(rec.name),
        reason: txt(rec.reason || rec.error),
        // ‏"no_groups" / "missing_data" / "semester_mismatch" מהשרת. הוא
        // מה שמאפשר לומר בלי רשת *מה* חסר, במקום להציע משיכה חוזרת.
        kind: txt(rec.kind),
        needs_scrape: rec.needs_scrape === true,
      });
    };
    runtime.notOffered.forEach(add);
    if (runtime.solve) pickList(runtime.solve, ["not_offered"], "code").forEach(add);
    return out;
  }

  /**
   * למה אין לקורס הזה קבוצות, בלשון שמתאימה לשרת שמציג אותה.
   *
   * ‏עם רשת נשארת הסיבה של השרת, שמדברת על הידיעון ועל משיכה חוזרת. בלי
   * רשת — המצב המאורח, שבו הכול בא מהקטלוג הלילי — אומרים את העובדה
   * עצמה: או שלא נפתחו קבוצות בסמסטר הזה, או שהקורס אינו בקטלוג.
   */
  function missingReason(rec, fallback) {
    if (!runtime.canFetch) {
      if (rec.kind === "no_groups") return T("app.lecturers.missing.reasonNoGroups");
      if (rec.kind === "missing_data") return T("app.lecturers.missing.reasonNotInCatalog");
    }
    if (rec.reason) return rec.reason;
    return fallback === undefined ? "" : fallback;
  }

  /**
   * ‏האם לכל קוד שנבחר כבר יש תשובה מהשרת — נתוני קבוצות, או הסבר מדוע
   * אין. ‏false כל עוד משהו בדרך, וזה בדיוק מה שמצדיק "ממתין".
   */
  function allSelectedAnswered() {
    if (!state.codes.length) return false;
    if (runtime.coursesBusy || !runtime.ready) return false;
    var explained = Object.create(null);
    notOfferedList().forEach(function (rec) {
      explained[rec.code] = true;
    });
    return state.codes.every(function (code) {
      var c = txt(code);
      return !!courseDataByCode(c) || explained[c] === true;
    });
  }

  function schedules() {
    // ‏בלי מועדים כל "מערכת" היא שבוע ריק. המצב הריק אומר למה, ולכן אין
    // ‏מה להציג — לא כרטיסים, לא רשת ולא "מערכת 1 מתוך 5".
    if (noTimesCase()) return [];
    return runtime.solve ? pickList(runtime.solve, ["schedules"], null) : [];
  }

  /* --- מועדים שעוד לא פורסמו ------------------------------------------ */

  /**
   * ‏הסמסטר נפתח בידיעון — יש בו קבוצות — ואין לאף אחת מהן מפגש קבוע.
   * ‏נקבע מ-``timed_by_term`` של ‏/api/bootstrap, ולא מאות סמסטר: כשהבנייה
   * הלילית תביא מועדים, התשובה תשתנה מעצמה. סמסטר בלי קבוצות כלל (קיץ)
   * אינו "מועדים שלא פורסמו" — הוא לא נפתח, וזה נאמר במקום אחר.
   */
  function termTimesMissing(term) {
    var rec = termTiming(term);
    return !!rec && num(rec.groups, 0) > 0 && num(rec.timed, 0) === 0;
  }

  function termTiming(term) {
    var byTerm = runtime.bootstrap && runtime.bootstrap.timed_by_term;
    return byTerm && txt(term) ? byTerm[txt(term)] || null : null;
  }

  /**
   * ‏הסמסטר נפתח, ולפחות לקבוצה אחת שלו יש מועד — אבל לפחות ממחצית הקבוצות.
   * ‏termTimesMissing דורש אפס, ולכן בסמסטר כזה הוא שותק, ובחירה מעורבת הציגה
   * ‏חלק מהשבוע בלי לומר זאת (‏F02, ‏2026-12-13).
   * ‏הנתונים אינם אומרים *למה* לקבוצה אין מועד — פרויקט, למשל, אין לו מועד קבוע
   * ‏מלכתחילה — ולכן הנוסח מתאר רק מה מופיע בידיעון, ולא מה עוד יפורסם.
   * ‏הסף הוא ערך לוגי ולא נוסח, ולכן הוא כאן ולא ב-strings.json. 50% נבחר באישור;
   * ‏בדיוק מחצית אינו דליל.
   */
  var SPARSE_SHARE = 0.5;

  function termTimesSparse(term) {
    var rec = termTiming(term);
    if (!rec) return false;
    var groups = num(rec.groups, 0);
    var timed = num(rec.timed, 0);
    return groups > 0 && timed > 0 && timed < groups * SPARSE_SHARE;
  }

  /**
   * ‏בסמסטר דליל, המערכת שמוצגת חלקית: לרכיב אחד לפחות שבה (הרצאה, תרגול,
   * ‏פרויקט...) אין מועד, ולכן אין לו בלוק. ‏unscheduled הוא unscheduledCourses()
   * ‏של המערכת הזו — מה שנבחר בפועל, ולא כל הקבוצות: רכיב שיש לו חלופה עם מועד
   * ‏משובץ בה, ואינו חסר. אותה רשימה ממלאת את שורת "ללא מועד קבוע", ולכן
   * ‏האזהרה מופיעה רק כשהפירוט מופיע לצידה. בחירה שכולה בלי מועד אינה מגיעה
   * ‏לכאן — אין לה מערכת (noTimesCase). בסמסטר שאינו דליל — כמו קודם: רק השורה.
   */
  function partialTimes(unscheduled) {
    return unscheduled.length > 0 && termTimesSparse(state.term);
  }

  /**
   * ‏יש קורסים מסומנים עם קבוצות, ולאף אחת מהן אין מועד. קורס בלי קבוצות
   * כלל אינו מכריע לכאן או לכאן; עד שהנתונים חוזרים מ-/api/courses — לא.
   */
  function selectedCoursesUntimed() {
    if (!state.codes.length || runtime.coursesBusy || runtime.coursesError) return false;
    var picked = Object.create(null);
    state.codes.forEach(function (code) {
      picked[txt(code)] = true;
    });
    var withGroups = 0;
    for (var i = 0; i < runtime.courses.length; i++) {
      var course = runtime.courses[i];
      if (!picked[course.code] || !course.groups.length) continue;
      withGroups += 1;
      for (var j = 0; j < course.groups.length; j++) {
        if (course.groups[j].meetings.length) return false;
      }
    }
    return withGroups > 0;
  }

  /** ‏"term" — כל הסמסטר בלי מועדים; ‏"courses" — רק הקורסים שנבחרו; או "". */
  function noTimesCase() {
    if (termTimesMissing(state.term)) return "term";
    if (selectedCoursesUntimed()) return "courses";
    return "";
  }

  function noTimesBody(which) {
    if (which === "courses") return T("app.noTimes.bodyCourses");
    var label = "";
    termOptions().forEach(function (opt) {
      if (opt.value === txt(state.term)) label = opt.label;
    });
    var key = which === "partial" ? "app.noTimes.bodyTermPartial" : "app.noTimes.bodyTerm";
    return Tf(key, { term: label || txt(state.term) });
  }

  /** ‏סמסטרים שהחלון כבר הוצג עליהם בסשן הזה. ‏sessionStorage, ואם אין — זיכרון. */
  var NO_TIMES_SEEN_KEY = "slotwise_no_times_seen";
  var noTimesSeen = Object.create(null);

  function noTimesWasShown(term) {
    if (noTimesSeen[term]) return true;
    try {
      var list = JSON.parse(window.sessionStorage.getItem(NO_TIMES_SEEN_KEY) || "[]");
      return Array.isArray(list) && list.indexOf(term) !== -1;
    } catch (e) {
      return false;
    }
  }

  function markNoTimesShown(term) {
    noTimesSeen[term] = true;
    try {
      var list = JSON.parse(window.sessionStorage.getItem(NO_TIMES_SEEN_KEY) || "[]");
      if (!Array.isArray(list)) list = [];
      if (list.indexOf(term) === -1) list.push(term);
      window.sessionStorage.setItem(NO_TIMES_SEEN_KEY, JSON.stringify(list));
    } catch (e) {
      /* בלי sessionStorage — הזיכרון של הדף מספיק */
    }
  }

  /**
   * ‏החלון נפתח ברגע שנבחר סמסטר בלי מועדים, או סמסטר שרק מעט מהמועדים שלו
   * ‏פורסמו (termTimesSparse) — פעם אחת לסמסטר בכל סשן — ונסגר מעצמו אם הסמסטר
   * ‏הוחלף בינתיים. נקרא בסוף כל render().
   */
  function syncNoTimesDialog() {
    var dlg = ui.noTimesDialog;
    if (!dlg || typeof dlg.showModal !== "function") return;
    var term = txt(state.term);
    var which = termTimesMissing(term) ? "term" : termTimesSparse(term) ? "partial" : "";
    if (dlg.open) {
      if (!which || dlg.getAttribute("data-term") !== term) dlg.close();
      return;
    }
    if (!which || noTimesWasShown(term)) return;
    markNoTimesShown(term);
    setText(
      ui.noTimesTitle,
      T(which === "partial" ? "app.noTimes.titlePartial" : "app.noTimes.title")
    );
    setText(ui.noTimesBody, noTimesBody(which));
    dlg.setAttribute("data-term", term);
    runtime.noTimesReturn = document.activeElement;
    // ‏הדף שמאחור אינו נגלל כל עוד החלון פתוח (style.css, ‏html.has-modal).
    setClass(document.documentElement, "has-modal", true);
    dlg.showModal();
    if (ui.noTimesOk) ui.noTimesOk.focus();
  }

  function wireNoTimesDialog() {
    var dlg = ui.noTimesDialog;
    if (!dlg) return;
    if (ui.noTimesOk) {
      ui.noTimesOk.addEventListener("click", function () {
        dlg.close();
      });
    }
    // ‏לחיצה על הרקע המעומעם סוגרת. לחיצה כזו מגיעה ל-<dialog> עצמו, וכך גם
    // ‏לחיצה על הריפוד שלו — ולכן ההכרעה לפי המיקום, מחוץ למלבן של החלון.
    dlg.addEventListener("click", function (ev) {
      if (ev.target !== dlg) return;
      var box = dlg.getBoundingClientRect();
      var inside =
        ev.clientX >= box.left && ev.clientX <= box.right &&
        ev.clientY >= box.top && ev.clientY <= box.bottom;
      if (!inside) dlg.close();
    });
    // ‏הפוקוס נשאר בחלון: ‏showModal() מוציא את הדף מסדר ה-Tab, אבל Tab מהפקד
    // ‏האחרון יוצא לשורת הכתובת. בחלון יש פקד אחד, ולכן הוא נשאר עליו.
    dlg.addEventListener("keydown", function (ev) {
      if (ev.key !== "Tab") return;
      ev.preventDefault();
      if (ui.noTimesOk) ui.noTimesOk.focus();
    });
    // ‏Esc סוגר מעצמו (אירוע cancel של <dialog>); בכל דרך הפוקוס חוזר למקום
    // ‏שממנו נבחר הסמסטר.
    dlg.addEventListener("close", function () {
      setClass(document.documentElement, "has-modal", false);
      var back = runtime.noTimesReturn;
      runtime.noTimesReturn = null;
      // ‏בלי מקום ממשי לחזור אליו (הפוקוס היה על body) — לתיבה שבה נבחר הסמסטר.
      if (!back || back === document.body || !back.isConnected) {
        back = usesPlanSemester() ? ui.selPlanSemester : ui.selTerm;
      }
      if (back && typeof back.focus === "function") back.focus();
    });
  }

  function activeSchedule() {
    var list = schedules();
    if (!list.length) return null;
    return list[clamp(state.activeSchedule, 0, list.length - 1)];
  }

  function colorOf(code) {
    var idx = runtime.colors[txt(code)];
    return idx === undefined ? crc32(txt(code).trim()) % PALETTE_SIZE : idx;
  }

  function refreshColorMap() {
    var codes = state.codes.slice();
    runtime.courses.forEach(function (c) {
      codes.push(c.code);
    });
    runtime.colors = buildColorMap(codes);
  }

  function anyBusy() {
    return (
      runtime.solveBusy ||
      runtime.coursesBusy ||
      !runtime.ready
    );
  }

  /* =====================================================================
   * 6. משיכת נתונים
   * ===================================================================== */

  function fetchBootstrap() {
    return getJSON("/api/bootstrap")
      .then(function (data) {
        runtime.bootstrap = data;
        runtime.bootstrapError = null;
        runtime.maxCodes = num(data && data.limits ? data.limits.max_codes : null, 0);
        runtime.curriculumAvailable = readCurriculumAvailable(data);
        runtime.canFetch = readFetchOnDemand(data);
        // רשימת המסלולים. ברירת המחדל היא המסלול שיש לו קובץ תוכנית, כדי
        // שסטודנט/ית תוכנה לא תצטרך לבחור כלום; כל השאר בוחרים "אחר"
        // ומקבלים את הקטלוג המלא במקום רשימה של מחלקה זרה.
        if (Array.isArray(data.programs) && data.programs.length) {
          runtime.programs = data.programs;
        }
        applyBootstrapDefaults(data);
        fetchCatalogMeta();
        runtime.ready = true;
        render();
        syncData(true);
        ensureCatalogBrowse();
      })
      .catch(function (err) {
        runtime.bootstrapError = errorText(err);
        runtime.ready = true;
        render();
      });
  }


  var appliedDefaults = false;

  /** ברירות מחדל מהפרופיל — רק כשאין מצב שמור. */
  function applyBootstrapDefaults(data) {
    if (appliedDefaults) return;
    appliedDefaults = true;

    var defaults = (data && data.defaults) || {};
    var profile = (data && data.profile) || {};
    var student = profile.student || {};
    var prefs = profile.preferences || {};

    // ‏נקודת הייחוס לסימון הסעיפים: מה שהיישום היה בוחר לסטודנט/ית הזה/ו
    // בלי שום קלט. נשמרת **תמיד**, גם כשיש מצב משוחזר — אחרת למי שחוזר/ת
    // לא היה מול מה להשוות, וזו בדיוק הנקודה שבה הסימון איבד את משמעותו.
    // ‏defaultState() הוא הגיבוי כשהשרת לא אמר דבר; אותה נוסחה בדיוק שבה
    // משתמש הגוש שמתחת, כדי ששני המקומות לא ייפרדו.
    var fallback = defaultState();
    var baseEarly = num(defaults.earliest, null);
    var baseLate = num(defaults.latest, null);
    runtime.baseline = {
      forbidFriday:
        defaults.forbid_friday === true || prefs.forbid_friday === true,
      earliest: baseEarly === null ? fallback.earliest : baseEarly,
      latest: baseLate === null ? fallback.latest : baseLate,
    };

    var academic =
      txt(defaults.academic_year) ||
      txt(student.academic_year) ||
      txt(data && data.year) ||
      state.academicYear;
    if (academic) state.academicYear = academic;

    // מטמון השמות נבנה תמיד — גם אחרי שחזור — כדי שקורס מסמסטר אחר
    // יוצג בשמו ולא כ"קורס 61753".
    pickList(profile, ["selected_courses"], "code").forEach(function (rec) {
      var code = txt(rec.code);
      if (!code) return;
      var prev = state.known[code] || {};
      state.known[code] = {
        name: txt(rec.name) || prev.name || "",
        credits: pickCredits(creditsFromRecord(rec), prev.credits),
        semester: txt(rec.from_semester) || prev.semester || "",
      };
    });

    if (!runtime.restored) {
      // ‏שנה וסמסטר **אינם** נקבעים כאן, בכוונה. ‏profile.json הוא הבחירה
      // של סטודנט/ית אחד/ת, ולהחיל אותה על כל מי שפותח/ת את הדף פירושו
      // לנחש זהות — וניחוש שנראה בדיוק כמו בחירה. ‏הן נשארות ריקות עד
      // שבוחרים, וההעדפות שמתחת (יעד ימים, שעות, שישי) כן נטענות: הן
      // ברירות מחדל סבירות ולא טענה על מי המשתמש/ת.
      // ‏יעד הימים **אינו** נקבע כאן, מאותה סיבה שהשנה והסמסטר אינם:
      // ‏profile.json הוא ההעדפה של סטודנט/ית אחת, ולהחיל אותה על כל מי
      // שפותח/ת את הדף פירושו לבחור בשמה. שאר ההעדפות כאן (שישה, שעות)
      // הן ברירות מחדל ניטרליות — "בלי הגבלה" — ולא דעה.
      if (defaults.forbid_friday === true || prefs.forbid_friday === true) {
        state.forbidFriday = true;
      }
      var tn = num(defaults.top_n, null);
      if (tn !== null) state.topN = clamp(Math.round(tn), 1, 20);
      var early = num(defaults.earliest, null);
      if (early !== null) state.earliest = early;
      var late = num(defaults.latest, null);
      if (late !== null) state.latest = late;

      // ‏defaults.codes (הבחירה מ-data/profile.json) *אינו* מסמן קורסים.
      // הוא רשימה אישית של סטודנט/ית אחד/ת, והיא כללה גם קורס מסמסטר 4
      // — כך שכל מי שפתח/ה את העמוד קיבל/ה אותו מסומן, ובחירת שנה
      // וסמסטר אחרים לא שינתה זאת. מה שמסמן הוא רשימת ההמלצה של הסמסטר
      // שנבחר, ב-``applyRecommendedDefaults``. השמות מהפרופיל עדיין
      // נשמרים במטמון למעלה, כדי שקורס כזה יוצג בשמו כשמוסיפים אותו.
    }

    var resolved = semesterOf(state.studyYear, state.term);
    // ``defaults.semester`` הוא ``curriculum_semester`` מ-profile.json. בלי
    // תוכנית טעונה הוא מצביע על סמסטר שאינו קיים, והיה שולח
    // /api/semester/5/courses לשוא ומצהיר "סמסטר 5 בתוכנית הלימודים".
    var mayGuess = !runtime.restored && runtime.curriculumAvailable !== false;
    state.semester = resolved || (mayGuess ? txt(defaults.semester) : "");
    saveState();
  }

  /** החתימה של רשימת הסמסטר: מה שהשרת קיבל כשנשאל עליה. */
  function semesterKey() {
    return [txt(state.semester), txt(state.program), txt(state.intake), trackSig()].join("|");
  }

  function fetchSemesterCourses() {
    var sem = txt(state.semester);
    // הקידום קורה **לפני** הענף של "אין סמסטר", ולא אחריו. מעבר לקיץ הוא
    // בקשה חדשה לכל דבר — "אל תציג סמסטר" — ובלי הקידום תשובה של הסמסטר
    // הקודם שעדיין באוויר הייתה עוברת את השומר ומחילה את ההמלצה שלו על
    // בחירה שכבר עברה הלאה.
    var my = ++seq.semester;
    if (!sem) {
      runtime.semesterCourses = [];
      runtime.semesterCoursesFor = "";
      runtime.semesterNotes = null;
      runtime.semesterError = null;
      runtime.semesterCurriculumAvailable = null;
      runtime.semesterBusy = false;
      // "אין סמסטר בתוכנית" (למשל קיץ) הוא תשובה, לא המתנה.
      runtime.semesterFetched = true;
      // אין סמסטר ⇒ אין המלצה. מסירים את מה שסימנו עבור הסמסטר הקודם,
      // אחרת הקורסים שלו נשארים מסומנים ומוצגים כ"מחוץ לסמסטר הזה".
      applyRecommendedDefaults("");
      render();
      ensureCatalogBrowse();
      return Promise.resolve();
    }
    runtime.semesterBusy = true;
    var forKey = semesterKey();
    return getJSON(
      "/api/semester/" + encodeURIComponent(sem) + "/courses" +
        "?program=" + encodeURIComponent(state.program || "") +
        "&intake=" + encodeURIComponent(state.intake || "") +
        "&specialization=" + encodeURIComponent(chosenSpecialization()) +
        "&route=" + encodeURIComponent(chosenRoute())
    )
      .then(function (data) {
        if (my !== seq.semester) return;
        runtime.semesterBusy = false;
        runtime.semesterFetched = true;
        // ‏SPEC §4: השרת אומר במפורש אם יש תוכנית לימודים טעונה. אין דגל —
        // ``null``, והרשימה עצמה מכריעה.
        runtime.semesterCurriculumAvailable = readCurriculumAvailable(data);
        runtime.semesterCourses = pickList(data, ["courses", "items"], "code")
          .map(normalizeSemesterCourse)
          .filter(function (rec) {
            return !!rec.code;
          });
        runtime.semesterCoursesFor = forKey;
        runtime.semesterNotes = (data && data.semester_notes) || null;
        runtime.semesterError = null;
        runtime.semesterCourses.forEach(function (rec) {
          var prev = state.known[rec.code] || {};
          state.known[rec.code] = {
            name: rec.name || prev.name || "",
            credits: pickCredits(rec.credits, prev.credits),
            semester: sem,
          };
        });
        // מה שהקטלוג יודע, לפני שמסיקים משהו מ-``offered``.
        runtime.semesterCatalogCount = num(
          data && data.fallback ? data.fallback.catalog_count : null,
          null
        );
        var semInfo = (data && data.info) || {};
        // ‏false בלבד הוא אזהרה. ‏undefined פירושו "השרת לא אמר", וזה לא
        // אותו דבר — תוכנית שאין בה בדיקת סכום אינה תוכנית חשודה.
        runtime.semesterReconciles = semInfo.reconciles === false ? false : null;
        // כאן, ולא ב-onYearTermChange: רק עכשיו רשימת הסמסטר החדש בידינו.
        // הפעלה מוקדמת יותר הייתה מסמנת את קורסי הסמסטר *הקודם*.
        applyRecommendedDefaults(sem);
        saveState();
        render();
        ensureCatalogBrowse();
      })
      .catch(function (err) {
        if (my !== seq.semester) return;
        // המשיכה נכשלה — לשכוח את החתימה, אחרת syncData יחשוב שהנתונים
        // כבר בידינו ולא ינסה שוב עד רענון הדף.
        lastSig.semester = null;
        runtime.semesterBusy = false;
        runtime.semesterFetched = true;
        runtime.semesterCurriculumAvailable = null;
        runtime.semesterCourses = [];
        runtime.semesterCoursesFor = "";
        runtime.semesterNotes = null;
        runtime.semesterError = errorText(err);
        render();
        // גם כישלון כזה לא משאיר מסך ריק: עוברים לעיון בקטלוג.
        ensureCatalogBrowse();
      });
  }

  function normalizeSemesterCourse(rec) {
    return {
      code: txt(rec.code),
      name: txt(rec.name),
      credits: creditsFromRecord(rec),
      he: num(rec.he, 0),
      te: num(rec.te, 0),
      ma: num(rec.ma, 0),
      pr: num(rec.pr, 0),
      prereq: Array.isArray(rec.prereq) ? rec.prereq.map(txt) : [],
      tied_with: Array.isArray(rec.tied_with) ? rec.tied_with.map(txt) : [],
      note: txt(rec.note),
      cond: txt(rec.cond),
      // חלופות הדדיות. הרשימה הזאת היא whitelist — שדה שלא נכתב כאן פשוט
      // נעלם, ולכן שני אלה חייבים לנחות יחד עם השינוי ב-api.py.
      placement: rec.placement === true,
      physicsTrack: txt(rec.physics_track),
      track: txt(rec.track),
      // ‏הקורס שייך להתמחות/למסלול שנבחרו בשלב 1 — מומלץ כמו קורס ליבה.
      trackChosen: rec.track_chosen === true,
      // ‏"מחליף את …" — מטבלת ההחלפות של התוכנית: [{code, name}].
      replaces: Array.isArray(rec.replaces) ? rec.replaces : [],
      offered: rec.offered !== false,
      has_data: rec.has_data === true,
    };
  }

  function fetchCourses() {
    if (!state.codes.length) {
      runtime.courses = [];
      runtime.notOffered = [];
      runtime.coursesError = null;
      runtime.fetching = Object.create(null);
      runtime.sources = Object.create(null);
      runtime.fetchSkipped = [];
      runtime.attendanceInfo = Object.create(null);
      refreshColorMap();
      render();
      return Promise.resolve();
    }
    var my = ++seq.courses;
    runtime.coursesBusy = true;
    // ‏SPEC_V2 §1: כל קוד שאין לו נתונים בזיכרון נמשך עכשיו מהידיעון (בלי התחברות),
    // ולכן השורה שלו בשלב 2 מציגה "טוען נתונים…" עד שהתשובה חוזרת. משיכה כזו
    // לוקחת שנייה-שתיים לקורס, ולכן היא נראית — שקט כאן היה נראה כמו תקיעה.
    var pendingFetch = Object.create(null);
    state.codes.forEach(function (code) {
      var c = txt(code);
      if (c && !courseDataByCode(c)) pendingFetch[c] = true;
    });
    runtime.fetching = pendingFetch;
    render();
    return postJSON("/api/courses", {
      codes: state.codes.slice(),
      semester: state.term,
      year: state.academicYear,
      // רק לשם המוצג: קורס מתוכנית הלימודים נקרא כפי שהתוכנית מדפיסה אותו.
      program: txt(state.program),
      intake: txt(state.intake),
      fetch_missing: true,
    })
      .then(function (data) {
        if (my !== seq.courses) return;
        runtime.coursesBusy = false;
        runtime.fetching = Object.create(null);
        runtime.courses = pickList(data, ["courses", "items"], "code").map(
          normalizeCourse
        );
        runtime.notOffered = pickList(
          data,
          ["not_offered", "notOffered"],
          "code"
        ).map(function (rec) {
          return {
            code: txt(rec.code),
            name: txt(rec.name),
            reason: txt(rec.reason || rec.error),
            kind: txt(rec.kind),
            needs_scrape: rec.needs_scrape === true,
          };
        });
        runtime.coursesError = null;
        runtime.coursesRateLimited = false;

        // מאיפה הגיע כל קורס: "db" (היה שמור), "fetched" (נמשך עכשיו),
        // "unavailable" (הידיעון לא נתן) או "skipped" (מכסת המשיכות נגמרה).
        var sources = Object.create(null);
        // המפה הראשית מגיעה מהשרת (``sources``); הרשימות רק ממלאות סיבות.
        var serverSources = data && data.sources;
        if (serverSources && typeof serverSources === "object") {
          Object.keys(serverSources).forEach(function (code) {
            sources[txt(code)] = { source: txt(serverSources[code]), reason: "" };
          });
        }
        runtime.courses.forEach(function (c) {
          sources[c.code] = {
            source: txt(c.source) || txt(sources[c.code] && sources[c.code].source) || "db",
            reason: "",
          };
        });
        runtime.notOffered.forEach(function (rec) {
          sources[rec.code] = {
            source: txt(rec.source) || "unavailable",
            reason: txt(rec.reason),
            kind: txt(rec.kind),
          };
        });

        // מכסת המשיכות: הקורסים שנדחו לבקשה הבאה. השרת מדווח עליהם גם
        // ב-``not_offered``, אבל שם הסיבה נראית ככישלון — וזו רק המתנה.
        var fetchReport = (data && data.fetch) || {};
        runtime.fetchSkipped = pickList(
          fetchReport.skipped !== undefined ? fetchReport : data,
          ["skipped", "fetch_skipped", "not_fetched"],
          "code"
        )
          .map(function (rec) {
            return { code: txt(rec.code), reason: txt(rec.reason) };
          })
          .filter(function (rec) {
            return !!rec.code;
          });

        var attInfo = data && data.attendance;
        runtime.attendanceInfo =
          attInfo && typeof attInfo === "object" ? attInfo : Object.create(null);
        runtime.fetchSkipped.forEach(function (rec) {
          // בלי רשת ``skip_all`` מדווח על כל קוד שהתבקש, וכתיבה לכאן הייתה
          // מוחקת את הסיבה האמיתית ("לא נפתחו קבוצות") ומחליפה אותה
          // ב"לא פנינו לידיעון" — על קורסים תקינים בדיוק כמו על חסרים.
          if (!runtime.canFetch) return;
          sources[rec.code] = { source: "skipped", reason: rec.reason };
        });
        runtime.sources = sources;

        runtime.courses.forEach(function (c) {
          var prev = state.known[c.code] || {};
          state.known[c.code] = {
            name: c.name || prev.name || "",
            // השרת קודם למטמון, ולא הפוך: תשובה טרייה חייבת לתקן ערך
            // שנשמר ב-localStorage, אחרת המספר הראשון שנראה אי-פעם קופא לנצח.
            // זהה לכותב שב-``fetchSemesterCourses``.
            credits: pickCredits(c.credits, prev.credits),
            semester: prev.semester || "",
          };
        });
        // נעיצה ישנה שהפכה לדירוג משנה את גוף הבקשה לפותר. בלי חישוב מחדש
        // המסך היה נשאר עם תשובה שנבנתה בלי הדירוג החדש.
        var resolve = migratePins();
        // ‏ברירת המחדל של חובת הנוכחות מגיעה עם הקורסים (attendanceDefault).
        // ‏/api/solve יוצא במקביל ל-/api/courses, ובקשה שיצאה לפני התשובה
        // הזו נשלחה בלי ה-``false`` של הרכיבים הכבויים — כלומר הכול חובה.
        if (
          runtime.solvedAttendance !== null &&
          JSON.stringify(attendanceBody()) !== runtime.solvedAttendance
        ) {
          resolve = true;
        }
        if (resolve) scheduleSolve(0);
        refreshColorMap();
        render();
      })
      .catch(function (err) {
        if (my !== seq.courses) return;
        // אותה סיבה: בלי איפוס החתימה, כשל חד-פעמי אחד היה משאיר את שלב 4
        // ריק לכל אורך הסשן ומצהיר שאין נתונים במסד — בזמן ש-/api/solve
        // עובד מול אותו מסד בדיוק. כל שינוי הבא ינסה למשוך שוב.
        lastSig.courses = null;
        runtime.coursesBusy = false;
        runtime.fetching = Object.create(null);
        runtime.coursesRateLimited = isRateLimited(err);
        if (runtime.coursesRateLimited) {
          // ‏מה שכבר על המסך נכון — רק העדכון מחכה. לא מרוקנים אותו.
          runtime.coursesError = rateLimitedText(err);
        } else {
          runtime.courses = [];
          runtime.coursesError = errorText(err);
        }
        render();
      });
  }

  function normalizeCourse(rec) {
    return {
      code: txt(rec.code),
      name: txt(rec.name),
      credits: creditsFromRecord(rec),
      tied_with: Array.isArray(rec.tied_with) ? rec.tied_with.map(txt) : [],
      freshness: rec.freshness || rec.meta || null,
      warnings: pickList(rec, ["warnings"], null),
      curriculum_semester: txt(rec.curriculum_semester),
      // ‏"db" | "fetched" | "unavailable" — מאיפה הגיעו הנתונים בבקשה הזו.
      source: txt(rec.source),
      groups: pickList(rec, ["groups"], "group_id").map(normalizeGroup),
    };
  }

  function normalizeGroup(rec) {
    return {
      group_id: txt(rec.group_id !== undefined ? rec.group_id : rec.id),
      kind: txt(rec.kind),
      lecturer: txt(rec.lecturer),
      note: txt(rec.note),
      // ‏הודעת המצב של הידיעון על הקבוצה. שדה נפרד מ-``note``, שנושא
      // הערות שיוך וחובת נוכחות — ראו ``models.Group``.
      status_note: txt(rec.status_note),
      linked_to: Array.isArray(rec.linked_to) ? rec.linked_to.map(txt) : [],
      meetings: pickList(rec, ["meetings"], null).map(normalizeMeeting),
    };
  }

  function normalizeMeeting(rec) {
    return {
      day: Math.round(num(rec.day, 0)),
      start: toMinutes(rec.start),
      end: toMinutes(rec.end),
      room: txt(rec.room),
      building: txt(rec.building),
      semester: txt(rec.semester),
    };
  }

  /**
   * נעיצות שנשמרו לפני 2026-10-09 הופכות לדירוג (DESIGN.md → Lecturers,
   * "Saved pins"): המרצה של הקבוצה הנעוצה מקבל/ת דירוג 1 בסוג שלה, אלא אם
   * הסוג הזה כבר מדורג. הנעיצה נמחקת, וטוסט אחד אומר זאת — פעם אחת, כי
   * ``state.pinned`` מתרוקן.
   *
   * ‏**קוד שאינו מסומן אינו נמחק כאן.** נעיצה של קורס שאין לו עדיין נתונים
   * מחכה לנתונים; דירוג וחובות נוכחות נשמרים גם לקורס שאינו מסומן כרגע,
   * כי הם תלויים רק בקורס עצמו.
   */
  function migratePins() {
    var changed = false;
    var converted = 0;

    Object.keys(state.pinned || {}).forEach(function (code) {
      var data = courseDataByCode(code);
      if (!data) return; // אין עדיין נתונים — לא נוגעים
      var byKind = state.pinned[code] || {};
      Object.keys(byKind).forEach(function (kind) {
        var gid = txt(byKind[kind]);
        var group = (data.groups || []).filter(function (g) {
          return txt(g.kind) === txt(kind) && txt(g.group_id) === gid;
        })[0];
        var name = group ? txt(group.lecturer) : "";
        if (name) {
          var per = rankingByKind(code);
          if (!(per[kind] && per[kind].length)) {
            per[kind] = [name];
            state.ranked[code] = per;
          }
          converted += 1;
        }
      });
      delete state.pinned[code];
      changed = true;
    });

    if (!changed) return false;
    saveState();
    if (converted) toast(T("app.lecturers.pinsConverted"), "ok");
    return true;
  }

  function searchCatalog(query) {
    var q = txt(query).trim();
    runtime.catalogQuery = q;
    if (q.length < 2) {
      runtime.catalogResults = [];
      runtime.catalogError = null;
      runtime.catalogBusy = false;
      renderSearchResults();
      return Promise.resolve();
    }
    var my = ++seq.catalog;
    runtime.catalogBusy = true;
    renderSearchResults();
    return getJSON(
      "/api/catalog/search?q=" + encodeURIComponent(q) + "&limit=25" + planParams()
    )
      .then(function (data) {
        if (my !== seq.catalog) return;
        runtime.catalogBusy = false;
        runtime.catalogResults = pickList(
          data,
          ["results", "courses", "items", "matches"],
          "code"
        ).map(function (rec) {
          return {
            code: txt(rec.code),
            name: txt(rec.name),
            credits: creditsFromRecord(rec),
            in_curriculum: rec.in_curriculum === true,
            curriculum_semester: txt(
              rec.curriculum_semester !== undefined
                ? rec.curriculum_semester
                : rec.semester
            ),
            programs: ownerList(rec),
          };
        });
        runtime.catalogError = null;
        renderSearchResults();
      })
      .catch(function (err) {
        if (my !== seq.catalog) return;
        runtime.catalogBusy = false;
        runtime.catalogResults = [];
        runtime.catalogError = errorText(err);
        renderSearchResults();
      });
  }

  /**
   * ‏SPEC §4 — עיון בקטלוג המלא. זה המסלול של מי שתוכנית המחלקה שלו/ה אינה
   * טעונה: חיפוש לפי שם, קוד או תחילית קוד, ישירות מול ``/api/catalog/browse``.
   * שאילתה ריקה מחזירה את תחילת הקטלוג — כדי שהמסך לעולם לא יהיה ריק.
   */
  function browseCatalog(query) {
    var q = txt(query).trim();
    runtime.browseQuery = q;
    runtime.browseLoaded = true;
    // שאילתה חדשה לא נשפטת לפי כישלון קודם. בלי השורה הזאת
    // שגיאה אחת (400 על תחילית קוד, הפעלה מחדש של השרת) הייתה נועלת
    // את מצב הקטלוג עד רענון הדף.
    runtime.browseError = null;
    var my = ++seq.browse;
    runtime.browseBusy = true;
    // ‏"בתוכנית" ושמות המסלולים נקבעים מול המסלול הזה — החלפת מסלול
    // מחייבת טעינה מחדש (ensureCatalogBrowse).
    runtime.browseFor = planKey();
    renderCatalogBrowse();

    var params = "limit=" + BROWSE_LIMIT + planParams();
    // ספרות בלבד = תחילית קוד (כך סטודנטים חושבים על זה). כל השאר = שם.
    // עד 7 ספרות בלבד: זו המגבלה של /api/catalog/browse, ורצף ארוך יותר
    // (הדבקה או טעות הקלדה) צריך להחזיר "לא נמצא" — לא שגיאת 400.
    if (q) params += (/^\d{1,7}$/.test(q) ? "&prefix=" : "&q=") + encodeURIComponent(q);

    return getJSON("/api/catalog/browse?" + params)
      .then(function (data) {
        if (my !== seq.browse) return;
        runtime.browseBusy = false;
        runtime.browseError = null;
        runtime.browseTotal = num(data && (data.total !== undefined ? data.total : data.matched), null);
        runtime.browseResults = pickList(
          data,
          ["results", "courses", "items", "matches", "catalog"],
          "code"
        )
          .map(function (rec) {
            return {
              code: txt(rec.code),
              name: txt(rec.name),
              credits: creditsFromRecord(rec),
              in_curriculum: rec.in_curriculum === true,
              has_data: rec.has_data === true,
              offered: rec.offered !== false,
              programs: ownerList(rec),
            };
          })
          .filter(function (rec) {
            return !!rec.code;
          });
        renderCatalogBrowse();
      })
      .catch(function (err) {
        if (my !== seq.browse) return;
        runtime.browseBusy = false;
        runtime.browseResults = [];
        runtime.browseTotal = null;
        runtime.browseError = errorText(err);
        renderCatalogBrowse();
      });
  }

  /** טעינה ראשונה של הקטלוג ברגע שברור שאין רשימת קורסים מהתוכנית. */
  function ensureCatalogBrowse() {
    if (!catalogFallbackActive()) return;
    if (runtime.browseBusy) return;
    // כשהניסיון הקודם נכשל — לנסות שוב. ``browseLoaded`` לבדו היה אומר
    // "כבר ניסינו" גם על ניסיון שהסתיים בשגיאה, והופך תקלה חולפת לקבועה.
    // ‏וגם כשהמסלול התחלף: התגיות ושמות המסלולים נקבעו מול המסלול הקודם.
    if (runtime.browseLoaded && !runtime.browseError && runtime.browseFor === planKey()) {
      return;
    }
    browseCatalog(ui.search ? txt(ui.search.value) : "");
  }

  /* --- למי שייך קורס: המסלול של הסטודנט/ית ושמות המסלולים בחיפוש ------- */

  /**
   * ‏``program`` ו-``intake`` לחיפוש ולעיון בקטלוג — בדיוק כמו
   * ‏/api/semester/<n>/courses. בלעדיהם השרת סימן "בתוכנית" מול הנדסת
   * תוכנה לכל אחד/ת, ופיזיקה 2 של תעשייה וניהול הופיעה "מחוץ לתוכנית".
   */
  function planParams() {
    return (
      "&program=" + encodeURIComponent(txt(state.program)) +
      "&intake=" + encodeURIComponent(txt(state.intake))
    );
  }

  function planKey() {
    return txt(state.program) + "|" + txt(state.intake);
  }

  /** ‏``programs`` מהשרת: שמות המסלולים שתוכנית הלימודים שלהם כוללת את הקורס. */
  function ownerList(rec) {
    return Array.isArray(rec && rec.programs)
      ? rec.programs.map(txt).filter(Boolean)
      : [];
  }

  //: ‏"הנדסת תעשייה וניהול" ⇐ "תעשייה וניהול" בתווית הקצרה שליד שם הקורס.
  //: ‏השם המלא נשאר ב-title. ‏"הנדסה אזרחית" אינו מתחיל ב"הנדסת" ולכן נשאר.
  var OWNER_SHORT_PREFIX = /^הנדסת\s+/;

  //: כמה מסלולים מוצגים בשמם לפני "+N".
  var OWNER_SHOWN = 2;

  /**
   * התווית השקטה שליד שם הקורס: "· תעשייה וניהול", או "· א, ב +3".
   * המסלול של הסטודנט/ית ראשון, כדי שלעולם לא ייבלע ב-"+N".
   * ‏null כשאף תוכנית אינה כוללת את הקורס — אין מה לומר.
   */
  function ownerLabel(programs) {
    var list = (programs || []).slice();
    if (!list.length) return null;
    var mine = programEntry();
    var myLabel = mine ? txt(mine.label) : "";
    var at = myLabel ? list.indexOf(myLabel) : -1;
    if (at > 0) list.unshift(list.splice(at, 1)[0]);
    var shown = list.slice(0, OWNER_SHOWN).map(function (name) {
      return name.replace(OWNER_SHORT_PREFIX, "");
    });
    var more = list.length - shown.length;
    return el("span", {
      class: "course-programs",
      attrs: { title: Tf("app.search.programsTitle", { programs: list.join(", ") }) },
      text: more > 0
        ? Tf("app.search.programsMore", { programs: shown.join(", "), more: more })
        : Tf("app.search.programs", { programs: shown.join(", ") }),
    });
  }

  /**
   * ‏"השם הבסיסי" של קורס — מה שנשאר כשמורידים את סימון המחלקה.
   * ‏"פיזיקה 2ב", "פיזיקה 2 IE", "פיזיקה 2 מכ'" ו"פיזיקה 2 אז'" הם כולם
   * ‏"פיזיקה 2": עם מספר — עד סוף המספר הראשון. בלי מספר — בלי מילים
   * אחרונות שהן תג מחלקה (‏"ל'", ‏"IE"). ‏"א'"..."ט'" אינם תג אלא חלק:
   * ‏"פרויקט שלב א'" ו"…שלב ב'" הם שני קורסים, לא שתי גרסאות של אחד.
   */
  function baseCourseName(name) {
    var s = txt(name)
      .replace(/[׳’‘]/g, "'")
      .replace(/[״“”]/g, '"')
      .replace(/\s+/g, " ")
      .trim();
    var numbered = /^\D*?\d+/.exec(s);
    if (numbered) return numbered[0].trim();
    var words = s.split(" ");
    while (words.length > 1) {
      var last = words[words.length - 1];
      var tag = /^[A-Z]{1,3}$/.test(last) || (/'$/.test(last) && !/^[א-ט]'$/.test(last));
      if (!tag) break;
      words.pop();
    }
    return words.join(" ");
  }

  /**
   * הקורסים מהתוכנית שיש להם "תאומים" בתוצאות — אותו שם בסיסי, קורס אחר.
   * בדיוק המקרה של "פיזיקה 2": חמש תוצאות, ורק אחת מהן של הסטודנט/ית.
   * רשימה ריקה כשאין מסלול, כשאין תאומים, או כשכל התאומים בתוכנית.
   */
  function planTwins(results) {
    var program = txt(state.program);
    if (!program || program === "other") return [];
    var groups = Object.create(null);
    var order = [];
    (results || []).forEach(function (rec) {
      var key = baseCourseName(rec.name);
      if (!key) return;
      if (!groups[key]) {
        groups[key] = [];
        order.push(key);
      }
      groups[key].push(rec);
    });
    var out = [];
    order.forEach(function (key) {
      var group = groups[key];
      var mine = group.filter(function (rec) {
        return rec.in_curriculum === true;
      });
      if (group.length > 1 && mine.length && mine.length < group.length) {
        out.push.apply(out, mine);
      }
    });
    return out;
  }

  /** ממלא תבנית מ-strings.json, שבה כל ``{key}`` מוחלף בצומת DOM. */
  function fillNodes(node, template, parts) {
    String(template).split(/\{(\w+)\}/).forEach(function (piece, i) {
      if (i % 2) {
        if (parts[piece]) node.appendChild(parts[piece]);
      } else if (piece) {
        node.appendChild(document.createTextNode(piece));
      }
    });
    return node;
  }

  /**
   * ‏"בתוכנית שלך: פיזיקה 2 IE (11210)" — שורה אחת מעל הרשימה.
   * השם בתוך ‎<bdi>‎ והקוד ב-ltrCode: "IE" לטיני בתוך עברית, ובלי בידוד
   * הסוגריים מתהפכים.
   */
  function renderPlanHint(node, results) {
    if (!node) return;
    var twins = planTwins(results);
    clear(node);
    setHidden(node, !twins.length);
    if (!twins.length) return;
    var list = document.createDocumentFragment();
    twins.forEach(function (rec, i) {
      if (i) list.appendChild(document.createTextNode(", "));
      fillNodes(list, T("app.search.yourPlanItem"), {
        name: el("bdi", { class: "plan-hint-name", text: rec.name }),
        code: ltrCode(rec.code),
      });
    });
    fillNodes(node, T("app.search.yourPlan"), { list: list });
  }

  /** ‏הסטודנט/ית בחרו "בלי חפיפות בכלל". */
  function noOverlaps() {
    return state.overlaps === "none";
  }

  function buildSolveBody() {
    var body = {
      codes: state.codes.slice(),
      semester: state.term,
      year: state.academicYear,
      program: txt(state.program),
      intake: txt(state.intake),
      // ‏6 כשאין יעד: ‏days_penalty הוא ‎max(0, ימים - target)‎, ולכן 6 הוא
      // קנס אפס לכל מספר ימים — כלומר "בלי העדפה", ולא ניחוש. ‏4 היה
      // מעניש כל מערכת בת 5 ימים בשם בחירה שאיש לא עשה.
      target_days: num(state.targetDays, null) === null ? 6 : state.targetDays,
      // רק לקורסים שנבחרו. ‏migratePins אינו מוחק רשומה של קורס שירד
      // מהרשימה — היא נשארת רדומה כדי לחזור אם הקורס יחזור — ולכן הסינון
      // חייב לקרות כאן, בדיוק כמו ב-attendanceBody.
      ranked: pickedFor(state.ranked),
      blocked: deepCopy(state.blocked),
      forbid_friday: state.forbidFriday === true,
      top_n: state.topN,
      // ‏SPEC_V2 §2. שולחים תמיד: false = ההתנהגות הישנה בדיוק, כל חפיפה נפסלת.
      // ‏"בלי חפיפות בכלל" גובר על מתגי חובת הנוכחות: כל חפיפה נפסלת.
      allow_soft_conflicts: noOverlaps() ? false : state.allowSoftConflicts === true,
    };
    var attendance = attendanceBody();
    // נשלח רק כשיש מה לומר. בשרת מפתח חסר = חובת נוכחות.
    if (Object.keys(attendance).length) body.attendance = attendance;
    if (state.earliest !== null && state.earliest !== undefined) {
      body.earliest = state.earliest;
    }
    if (state.latest !== null && state.latest !== undefined) {
      body.latest = state.latest;
    }
    return body;
  }

  function doSolve() {
    if (!state.codes.length) {
      runtime.solve = null;
      runtime.solveError = null;
      runtime.solveBusy = false;
      render();
      return Promise.resolve();
    }
    var my = ++seq.solve;
    // חישוב שאי אפשר לעצור הוא מסך נעול. ‏AbortController מבטל את
    // הבקשה עצמה, ולא רק מתעלם מהתשובה — אחרת השרת ממשיך לעבוד בזמן
    // שהמשתמש/ת כבר המשיכו הלאה.
    if (runtime.solveAbort) {
      try {
        runtime.solveAbort.abort();
      } catch (e) {
        /* דפדפן בלי abort — נופלים חזרה להתעלמות לפי seq */
      }
    }
    runtime.solveAbort =
      typeof AbortController === "function" ? new AbortController() : null;
    runtime.solveBusy = true;
    runtime.solveCancelled = false;
    announceResults(T("app.alts.updating"));
    render();
    var body = buildSolveBody();
    runtime.solvedAttendance = JSON.stringify(body.attendance || {});
    return postJSON(
      "/api/solve",
      body,
      runtime.solveAbort ? runtime.solveAbort.signal : undefined
    )
      .then(function (data) {
        if (my !== seq.solve) return; // תשובה ישנה — להתעלם
        runtime.solveBusy = false;
        runtime.solve = data;
        runtime.solveError = null;
        runtime.solveRateLimited = false;
        if (state.activeSchedule >= schedules().length) {
          state.activeSchedule = 0;
          saveState();
        }
        render();
        announceResults(solvedStatus());
      })
      .catch(function (err) {
        if (my !== seq.solve) return;
        runtime.solveBusy = false;
        // ‏"מעדכן…" אינו נשאר תלוי; הבאנר או ההודעה אומרים מה קרה.
        announceResults("");
        runtime.solveRateLimited = false;
        if (err && err.name === "AbortError") {
          // ביטול אינו תקלה: אין באנר אדום, רק הודעה שקטה.
          runtime.solveError = null;
          runtime.solveCancelled = true;
          toast(T("app.schedule.solvingCancelled"), "ok");
        } else if (isRateLimited(err)) {
          // ‏מגן הקצב: המערכת הקודמת נשארת על המסך, והחישוב ינוסה שוב.
          runtime.solveRateLimited = true;
          runtime.solveError = rateLimitedText(err);
        } else {
          runtime.solveError = errorText(err);
        }
        render();
      });
  }

  /**
   * ‏שורת המצב הנסתרת (#results-status, ‏role=status): "מעדכן…" כשחישוב מתחיל,
   * ‏ושורה אחת על התוצאה כשהוא נגמר (DESIGN.md, Quality floor, 9C). ‏שורה
   * ‏שאינה משתנה אינה מוכרזת שוב — וזה בדיוק המצב שבו לא השתנה דבר.
   */
  function announceResults(text) {
    if (ui.resultsStatus) setText(ui.resultsStatus, text || "");
  }

  /** ‏/api/solve נעצר במגבלת הזמן שלו (``SOLVE_DEADLINE_S``) והחזיר את מה שמצא. */
  function solveTimedOut() {
    return !!runtime.solve && runtime.solve.timed_out === true;
  }

  function solvedStatus() {
    var list = schedules();
    // ‏חיפוש שנעצר במגבלת הזמן לא הוכיח ש"אין מערכת" — רק שלא הספיק.
    if (!list.length && solveTimedOut()) return T("app.banners.solveTimeout");
    if (!list.length && noTimesCase()) return T("app.noTimes.title");
    if (!list.length) return T("ui.schedule.emptyTitle");
    var sch = list[clamp(state.activeSchedule, 0, list.length - 1)];
    var dayCount = num(sch.days_count, 0);
    var finish = lastFinishOf(sch);
    return Tf("app.alts.updatedStatus", {
      facts: Tf(dayCount === 1 ? "app.alts.cardFactsOneDay" : "app.alts.cardFacts", {
        days: dayCount,
        time: finish === null ? "—" : fmtTime(finish),
      }),
    });
  }

  /** עוצר חישוב שרץ. הבחירות נשמרות — רק החישוב מפסיק. */
  function cancelSolve() {
    // ‏גם ניסיון חוזר שממתין אחרי 429 — "עצירה" שמתחילה שוב לבד אינה עצירה.
    cancelRateLimitRetry();
    if (solveTimer) {
      clearTimeout(solveTimer);
      solveTimer = null;
    }
    seq.solve += 1; // תשובה שכבר בדרך תיזרק
    if (runtime.solveAbort) {
      try {
        runtime.solveAbort.abort();
      } catch (e) {
        /* מטופל ב-catch של doSolve */
      }
    }
    runtime.solveAbort = null;
    runtime.solveBusy = false;
    runtime.solveCancelled = true;
    render();
  }

  function scheduleSolve(delay) {
    if (solveTimer) clearTimeout(solveTimer);
    solveTimer = setTimeout(function () {
      solveTimer = null;
      doSolve();
    }, delay === undefined ? SOLVE_DEBOUNCE_MS : delay);
  }

  /** מה כבר נמשך — כדי לא למשוך שוב סתם. */
  var lastSig = { semester: null, courses: null, program: null };

  function syncData(force, rateLimitRetrying) {
    if (!runtime.ready) return;
    // כל סנכרון מייתר ניסיון חוזר שממתין אחרי 429. רק שינוי של הסטודנט/ית
    // (ולא הניסיון החוזר עצמו) מאפס את מונה הניסיונות.
    cancelRateLimitRetry();
    if (!rateLimitRetrying) rateLimitRetry.count = 0;
    // ‏בלי זהות אין למי לבנות. ‏/api/courses ו-/api/solve שולחים את
    // ``state.term`` כ-``semester``, ובקשה עם סמסטר ריק היא בקשה על
    // כלום — היא הייתה חוזרת ריקה ומציגה "לא נמצאה מערכת", כלומר תקלה
    // במקום הזמנה לבחור. יוצאים כאן, והמסך אומר מה חסר.
    if (!identityChosen()) {
      lastSig.semester = null;
      lastSig.courses = null;
      lastSig.program = null;
      return;
    }
    // גם המסלול, ולא רק הסמסטר: ‏/api/semester/<n>/courses מקבל ``?program=``
    // ומחזיר רשימה ריקה למסלול שאין לו תוכנית. בלי המסלול בחתימה החלפת
    // מסלול לא הייתה מושכת מחדש כלום, והרשימה של המסלול הקודם — כולל מה
    // שסומן ממנה — הייתה נשארת על המסך.
    // גם מועד הכניסה: אותו מספר סמסטר מציין קורסים אחרים בכל מועד, ולכן
    // החלפת מועד לבדה חייבת למשוך מחדש.
    // ‏וגם ההתמחות והמסלול: הם קובעים אילו קורסי מסלול מומלצים.
    var semSig =
      txt(state.semester) + "|" + txt(state.program) + "|" + txt(state.intake) +
      "|" + trackSig();
    if (force || semSig !== lastSig.semester) {
      lastSig.semester = semSig;
      fetchSemesterCourses();
    }
    // קבוצות הבחירה תלויות במסלול — ובמסלול עם מועדי כניסה גם במועד, כי
    // קובץ התוכנית (והאשכולות שבו) הוא קובץ לכל מועד.
    // ‏וגם בהתמחות, במסלול ובהתמחות המשנית: הם קובעים אילו חוקים ורשימות חלים.
    var electivesSig =
      txt(state.program) + "|" + txt(state.intake) + "|" + trackSig() + "|" + chosenSecondary();
    if (force || electivesSig !== lastSig.program) {
      lastSig.program = electivesSig;
      runtime.electives = null;
      runtime.electivesFor = "";
      fetchElectives();
    }
    var coursesSig = JSON.stringify([
      state.codes.slice().sort(),
      state.term,
      state.academicYear,
      // השמות המוצגים תלויים במסלול, ולכן החלפת מסלול מושכת אותם מחדש.
      txt(state.program),
      txt(state.intake),
    ]);
    if (force || coursesSig !== lastSig.courses) {
      lastSig.courses = coursesSig;
      fetchCourses();
    }
    scheduleSolve();
  }

  /* =====================================================================
   * 7. גיל הקטלוג  (catalog age)
   *
   * ‏עד לאריזה לאירוח ישב כאן רענון חי מול הידיעון: ‏startScrape, תשאול של
   * ‏/api/scrape/status, ויומן ששורותיו הוזרמו למסך. הכול הוסר יחד עם
   * ‏נקודות הקצה עצמן.
   *
   * ‏למה: לסטודנט/ית מאורח/ת אין גרידה משלהם ואין יומן לצפות בו, ולכן
   * ‏המצב שהממשק צריך לתאר הוא **"הקטלוג ישן"** ולא "הרענון שלך נכשל".
   * ‏HOSTING_NOTES.md §4 כלל 2. בנייה מחדש היא עכשיו עבודת cron, והשאלה
   * ‏היחידה שנשארה לממשק היא מתי היא רצה — ‏GET /api/catalog/meta.
   * ===================================================================== */

  function fetchCatalogMeta() {
    return getJSON("/api/catalog/meta")
      .then(function (data) {
        runtime.catalogMeta = data || null;
        renderHeader();
      })
      .catch(function () {
        // גיל הקטלוג הוא מידע משלים בלבד: כל שאר העמוד עובד בלעדיו. לכן
        // כישלון כאן אינו תקלה שמוצגת — התווית פשוט לא מופיעה.
        runtime.catalogMeta = null;
      });
  }

  /**
   * ‏התווית הצפה של שורת הטריות: ‏"הנתונים נמשכו מהידיעון ב-19.9.2026
   * ‏14:35 · 571 קורסים", ואחריה שורה שאומרת מה **לא** ידוע.
   *
   * ‏כאן, ולא בשורה עצמה, יושב כל הפירוט. השורה עונה על "האם לסמוך על
   * המסך"; התווית עונה על "מתי בדיוק, וכמה". ‏מספר הקורסים מגיע
   * מ-``/api/catalog/meta`` ולכן הוא מתאר את הקטלוג שמוגש — כשהוא עוד לא
   * נטען, או שאין קטלוג, הנוסח בלעדיו ולא עם אפס.
   *
   * ‏שורת ההערה אינה קישוט. ‏``src/shipped_catalog.py`` מחייב שכל נוסח
   * שנשען על הקטלוג ידבר על מתי הוא נמשך ולא ירמוז על מצב הידיעון החי,
   * והיא הדבר היחיד שאומר את זה עכשיו — קודם היא ישבה ב-``builtAtTitle``.
   */
  function updatedTitle(stamp) {
    var when = formatStampFull(txt(stamp));
    if (!when) return "";
    var meta = runtime.catalogMeta;
    var count = meta ? num(meta.course_count, null) : null;
    var head =
      count === null
        ? Tf("app.header.updatedTitleNoCount", { when: when })
        : Tf("app.header.updatedTitle", { when: when, count: count });
    return head + "\n" + T("app.header.updatedTitleNote");
  }

  /**
   * ‏ISO-8601 ב-UTC -> ‏"19.9.2026 14:35" בשעון המקומי. אותו סדר שבו
   * ‏``todayLabel()`` כותב תאריך, ועם שעה: התווית קיימת בשביל הדיוק
   * שהשורה מוותרת עליו, ותאריך בלי שעה מחזיר חצי ממנו.
   *
   * מחרוזת שאינה תאריך חוזרת כמות שהיא: עדיף להראות את מה שהשרת אמר
   * מאשר ‏"Invalid Date".
   */
  function formatStampFull(iso) {
    if (!iso) return "";
    try {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return iso;
      var pad = function (n) {
        return (n < 10 ? "0" : "") + n;
      };
      return (
        d.getDate() +
        "." +
        (d.getMonth() + 1) +
        "." +
        d.getFullYear() +
        " " +
        pad(d.getHours()) +
        ":" +
        pad(d.getMinutes())
      );
    } catch (e) {
      return iso;
    }
  }

  /* =====================================================================
   * 8. חיווט ה-DOM (‏index.html מגדיר את המבנה; כאן רק מחברים אליו)
   * ===================================================================== */

  var ui = {};

  function cacheElements() {
    ui.busy = byId("busy-bar");
    ui.freshDot = byId("freshness-dot");
    ui.freshText = byId("freshness-text");
    ui.freshMeta = byId("freshness-meta");
    ui.banners = byId("banners");
    ui.toasts = byId("toasts");
    ui.tplBanner = byId("tpl-banner");
    ui.tplToast = byId("tpl-toast");

    ui.selProgram = byId("select-program");
    ui.programPlanLink = byId("program-plan-link");
    ui.selIntake = byId("select-intake");
    ui.trackRow = byId("track-row");
    ui.fieldSpecialization = byId("field-specialization");
    ui.selSpecialization = byId("select-specialization");
    ui.labelSpecialization = byId("label-specialization");
    ui.fieldRoute = byId("field-route");
    ui.selRoute = byId("select-route");
    ui.labelRoute = byId("label-route");
    ui.fieldSecondary = byId("field-secondary");
    ui.selSecondary = byId("select-secondary");
    ui.specializationDeadline = byId("specialization-deadline");
    ui.fieldIntake = byId("field-intake");
    ui.selPlanSemester = byId("select-plan-semester");
    ui.fieldPlanSemester = byId("field-plan-semester");
    ui.fieldYear = byId("field-year");
    ui.fieldTerm = byId("field-term");
    ui.electives = byId("electives");
    ui.electivesNotes = byId("electives-notes");
    ui.electivesNeedsSpec = byId("electives-needs-spec");
    ui.electivesHeadNotes = byId("electives-head-notes");
    ui.electivesGroups = byId("electives-groups");
    ui.selYear = byId("select-year");
    ui.selTerm = byId("select-term");
    ui.semesterSummary = byId("semester-summary");
    ui.yearNote = byId("year-note");

    ui.search = byId("course-search");
    ui.searchResults = byId("course-search-results");
    ui.searchHint = byId("course-search-hint");
    ui.courseList = byId("course-list");
    ui.creditsTotal = byId("credits-total");
    ui.creditsUnknown = byId("credits-unknown");
    ui.semesterNote = byId("semester-note");
    ui.semesterInfo = byId("semester-info");
    ui.recommendedRow = byId("recommended-row");
    ui.recommendedTitle = byId("recommended-title");
    ui.recommendedNote = byId("recommended-note");
    ui.btnRestoreRecommended = byId("btn-restore-recommended");
    ui.advancedValues = byId("advanced-values");

    // ‏SPEC §4 — מצב קטלוג. אותה תיבת חיפוש, יעד אחר: כשאין תוכנית לימודים
    // היא מזינה את רשימת הקטלוג שמתחתיה במקום את הרשימה הנפתחת.
    ui.searchPlaceholder = ui.search ? txt(ui.search.getAttribute("placeholder")) : "";
    ui.browseBox = byId("catalog-browse");
    ui.browseNote = byId("catalog-browse-note");
    ui.browseHint = byId("catalog-browse-hint");
    ui.browseList = byId("catalog-results");
    ui.browseState = byId("catalog-browse-state");

    ui.daysRow = byId("days-buttons");
    ui.dayButtons = ui.daysRow
      ? Array.prototype.slice.call(ui.daysRow.querySelectorAll("[data-days]"))
      : [];
    ui.daysWarning = byId("days-warning");
    ui.daysRelax = byId("days-relax");
    ui.daysRelaxTitle = byId("days-relax-title");
    ui.daysRelaxIntro = byId("days-relax-intro");
    ui.daysRelaxList = byId("days-relax-list");
    ui.daysRelaxNote = byId("days-relax-note");
    ui.inputEarliest = byId("input-earliest");
    ui.inputLatest = byId("input-latest");
    ui.chkFriday = byId("chk-forbid-friday");
    ui.blockedList = byId("blocked-list");

    ui.lectCourses = byId("lecturer-courses");
    ui.lectNote = byId("lecturers-note");
    ui.btnClearRanking = byId("btn-clear-ranking");

    ui.altHead = byId("alt-head");
    ui.altTitle = byId("alt-title");
    ui.altUpdating = byId("alt-updating");
    ui.altLabel = byId("alt-label");
    ui.altSort = byId("alt-sort");
    ui.altPrev = byId("alt-prev");
    ui.altNext = byId("alt-next");
    ui.altPos = byId("alt-pos");
    ui.altPosLabel = byId("alt-pos-label");
    ui.altCards = byId("alt-cards");
    ui.btnPrint = byId("btn-print");
    ui.btnFull = byId("btn-full");
    ui.sheetLayer = byId("sheet-layer");
    ui.sheetTitle = byId("sheet-title");
    ui.sheetPrint = byId("sheet-print");
    ui.sheetClose = byId("sheet-close");
    ui.sheetScroll = byId("sheet-scroll");
    ui.sheet = byId("sheet");
    ui.sheetHead = byId("sheet-head");
    ui.sheetPartial = byId("sheet-partial");
    ui.sheetFitPartial = byId("sheet-fit-partial");
    ui.sheetGrid = byId("sheet-grid");
    ui.sheetZoom = byId("sheet-zoom");
    ui.sheetFit = byId("sheet-fit");
    ui.sheetFitGrid = byId("sheet-fit-grid");
    ui.settingsPills = byId("settings-pills");
    ui.summary = byId("schedule-summary");
    ui.legend = byId("schedule-legend");
    ui.unscheduled = byId("schedule-unscheduled");
    ui.partialTimes = byId("schedule-partial-times");
    ui.gridScroll = byId("grid-scroll");
    ui.grid = byId("schedule-grid");
    ui.dayList = byId("schedule-days");
    ui.scheduleTitle = byId("step-schedule-title");
    ui.resultsStatus = byId("results-status");
    ui.empty = byId("schedule-empty");
    ui.noTimesEmpty = byId("schedule-no-times");
    ui.noTimesEmptySub = byId("schedule-no-times-sub");
    ui.noTimesDialog = byId("no-times-dialog");
    ui.noTimesTitle = byId("no-times-title");
    ui.noTimesBody = byId("no-times-body");
    ui.noTimesOk = byId("no-times-ok");
    ui.placeholder = byId("schedule-placeholder");
    ui.placeholderDays = byId("schedule-placeholder-days");
    ui.reasons = byId("infeasible-reasons");
    ui.suggestions = byId("infeasible-suggestions");
    ui.relax = byId("relax");
    ui.relaxTitle = byId("relax-title");
    ui.relaxIntro = byId("relax-intro");
    ui.relaxList = byId("relax-list");
    ui.relaxChecked = byId("relax-checked");
    ui.relaxUndo = byId("relax-undo");
    ui.scheduleNote = byId("schedule-note");
    ui.softBox = byId("soft-conflicts");
    ui.softTitle = byId("soft-conflicts-title");
    ui.softSub = byId("soft-conflicts-sub");
    ui.softList = byId("soft-conflicts-list");

    ui.themeToggle = byId("theme-toggle");
    ui.themeButtons = ui.themeToggle
      ? Array.prototype.slice.call(ui.themeToggle.querySelectorAll("[data-theme-choice]"))
      : [];

    ui.btnBuild = byId("btn-build");
    ui.stepsRoot = byId("steps");
    ui.printHead = byId("print-head");
    ui.detail = byId("meeting-detail");
    ui.detailBody = byId("meeting-detail-body");
    ui.btnDetailClose = byId("btn-detail-close");
    ui.techDetails = byId("tech-details");
    ui.techFacts = byId("tech-facts");
    ui.attendanceOff = byId("attendance-off");
    ui.overlapAsk = byId("overlap-ask");
    ui.overlapChoices = ui.overlapAsk
      ? Array.prototype.slice.call(ui.overlapAsk.querySelectorAll(".overlap-choice"))
      : [];

    ui.appHeader = byId("app-header");
    ui.headerSpacer = byId("app-header-spacer");
    ui.headerStep = byId("header-step");
    ui.buildRow = byId("build-row");
    ui.bottomBar = byId("bottom-bar");
    ui.bottomFacts = byId("bottom-bar-facts");
    ui.btnBottomBuild = byId("btn-bottom-build");

    ui.steps = {
      year: byId("step-year"),
      courses: byId("step-courses"),
      days: byId("step-days"),
      lecturers: byId("step-lecturers"),
      schedule: byId("step-schedule"),
    };
    ui.stepStates = {
      year: byId("step-year-state"),
      courses: byId("step-courses-state"),
      days: byId("step-days-state"),
      lecturers: byId("step-lecturers-state"),
      schedule: byId("step-schedule-state"),
    };
    // שלב 5 אינו מתקפל, ולכן אין לו כפתור ואין לו שורת סיכום.
    ui.stepToggles = {};
    ui.stepNext = {};
    ui.stepSummaries = {};
    COLLAPSIBLE_STEPS.forEach(function (key) {
      ui.stepToggles[key] = byId("step-" + key + "-toggle");
      ui.stepNext[key] = byId("step-" + key + "-next");
      ui.stepSummaries[key] = byId("step-" + key + "-summary");
    });
  }

  /**
   * לאן הולכת הקלדה בתיבת החיפוש. במצב קטלוג היא מזינה את רשימת
   * הקטלוג — ואם העיון נכשל בפעם הקודמת מנסים אותו שוב וגם פותחים את
   * הרשימה הנפתחת, כדי שכישלון אחד לא ינעל את מצב הקטלוג לכל הסשן.
   */
  function driveSearchBox(value) {
    if (!catalogFallbackActive()) {
      searchCatalog(value);
      return;
    }
    var wasBroken = catalogBrowseBroken();
    browseCatalog(value);
    if (wasBroken) searchCatalog(value);
  }

  function wireEvents() {
    if (ui.selProgram) {
      ui.selProgram.addEventListener("change", function () {
        // מספר הסמסטר נגזר מלוח הסמסטרים של המסלול, ולכן הוא חייב להיגזר
        // מחדש כאן. בלי זה מסלול שאין לו תוכנית כלל היה ממשיך להצהיר
        // "סמסטר 5 בתוכנית הלימודים" שנשאר מהמסלול הקודם.
        // צורת הפונקציה בכוונה: ``semesterOf`` קורא את ``state.program``,
        // ולכן הוא חייב לרוץ אחרי שהוא כבר עודכן.
        setState(function (s) {
          s.program = txt(ui.selProgram.value);
          // מועד כניסה שייך למסלול שנבחר בו. החלפת מסלול מאפסת אותו,
          // אחרת "חורף" של מתמטיקה היה נשאר תלוי במסלול שאין לו מועדים
          // בכלל — וחוזר לתוקף בשקט בחזרה אליה.
          s.intake = "";
          // ‏וכך גם ההתמחות והמסלול: הם אפשרויות של המסלול הקודם.
          s.specialization = "";
          s.route = "";
          s.secondarySpecialization = "";
          // וכך גם מספר הסמסטר שנבחר לפי מועד: המספר שייך לתוכנית שבחרו
          // בה, והסמסטר הקלנדרי שנגזר ממנו אינו תקף למסלול אחר. מסלול
          // רגיל גוזר את שניהם מחדש משנה+סמסטר, כפי שתמיד עשה.
          if (usesPlanSemester()) {
            s.semester = "";
            s.term = "";
          } else {
            s.semester = semesterOf(s.studyYear, s.term);
          }
          s.activeSchedule = 0;
        });
      });
    }
    if (ui.selIntake) {
      ui.selIntake.addEventListener("change", function () {
        // מועד אחר הוא תוכנית אחרת לגמרי: אותו מספר סמסטר מציין בה
        // קורסים אחרים ולעיתים גם סמסטר קלנדרי אחר. הבחירה יורדת ונבחרת
        // מחדש מהרשימה של המועד החדש, ולא נגררת אליו.
        setState(function (s) {
          s.intake = txt(ui.selIntake.value);
          s.semester = "";
          s.term = "";
          s.activeSchedule = 0;
        });
      });
    }
    if (ui.selPlanSemester) {
      ui.selPlanSemester.addEventListener("change", function () {
        var picked = txt(ui.selPlanSemester.value);
        setState(function (s) {
          s.semester = picked;
          // ‏**הסמסטר הקלנדרי נגזר כאן ונשמר**, כי הוא מה שנשלח לשרת
          // כ-``semester`` בכל בקשת קורסים ופתרון. הוא נקרא מהתוכנית של
          // המועד שנבחר — ראו ``planTermFor``.
          s.term = planTermFor(picked);
          pruneTrackChoices(s);
          s.activeSchedule = 0;
        });
      });
    }
    if (ui.selSpecialization) {
      ui.selSpecialization.addEventListener("change", function () {
        setState(function (s) {
          s.specialization = txt(ui.selSpecialization.value);
          // מסלול ומשנית תלויים בהתמחות — מה שכבר אינו חל יורד.
          pruneTrackChoices(s);
          s.activeSchedule = 0;
        });
      });
    }
    if (ui.selRoute) {
      ui.selRoute.addEventListener("change", function () {
        setState(function (s) {
          s.route = txt(ui.selRoute.value);
          pruneTrackChoices(s);
          s.activeSchedule = 0;
        });
      });
    }
    if (ui.selSecondary) {
      ui.selSecondary.addEventListener("change", function () {
        setState({ secondarySpecialization: txt(ui.selSecondary.value) });
      });
    }
    if (ui.selYear) ui.selYear.addEventListener("change", onYearTermChange);
    if (ui.selTerm) ui.selTerm.addEventListener("change", onYearTermChange);

    if (ui.btnRestoreRecommended) {
      ui.btnRestoreRecommended.addEventListener("click", function () {
        var hadFocus = document.activeElement === ui.btnRestoreRecommended;
        restoreRecommended();
        // ‏"סמנו הכל" מסתיר את עצמו כשאין עוד מה לסמן. בלי זה הפוקוס נפל
        // ‏לעמוד; הכותרת "מומלצים" היא המקום שבו הוא היה (DESIGN.md, Quality
        // ‏floor, 9C).
        if (hadFocus && ui.btnRestoreRecommended.hidden) focusQuietly(ui.recommendedTitle);
      });
    }

    if (ui.search) {
      var searchTimer = null;
      ui.search.addEventListener("input", function () {
        var value = ui.search.value;
        if (searchTimer) clearTimeout(searchTimer);
        searchTimer = setTimeout(function () {
          searchTimer = null;
          driveSearchBox(value);
        }, SEARCH_DEBOUNCE_MS);
      });
      ui.search.addEventListener("keydown", function (ev) {
        if (ev.key === "Escape") {
          ui.search.value = "";
          driveSearchBox("");
        } else if ((ev.key === "ArrowDown" || ev.key === "ArrowUp") && !browseDrivesSearchBox()) {
          // ‏החצים עוברים בין התוצאות והפוקוס נשאר בשדה (‏aria-activedescendant;
          // ‏DESIGN.md, Quality floor, 9C).
          var count = searchOptions().length;
          if (!count || ui.searchResults.hidden) return;
          ev.preventDefault();
          var at = runtime.searchActive;
          if (ev.key === "ArrowDown") at = at < count - 1 ? at + 1 : 0;
          else at = at > 0 ? at - 1 : count - 1;
          runtime.searchActive = at;
          markSearchActive(true);
        } else if (ev.key === "Enter") {
          ev.preventDefault();
          if (browseDrivesSearchBox()) {
            var hit = runtime.browseResults[0];
            // במצב קטלוג הרשימה נשארת פתוחה — בוחרים כמה קורסים ברצף.
            if (hit) addCourse(hit.code, hit.name, hit.credits, { keepQuery: true });
            return;
          }
          var picked = runtime.catalogResults[runtime.searchActive];
          if (picked) {
            // ‏התוצאה שהחצים סימנו; כבר נבחרה — אין מה להוסיף, כמו בלחיצה.
            if (selectedSet()[picked.code] !== true) addCourse(picked.code, picked.name, picked.credits);
            return;
          }
          var first = runtime.catalogResults[0];
          if (first) addCourse(first.code, first.name, first.credits);
        }
      });
    }

    ui.dayButtons.forEach(function (btn) {
      var n = clamp(Math.round(num(btn.dataset.days, 4)), 2, 6);
      btn.dataset.fk = "day-" + n;
      btn.addEventListener("click", function () {
        setState({ targetDays: n, activeSchedule: 0 });
      });
    });
    wireRadioKeys(ui.dayButtons);

    if (ui.chkFriday) {
      ui.chkFriday.addEventListener("change", function () {
        setState({ forbidFriday: ui.chkFriday.checked, activeSchedule: 0 });
      });
    }
    if (ui.inputEarliest) {
      ui.inputEarliest.addEventListener("change", function () {
        var v = txt(ui.inputEarliest.value);
        setState({ earliest: v ? toMinutes(v) : null, activeSchedule: 0 });
      });
    }
    if (ui.inputLatest) {
      ui.inputLatest.addEventListener("change", function () {
        var v = txt(ui.inputLatest.value);
        setState({ latest: v ? toMinutes(v) : null, activeSchedule: 0 });
      });
    }

    if (false) {
      ui.chkAllowSoft.addEventListener("change", function () {
        setState({
          allowSoftConflicts: true,
          activeSchedule: 0,
        });
      });
    }

    ui.overlapChoices.forEach(function (btn) {
      btn.addEventListener("click", function () {
        chooseOverlaps(btn.getAttribute("data-choice"));
      });
    });

    if (ui.btnClearRanking) {
      ui.btnClearRanking.addEventListener("click", function () {
        setState({ ranked: {}, activeSchedule: 0 });
        toast(T("app.toasts.rankingCleared"), "ok");
      });
    }

    if (ui.btnPrint) ui.btnPrint.addEventListener("click", printSheet);
    wireSheetLayer();
    wireNoTimesDialog();

    // ‏המיון אינו נשמר: ‏runtime ולא state, ובלי setState — אין מה לחשב מחדש
    // ואין מה לשמור. אותה חלופה נשארת בחורה; רק הסדר משתנה.
    if (ui.altSort) {
      ui.altSort.addEventListener("change", function () {
        runtime.altSort = ui.altSort.value;
        render();
      });
    }
    if (ui.altPrev) {
      ui.altPrev.addEventListener("click", function () {
        stepAlternative(-1);
      });
    }
    if (ui.altNext) {
      ui.altNext.addEventListener("click", function () {
        stepAlternative(1);
      });
    }

    COLLAPSIBLE_STEPS.forEach(function (key) {
      watchFold(ui.steps[key]);
      var btn = ui.stepToggles[key];
      if (btn) {
        btn.addEventListener("click", function () {
          onStepToggle(key);
        });
      }
      var next = ui.stepNext[key];
      if (next) {
        next.addEventListener("click", function () {
          completeStep(key);
        });
      }
    });

    ui.themeButtons.forEach(function (btn) {
      btn.dataset.fk = "theme-" + txt(btn.dataset.themeChoice);
      btn.addEventListener("click", function () {
        applyTheme(txt(btn.dataset.themeChoice));
      });
    });
    wireRadioKeys(ui.themeButtons);
    renderThemeToggle();

    if (ui.btnDetailClose) {
      ui.btnDetailClose.addEventListener("click", closeMeetingDetail);
    }
    if (ui.detail) {
      ui.detail.addEventListener("keydown", function (ev) {
        if (ev.key === "Escape") {
          ev.preventDefault();
          closeMeetingDetail();
        }
      });
    }
    // ‏הפוקוס נשאר על הבלוק כשהפרטים נפתחים, ולכן Esc נשמע גם על הרשת —
    // ‏ועל רשימת הימים, שבה הפוקוס נשאר על השיעור באותו אופן (9C).
    [ui.grid, ui.dayList].forEach(function (root) {
      if (!root) return;
      root.addEventListener("keydown", function (ev) {
        if (ev.key === "Escape" && runtime.detailEl) {
          ev.preventDefault();
          closeMeetingDetail();
        }
      });
    });
    if (ui.btnBuild) {
      // הכפתור עושה בדיוק את מה שכתוב עליו: מחשב מחדש, ואז לוקח אל התוצאה.
      ui.btnBuild.addEventListener("click", function () {
        buildAndShow(false);
      });
    }
    if (ui.btnBottomBuild) {
      // ‏אותה פעולה בדיוק כמו הכפתור שבעמוד (DESIGN.md, Scroll behaviour, 4).
      ui.btnBottomBuild.addEventListener("click", function () {
        buildAndShow(true);
      });
    }
    watchBottomBar();
    wireScrollChrome();

    // נגיעה ראשונה כלשהי בעמוד מכבה את הקיפול האוטומטי. ``capture`` כדי
    // שגם לחיצה שנעצרת בדרך תיספר, ו-``passive`` כדי לא לעכב גלילה.
    ["pointerdown", "keydown", "change"].forEach(function (evt) {
      document.addEventListener(
        evt,
        function () {
          runtime.userActed = true;
          // ‏תנועה רק בתגובה לפעולה (docs/DESIGN.md, עיקרון 3): קיפול
          // שקורה מעצמו בטעינה — שחזור מצב, ‏autoCollapseIfIdle — קופץ.
          if (ui.stepsRoot) ui.stepsRoot.classList.add("can-fold");
        },
        { capture: true, passive: true }
      );
    });
  }


  /**
   * ‏בזמן שגוף שלב נפתח, הוא חייב להיחתך בגבול השורה שגדלה — אחרת התוכן
   * נשפך על השלב הבא במשך האנימציה. אבל חיתוך קבוע היה חותך גם את מה
   * שיוצא מהגוף בכוונה כשהוא פתוח: רשימת תוצאות החיפוש וטבעות המיקוד.
   * ‏לכן ‎is-folding‎ חי רק מתחילת המעבר ועד סופו.
   */
  function watchFold(section) {
    var fold = section && section.querySelector(".step-fold");
    if (!fold) return;
    var mine = function (ev) {
      return ev.target === fold && ev.propertyName === "grid-template-rows";
    };
    fold.addEventListener("transitionrun", function (ev) {
      if (mine(ev)) fold.classList.add("is-folding");
    });
    ["transitionend", "transitioncancel"].forEach(function (evt) {
      fold.addEventListener(evt, function (ev) {
        if (mine(ev)) fold.classList.remove("is-folding");
      });
    });
  }

  /* --- זרימת השלבים (DESIGN.md, "General step behaviour", ‏Flow) ------ */

  /**
   * לחיצה על כותרת שלב. שלב נעול ("הבא") אינו לחיץ. שלב שהושלם נפתח
   * ("שינוי"). שלב שהושלם ונפתח מחדש נסגר בלחיצה נוספת, והזרימה חוזרת
   * לשלב הראשון שעוד לא הושלם. את השלב הזה עצמו סוגר רק "המשך".
   */
  function onStepToggle(key) {
    var flow = runtime.stepFlow;
    var status = flow && flow.status[key];
    if (status === "complete") {
      reopenStep(key);
    } else if (status === "open" && stepConfirmed(key)) {
      runtime.openStep = null;
      render();
    }
  }

  /** האם השלב אושר ב"המשך" והערכים בו עדיין תקינים. */
  function stepConfirmed(key) {
    return state.completed[key] === true && stepValid(key);
  }

  /**
   * האם ערכי השלב מאפשרים להשלים אותו. שלב שנשמר כמושלם והערכים בו
   * כבר אינם תקינים נפתח שוב כשלב הפעיל ("Completion is remembered").
   * ‏ימי לימוד ומרצים תמיד תקינים: לימים אין בחירת חובה, ומרצים הוא שלב
   * רשות — ה"המשך" שלו עובד גם בלי דירוג.
   */
  function stepValid(key) {
    if (key === "year") return identityChosen() && !trackMissing();
    // ‏הזהות נבדקת בשלב 1; שלב שלפניו לא הושלם ממילא נעול.
    if (key === "courses") return state.codes.length > 0;
    return true;
  }

  /**
   * מי פתוח, מי הושלם ומי נעול. ‏frontier הוא השלב הראשון שלא הושלם
   * (או null כשכולם הושלמו); כל מה שלפניו הושלם, וכל מה שאחריו נעול —
   * גם אם אושר פעם, כי אליו מגיעים רק דרך "המשך". שלב שנפתח ב"שינוי"
   * פתוח במקום ה-frontier, ושלב אחד בלבד פתוח בכל רגע.
   */
  function computeStepFlow() {
    // ‏שלב שהושלם והערכים בו כבר אינם תקינים חוזר להיות לא מושלם: אחרי
    // ‏התיקון הוא נסגר רק ב"המשך", ולא מעצמו מתחת לאצבע. רק אחרי
    // ‏‎/api/bootstrap‎ — לפניו אין רשימת מסלולים, ומסלול עם מועדי כניסה
    // ‏נראה זמנית כזהות חסרה.
    if (runtime.baseline) {
      var dropped = false;
      COLLAPSIBLE_STEPS.forEach(function (key) {
        if (state.completed[key] === true && !stepValid(key)) {
          delete state.completed[key];
          dropped = true;
        }
      });
      // שמירה בלבד: אנחנו כבר בתוך ציור, ו-setState היה מזמן ציור נוסף.
      if (dropped) saveState();
    }
    var frontier = null;
    for (var i = 0; i < COLLAPSIBLE_STEPS.length; i++) {
      if (!stepConfirmed(COLLAPSIBLE_STEPS[i])) {
        frontier = COLLAPSIBLE_STEPS[i];
        break;
      }
    }
    var frontierIdx =
      frontier === null ? COLLAPSIBLE_STEPS.length : COLLAPSIBLE_STEPS.indexOf(frontier);
    var open = runtime.openStep;
    // ‏"שינוי" פותח רק שלב שלפני ה-frontier. אם שלב מוקדם יותר הפך לא
    // תקין, הוא זה שנפתח, וההחלטה הקודמת נשכחת.
    if (open !== null && COLLAPSIBLE_STEPS.indexOf(open) >= frontierIdx) {
      open = runtime.openStep = null;
    }
    if (open === null) open = frontier;
    var status = {};
    COLLAPSIBLE_STEPS.forEach(function (key, idx) {
      status[key] = key === open ? "open" : idx < frontierIdx ? "complete" : "locked";
    });
    return { open: open, frontier: frontier, status: status };
  }

  /** "המשך": השלב הושלם, הבא נפתח וגולל אל המסך. */
  function completeStep(key) {
    if (!stepValid(key)) return;
    var section = ui.steps[key];
    // ‏לפני הציור: הציור מקפל את השלב, ומה שמתחתיו כבר זז.
    var heads = stepHeadTops();
    state.completed[key] = true;
    runtime.openStep = null;
    setState({ completed: state.completed }, { solve: false });
    var flow = runtime.stepFlow;
    var next = flow && flow.open;
    if (next) {
      focusStepToggle(next);
      holdDuringFold(section, ui.steps[next], heads[next]);
      scrollStepIntoView(next, section);
      return;
    }
    // ‏השלב האחרון: אחרי "המשך" כל השלבים מקופלים. בצר — גוללים אל
    // ‏התוצאה; ברחב — המערכת כבר לצד השלבים, ושום דבר לא זז.
    focusStepToggle(key);
    if (!isWide()) {
      holdDuringFold(section, ui.steps.schedule, heads.schedule);
      afterFold(section, function () {
        scrollBelowHeader(ui.steps && ui.steps.schedule);
        // ‏הפוקוס עובר לאן שהעמוד נגלל — לכותרת התוצאה. אחרת הוא נשאר על
        // ‏השלב המקופל, מאות פיקסלים מעל, ו-Tab הבא חוזר לשלבים (DESIGN.md,
        // ‏Quality floor, 9C).
        focusQuietly(ui.scheduleTitle);
      });
    }
  }

  /** "שינוי": השלב נפתח, גולל אל מתחת לכותרת ומסומן לרגע במסגרת. */
  function reopenStep(key) {
    var flow = runtime.stepFlow;
    var closing = flow && flow.open ? ui.steps[flow.open] : null;
    runtime.openStep = key;
    render();
    scrollStepIntoView(key, closing);
    var node = ui.steps[key];
    if (!node) return;
    node.classList.remove("is-flash");
    void node.offsetWidth; // ‏מתחיל את ההבהוב מחדש גם בלחיצה שנייה
    node.classList.add("is-flash");
    clearTimeout(node._flashTimer);
    node._flashTimer = setTimeout(function () {
      node.classList.remove("is-flash");
    }, STEP_FLASH_MS);
  }

  //: כמה זמן השלב שנפתח ב"שינוי" נשאר ממוסגר (style.css, ‎.is-flash‎).
  var STEP_FLASH_MS = 1200;

  /**
   * ‏פוקוס בלי גלילה, גם על אלמנט שאינו פקד (כותרת): ‏tabindex=-1 נותן לו
   * ‏פוקוס מהקוד בלי להכניס אותו לסדר ה-Tab.
   */
  function focusQuietly(node) {
    if (!node || !node.focus) return;
    if (!node.hasAttribute("tabindex") && node.tabIndex < 0) node.setAttribute("tabindex", "-1");
    try {
      node.focus({ preventScroll: true });
    } catch (e) {
      node.focus();
    }
  }

  function focusStepToggle(key) {
    var toggle = ui.stepToggles && ui.stepToggles[key];
    if (!toggle || !toggle.focus) return;
    try {
      toggle.focus({ preventScroll: true });
    } catch (e) {
      toggle.focus();
    }
  }

  /**
   * מחכה שהשלב שנסגר יסיים להתקפל, כי עד אז המיקום של השלב שמתחתיו
   * עוד זז. בלי תנועה (‏prefers-reduced-motion, או שאין מה לקפל) — מיד.
   */
  function afterFold(section, fn) {
    var fold = section && section.querySelector(".step-fold");
    if (!fold || reducedMotion()) {
      fn();
      return;
    }
    var done = false;
    var finish = function (ev) {
      if (ev && (ev.target !== fold || ev.propertyName !== "grid-template-rows")) return;
      if (done) return;
      done = true;
      fold.removeEventListener("transitionend", finish);
      fold.removeEventListener("transitioncancel", finish);
      fn();
    };
    fold.addEventListener("transitionend", finish);
    fold.addEventListener("transitioncancel", finish);
    // ‏אם המעבר לא רץ בכלל (הגובה לא השתנה) אין transitionend.
    setTimeout(function () {
      finish(null);
    }, STEP_FOLD_WAIT_MS);
  }

  //: קצת יותר מ-‎--fold-time‎ (350ms, style.css).
  var STEP_FOLD_WAIT_MS = 450;

  /** ראש כל שלב ושל התוצאה על המסך, ברגע הקריאה. */
  function stepHeadTops() {
    var tops = {};
    Object.keys(ui.steps || {}).forEach(function (k) {
      if (ui.steps[k]) tops[k] = ui.steps[k].getBoundingClientRect().top;
    });
    return tops;
  }

  /**
   * ‏"המשך": השלב שנסגר מתקפל, לעתים מעל המסך, ובלי תיקון ראש השלב הבא
   * ‏קופץ למעלה בפריים אחד ורק אחר כך נגלל חזרה (DESIGN.md, Scroll
   * ‏behaviour, 2). לכן עד סוף הקיפול גוללים בכל פריים בדיוק בכמה שהוא
   * ‏זז, מיד ולא בגלילה חלקה. לא סומכים על ‏scroll anchoring של הדפדפן —
   * ‏Safari באייפון לא בהכרח עושה אותו. תיקון ראשון כבר עכשיו, לפני
   * ‏שהציור מגיע למסך; בלי תנועה זה גם התיקון היחיד.
   */
  function holdDuringFold(section, node, top) {
    if (!node || typeof top !== "number") return;
    // ‏רק גלילה שבאמת מזיזה את העמוד: בראש העמוד אין לאן לעלות, ובתחתיתו
    // ‏אין לאן לרדת (Scroll behaviour, 2: שלב שלא זז אינו גולל).
    var hold = function () {
      var y = window.pageYOffset;
      var max = document.documentElement.scrollHeight - window.innerHeight;
      var to = Math.min(Math.max(0, y + node.getBoundingClientRect().top - top), Math.max(0, max));
      if (Math.abs(to - y) >= 0.5) window.scrollBy(0, to - y);
    };
    hold();
    var holding = true;
    var tick = function () {
      if (!holding) return;
      hold();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    // ‏‎transitionend‎ מגיע לפני ה-rAF של אותו פריים: תיקון אחרון כאן,
    // ‏ורק אחריו הגלילה אל מתחת לכותרת.
    afterFold(section, function () {
      hold();
      holding = false;
    });
  }

  //: שלב שראשו כבר בחלק הזה של המסך, מתחת לכותרת, אינו נגלל.
  var STEP_IN_VIEW_FRACTION = 0.4;

  /**
   * ‏"המשך" ו"שינוי": גוללים רק כשראש השלב אינו כבר על המסך, מתחת
   * ‏לכותרת ובחלק העליון של המסך (‎STEP_IN_VIEW_FRACTION‎). שלב שכבר
   * ‏נראה במקומו אינו מזיז את העמוד (DESIGN.md, Scroll behaviour, 2).
   */
  function scrollStepIntoView(key, closingSection) {
    afterFold(closingSection, function () {
      var node = ui.steps[key];
      if (!node) return;
      var top = node.getBoundingClientRect().top;
      var cover = coverBottom();
      if (top >= cover && top <= cover + window.innerHeight * STEP_IN_VIEW_FRACTION) return;
      scrollBelowHeader(node);
    });
  }

  /** תחתית מה שמכסה כרגע את ראש המסך: הכותרת, כשהיא דביקה או קבועה. */
  function coverBottom() {
    var bar = ui.appHeader;
    if (!bar) return 0;
    var cs = getComputedStyle(bar);
    if (cs.display === "none" || (cs.position !== "sticky" && cs.position !== "fixed")) return 0;
    var rect = bar.getBoundingClientRect();
    return rect.top <= 0 && rect.bottom > 0 ? rect.bottom : 0;
  }

  /**
   * גלילה כך שראש האלמנט יושב מתחת לכותרת הדביקה (בצר) או בראש המסך
   * (ברחב, שם הכותרת נגללת עם העמוד ועמודת המערכת נשארת דביקה).
   */
  function scrollBelowHeader(node) {
    if (!node) return;
    var y = window.pageYOffset;
    var offset = 12;
    var header = ui.appHeader;
    if (header) {
      var pos = getComputedStyle(header).position;
      if (pos === "sticky" || pos === "fixed") offset += header.getBoundingClientRect().height;
    }
    var top = node.getBoundingClientRect().top + y - offset;
    // ‏בצר, גלילה אל מעבר ל-‎HEADER_THIN_AFTER‎ מביאה את הכותרת הדקה
    // ‏(שעוד לא קיימת אם אנחנו בראש העמוד), והשלב צריך לשבת מתחתיה.
    if (!isWide() && !headerThin() && top - thinHeaderHeight() > HEADER_THIN_AFTER) {
      top -= thinHeaderHeight();
    }
    window.scrollTo({ top: Math.max(0, top), behavior: reducedMotion() ? "auto" : "smooth" });
  }

  /* =====================================================================
   * 8א. ערכת הצבעים
   * ===================================================================== */

  /**
   * הבחירה השמורה. "מערכת" נשמר כהיעדר ערך ולא כמחרוזת: כך אין מצב שבו
   * מפתח ישן קובע משהו אחר ממה ש-``theme.js`` יודע לקרוא, וכך גם שינוי של
   * מערכת ההפעלה בזמן שהעמוד פתוח נתפס בלי מאזין — פשוט אין תכונה שדורסת
   * את ‎prefers-color-scheme‎.
   */
  function readTheme() {
    var saved = null;
    try {
      saved = window.localStorage.getItem(THEME_KEY);
    } catch (e) {
      /* אחסון חסום — נשארים על "מערכת" */
    }
    return saved === "light" || saved === "dark" ? saved : "system";
  }

  function applyTheme(choice) {
    var next = THEME_CHOICES.indexOf(choice) === -1 ? "system" : choice;
    var root = document.documentElement;
    try {
      if (next === "system") window.localStorage.removeItem(THEME_KEY);
      else window.localStorage.setItem(THEME_KEY, next);
    } catch (e) {
      /* אחסון חסום — הבחירה תחול על הסשן הזה בלבד */
    }
    if (next === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", next);
    renderThemeToggle();
  }

  function renderThemeToggle() {
    if (!ui.themeButtons || !ui.themeButtons.length) return;
    var current = readTheme();
    ui.themeButtons.forEach(function (btn) {
      var mine = txt(btn.dataset.themeChoice);
      btn.setAttribute("aria-checked", mine === current ? "true" : "false");
    });
    syncRadioTabStop(ui.themeButtons);
  }

  /**
   * ‏קבוצת רדיו (‏role=radio) מתנהגת כמו שקורא מסך מכריז עליה (DESIGN.md,
   * ‏Quality floor, 9C): עצירת Tab אחת — הנבחר, או הראשון כשאין — והחצים
   * ‏עוברים ובוחרים. ‏RTL: ← הוא "הבא" בסדר המסמך, ‏→ "הקודם"; ‏↓/↑ בכל כיוון.
   * ‏הבחירה עצמה היא click() — אותו מטפל בדיוק כמו לחיצה.
   */
  function wireRadioKeys(buttons) {
    (buttons || []).forEach(function (btn, i) {
      btn.addEventListener("keydown", function (ev) {
        var rtl = document.documentElement.getAttribute("dir") !== "ltr";
        var to = null;
        if (ev.key === "ArrowDown" || ev.key === (rtl ? "ArrowLeft" : "ArrowRight")) {
          to = buttons[(i + 1) % buttons.length];
        } else if (ev.key === "ArrowUp" || ev.key === (rtl ? "ArrowRight" : "ArrowLeft")) {
          to = buttons[(i - 1 + buttons.length) % buttons.length];
        } else if (ev.key === "Home") {
          to = buttons[0];
        } else if (ev.key === "End") {
          to = buttons[buttons.length - 1];
        }
        if (!to) return;
        ev.preventDefault();
        to.focus();
        to.click();
      });
    });
    syncRadioTabStop(buttons);
  }

  function syncRadioTabStop(buttons) {
    if (!buttons || !buttons.length) return;
    var stop = buttons.filter(function (b) {
      return b.getAttribute("aria-checked") === "true";
    })[0] || buttons[0];
    buttons.forEach(function (b) {
      b.tabIndex = b === stop ? 0 : -1;
    });
  }

  /* =====================================================================
   * 8ב. גלילה: כותרת דקה, סרגל תחתון, שורת ימים נעוצה (DESIGN.md,
   *     "Scroll behaviour", 1, 4 ו-5)
   * ===================================================================== */

  //: אחרי כמה פיקסלים של גלילה הכותרת הופכת לפס דק (פריט 1, "~20px").
  var HEADER_THIN_AFTER = 20;

  function headerThin() {
    return !!(ui.appHeader && ui.appHeader.classList.contains("is-thin"));
  }

  /** גובה הכותרת הדקה: ‎--head-thin‎ ב-style.css, מקור יחיד. */
  function thinHeaderHeight() {
    var raw = getComputedStyle(document.documentElement).getPropertyValue("--head-thin");
    return parseFloat(raw) || 48;
  }

  /**
   * ‏הכותרת הדקה והשורה הנעוצה של הימים — מה שתלוי במיקום הגלילה. מאזין
   * ‏scroll אחד, פריים אחד לכל היותר: שניהם עוקבים אחרי כל פיקסל, ולכן
   * ‏IntersectionObserver אינו מתאים כאן (בניגוד לסרגל התחתון).
   */
  function wireScrollChrome() {
    var frame = 0;
    var tick = function () {
      frame = 0;
      updateHeaderThin();
      updatePinnedDays();
    };
    var onScroll = function () {
      if (!window.requestAnimationFrame) {
        tick();
        return;
      }
      if (!frame) frame = window.requestAnimationFrame(tick);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    tick();
  }

  /**
   * ‏פריט 1: במסך צר, אחרי ‎HEADER_THIN_AFTER‎ פיקסלים, הכותרת הופכת לפס
   * ‏קבוע ודק. המרווח שאחריה מקבל את גובהה המלא — נמדד רגע לפני שהיא
   * ‏מתכווצת — ולכן שום דבר בעמוד אינו זז, והגלילה אינה חוזרת אל מתחת לסף.
   */
  function updateHeaderThin() {
    var header = ui.appHeader;
    if (!header) return;
    var thin = !isWide() && (window.pageYOffset || 0) > HEADER_THIN_AFTER;
    if (thin === headerThin()) return;
    if (thin && ui.headerSpacer) {
      ui.headerSpacer.style.blockSize = header.getBoundingClientRect().height + "px";
    }
    setClass(header, "is-thin", thin);
    setClass(ui.headerSpacer, "is-on", thin);
    renderHeaderStep();
  }

  /** ‏"שלב X מתוך Y" בכותרת הדקה; כשכל השלבים הושלמו — כלום. */
  function renderHeaderStep() {
    if (!ui.headerStep) return;
    var flow = runtime.stepFlow;
    var open = flow && flow.frontier !== null ? flow.open : null;
    var idx = open ? COLLAPSIBLE_STEPS.indexOf(open) : -1;
    setText(
      ui.headerStep,
      idx >= 0 ? Tf("app.header.stepCount", { n: idx + 1, total: COLLAPSIBLE_STEPS.length }) : ""
    );
    setHidden(ui.headerStep, !(idx >= 0 && headerThin()));
  }

  /**
   * ‏פריט 5, במסך צר: מיכל הרשת נגלל לרוחב, ולכן הוא מיכל גלילה, ו-‎sticky‎
   * ‏של שורת הימים נעצר בו ולא במסך. במקום זה השורה מוזזת למטה (‎--hd-shift‎)
   * ‏כך שתשב מתחת לכותרת הדקה כל עוד הרשת על המסך, ולעולם לא מעבר לתחתיתה.
   * ‏ברחב זה ‎sticky‎ רגיל בתוך התיבה (צעד 4 של סדר ההתאמה), והמשתנה מאופס.
   */
  function updatePinnedDays() {
    var grid = ui.grid;
    if (!grid) return;
    var shift = 0;
    if (!isWide() && ui.gridScroll && !ui.gridScroll.hidden) {
      var head = grid.querySelector(".hd");
      var rect = grid.getBoundingClientRect();
      if (head && rect.height > 0) {
        var max = rect.height - head.getBoundingClientRect().height;
        shift = clamp(coverBottom() - rect.top, 0, Math.max(0, max));
      }
    }
    var value = shift ? Math.round(shift) + "px" : "";
    if (grid.style.getPropertyValue("--hd-shift") !== value) {
      if (value) grid.style.setProperty("--hd-shift", value);
      else grid.style.removeProperty("--hd-shift");
    }
  }

  /**
   * ‏פריט 4: הסרגל התחתון מופיע רק כשכפתור הבנייה שבעמוד והתוצאה שניהם מחוץ
   * ‏למסך. ‏IntersectionObserver ולא מאזין scroll: הוא לא מריץ קוד בכל פיקסל.
   * ‏בדפדפן בלי IO הסרגל פשוט אינו מופיע — הכפתור שבעמוד קיים תמיד.
   */
  function watchBottomBar() {
    if (!ui.bottomBar || typeof window.IntersectionObserver !== "function") return;
    var io = new window.IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.target === ui.buildRow) runtime.buildRowSeen = entry.isIntersecting;
        if (entry.target === ui.steps.schedule) runtime.resultsSeen = entry.isIntersecting;
      });
      renderBottomBar();
    });
    if (ui.buildRow) io.observe(ui.buildRow);
    if (ui.steps && ui.steps.schedule) io.observe(ui.steps.schedule);
  }

  /** ‏"בנה מערכות", מהעמוד או מהסרגל: מחשב מחדש ולוקח אל התוצאה. */
  function buildAndShow(fromBar) {
    runtime.landPending = true;
    doSolve();
    var target = ui.steps && ui.steps.schedule;
    // ‏‎scroll-margin‎ על ‎#step-schedule‎ (style.css) משאיר את ראש התוצאה
    // ‏מתחת לכותרת הדקה.
    if (target && target.scrollIntoView) target.scrollIntoView({ block: "start" });
    if (!fromBar) return;
    // ‏הסרגל ייעלם כשהתוצאה תגיע למסך, ולכן הפוקוס עובר אליה ולא נשאר על
    // ‏כפתור שאינו מוצג עוד.
    var results = isListMode() ? ui.dayList : ui.gridScroll;
    var focus = results && !results.hidden ? results : ui.btnBuild;
    if (focus && focus.focus) {
      try {
        focus.focus({ preventScroll: true });
      } catch (e) {
        focus.focus();
      }
    }
  }

  /** שעת הסיום המאוחרת ביותר במערכת, בדקות. ‏null כשאין מפגשים. */
  function lastFinishOf(sch) {
    var latest = null;
    scheduleMeetings(sch).forEach(function (m) {
      var end = num(m.end, null);
      if (end !== null && (latest === null || end > latest)) latest = end;
    });
    return latest;
  }

  /** המצב שהתחתית צוירה לפיו, כדי לא לבנות אותה מחדש בכל ‏render(). */
  var footerMode = null;

  /**
   * שורת התחתית, לפי ``mode`` של ‏/api/bootstrap.
   *
   * ‏``"hosted"``: שורה באנגלית עם שני קישורים (‏LinkedIn וטופס דיווח), שניהם
   * בלשונית חדשה. כל ערך אחר: המשפט המקומי. לפני ה-bootstrap, או כשהוא
   * נכשל, השורה נשארת ריקה — המשפט המקומי ("127.0.0.1 בלבד") שקרי בשרת
   * ציבורי, והמשפט המאורח מיותר במחשב של הסטודנט/ית.
   */
  function renderFooter() {
    var line = document.getElementById("app-footer-line");
    var boot = runtime.bootstrap;
    if (!line || !boot) return;
    var mode = boot.mode === "hosted" ? "hosted" : "local";
    if (mode === footerMode) return;
    footerMode = mode;
    clear(line);
    if (mode === "local") {
      line.removeAttribute("dir");
      line.removeAttribute("lang");
      setText(line, T("app.footer.local"));
      return;
    }
    // הנוסח המאורח הוא אנגלית בתוך דף ‏RTL. ‏dir/lang על השורה עצמה שומרים
    // על סדר הקטעים ועל ההגייה בקורא מסך.
    line.setAttribute("dir", "ltr");
    line.setAttribute("lang", "en");
    var link = function (text, href) {
      return el("a", {
        text: text,
        attrs: { href: href, target: "_blank", rel: "noopener" },
      });
    };
    var sep = function () {
      return document.createTextNode(" · ");
    };
    // ‏"Built by {author}": המשפט נשמר שלם ב-JSON, והשם מוחלף כאן בקישור.
    var builtBy = String(T("app.footer.hosted.builtBy")).split("{author}");
    line.appendChild(document.createTextNode(T("app.footer.hosted.brand")));
    line.appendChild(sep());
    line.appendChild(document.createTextNode(builtBy[0] || ""));
    line.appendChild(
      link(T("app.footer.hosted.author"), T("app.footer.hosted.authorUrl"))
    );
    line.appendChild(document.createTextNode(builtBy.slice(1).join("")));
    line.appendChild(sep());
    line.appendChild(document.createTextNode(T("app.footer.hosted.privacy")));
    line.appendChild(sep());
    line.appendChild(
      link(T("app.footer.hosted.report"), T("app.footer.hosted.reportUrl"))
    );
  }

  /**
   * מה שנועד למפתח/ת ולא לסטודנט/ית: זמן החישוב, גודל הקטלוג, מספר
   * הקבוצות, שנת הלימודים ויומן המשיכה.
   *
   * ‏**בלי ?debug=1 הבלוק אינו מוצג כלל.** קודם הוא היה מקופל בתחתית
   * העמוד וכל אחד יכול היה לפתוח אותו; אין בו שורה אחת שנועדה
   * לסטודנט/ית, ולכן הוא מוסתר, ו-?debug=1 גם חושף אותו וגם פותח אותו.
   * ה-``hidden`` הראשוני יושב בתבנית, כדי שלא יהבהב עד הציור הראשון.
   */
  function renderTechDetails() {
    setHidden(ui.techDetails, !DEBUG);
    if (!ui.techFacts) return;
    if (ui.techDetails && DEBUG) ui.techDetails.open = true;
    var s = runtime.solve;
    var boot = runtime.bootstrap;
    var cat = (boot && boot.catalog) || {};
    var bits = [];
    // ‏"נמצאו N מערכות אפשריות" נמחק יחד עם האריח שהציג את אותו מספר.
    // האזהרה שהספירה נקטעה נשארת: היא אומרת משהו על החיפוש עצמו.
    if (s && s.counts_truncated === true) bits.push(T("app.tech.truncated"));
    if (s && num(s.elapsed_ms, null) !== null) {
      bits.push(Tf("app.tech.elapsed", { ms: num(s.elapsed_ms, 0) }));
    }
    var db = (boot && boot.db) || {};
    if (num(db.count, null) !== null) {
      bits.push(Tf("app.header.metaCourses", { count: db.count }));
    }
    var groups = 0;
    runtime.courses.forEach(function (c) {
      groups += c.groups.length;
    });
    if (groups) bits.push(Tf("app.header.metaGroups", { count: groups }));
    if (num(cat.count, null) !== null) {
      bits.push(Tf("app.tech.catalog", { count: cat.count }));
    }
    if (txt(state.academicYear)) {
      bits.push(Tf("app.tech.academicYear", { year: txt(state.academicYear) }));
    }
    rebuild(ui.techFacts, function (box) {
      bits.forEach(function (line) {
        box.appendChild(el("li", { text: line }));
      });
    });
  }

  function renderBottomBar() {
    var bar = ui.bottomBar;
    if (!bar) return;
    var sch = activeSchedule();
    var show =
      !isWide() && !!sch && schedules().length > 0 &&
      runtime.buildRowSeen === false && runtime.resultsSeen === false;
    if (sch && ui.bottomFacts) {
      var dayCount = num(sch.days_count, 0);
      var finish = lastFinishOf(sch);
      setText(
        ui.bottomFacts,
        Tf(dayCount === 1 ? "app.bottomBar.factsOneDay" : "app.bottomBar.facts", {
          days: dayCount,
          time: finish === null ? "—" : fmtTime(finish),
        })
      );
    }
    if (!show && bar.contains(document.activeElement)) {
      // ‏הסרגל נעלם מתחת לפוקוס: הוא עובר לכפתור שבעמוד — או, ברחב, שם
      // ‏הכפתור אינו מוצג, לרשת עצמה — ולא נופל ל-body.
      var back = [ui.btnBuild, ui.gridScroll].filter(function (n) {
        return n && n.offsetParent !== null;
      })[0];
      if (back) {
        try {
          back.focus({ preventScroll: true });
        } catch (e) {
          back.focus();
        }
      }
    }
    setClass(bar, "is-visible", show);
    setClass(document.body, "has-bottom-bar", show);
    // ‏ריפוד תחתון לעמוד בגובה הסרגל, כדי שלעולם לא יכסה תוכן (style.css).
    if (show) {
      document.documentElement.style.setProperty(
        "--bottom-bar-h",
        Math.ceil(bar.getBoundingClientRect().height) + "px"
      );
    }
  }

  function onYearTermChange() {
    // ‏תיבה שעדיין על ה-placeholder מחזירה "". ‏clamp(Math.round(null),1,4)
    // הוא 1, ולכן בחירת סמסטר לפני שנה הייתה קובעת בשקט "שנה א׳" — זהות
    // שאיש לא בחר, וזה בדיוק מה שהמסך הזה בא למנוע. ריק נשאר ריק.
    var rawYear = ui.selYear ? txt(ui.selYear.value) : "";
    var y =
      rawYear === ""
        ? num(state.studyYear, null)
        : clamp(Math.round(num(rawYear, 1)), 1, 4);
    var t = txt(ui.selTerm ? ui.selTerm.value : state.term) || txt(state.term);
    setState(function (s) {
      s.studyYear = y;
      s.term = t;
      s.semester = y === null || !t ? "" : semesterOf(y, t);
      // ‏התמחות שנבחרה בסמסטר 5 אינה חלה בסמסטר 1 — יורדת.
      pruneTrackChoices(s);
      s.activeSchedule = 0;
    });
  }

  /* =====================================================================
   * 9. באנרים והודעות חולפות
   * ===================================================================== */

  function bannerNode(kind) {
    if (ui.tplBanner && ui.tplBanner.content) {
      var frag = ui.tplBanner.content.cloneNode(true);
      var node = frag.firstElementChild || frag.querySelector("div");
      if (node) {
        node.className = "banner banner--" + kind;
        return node;
      }
    }
    return el("div", { class: "banner banner--" + kind, attrs: { role: "note" } }, [
      el("span", { class: "banner-icon", attrs: { "aria-hidden": "true" } }),
      el("span", { class: "banner-text" }),
      el("button", { class: "banner-close", attrs: { type: "button", "aria-label": T("app.banners.closeLabel") }, text: "×" }),
    ]);
  }

  /** באנרים מתמשכים. כל אחד עם מפתח — סגירה משתיקה אותו עד שהמצב משתנה. */
  function renderBanners() {
    if (!ui.banners) return;
    var wanted = [];

    if (runtime.bootstrapError) {
      wanted.push({
        key: "bootstrap-error",
        kind: "error",
        text: Tf("app.banners.bootstrapError", { error: runtime.bootstrapError }),
      });
    }
    // ‏429 של מגן הקצב הוא אזהרה ולא תקלה, ובאנר אחד מספיק: כשגם הקורסים
    // ‏וגם החישוב ממתינים, הנוסח זהה ונשאר רק של החישוב.
    if (runtime.coursesError && !(runtime.coursesRateLimited && runtime.solveRateLimited)) {
      wanted.push(
        runtime.coursesRateLimited
          ? { key: "courses-rate-limited", kind: "warn", text: runtime.coursesError }
          : {
              key: "courses-error",
              kind: "error",
              text: Tf("app.banners.coursesError", { error: runtime.coursesError }),
            }
      );
    }
    if (runtime.solveError) {
      wanted.push(
        runtime.solveRateLimited
          ? {
              key: "solve-rate-limited",
              kind: "warn",
              text: Tf("app.banners.solveRateLimited", { error: runtime.solveError }),
            }
          : {
              key: "solve-error",
              kind: "error",
              text: Tf("app.banners.solveError", { error: runtime.solveError }),
            }
      );
    }
    if (runtime.semesterError) {
      wanted.push({
        key: "semester-error",
        kind: "error",
        text: Tf("app.banners.semesterError", { error: runtime.semesterError }),
      });
    }

    // ‏המצב המאורח מדווח כל קוד שהתבקש כ"נדחה" — לא כי משהו נדחה, אלא כי
    // ‏אין שליפה בכלל. באנר שמציע "לנסות שוב" שם הוא הבטחה ריקה.
    if (runtime.canFetch && runtime.fetchSkipped.length) {
      var skippedCodes = runtime.fetchSkipped.map(function (rec) {
        return rec.code;
      });
      wanted.push({
        key: "fetch-skipped-" + skippedCodes.join(","),
        kind: "info",
        text: Tf("app.banners.fetchSkipped", { codes: skippedCodes.join(", ") }),
        action: {
          label: T("app.banners.fetchSkippedAction"),
          run: function () {
            retryAllMissing();
          },
        },
      });
    }

    // ---- נתונים ישנים ----------------------------------------------------
    // ‏store.freshness מוסיף כל קוד שנכשל לשתי הרשימות גם יחד, ולכן
    // ‏failed ⊆ stale **תמיד**. הצגת שתיהן זו לצד זו הייתה חוזרת על רוב
    // הקודים פעמיים; כאן יש רשימה מאוחדת אחת, וכשל מסומן בתוכה בסימן.
    // החלוקה הפנימית היא לפי מה שנוגע לסטודנט/ית — לא לפי סוג התקלה.
    // ‏רגע אחד שבו היומן מפסיק להיות פירוט טכני: כשהרענון נכשל. אז הוא
    // התשובה לשאלה "למה", ולכן הוא נפתח כאן ולא בתחתית העמוד.

    var db = (runtime.bootstrap && runtime.bootstrap.db) || {};
    var staleCodes = uniq(pickList(db, ["stale"], null).map(txt).filter(Boolean));
    var failedSet = Object.create(null);
    uniq(pickList(db, ["failed"], null).map(txt).filter(Boolean)).forEach(function (c) {
      failedSet[c] = true;
    });
    // ‏באנר **רק** כשקורס שנבחר בפועל מושפע. מסד ישן שאף קורס נבחר אינו
    // מושפע ממנו אינו הודעה שדורשת החלטה — הוא שורת מצב, והיא כבר בכותרת.
    // --- הקטלוג עצמו ישן ---
    // מה שידוע: מתי הוא נבנה. מה שאינו ידוע ואי אפשר לדעת: אם הידיעון
    // השתנה מאז. הניסוח אומר "ייתכן", ולא טוען דבר על השרת של המכללה.
    var builtAt = txt(db.catalog_built_at);
    var origin = txt(db.origin);
    if (builtAt && (origin === "shipped" || origin === "mixed")) {
      var ageDays = ageInDays(builtAt);
      if (ageDays !== null && ageDays >= CATALOG_STALE_DAYS) {
        wanted.push({
          key: "catalog-old-" + builtAt,
          kind: "warn",
          text: Tf("app.banners.catalogOld", { age: agoHebrew(builtAt) }),
          note: T("app.banners.catalogOldNote"),
        });
      }
    }

    var staleMine = [];
    if (staleCodes.length) {
      var chosenSet = Object.create(null);
      state.codes.forEach(function (c) {
        chosenSet[txt(c)] = true;
      });
      // קורס שהגיע עם הקטלוג אינו "הנתונים שלי התיישנו": כולם באותו
      // גיל בדיוק, כי כולם נבנו באותו רגע. רשימה של 572 קורסים "ישנים"
      // היא רעש, והמשפט "כדאי לעדכן מהידיעון" אינו נכון עבורם — יש
      // עליהם באנר אחד, על הקטלוג עצמו.
      var perCourse = (db.courses || {});
      staleMine = staleCodes.filter(function (c) {
        if (!chosenSet[c]) return false;
        var info = perCourse[c] || {};
        return txt(info.origin) !== "shipped";
      });
    }
    if (staleMine.length) {
      var staleSections = [
        {
          title: Tf("app.banners.stale.sectionMine", { count: staleMine.length }),
          codes: staleMine,
        },
      ];

      wanted.push({
        // ‏crc32 ולא רשימת הקודים עצמה: המפתח נכנס גם ל-data-fk, ומחרוזת
        // באורך מאות קודים שם היא רעש. הרגישות לשינוי בסט נשמרת.
        key: "stale-" + crc32(staleMine.join(",")),
        kind: "warn",
        // קוד ואז שם הקורס, כמו בשורות החפיפה. קוד לבדו אינו אומר לאיש
        // איזה קורס זה.
        text: Tf(
          staleMine.length === 1
            ? "app.banners.staleSelectedOne"
            : "app.banners.staleSelected",
          {
            count: staleMine.length,
            list: staleMine
              .map(function (code) {
                return Tf("app.banners.staleCourse", {
                  code: code,
                  name: nameOf(code),
                }).trim();
              })
              .join(", "),
          }
        ),
        details: {
          label: T("app.banners.stale.detailsLabel"),
          sections: staleSections,
          failed: failedSet,
          note: db.courses || {},
        },
      });
    }

    var s = runtime.solve;
    if (s && s.target_reachable === false && num(s.min_days, null) !== null) {
      wanted.push({
        key: "target-" + state.targetDays + "-" + s.min_days,
        kind: "warn",
        text:
          txt(s.target_message) ||
          Tf("app.banners.targetDays", {
            days: state.targetDays,
            min: s.min_days,
          }),
      });
    }
    if (s && pickList(s, ["tied_missing"], null).length) {
      var missingTied = pickList(s, ["tied_missing"], null).map(txt);
      wanted.push({
        key: "tied-" + missingTied.join(","),
        kind: "warn",
        text: Tf("app.banners.tiedMissing", { codes: missingTied.join(", ") }),
        action: {
          label: T("app.banners.tiedMissingAction"),
          run: function () {
            var codes = uniq(state.codes.concat(missingTied));
            // הוספה שעוקפת את toggleCourse, ולכן רושמת את המקור בעצמה:
            // מה שאינו מרשימת ההמלצה הוא ידני, ושורד החלפת סמסטר.
            var manual = state.manualCodes.slice();
            missingTied.forEach(function (c) {
              if (state.autoCodes.indexOf(c) === -1 && manual.indexOf(c) === -1) {
                manual.push(c);
              }
            });
            setState({
              codes: codes,
              manualCodes: manual,
              autoDropped: state.autoDropped.filter(function (x) {
                return missingTied.indexOf(x) === -1;
              }),
              activeSchedule: 0,
            });
          },
        },
      });
    }
    if (s && (s.viability_skipped === true || s.viability_truncated === true)) {
      wanted.push({
        key: "viability-partial",
        kind: "info",
        text: T("app.banners.viabilityPartial"),
      });
    }
    // ‏משפט אחד, גם כשנמצאו מערכות וגם כשלא: החישוב לא הסתיים, ולכן ייתכן
    // שיש טובות ממה שמוצג. לא "אין מערכת" — זה לא הוכח.
    if (solveTimedOut()) {
      wanted.push({
        key: "solve-timeout",
        kind: "warn",
        text: T("app.banners.solveTimeout"),
      });
    }

    rebuild(ui.banners, function (box) {
      wanted.forEach(function (item) {
        if (runtime.dismissed[item.key]) return;
        var node = bannerNode(item.kind);
        var textNode = node.querySelector
          ? node.querySelector(".banner-text")
          : null;
        if (textNode) textNode.textContent = item.text;
        else node.appendChild(el("span", { class: "banner-text", text: item.text }));

        var closeBtn = node.querySelector
          ? node.querySelector(".banner-close")
          : null;

        // הכל נכנס **לפני** כפתור הסגירה, כדי שה-× יישאר אחרון בשורה.
        function place(child) {
          if (!child) return;
          if (closeBtn) node.insertBefore(child, closeBtn);
          else node.appendChild(child);
        }

        // שורה שנייה, מושתקת: מה שהבאנר **אינו** יודע. היא נפרדת מהטקסט
        // ולא משורשרת אליו, כי היא הסתייגות ולא המשך של אותה טענה.
        if (item.note) {
          place(el("span", { class: "banner-note", text: item.note }));
        }

        if (item.details) place(bannerDetails(item));

        if (item.action) {
          place(
            el("button", {
              class: "btn btn-ghost btn-sm",
              attrs: { type: "button" },
              data: { fk: "banner-action-" + item.key },
              text: item.action.label,
              on: { click: item.action.run },
            })
          );
        }

        if (closeBtn) {
          closeBtn.dataset.fk = "banner-close-" + item.key;
          closeBtn.addEventListener("click", function () {
            runtime.dismissed[item.key] = true;
            renderBanners();
          });
        }
        box.appendChild(node);
      });
    });
  }

  /**
   * הרשימה המלאה של הבאנר, מקופלת.
   * מצב הפתיחה נשמר ב-``runtime.bannerOpen`` ולא ב-DOM: ``renderBanners``
   * בונה את המכולה מחדש בכל ציור, ובזמן רענון זה קורה כל שתי שניות.
   */
  function bannerDetails(item) {
    var spec = item.details;
    if (!spec) return null;
    var hasSections = spec.sections && spec.sections.length;
    var hasLines = spec.lines && spec.lines.length;
    if (!hasSections && !hasLines) return null;

    var body = el("div", { class: "banner-more-body" });

    // שורות יומן גולמיות — לתקלות. אין כאן שבבי קודים, רק טקסט.
    if (hasLines) {
      var pre = el("pre", { class: "banner-more-log" });
      spec.lines.forEach(function (line) {
        pre.appendChild(el("div", { text: txt(line) }));
      });
      body.appendChild(pre);
    }
    var anyFailed = false;

    (spec.sections || []).forEach(function (section) {
      body.appendChild(el("p", { class: "banner-more-title", text: section.title }));
      var wrap = el("div", { class: "code-chips" });
      section.codes.forEach(function (code) {
        var isFailed = !!(spec.failed && spec.failed[code]);
        if (isFailed) anyFailed = true;
        var meta = (spec.note && spec.note[code]) || {};
        var reason = txt(meta.last_error);
        wrap.appendChild(
          el("span", {
            class: "code-chip" + (isFailed ? " is-failed" : ""),
            text: isFailed ? code + " ✕" : code,
            attrs: {
              title: isFailed
                ? reason
                  ? Tf("app.banners.details.fetchFailedWithReason", {
                      reason: reason,
                    })
                  : T("app.banners.details.fetchFailed")
                : txt(meta.age_text)
                ? Tf("app.banners.details.fetchedAge", {
                    age: txt(meta.age_text),
                  })
                : "",
            },
          })
        );
      });
      body.appendChild(wrap);
    });

    if (anyFailed) {
      body.appendChild(
        el("p", {
          class: "banner-more-legend",
          text: T("app.banners.details.failedLegend"),
        })
      );
    }

    var summary = el("summary", {
      class: "banner-more-summary",
      text: txt(spec.label) || T("app.banners.details.defaultLabel"),
      data: { fk: "banner-more-" + item.key },
    });

    var details = el("details", { class: "banner-more" }, [summary, body]);
    if (runtime.bannerOpen[item.key]) details.open = true;
    details.addEventListener("toggle", function () {
      runtime.bannerOpen[item.key] = details.open;
    });
    return details;
  }

  function toast(message, kind) {
    if (!ui.toasts || !txt(message)) return;
    var node = null;
    if (ui.tplToast && ui.tplToast.content) {
      var frag = ui.tplToast.content.cloneNode(true);
      node = frag.firstElementChild || frag.querySelector("div");
    }
    if (!node) {
      node = el("div", { class: "toast" }, [el("span", { class: "toast-text" })]);
    }
    node.className = "toast toast--" + (kind || "info");
    var textNode = node.querySelector ? node.querySelector(".toast-text") : null;
    if (textNode) textNode.textContent = txt(message);
    else node.textContent = txt(message);
    ui.toasts.appendChild(node);
    setTimeout(function () {
      if (node.parentNode) node.parentNode.removeChild(node);
    }, TOAST_MS);
  }

  /* =====================================================================
   * 10. רינדור
   * ===================================================================== */

  function render() {
    // ‏ציור מלא מכסה כל בנייה שדולגה; ‏rebuild() יסמן שוב אם עדיין לוחצים.
    press.deferred = false;
    renderHeader();
    renderBanners();
    renderYearStep();
    renderCoursesStep();
    renderSearchResults();
    renderCatalogBrowse();
    renderElectives();
    renderDaysStep();
    renderLecturersStep();
    renderScheduleStep();
    renderStepStates();
    renderHeaderStep();
    renderBottomBar();
    renderTechDetails();
    renderFooter();
    markMissingStrings();
    syncNoTimesDialog();
  }

  /* --- כותרת: טריות, כפתורים, יומן ---------------------------------- */

  /**
   * טריות לפי מה שנבחר, ולא לפי כל המסד.
   *
   * ‏**באג של אוכלוסייה, לא של חישוב.** ‏``Store.freshness`` מדווח את
   * החותמת ה**ישנה ביותר** — כיוון בטוח, כי הוא נוטה להחמיר — אבל חישב
   * אותה על כל 572 הרשומות. התוצאה: הכותרת אמרה "הנתונים עודכנו לפני
   * 11 ימים" בזמן שששת הקורסים שנבחרו נשלפו באותו בוקר. הרשומה הישנה
   * ביותר במסד אינה תשובה לשאלה "כמה עדכני מה שאני רואה".
   *
   * הצבירה נשארת "הישן ביותר" ורק האוכלוסייה משתנה, ולכן הנטייה
   * להחמיר נשמרת: קורס נבחר אחד שלא רוענן מושך את כל השורה אחורה. זה
   * הכיוון הבטוח — מי שרואה "לפני 11 ימים" בטעות מרענן לחינם, ומי
   * שרואה "היום" בטעות בוטח בנתונים ישנים.
   *
   * Returns:
   *   ``{kind, stamp, stale}``. ‏``kind``: ‏``"none"`` (לא
   *   נבחר דבר), ‏``"fetched"`` (כל הנבחרים נשלפו כאן), ‏``"catalog"``
   *   (כולם מהקטלוג), ‏``"mixed"``, ‏``"unknown"`` (לקורס נבחר אין
   *   חותמת שימושית).
   *
   *   ‏``stamp`` היא החותמת ש**השורה בכותרת מדברת עליה**: הישנה מבין
   *   השליפות שנבחרו, הישנה מבין השתיים כש-``kind`` הוא ``"mixed"``,
   *   ותאריך בניית הקטלוג בכל השאר. ‏ISO-8601 גולמי ולא טקסט מוכן,
   *   כי הכותרת צריכה גם את הגיל היחסי, גם את התאריך המלא לתווית
   *   הצפה, וגם להשוות אותה מול ``max_age_hours`` — שלושה שימושים
   *   שאי אפשר לגזור ממחרוזת שכבר עברה ניסוח.
   */
  function selectedFreshness(db) {
    var perCourse = (db && db.courses) || {};
    var codes = state.codes || [];
    var stamps = [];
    var fromCatalog = 0;
    var noStamp = 0;
    var stale = false;

    codes.forEach(function (code) {
      var m = perCourse[txt(code)];
      // קוד שאין עליו מטא, או שמעולם לא נשלף בהצלחה, אינו "טרי" ואינו
      // "ישן" — הוא לא ידוע, וזה מספיק כדי לא לטעון עליו כלום.
      if (!m || m.known === false || !txt(m.fetched_at)) {
        noStamp += 1;
        stale = true;
        return;
      }
      if (m.stale === true) stale = true;
      if (txt(m.origin) === "shipped") {
        fromCatalog += 1;
        return;
      }
      stamps.push(txt(m.fetched_at));
    });

    var kind;
    if (!codes.length) kind = "none";
    else if (noStamp) kind = "unknown";
    else if (stamps.length && fromCatalog) kind = "mixed";
    else if (stamps.length) kind = "fetched";
    else kind = "catalog";

    // ‏ISO-8601 ב-UTC ממוין לקסיקוגרפית = כרונולוגית, כמו ב-store.py.
    var oldestFetch = stamps.length ? stamps.slice().sort()[0] : "";
    var builtStamp = txt(db && db.catalog_built_at);

    var stamp;
    if (kind === "fetched") stamp = oldestFetch;
    else if (kind === "mixed") {
      // הישנה מבין השתיים. ‏הצבירה נשארת "הישן ביותר" גם כאן, ומאותה
      // סיבה שהיא כזאת למעלה: מי שרואה תאריך ישן בטעות מרענן לחינם, ומי
      // שרואה תאריך טרי בטעות בוטח בנתונים ישנים.
      stamp = !builtStamp || (oldestFetch && oldestFetch < builtStamp)
        ? oldestFetch
        : builtStamp;
    } else stamp = builtStamp;

    return {
      kind: kind,
      stamp: stamp,
      stale: stale
    };
  }

  function renderHeader() {
    setHidden(ui.busy, !anyBusy());

    var boot = runtime.bootstrap;
    var db = (boot && boot.db) || {};
    var cat = (boot && boot.catalog) || {};

    var selFresh = selectedFreshness(db);

    // ‏**שורה אחת, ולא שתיים.** עד 2026-09-20 ישבו כאן שני משפטים זה מעל
    // זה — "הקטלוג נבנה לפני 19 שעות" ו-"הקטלוג נבנה ב-19 בספטמבר 2026 ·
    // ‏571 קורסים" — שאמרו את אותו דבר פעמיים, אחת מהן במילים של מי
    // שבונה את הקטלוג ולא של מי שמשתמש בו. הגיל היחסי הוא מה שסטודנט/ית
    // צריכים כדי להחליט אם לסמוך על המסך; התאריך המדויק ומספר הקורסים הם
    // פירוט, ופירוט מקומו בתווית הצפה.
    //
    // ‏הכול נגזר מחותמת אחת, ``selFresh.stamp`` — אותה חותמת לשורה,
    // לתווית ולמצב. שלוש תצוגות של אותו נתון אינן יכולות לסתור זו את זו.
    var stamp = txt(selFresh.stamp);
    var age = stamp ? agoHebrew(stamp) : "";

    // ‏מיושן = מה שהשורה מדווחת עליו חצה את ``SLOTWISE_MAX_AGE_HOURS``,
    // או שלקורס נבחר אין חותמת שימושית בכלל. אותו סף שהשרת מודד בו, ומאז
    // מיזוג "החדש מנצח" הוא נמדד מול תאריך בניית הקטלוג.
    var window_h = num(db.max_age_hours, 0);
    var ageHours = stamp ? ageInDays(stamp) * 24 : null;
    var stale =
      Boolean(selFresh.stale) ||
      (ageHours !== null && window_h > 0 && ageHours > window_h);

    // הנקודה נשאלת על אותה אוכלוסייה כמו השורה שלידה. קודם היא קראה את
    // ‏db.any_stale על כל המסד — ‏566 מתוך 572 מיושנים — ולכן הייתה
    // כתומה תמיד, גם ליד טקסט שאומר שהנתונים נשלפו לפני חצי שעה.
    var dotState = "unknown";
    if (boot) {
      if (!num(db.count, 0)) dotState = "empty";
      else if (stale) dotState = "stale";
      else dotState = "fresh";
    }
    if (ui.freshDot) ui.freshDot.setAttribute("data-state", dotState);

    // ‏db.text הוא **מוצא אחרון ותו לא**: הוא נגזר מהחותמת הישנה ביותר
    // ‏ב-data/db, והוא הטקסט שהראה "הנתונים עודכנו לאחרונה: 2026-09-01"
    // ‏ליד קטלוג שנבנה באותו לילה. מאז שהמיזוג ב-Store מעדיף את הקטלוג
    // כשהוא חדש יותר, השורה הזאת נבחרת רק כשאין קטלוג בכלל — ואז אין שום
    // דבר אחר לומר. ‏**אין להחזיר אותה כברירת מחדל.**
    var lineState = "";
    if (runtime.bootstrapError) {
      setText(ui.freshText, T("app.header.offline"));
      setTitle(ui.freshText, "");
    } else if (!boot) {
      setText(ui.freshText, T("app.header.loading"));
      setTitle(ui.freshText, "");
    } else if (!num(db.count, 0)) {
      setText(ui.freshText, T("app.header.empty"));
      setTitle(ui.freshText, "");
    } else if (age) {
      setText(ui.freshText, Tf("app.header.updated", { age: age }));
      setTitle(ui.freshText, updatedTitle(stamp));
      lineState = stale ? "stale" : "fresh";
    } else {
      setText(ui.freshText, txt(db.text));
      setTitle(ui.freshText, "");
    }
    if (ui.freshText) {
      if (lineState) ui.freshText.setAttribute("data-state", lineState);
      else ui.freshText.removeAttribute("data-state");
    }

    // שורת מצב אחת ותו לא. כל הספירות — כמה קורסים במסד, כמה קבוצות,
    // גודל הקטלוג, שנת הלימודים — הן פירוט טכני: הן מתארות את המסד ולא
    // את הבחירה של הסטודנט/ית, ו-"431 קורסים" ליד שם הקורס שלה מטעה.
    // מקומן ב"פרטים טכניים" שבתחתית, או בכותרת רק עם ?debug=1.
    var meta = [];
    if (DEBUG) {
      if (num(db.count, null) !== null) {
        meta.push(Tf("app.header.metaCourses", { count: db.count }));
      }
      var groups = 0;
      runtime.courses.forEach(function (c) {
        groups += c.groups.length;
      });
      if (groups) meta.push(Tf("app.header.metaGroups", { count: groups }));
      if (num(cat.count, null) !== null) {
        meta.push(Tf("app.tech.catalog", { count: cat.count }));
      }
      if (txt(state.academicYear)) meta.push(txt(state.academicYear));
    }
    setText(ui.freshMeta, meta.join(" · "));

    // ‏כאן ישבה פעם שורה שנייה, ‏#catalog-built, עם "הקטלוג נבנה ב-…".
    // ‏היא נמחקה ב-2026-09-20: היא חזרה על מה שהשורה שמעליה כבר אמרה,
    // והפירוט שהיה בה עבר לתווית ההצפה של ‏#freshness-text.
  }

  /* --- שלב 1: שנה וסמסטר -------------------------------------------- */

  var yearOptionsSig = null;

  function renderProgramSelect() {
    if (!ui.selProgram) return;
    var opts = runtime.programs || [];
    if (!opts.length) {
      // אין רשימה מהשרת (גרסה ישנה) — מסתירים את הפקד ולא מחליטים במקומו.
      ui.selProgram.parentNode.hidden = true;
      renderProgramPlanLink();
      return;
    }
    ui.selProgram.parentNode.hidden = false;
    var sig = JSON.stringify(opts);
    if (sig !== programOptionsSig) {
      programOptionsSig = sig;
      clear(ui.selProgram);
      ui.selProgram.appendChild(placeholderOption(T("ui.fields.programPlaceholder")));
      opts.forEach(function (o) {
        ui.selProgram.appendChild(
          el("option", { attrs: { value: txt(o.id) }, text: txt(o.label) || txt(o.id) })
        );
      });
    }
    // ‏אין ברירת מחדל למסלול. עד שבוחרים, התיבה מציגה הזמנה לבחור.
    selectOrPlaceholder(ui.selProgram, txt(state.program));
    renderProgramPlanLink();
  }

  var programOptionsSig = null;

  /**
   * הקישור לתוכנית הלימודים של המסלול באתר המכללה, מתחת לתיבת המסלול.
   *
   * ‏מוצג רק כשנבחר מסלול **וגם** השרת שלח לו ``plan_url`` — אחרת הוא
   * מוסתר ו-href מוסר, כדי שלא יהיה קישור מת גם לא לקורא מסך. מועדי
   * הכניסה של מתמטיקה הם מסלול אחד ברשימה, ולכן אותו קישור לשניהם.
   */
  function renderProgramPlanLink() {
    var link = ui.programPlanLink;
    if (!link) return;
    var entry = programEntry();
    var href = entry ? txt(entry.plan_url).trim() : "";
    if (!/^https?:\/\//i.test(href)) href = "";
    if (href) {
      if (link.getAttribute("href") !== href) link.setAttribute("href", href);
    } else {
      link.removeAttribute("href");
    }
    setHidden(link, !href);
  }

  /**
   * תיבת מועד הכניסה. מוצגת **רק** למסלול שיש לו ``intakes``, ומוסתרת
   * לכל השאר — כולל "תוכנית אחרת / לא ברשימה" וכולל מצב שלפני בחירת
   * מסלול. שאלה שאין לה משמעות למסלול שנבחר אינה שאלה.
   */
  function renderIntakeSelect() {
    if (!ui.selIntake || !ui.fieldIntake) return;
    var opts = programIntakes();
    if (!opts.length) {
      ui.fieldIntake.hidden = true;
      return;
    }
    ui.fieldIntake.hidden = false;
    var sig = JSON.stringify(opts);
    if (sig !== intakeOptionsSig) {
      intakeOptionsSig = sig;
      clear(ui.selIntake);
      ui.selIntake.appendChild(placeholderOption(T("ui.fields.intakePlaceholder")));
      opts.forEach(function (o) {
        ui.selIntake.appendChild(
          el("option", { attrs: { value: txt(o.id) }, text: txt(o.label) || txt(o.id) })
        );
      });
    }
    // אין ברירת מחדל: כל ניחוש כאן נכון לחצי מהמחלקה ושגוי לחצי השני.
    selectOrPlaceholder(ui.selIntake, txt(state.intake));
  }

  var intakeOptionsSig = null;

  /**
   * תיבת מספר הסמסטר, ומי משתי צורות השלב מוצגת.
   *
   * ‏מסלול עם מועדי כניסה מחליף את "שנת לימודים"+"סמסטר" בתיבה אחת,
   * ורק **אחרי** שנבחר מועד: לפני כן אין תוכנית, ולכן אין גם רשימת
   * סמסטרים למלא בה. שאר המסלולים אינם רואים את התיבה הזאת כלל ושתי
   * התיבות שלהם נשארות כפי שהיו.
   *
   * ‏מוסתרת ה**עטיפה**, לא ה-select: בדיקות קיימות קוראות את ערכן של
   * ‏#select-year ו-#select-term, וגם ``onYearTermChange`` קורא אותן.
   */
  function renderPlanSemesterSelect() {
    var uses = usesPlanSemester();
    if (ui.fieldYear) ui.fieldYear.hidden = uses;
    if (ui.fieldTerm) ui.fieldTerm.hidden = uses;
    if (!ui.selPlanSemester || !ui.fieldPlanSemester) return;
    // בלי מועד אין תוכנית ואין רשימה — התיבה מחכה לשורה שמעליה.
    var rows = uses && txt(state.intake) ? bootSemesters() : [];
    if (!rows.length) {
      ui.fieldPlanSemester.hidden = true;
      return;
    }
    ui.fieldPlanSemester.hidden = false;
    var sig = JSON.stringify(
      rows.map(function (r) {
        return [txt(r.semester), txt(r.label)];
      })
    );
    if (sig !== planSemesterOptionsSig) {
      planSemesterOptionsSig = sig;
      clear(ui.selPlanSemester);
      ui.selPlanSemester.appendChild(
        placeholderOption(T("ui.fields.planSemesterPlaceholder"))
      );
      rows.forEach(function (r) {
        // התווית היא מה שהשרת שלח — "סמסטר 4 · סמסטר א׳ (חורף)" — כדי
        // שהסמסטר הקלנדרי ייראה כאן, במקום שיתגלה רק אחר כך.
        ui.selPlanSemester.appendChild(
          el("option", {
            attrs: { value: txt(r.semester) },
            text: txt(r.label) || Tf("app.year.summaryPlanNoCount", { n: txt(r.semester) }),
          })
        );
      });
    }
    selectOrPlaceholder(ui.selPlanSemester, txt(state.semester));
  }

  var planSemesterOptionsSig = null;

  /** ממלא תיבה באפשרויות, רק כשהן השתנו, ובוחר את הערך או את ה-placeholder. */
  function fillSelect(sel, placeholder, options, value) {
    var sig = JSON.stringify([placeholder, options]);
    if (sel.dataset.sig !== sig) {
      sel.dataset.sig = sig;
      clear(sel);
      sel.appendChild(placeholderOption(placeholder));
      options.forEach(function (o) {
        sel.appendChild(el("option", { attrs: { value: o }, text: o }));
      });
    }
    selectOrPlaceholder(sel, value);
  }

  /**
   * ‏תיבות ההתמחות והמסלול (DESIGN.md, "Program, year and semester").
   *
   * ‏מוצגות רק למסלול שיש לו אותן, ורק מהסמסטר שבקובץ התוכנית: אזרחית
   * ‏ותעשייה וניהול מ-3, מכונות מ-5, חשמל מ-7. כשהן מוצגות הן חובה
   * ‏(מסגרת ‎--ink‎), אבל אינן נועלות את שאר השלבים — בלי בחירה הרשימה
   * ‏בשלב 2 היא זו של היום.
   */
  function renderTrackPickers() {
    if (!ui.trackRow) return;
    var spec = programSpec();
    var g = routeGroup();
    var showSpec = specializationShown();
    var showSecondary = secondaryShown();
    setHidden(ui.fieldSpecialization, !showSpec);
    setHidden(ui.fieldRoute, !g);
    setHidden(ui.fieldSecondary, !showSecondary);
    setHidden(ui.trackRow, !showSpec && !g && !showSecondary);
    var deadline = showSpec && spec ? txt(spec.deadline) : "";
    setText(ui.specializationDeadline, deadline);
    setHidden(ui.specializationDeadline, !deadline);
    if (!spec) return;

    // ‏בחשמל סוג התכן הנדסי קודם להתמחות, כמו ב-DESIGN.md; בשאר — ההתמחות
    // ‏קודמת, כי המסלול נשאל רק אחריה. סדר ה-DOM הוא גם סדר הטאב.
    var routeFirst = !!g && !(g.applies_to && (g.applies_to.specialization || []).length);
    var order = routeFirst
      ? [ui.fieldRoute, ui.fieldSpecialization, ui.fieldSecondary]
      : [ui.fieldSpecialization, ui.fieldRoute, ui.fieldSecondary];
    order.forEach(function (node, i) {
      if (node && ui.trackRow.children[i] !== node) {
        ui.trackRow.insertBefore(node, ui.trackRow.children[i] || null);
      }
    });

    if (showSpec) {
      setText(
        ui.labelSpecialization,
        spec.secondary ? T("ui.fields.specializationPrimary") : T("ui.fields.specialization")
      );
      fillSelect(
        ui.selSpecialization,
        T("ui.fields.specializationPlaceholder"),
        spec.options,
        chosenSpecialization()
      );
    }
    if (g) {
      setText(ui.labelRoute, routeLabel(g));
      fillSelect(ui.selRoute, T("ui.fields.routePlaceholder"), g.options || [], chosenRoute());
    }
    if (showSecondary) {
      fillSelect(
        ui.selSecondary,
        T("ui.fields.specializationPlaceholder"),
        secondaryOptions(),
        chosenSecondary()
      );
    }
  }

  /**
   * ‏כמה קורסים מומלצים בשבב של שלב 1: אותה רשימה ש"סמנו הכל" מסמן —
   * ‏רק של ההתמחות והמסלול שנבחרו, בלי חלופות ובלי קורסי התמחות אחרת.
   * ‏``course_count`` של ‏/api/bootstrap סופר את כל שורות הסמסטר, כולל של
   * ‏כל ההתמחויות, ולכן אינו המספר הזה. ‏null עד שהרשימה של הבחירה הנוכחית
   * ‏בידינו — אז השבב נשאר בלי מספר ולא מראה מספר של בחירה קודמת.
   */
  function recommendedCount() {
    if (!runtime.semesterCoursesFor || runtime.semesterCoursesFor !== semesterKey()) return null;
    return recommendedCodes().length;
  }

  function renderYearStep() {
    renderProgramSelect();
    renderIntakeSelect();
    renderPlanSemesterSelect();
    renderTrackPickers();
    if (!ui.selYear || !ui.selTerm) return;
    var years = yearOptions();
    var terms = termOptions();
    var sig = JSON.stringify([years, terms]);
    if (sig !== yearOptionsSig) {
      yearOptionsSig = sig;
      clear(ui.selYear);
      ui.selYear.appendChild(placeholderOption(T("ui.fields.studyYearPlaceholder")));
      years.forEach(function (y) {
        ui.selYear.appendChild(
          el("option", { attrs: { value: String(y.value) }, text: y.label })
        );
      });
      clear(ui.selTerm);
      ui.selTerm.appendChild(placeholderOption(T("ui.fields.termPlaceholder")));
      terms.forEach(function (t) {
        ui.selTerm.appendChild(
          el("option", { attrs: { value: t.value }, text: t.label })
        );
      });
    }
    selectOrPlaceholder(
      ui.selYear,
      num(state.studyYear, null) === null ? "" : String(state.studyYear)
    );
    selectOrPlaceholder(ui.selTerm, txt(state.term));

    // ‏לפני שיש זהות אין מה לסכם, ובוודאי לא "שנה ג׳ · סמסטר א" שאיש
    // לא בחר. השבב נעלם לגמרי: שורת המצב של הסעיף כבר אומרת מה חסר,
    // ואותו משפט פעמיים באותו מסך הוא בדיוק מה שרשימת הקבלה אוסרת.
    if (!identityChosen()) {
      setText(ui.semesterSummary, "");
      if (ui.semesterSummary) ui.semesterSummary.hidden = true;
      // ‏חריג אחד: מסלול עם מועדי כניסה שטרם הושלם. שם החוסר אינו "עוד
      // לא בחרו" סתמי אלא שאלה אחת קונקרטית — איזה מועד, או איזה סמסטר —
      // ולשורה הזאת יש מה לומר עליה. לכל שאר המסלולים היא נשארת ריקה,
      // כי שורת המצב של הסעיף כבר אומרת מה חסר.
      setText(
        ui.yearNote,
        !usesPlanSemester()
          ? ""
          : intakeMissing()
            ? FALLBACK_NOTE["intake-required"]
            : T("app.year.intakeNoSemester")
      );
      return;
    }
    if (ui.semesterSummary) ui.semesterSummary.hidden = false;

    var info = semesterInfo(state.semester);
    var count = recommendedCount();
    // ‏"סמסטר 4 · סמסטר א׳ (חורף)" — התווית שהשרת גוזר מהתוכנית. היא
    // מחליפה את "שנה ג׳" למסלול שאין לו שנה, ולכן היא גם מה שמוצג
    // בשבב וגם מה שמופיע באפשרויות התיבה.
    var planLabel = (info && txt(info.label)) || "";
    var yearLabel = usesPlanSemester()
      ? planLabel
      : YEAR_LABELS[state.studyYear] ||
        Tf("app.year.yearFallback", { year: state.studyYear });
    if (usesPlanSemester() && curriculumSemesterKnown()) {
      // מספר הסמסטר הוא מה שנבחר בתיבה, ולכן אין טעם לחזור עליו כאן
      // בנוסח "סמסטר 4 בתוכנית הלימודים". מה שהשבב מוסיף הוא הסמסטר
      // הקלנדרי — שנגזר ולא נבחר — וכמה קורסים יש בו.
      setText(
        ui.semesterSummary,
        count
          ? Tf("app.year.summaryIntakePlan", {
              label: planLabel,
              count: count,
            })
          : planLabel
      );
      setText(ui.yearNote, "");
    } else if (curriculumSemesterKnown()) {
      // ‏השנה והסמסטר כבר מופיעים בשורת המצב של הסעיף — שהיא גם שורת
      // הסיכום כשהוא מקופל. השבב הזה אמר בדיוק את אותו הדבר שורה מתחת,
      // ולכן הוא נושא רק את מה שאין שם: לאיזה סמסטר בתוכנית זה מתורגם,
      // וכמה קורסים מומלצים בו.
      setText(
        ui.semesterSummary,
        count
          ? Tf("app.year.summaryPlan", {
              n: txt(state.semester),
              count: count,
            })
          : Tf("app.year.summaryPlanNoCount", { n: txt(state.semester) })
      );
      setText(ui.yearNote, "");
    } else if (runtime.curriculumAvailable === false) {
      // אין תוכנית טעונה — הבחירה עצמה תקפה, ואסור לדבר על סמסטר
      // בתוכנית שאינה קיימת.
      setText(
        ui.semesterSummary,
        // ‏תווית התוכנית כבר נושאת את הסמסטר הקלנדרי, ולכן הוספתו כאן
        // שוב הייתה אומרת אותו פעמיים באותה שורה.
        usesPlanSemester()
          ? yearLabel
          : yearLabel + " · " + Tf("app.year.summaryTerm", { term: txt(state.term) })
      );
      // ‏"אין תוכנית" ו"יש תוכנית שאי אפשר להציג" הם שני מצבים שונים,
      // ועד כאן הם אמרו לסטודנט/ית בדיוק את אותו משפט.
      var absence = curriculumAbsenceKey();
      setText(
        ui.yearNote,
        FALLBACK_NOTE[absence] || FALLBACK_NOTE["no-curriculum"]
      );
    } else {
      // ‏מסלול עם מועדי כניסה אינו מגיע לכאן: בלי מועד ובלי מספר סמסטר
      // אין לו זהות בכלל, והוא יצא למעלה עם השורה שמבקשת אותם.
      setText(ui.semesterSummary, T("app.year.summaryNoPlan"));
      setText(
        ui.yearNote,
        txt(runtime.bootstrap && runtime.bootstrap.summer_note) ||
          T("app.year.noPlanNote")
      );
    }
  }

  /* --- שלב 2: קורסים ------------------------------------------------- */

  function selectedSet() {
    var set = Object.create(null);
    state.codes.forEach(function (c) {
      set[txt(c)] = true;
    });
    return set;
  }

  function toggleCourse(code, checked) {
    var family = tiedGroupFor(code);
    var set = selectedSet();
    var order = state.codes.slice();
    var manual = state.manualCodes.slice();
    var dropped = state.autoDropped.slice();

    family.forEach(function (c) {
      var fromPlan = state.autoCodes.indexOf(c) !== -1;
      if (checked) {
        if (!set[c]) {
          set[c] = true;
          order.push(c);
        }
        // סימון חוזר מבטל את ה"ביטול". קורס שאינו מרשימת ההמלצה נרשם
        // כידני, וזה מה שמאפשר לו לשרוד מעבר לסמסטר אחר — בדיוק המקרה
        // של השלמת קורס מסמסטר קודם.
        dropped = dropped.filter(function (x) {
          return x !== c;
        });
        if (!fromPlan && manual.indexOf(c) === -1) manual.push(c);
      } else {
        delete set[c];
        delete state.ranked[c];
        // ביטול של קורס מומלץ נזכר, אחרת משיכה חוזרת של רשימת הסמסטר
        // הייתה מסמנת אותו שוב ומבטלת את ההחלטה בלי לומר מילה.
        if (fromPlan && dropped.indexOf(c) === -1) dropped.push(c);
        manual = manual.filter(function (x) {
          return x !== c;
        });
      }
    });

    var codes = order.filter(function (c) {
      return set[c];
    });
    if (family.length > 1) {
      toast(
        Tf(checked ? "app.courses.tiedToastAdded" : "app.courses.tiedToastRemoved", {
          courses: family.join(", "),
        }),
        "info"
      );
    }
    setState({
      codes: uniq(codes),
      manualCodes: manual,
      autoDropped: dropped,
      activeSchedule: 0,
    });
  }

  /**
   * ‏opts.keepQuery — במצב קטלוג לא מנקים את החיפוש אחרי בחירה: אותה שאילתה
   * משמשת לבחירת כמה קורסים ברצף.
   */
  function addCourse(code, name, credits, opts) {
    opts = opts || {};
    var c = txt(code);
    if (!c) return;
    if (state.codes.indexOf(c) !== -1) return;
    var known = Object.assign({}, state.known);
    known[c] = {
      name: txt(name) || (known[c] && known[c].name) || "",
      credits: pickCredits(credits, known[c] && known[c].credits),
      semester: (known[c] && known[c].semester) || "",
    };
    state.known = known;
    if (!opts.keepQuery) {
      if (ui.search) ui.search.value = "";
      runtime.catalogQuery = "";
      runtime.catalogResults = [];
    }
    toggleCourse(c, true);
  }



  function renderCoursesStep() {
    refreshColorMap();

    if (ui.courseList) {
      rebuild(ui.courseList, function (list) {
        var selected = selectedSet();
        var shown = Object.create(null);

        runtime.semesterCourses.forEach(function (rec) {
          shown[rec.code] = true;
          list.appendChild(courseItem(rec, selected[rec.code] === true, false));
        });

        state.codes
          .filter(function (c) {
            return !shown[txt(c)];
          })
          .forEach(function (code) {
            var known = state.known[txt(code)] || {};
            list.appendChild(
              courseItem(
                {
                  code: txt(code),
                  name: nameOf(code),
                  credits: creditsOf(code),
                  prereq: [],
                  tied_with: [],
                  note: "",
                  fromSemester: txt(known.semester),
                  // במצב קטלוג אין "סמסטר בתוכנית" שאפשר להיות מחוצה לו.
                  fromCatalog: catalogFallbackActive() && !txt(known.semester),
                  in_curriculum: false,
                  offered: true,
                  has_data: !!courseDataByCode(code),
                },
                true,
                true
              )
            );
          });

        // במצב קטלוג ההסבר יושב מתחת, ליד רשימת הקטלוג עצמה — לא כאן.
        if (!list.firstChild && !catalogFallbackActive()) {
          list.appendChild(
            el("p", {
              class: "note",
              text: runtime.ready
                ? T("app.courses.emptySemester")
                : T("app.courses.loading"),
            })
          );
        }
      });
    }

    // ‏SPEC §3: הסכום לעולם לא מציג 0 לנ"ז שאינה ידועה, ולעולם לא מסתיר
    // בשקט קורסים שאין להם נתון — הם נספרים בשורה שליד המונה.
    var credits = creditsSummary(state.codes);
    // בלי קורסים כלל הסכום הוא באמת 0. "—" שמור למצב שבו יש קורסים
    // ואין לאף אחד מהם נ"ז ידועות — שני דברים שונים לגמרי.
    var noneChosen = state.codes.length === 0;
    setText(
      ui.creditsTotal,
      Tf("ui.fields.creditsCounter", {
        credits: credits.known || noneChosen ? fmtNumber(credits.total) : "—",
      })
    );
    setText(
      ui.creditsUnknown,
      credits.unknown ? "(" + missingCreditsText(credits.unknown) + ")" : ""
    );
    setHidden(ui.creditsUnknown, !credits.unknown);

    renderSemesterNotes();
    renderRecommendedRow();
  }

  /** ‏"א, ב וג" — רשימה עברית קצרה. */
  function joinHe(items) {
    if (items.length < 2) return items.join("");
    return (
      items.slice(0, -1).join(", ") +
      " " +
      T("app.courses.semesterNotes.and") +
      items[items.length - 1]
    );
  }

  /**
   * ‏הפתק שבראש השלב, מ-``semester_slots`` של התוכנית: פתק זהב כשהתוכנית
   * ‏משבצת בסמסטר הזה קורסי בחירה או קורס כללי, ושורה שקטה אחת כשהיא
   * ‏אומרת "בכל סמסטר". הניסוח הוא של הנתונים: התווית ("קורס כללי 2"),
   * ‏ההערה, והציטוט מהשנתון.
   */
  function renderSemesterNotes() {
    var notes = runtime.semesterNotes || {};
    var live = !catalogFallbackActive() && runtime.semesterCoursesFor === semesterKey();
    var placed = live ? notes.placed || [] : [];
    var anywhere = live ? notes.anywhere || [] : [];

    // ‏``slot.note`` נשאר בנתונים ואינו מוצג: הפתק הוא שורה אחת (DESIGN.md,
    // ‏עיקרון 6).
    var what = [];
    placed.forEach(function (slot) {
      var kind = txt(slot.kind);
      var phrase =
        kind === "general" && txt(slot.label)
          ? Tf("app.courses.semesterNotes.placedKinds.generalLabel", { label: txt(slot.label) })
          : T("app.courses.semesterNotes.placedKinds." + kind, "");
      if (phrase && what.indexOf(phrase) === -1) what.push(phrase);
    });
    var gold = what.length
      ? Tf("app.courses.semesterNotes.placed", { what: joinHe(what) })
      : "";
    setText(ui.semesterNote, gold);
    setHidden(ui.semesterNote, !gold);

    var kinds = [];
    anywhere.forEach(function (slot) {
      var name = T("app.courses.semesterNotes.anywhereKinds." + txt(slot.kind), "");
      if (name && kinds.indexOf(name) === -1) kinds.push(name);
    });
    // ‏הציטוט מהשנתון נשאר בנתונים (``quote``); על המסך — שורה אחת.
    var info = kinds.length
      ? Tf("app.courses.semesterNotes.anywhere", { what: joinHe(kinds) })
      : "";
    setText(ui.semesterInfo, info);
    setHidden(ui.semesterInfo, !info);
  }

  /**
   * ‏"מומלצים לסמסטר X", ‏"לפי תכנית הלימודים" ו"סמנו הכל". מוסתר לגמרי
   * ‏במצב קטלוג ובקיץ — שם אין רשימת המלצה. הכרטיסים עצמם אומרים מה
   * ‏מסומן ולמה קורס אינו מומלץ, ולכן כאן אין עוד פסקה.
   */
  function renderRecommendedRow() {
    if (!ui.recommendedRow) return;
    var sem = txt(state.autoSemester);
    var show = !catalogFallbackActive() && !!sem && runtime.semesterCourses.length > 0;
    setHidden(ui.recommendedRow, !show);
    // ‏"סמנו הכל": מוצג כל עוד יש מומלץ שאינו מסומן. זה הופך הסכמה מלאה
    // לקליק אחד — והקליק הוא שלה.
    var picked = selectedSet();
    var anyUnpicked = (state.autoCodes || []).some(function (c) {
      return picked[txt(c)] !== true;
    });
    setHidden(ui.btnRestoreRecommended, !show || !anyUnpicked);
    setText(ui.recommendedTitle, show ? Tf("app.courses.recommended.heading", { semester: sem }) : "");

    // ‏הסתייגות, לא תקלה: מספר הנ"ז שחולץ מהשנתון אינו שווה לסה"כ שהשנתון
    // עצמו מדפיס לסמסטר הזה. שורה אחת בלבד (DESIGN.md, עיקרון 6): ההסבר
    // המלא נשאר ב-``note`` של הסמסטר ובקובץ docs/PROGRAM_REVIEW.md.
    var mismatch =
      show && runtime.semesterReconciles === false
        ? T("app.courses.recommended.creditsMismatch")
        : "";
    setText(ui.recommendedNote, mismatch);
    setHidden(ui.recommendedNote, !mismatch);
  }

  /**
   * מצב הנתונים של קורס אחד — התשובה לשאלה "למה כתוב שאין נתונים במסד?".
   * מחזירה {state, tag, tagClass, text, retry}. אף מצב אינו שקט לגמרי:
   * לכל אחד יש הסבר, ולכל מצב חסום יש כפתור ניסיון חוזר.
   */
  function courseStatus(code, selected, hasDataHint) {
    var c = txt(code);
    var have = !!courseDataByCode(c);
    var src = runtime.sources[c] || null;
    var name = src ? txt(src.source) : "";
    var reason = src
      ? missingReason({ kind: txt(src.kind), reason: txt(src.reason) })
      : "";

    // ‏שרת בלי רשת (המצב המאורח) מדווח **כל** קוד שהתבקש כ"נדחה לרגע",
    // כי ``skip_all`` תולה את אותו משפט על כל הרשימה. זו אינה דחייה
    // זמנית אלא המצב הקבוע, ולכן התווית "נדחה לרגע" והכפתור שאחריה
    // הופיעו על קורסים תקינים לגמרי. בלי רשת הסימון הזה חסר משמעות.
    if (!runtime.canFetch && name === "skipped") name = have ? "" : "unavailable";

    if (!have && (runtime.fetching[c] || (selected && (runtime.coursesBusy || !runtime.ready)))) {
      return {
        state: "loading",
        tag: T("app.courses.status.loadingTag"),
        tagClass: "",
        text: T("app.courses.status.loadingText"),
        retry: false,
      };
    }
    if (name === "unavailable") {
      // בלי רשת אין "אפשר לנסות שוב": נאמרת הסיבה, וזה הכול.
      return {
        state: "unavailable",
        tag: T("app.courses.status.unavailableTag"),
        tagClass: "tag--warn",
        text: runtime.canFetch
          ? Tf("app.courses.status.unavailableText", {
              reason: reason || T("app.courses.status.unavailableReason"),
            })
          : reason || T("app.courses.status.offlineText"),
        retry: runtime.canFetch,
      };
    }
    if (name === "skipped") {
      return {
        state: "skipped",
        tag: T("app.courses.status.skippedTag"),
        tagClass: "tag--warn",
        text: Tf("app.courses.status.skippedText", {
          reason: reason || T("app.courses.status.skippedReason"),
        }),
        retry: runtime.canFetch,
      };
    }
    if (have) {
      return name === "fetched"
        ? {
            state: "fetched",
            tag: T("app.courses.status.fetchedTag"),
            tagClass: "",
            text: "",
            retry: false,
          }
        : { state: "ready", tag: "", tagClass: "", text: "", retry: false };
    }
    if (!selected) {
      if (hasDataHint) return { state: "ready", tag: "", tagClass: "", text: "", retry: false };
      return {
        state: "none",
        tag: T("app.courses.status.noneTag"),
        tagClass: "tag--warn",
        text: T("app.courses.status.noneText"),
        retry: false,
      };
    }
    return {
      state: "pending",
      tag: runtime.canFetch
        ? T("app.courses.status.pendingTag")
        : T("app.courses.status.offlineTag"),
      tagClass: "tag--warn",
      // "אפשר לבקש משיכה נוספת מהידיעון" נכון רק כשיש ממי לבקש.
      text: runtime.canFetch
        ? T("app.courses.status.pendingText")
        : T("app.courses.status.offlineText"),
      retry: runtime.canFetch,
    };
  }

  function retryButton(code, label) {
    return el("button", {
      class: "btn btn-ghost btn-sm",
      attrs: { type: "button", title: T("app.courses.retryTitle") },
      data: { fk: "retry-" + txt(code) },
      text: label || T("app.courses.retryButton"),
      on: {
        click: function (ev) {
          // הכרטיס עצמו הוא <label>; בלי העצירה הזו הלחיצה הייתה גם מבטלת סימון.
          ev.preventDefault();
          ev.stopPropagation();
          retryFetch(code);
        },
      },
    });
  }

  /** משיכה חוזרת לקורס אחד: מאפסים את החתימה כדי ש-fetchCourses ירוץ שוב. */
  function retryFetch(code) {
    var c = txt(code);
    if (c) {
      delete runtime.sources[c];
      runtime.fetching[c] = true;
    }
    runtime.fetchSkipped = runtime.fetchSkipped.filter(function (rec) {
      return rec.code !== c;
    });
    lastSig.courses = null;
    render();
    fetchCourses();
  }

  function retryAllMissing() {
    runtime.fetchSkipped = [];
    state.codes.forEach(function (code) {
      var c = txt(code);
      if (c && !courseDataByCode(c)) {
        delete runtime.sources[c];
        runtime.fetching[c] = true;
      }
    });
    lastSig.courses = null;
    render();
    fetchCourses();
  }

  /** ‏אייקון מסמך קטן לכפתור הסילבוס. ‏aria-hidden — המילה שלידו נושאת את המשמעות. */
  function docIcon() {
    var svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "course-syllabus-icon");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    [
      "M4 1.75h5.25L12.5 5v9.25H4z",
      "M9.25 1.75V5h3.25",
      "M6 8h4.5M6 10.5h4.5",
    ].forEach(function (d) {
      var path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("d", d);
      svg.appendChild(path);
    });
    return svg;
  }

  /**
   * ‏"סילבוס" — קישור בלשונית חדשה, בפינה העליונה בצד הסוף של הכרטיס.
   * ‏הכרטיס הוא <label>: ‏<a> הוא תוכן אינטראקטיבי, ולכן הדפדפן אינו מעביר
   * ‏את הלחיצה לתיבת הסימון; ‏stopPropagation מוודא שגם אף מטפל של הכרטיס
   * ‏או של הרשימה לא יראה אותה. ‏preventDefault אסור כאן — הוא היה מבטל את
   * ‏פתיחת הקישור עצמו.
   */
  function syllabusLink(code, name) {
    var label = Tf("app.courses.syllabusTitle", { name: txt(name) || txt(code) });
    return el(
      "a",
      {
        class: "course-syllabus",
        attrs: {
          href: syllabusUrl(code),
          target: "_blank",
          rel: "noopener noreferrer",
          title: label,
          "aria-label": label,
        },
        data: { fk: "syllabus-" + txt(code) },
        on: {
          click: function (ev) {
            ev.stopPropagation();
          },
        },
      },
      [docIcon(), el("span", { class: "course-syllabus-text", text: T("app.courses.syllabus") })]
    );
  }

  /**
   * כרטיס קורס אחד (DESIGN.md, "Course card"): תיבת סימון, שם וקוד, נ"ז
   * בסוף; שורה אחת של מבנה השיעורים וקורסי הקדם; ושורה אופציונלית של
   * ‏"מחליף את …". כרטיס נבחר מקבל את צבע הקורס — אותו צבע שיהיה לו במערכת.
   * ‏opts.onToggle — מי שמטפל בסימון במקום ``toggleCourse`` (שורת קטלוג
   * צריכה גם לשמור שם ונ"ז). ‏opts.quiet — בלי פסקת ההסבר על מצב הנתונים,
   * לרשימות ארוכות שבהן היא הייתה הופכת לרעש.
   */
  function courseItem(rec, checked, isExtra, opts) {
    opts = opts || {};
    var code = txt(rec.code);
    var unavailable = rec.offered === false;
    // חלופה שלא סומנה אוטומטית. בלי ההסבר הזה הסטודנט/ית רואים שלוש
    // שורות אנגלית ריקות ולא יודעים אם זו תקלה או כוונה.
    var altReason = isExtra ? "" : alternativeReason(rec);
    var family = tiedGroupFor(code);
    var tied = family.length > 1;

    var box = el("input", {
      attrs: { type: "checkbox" },
      data: { fk: "course-" + code },
      on: {
        change: function (ev) {
          if (opts.onToggle) opts.onToggle(ev.target.checked === true);
          else toggleCourse(code, ev.target.checked);
        },
      },
    });
    box.checked = checked === true;
    box.disabled = unavailable && !checked;

    var main = el("div", { class: "course-main" }, [
      el("span", { class: "course-title" }, [
        el("span", { class: "course-name", text: txt(rec.name) }),
        // ‏רק בשורות הקטלוג: ברשימת הסמסטר כל קורס הוא ממילא מהתוכנית.
        rec.fromCatalog ? ownerLabel(rec.programs) : null,
        el("span", { class: "course-code", text: code }),
      ]),
    ]);

    // ‏השורה האחת: מבנה השיעורים וקורסי הקדם.
    var hours = [];
    if (num(rec.he, 0)) {
      hours.push(Tf("app.courses.hours.lecture", { n: fmtNumber(rec.he) }));
    }
    if (num(rec.te, 0)) {
      hours.push(Tf("app.courses.hours.tutorial", { n: fmtNumber(rec.te) }));
    }
    if (num(rec.ma, 0)) {
      hours.push(Tf("app.courses.hours.lab", { n: fmtNumber(rec.ma) }));
    }
    if (num(rec.pr, 0)) {
      hours.push(Tf("app.courses.hours.project", { n: fmtNumber(rec.pr) }));
    }
    var meta = [];
    if (hours.length) meta.push(hours.join(" · "));
    if (rec.prereq && rec.prereq.length) {
      meta.push(Tf("app.courses.prereq", { list: rec.prereq.join(", ") }));
    }
    if (meta.length) {
      main.appendChild(el("span", { class: "course-meta", text: meta.join(" | ") }));
    }

    // ‏"מחליף את …": מטבלת ההחלפות, ובלעדיה הערת התוכנית שאומרת זאת.
    // ‏הערה של קורס צמוד ("חובה בצמוד ל-…") יורדת — "נבחר יחד עם" אומר אותה.
    var replaces = (rec.replaces || [])
      .map(function (r) {
        return [txt(r.code), txt(r.name)].filter(Boolean).join(" ");
      })
      .filter(Boolean);
    var note = txt(rec.note);
    if (replaces.length) {
      main.appendChild(
        el("span", {
          class: "course-meta course-replaces",
          text: Tf("app.courses.replaces", { course: replaces.join(", ") }),
        })
      );
      if (/^מחליף/.test(note)) note = "";
    } else if (/^מחליף/.test(note)) {
      main.appendChild(el("span", { class: "course-meta course-replaces", text: note }));
      note = "";
    }
    if (!note) note = ruleCourseNotes()[code] || "";
    if (note && !tied) {
      main.appendChild(el("span", { class: "course-meta", text: note }));
    }
    if (tied) {
      main.appendChild(
        el("span", {
          class: "course-meta course-tied-with",
          text: Tf("app.courses.tiedWith", {
            courses: family
              .filter(function (c) {
                return c !== code;
              })
              .join(", "),
          }),
        })
      );
    }
    if (altReason) {
      main.appendChild(el("span", { class: "course-meta", text: altReason }));
    }

    var tags = el("div", { class: "course-tags" });
    if (rec.fromCatalog) {
      tags.appendChild(
        el("span", {
          class: "tag " + (rec.in_curriculum ? "tag--in-plan" : "tag--out-plan"),
          text: rec.in_curriculum
            ? T("app.courses.tags.inCurriculum")
            : T("app.courses.tags.fromCatalog"),
        })
      );
    } else if (isExtra && electiveCodes()[code]) {
      // ‏קורס מרשימות הבחירה של התוכנית אינו "מחוץ לסמסטר": כך בוחרים בחירה.
      tags.appendChild(
        el("span", { class: "tag tag--in-plan", text: T("app.courses.tags.elective") })
      );
    } else if (isExtra) {
      tags.appendChild(
        el("span", {
          class: "tag tag--out-plan",
          text: rec.fromSemester
            ? Tf("app.courses.tags.fromSemester", { semester: rec.fromSemester })
            : T("app.courses.tags.outsideSemester"),
        })
      );
    }
    if (tied) {
      tags.appendChild(
        el("span", { class: "tag tag--tied", text: T("app.courses.tags.tied") })
      );
    }
    // ‏חובה רק בהתמחות שנבחרה — ולא קורס של מסלול (סוג תכן, התנסות מעשית).
    // ‏וקורס שהתוכנית קובעת כחובה בהתמחות בלי לשבץ אותו בסמסטר — גם
    // ‏כשנוסף מהבחירה או מהחיפוש.
    var mySpec = chosenSpecialization();
    var specTrack =
      !isExtra && rec.trackChosen && txt(rec.track).split(" / ").indexOf(mySpec) !== -1;
    if (mySpec && (specTrack || specMandatoryCodes()[code])) {
      tags.appendChild(
        el("span", {
          class: "tag tag--spec",
          text: Tf("app.courses.tags.specialization", { name: mySpec }),
        })
      );
    }
    if (altReason) {
      tags.appendChild(
        el("span", {
          class: "tag tag--warn",
          // בקורס של מסלול התמחות שם המסלול הוא המידע השימושי; בשאר
          // החלופות אין שם קצר, ו"חלופה" הוא מה שיש לומר.
          text: txt(rec.track) ? txt(rec.track) : T("app.courses.tags.alternative"),
        })
      );
    }
    if (unavailable) {
      tags.appendChild(
        el("span", { class: "tag tag--dead", text: T("app.courses.tags.notOffered") })
      );
    }

    // ‏SPEC_V2 §1: אף קורס לא נשאר עם "אין נתונים" בלי הסבר ובלי דרך קדימה.
    var status = unavailable
      ? { state: "ready", tag: "", tagClass: "", text: "", retry: false }
      : courseStatus(code, checked === true, rec.has_data === true);
    if (status.tag) {
      tags.appendChild(
        el("span", {
          class: "tag" + (status.tagClass ? " " + status.tagClass : ""),
          text: status.tag,
        })
      );
    }
    if (tags.firstChild) main.appendChild(tags);
    // ברשימת הקטלוג נשארת רק התגית הקצרה: ההסבר המלא וכפתור הניסיון החוזר
    // מופיעים בכרטיס של הקורס הנבחר למעלה, וכפילות שלהם היא רעש.
    if (status.text && !opts.quiet) {
      main.appendChild(
        el("span", {
          class: "course-meta",
          attrs: { role: status.state === "loading" ? "status" : null },
          text: status.text,
        })
      );
    }
    if (status.retry && !opts.quiet) main.appendChild(retryButton(code));

    // ‏SPEC §3: "—" ולא "0" — 86% מהקטלוג אינו בתוכנית, ואין לו נ"ז שמורות.
    var creditsNode = el("span", {
      class: "course-credits",
      text: Tf("app.courses.creditsUnit", { credits: fmtCredits(rec.credits) }),
    });

    var cls = "course-item";
    if (checked) cls += " is-selected c" + colorOf(code);
    if (tied) cls += " is-tied";
    if (unavailable) cls += " is-unavailable";

    // ‏<label> — לחיצה בכל מקום בכרטיס מחליפה את תיבת הסימון, בלי כפל אירועים.
    // ‏הסילבוס אחרון: ב-RTL זה הצד השמאלי, הפינה העליונה של הכרטיס.
    return el(
      "label",
      {
        class: cls,
        attrs: { title: unavailable ? T("app.courses.notOfferedTitle") : "" },
        style: { "--course-idx": String(colorOf(code)) },
      },
      [box, main, creditsNode, syllabusLink(code, rec.name)]
    );
  }

  function renderSearchResults() {
    if (!ui.searchResults) return;
    // במצב קטלוג אותה תיבה מזינה את רשימת הקטלוג שמתחת, ולכן אין רשימה נפתחת.
    if (browseDrivesSearchBox()) {
      clear(ui.searchResults);
      setHidden(ui.searchResults, true);
      renderPlanHint(ui.searchHint, []);
      return; // תפקיד התיבה מתעדכן ב-renderCatalogBrowse
    }
    var results = runtime.catalogResults;
    // הרשימה נפתחת בזמן שיש חיפוש פעיל — גם כדי להראות "מחפש…" או "לא נמצאו".
    var show = !!runtime.catalogQuery;
    // ‏מחוץ ל-listbox: שם מותרות רק אפשרויות, ובדיקות שלוחצות על ה-li
    // הראשון מצפות לתוצאה.
    renderPlanHint(
      ui.searchHint,
      show && !runtime.catalogBusy && !runtime.catalogError ? results : []
    );

    rebuild(ui.searchResults, function (box) {
      if (!runtime.catalogQuery) return;
      if (runtime.catalogBusy) {
        box.appendChild(el("li", { text: T("app.search.searching") }));
        return;
      }
      if (runtime.catalogError) {
        box.appendChild(
          el("li", { text: Tf("app.search.failed", { error: runtime.catalogError }) })
        );
        return;
      }
      if (!results.length) {
        box.appendChild(el("li", { text: T("app.search.noResults") }));
        return;
      }
      var selected = selectedSet();
      results.forEach(function (rec) {
        var already = selected[rec.code] === true;
        var tag = rec.in_curriculum
          ? rec.curriculum_semester
            ? Tf("app.search.tags.inPlanSemester", {
                semester: rec.curriculum_semester,
              })
            : T("app.search.tags.inPlan")
          : T("app.search.tags.outOfPlan");
        var li = el(
          "li",
          {
            attrs: {
              id: "search-opt-" + rec.code,
              role: "option",
              "aria-selected": already ? "true" : "false",
              tabindex: "0",
            },
            data: { fk: "hit-" + rec.code },
            on: {
              click: function () {
                if (!already) addCourse(rec.code, rec.name, rec.credits);
              },
              keydown: function (ev) {
                if (ev.key === "Enter" || ev.key === " ") {
                  ev.preventDefault();
                  if (!already) addCourse(rec.code, rec.name, rec.credits);
                  // ‏הרשימה נסגרת עם ההוספה; הפוקוס חוזר לשדה ולא נופל לעמוד.
                  if (ui.searchResults.hidden) focusQuietly(ui.search);
                }
              },
            },
          },
          [
            el("span", { class: "course-code", text: rec.code }),
            el("span", { class: "course-name", text: txt(rec.name) }),
            ownerLabel(rec.programs),
            el("span", {
              class: "tag " + (rec.in_curriculum ? "tag--in-plan" : "tag--out-plan"),
              text: tag,
            }),
          ]
        );
        if (already) {
          li.appendChild(
            el("span", { class: "tag", text: T("app.search.alreadySelected") })
          );
        }
        box.appendChild(li);
      });
    });

    setHidden(ui.searchResults, !show);
    if (ui.search) {
      ui.search.setAttribute("aria-expanded", show ? "true" : "false");
    }
    // ‏חיפוש חדש מתחיל בלי תוצאה מסומנת.
    if (runtime.searchActiveQuery !== runtime.catalogQuery || !show) {
      runtime.searchActiveQuery = runtime.catalogQuery;
      runtime.searchActive = -1;
    }
    markSearchActive(false);
  }

  function searchOptions() {
    return ui.searchResults
      ? [].slice.call(ui.searchResults.querySelectorAll("li[role='option']"))
      : [];
  }

  /** ‏מסמן את התוצאה שהחצים הגיעו אליה, ומודיע עליה דרך aria-activedescendant. */
  function markSearchActive(reveal) {
    var opts = searchOptions();
    if (runtime.searchActive >= opts.length) runtime.searchActive = -1;
    var active = opts[runtime.searchActive] || null;
    opts.forEach(function (li) {
      setClass(li, "is-active", li === active);
    });
    if (!ui.search) return;
    if (active) {
      ui.search.setAttribute("aria-activedescendant", active.id);
      if (reveal && active.scrollIntoView) active.scrollIntoView({ block: "nearest" });
    } else {
      ui.search.removeAttribute("aria-activedescendant");
    }
  }

  /* --- שלב 2, מצב קטלוג: בחירה מהקטלוג המלא (SPEC §4) ---------------- */

  /**
   * הרשימה שמחליפה את קורסי התוכנית כשאין תוכנית טעונה.
   * שני המצבים חיים זה לצד זה: כשיש תוכנית, כל זה נשאר מוסתר והרשימה
   * הרגילה אינה משתנה כלל.
   */

  // ======================================================================
  // דרישות הבחירה: החוקים ורשימות הבחירה של התוכנית, לפי ההתמחות
  // ======================================================================
  function fetchElectives() {
    var program = txt(state.program);
    var key = [program, txt(state.intake), trackSig(), chosenSecondary()].join("|");
    if (!program || program === "other") {
      runtime.electives = { available: false };
      runtime.electivesFor = key;
      return Promise.resolve();
    }
    if (runtime.electivesFor === key && runtime.electives) return Promise.resolve();
    runtime.electivesFor = key;
    runtime.electivesBusy = true;
    var my = ++seq.electives;
    return getJSON(
      "/api/program/electives?program=" + encodeURIComponent(program) +
        "&intake=" + encodeURIComponent(txt(state.intake)) +
        "&specialization=" + encodeURIComponent(chosenSpecialization()) +
        "&route=" + encodeURIComponent(chosenRoute()) +
        "&secondary=" + encodeURIComponent(chosenSecondary())
    )
      .then(function (data) {
        if (my !== seq.electives) return; // תשובה ישנה — מתעלמים
        runtime.electivesBusy = false;
        runtime.electives = data || { available: false };
        render();
      })
      .catch(function () {
        if (my !== seq.electives) return;
        runtime.electivesBusy = false;
        // כישלון רשת אינו "אין דרישות" — מסתירים, ולא ממציאים.
        runtime.electives = { available: false };
        runtime.electivesFor = "";
        render();
      });
  }

  /**
   * ‏{קוד: true} לקורסים שחובה בהתמחות שנבחרה אף שאינם בשום סמסטר
   * ‏(``mandatory_in_specialization``; באזרחית, ניהול הבנייה: 500210, 51600).
   */
  function specMandatoryCodes() {
    var out = Object.create(null);
    var data = runtime.electives;
    ((data && data.available && data.rules) || []).forEach(function (rule) {
      if (txt(rule.type) !== "mandatory_in_specialization") return;
      (rule.codes || []).forEach(function (c) {
        if (txt(c)) out[txt(c)] = true;
      });
    });
    return out;
  }

  /** ‏{קוד: שורה} — הערת כרטיס מחוק שחל (``course_notes``; ‏51170). */
  function ruleCourseNotes() {
    var out = Object.create(null);
    var data = runtime.electives;
    ((data && data.available && data.rules) || []).forEach(function (rule) {
      var notes = rule.course_notes || {};
      Object.keys(notes).forEach(function (c) {
        if (txt(notes[c]) && !out[c]) out[c] = txt(notes[c]);
      });
    });
    return out;
  }

  /** ‏{קוד: true} לכל קורס ברשימות הבחירה שמוצגות עכשיו. */
  function electiveCodes() {
    var out = Object.create(null);
    var data = runtime.electives;
    ((data && data.available && data.clusters) || []).forEach(function (cluster) {
      (cluster.courses || []).forEach(function (course) {
        if (txt(course.code)) out[txt(course.code)] = true;
      });
    });
    return out;
  }

  /**
   * ‏שורות הזהב שתחת כל אשכול (DESIGN.md, "Which rules are shown"):
   * ‏שורת הרכב אחת לרשימה, ו"אפשר לקחת רק אחד מ-A ו-B" לכל חוק
   * ‏"רק אחד מ-" שחל (``mutually_exclusive``, ``only_one_counts``) — תחת
   * ‏כל אשכול שמחזיק לפחות אחד מהקורסים של החוק.
   * ‏מחזירה {מפתח-אשכול: [שורות]}.
   */
  function clusterNotes(data) {
    var out = Object.create(null);
    // ‏חוקי הרכב: מינימום על חלק מרשימה אחת (``where``). כל החוקים של אותה
    // ‏רשימה מצטרפים לשורה אחת, בלשון הנתונים: "מתוכם לפחות 3 מתחום החומרה
    // ‏ולפחות 3 מתחום התוכנה".
    var composition = Object.create(null);
    (data.rules || []).forEach(function (rule) {
      if (txt(rule.type) !== "min_courses" || !rule.partial) return;
      if ((rule.lists || []).length !== 1 || !txt(rule.text)) return;
      var key = txt(rule.lists[0]);
      composition[key] = composition[key] || [];
      composition[key].push(txt(rule.text));
    });
    Object.keys(composition).forEach(function (key) {
      out[key] = [composition[key].join(" ")];
    });
    // ‏חוק מילולי שהנתונים מסמנים ``show`` ויש לו רשימה: תחת הרשימה.
    (data.rules || []).forEach(function (rule) {
      if (!rule.show || !txt(rule.text)) return;
      (rule.lists || []).forEach(function (name) {
        var key = txt(name);
        out[key] = out[key] || [];
        if (out[key].indexOf(txt(rule.text)) === -1) out[key].push(txt(rule.text));
      });
    });

    (data.rules || []).forEach(function (rule) {
      var type = txt(rule.type);
      if (type !== "mutually_exclusive" && type !== "only_one_counts") return;
      var codes = Object.keys(rule.rows || {}).sort(function (a, b) {
        return num(a, 0) - num(b, 0);
      });
      if (codes.length < 2) return;
      var line = Tf("app.electives.onlyOne", {
        codes: codes.slice(0, -1).join(", ") + " ו-" + codes[codes.length - 1],
      });
      (data.clusters || []).forEach(function (cluster) {
        var holds = (cluster.courses || []).some(function (course) {
          return codes.indexOf(txt(course.code)) !== -1;
        });
        if (!holds) return;
        var key = txt(cluster.key);
        out[key] = out[key] || [];
        if (out[key].indexOf(line) === -1) out[key].push(line);
      });
    });
    return out;
  }

  function pillText(pill) {
    var n = num(pill.n, 0);
    var shown = fmtNumber(n);
    switch (txt(pill.type)) {
      case "min_courses":
      case "min_total_courses":
        return n === 1
          ? T("app.electives.pills.minCoursesOne")
          : Tf("app.electives.pills.minCourses", { n: shown });
      case "min_credits":
        return Tf(
          pill.approximate ? "app.electives.pills.minCreditsApprox" : "app.electives.pills.minCredits",
          { n: shown }
        );
      case "exact_courses":
        return n === 1
          ? T("app.electives.pills.exactCoursesOne")
          : Tf("app.electives.pills.exactCourses", { n: shown });
      case "max_credits":
        return Tf("app.electives.pills.maxCredits", { n: shown });
      default:
        return "";
    }
  }

  function renderElectives() {
    if (!ui.electives) return;
    var data = runtime.electives;
    var show = !!(data && data.available);
    setHidden(ui.electives, !show);
    if (!show) return;

    // הערת השנתון על רשימת הבחירה. ‏``notes`` בלבד — ``warnings`` הוא יומן
    // החילוץ ("prereq ריק", "code: null") ואין לו מה לעשות על המסך.
    if (ui.electivesNotes) {
      var notes = pickList(data, ["notes"], null)
        .map(txt)
        .filter(Boolean);
      setText(ui.electivesNotes, notes.join(" "));
      setHidden(ui.electivesNotes, notes.length === 0);
    }

    // ‏רשימת החוקים אינה מוצגת (DESIGN.md, "Elective clusters"); נשאר רק
    // ‏ההסבר למה אין עדיין רשימות, בתוכנית שבה הן תלויות בהתמחות.
    setHidden(ui.electivesNeedsSpec, !data.needs_specialization);

    var picked = selectedSet();
    var notesByCluster = clusterNotes(data);
    var mandatory = specMandatoryCodes();
    var chipSpec = chosenSpecialization();

    // ‏חוקים מילוליים שהנתונים מסמנים ``show`` ואינם על רשימה: שורה אחת
    // ‏כל אחד, מתחת לכותרת.
    rebuild(ui.electivesHeadNotes, function (box) {
      (data.rules || []).forEach(function (rule) {
        if (!rule.show || (rule.lists || []).length || !txt(rule.text)) return;
        box.appendChild(el("p", { class: "elective-cluster-note", text: txt(rule.text) }));
      });
    });

    // ‏כל האשכולות סגורים אחרי החלפת מסלול, שנה או סמסטר (DESIGN.md,
    // ‏"Elective clusters", 2026-10-05). הבחירה של מי פתוח חיה ב-runtime ולא
    // ב-state: היא אינה העדפה שנשמרת, רק מקום על המסך.
    var sig = clusterIdentity();
    if (sig !== runtime.clusterIdentity) {
      runtime.clusterIdentity = sig;
      runtime.openCluster = null;
    }

    rebuild(ui.electivesGroups, function (box) {
      (data.clusters || []).forEach(function (cluster, clusterIdx) {
        var key = txt(cluster.key);
        var bodyId = "elective-body-" + clusterIdx;
        // ‏שורה אחת שנפתחת בלחיצה: שם, גלולת המינימום (עם ה-✓ כמו קודם),
        // ‏ובסוף "נבחרו N" או "N קורסים". ‏<button> בתוך ה-h4, כמו בכותרות
        // ‏השלבים: הכותרת נשארת כותרת, והשורה כולה היא הפקד.
        var head = el("button", {
          class: "elective-cluster-head",
          attrs: { type: "button", "aria-expanded": "false", "aria-controls": bodyId },
          // ‏‎fk‎: ‏rebuild() מחזיר אליו את הפוקוס כשהרשימה נבנית מחדש באמצע.
          data: { key: key, fk: "cluster-" + key },
          on: {
            click: function () {
              toggleCluster(key);
            },
          },
        }, [el("span", { class: "elective-cluster-title", text: txt(cluster.title) })]);
        // ‏✓ על "לפחות N קורסים" כשנבחרו N קורסים מהאשכול בסמסטר הזה. זה
        // ‏"נבחר עכשיו", לא "הושלם": מה שנלמד קודם אינו ידוע.
        var pickedCodes = (cluster.courses || [])
          .map(function (course) {
            return txt(course.code);
          })
          .filter(function (c) {
            return c && picked[c] === true;
          });
        (cluster.pills || []).forEach(function (pill) {
          var label = pillText(pill);
          if (!label) return;
          var counts =
            txt(pill.type) === "min_courses" || txt(pill.type) === "min_total_courses";
          // ‏``count_one_of``: מכל קבוצה כזו נספר קורס אחד (‏51535/51537).
          var hits = pickedCodes.slice();
          (pill.count_one_of || []).forEach(function (group) {
            var inGroup = hits.filter(function (c) {
              return group.indexOf(c) !== -1;
            });
            hits = hits.filter(function (c) {
              return inGroup.slice(1).indexOf(c) === -1;
            });
          });
          var node = el("span", { class: "pill elective-pill", text: label });
          if (counts && num(pill.n, 0) > 0 && hits.length >= num(pill.n, 0)) {
            node.classList.add("is-picked");
            node.appendChild(
              el("span", {
                class: "elective-pill-check",
                attrs: { title: T("app.electives.pickedHere"), "aria-label": T("app.electives.pickedHere") },
                text: "✓",
              })
            );
          }
          head.appendChild(node);
        });
        var selectable = (cluster.courses || []).filter(function (course) {
          return !!txt(course.code);
        }).length;
        head.appendChild(
          el("span", {
            class: "elective-cluster-count" + (pickedCodes.length ? " is-picked" : ""),
            text: pickedCodes.length
              ? Tf("app.electives.countPicked", { n: pickedCodes.length })
              : selectable === 1
              ? T("app.electives.countCoursesOne")
              : Tf("app.electives.countCourses", { n: selectable }),
          })
        );
        head.appendChild(el("span", { class: "elective-caret", attrs: { "aria-hidden": "true" } }));
        var chips = el("div", { class: "elective-chips" });
        (cluster.courses || []).forEach(function (course) {
          var code = txt(course.code);
          // שורה בלי מספר קורס אינה ניתנת לבחירה: אין מה לשלוח לשרת ואין
          // מה לשבץ. בשנתון המתמטיקה קורסי בחירה מודפסים כך ("חדש",
          // "מחליף"), והם **כן** קורסים — ולכן הם נאמרים ולא נמחקים.
          if (!code) {
            chips.appendChild(
              el("span", {
                class: "elective-chip is-static",
                attrs: { title: txt(course.note) || T("app.electives.noCode") },
                text: txt(course.name),
              })
            );
            return;
          }
          var chosen = picked[code] === true;
          chips.appendChild(
            el(
              "button",
              {
                class: "elective-chip" + (chosen ? " is-selected c" + colorOf(code) : ""),
                attrs: {
                  type: "button",
                  "aria-pressed": chosen ? "true" : "false",
                  title: course.credits !== null && course.credits !== undefined
                    ? Tf("app.courses.creditsUnit", { credits: fmtCredits(course.credits) })
                    : "",
                },
                // ‏‎fk‎: בחירה בונה את הרשימה מחדש, ובלעדיו הפוקוס נפל לעמוד.
                data: { code: code, fk: "chip-" + key + "-" + code },
                on: {
                  click: function () {
                    if (chosen) toggleCourse(code, false);
                    else addCourse(code, course.name, course.credits, { keepQuery: true });
                  },
                },
              },
              [
                el("span", { class: "course-code", text: code }),
                el("span", { class: "elective-chip-name", text: txt(course.name) }),
              ].concat(
                chipSpec && mandatory[code]
                  ? [el("span", { class: "tag tag--spec", text: Tf("app.courses.tags.specialization", { name: chipSpec }) })]
                  : []
              )
            )
          );
        });
        var parts = [chips];
        (notesByCluster[key] || []).forEach(function (line) {
          parts.push(el("p", { class: "elective-cluster-note", text: line }));
        });
        box.appendChild(
          el("section", { class: "elective-cluster", data: { key: key } }, [
            el("h4", { class: "elective-cluster-heading" }, [head]),
            // ‏אותה תנועה כמו השלבים: ‎grid-template-rows 0fr ↔ 1fr‎ על העטיפה,
            // ‏והגוף בתוכה. סגור = ‎hidden="until-found"‎ — לא מצויר, מחוץ לסדר
            // ‏ה-Tab ולעץ הנגישות, ו-Ctrl+F עדיין מוצא אותו. ‏beforematch פותח את
            // ‏האשכול באותה דרך כמו לחיצה (applyClusterOpen).
            el("div", { class: "elective-fold", attrs: { id: bodyId } }, [
              el("div", {
                class: "elective-body",
                on: {
                  beforematch: function () {
                    if (runtime.openCluster !== key) toggleCluster(key);
                  },
                },
              }, parts),
            ]),
          ])
        );
      });
    });
    // ‏אלמנטים חדשים: מצב סגור מיד, בלי לחכות לתנועה שלא קרתה.
    applyClusterOpen(true);
  }

  /** מסלול, מועד, שנה וסמסטר — מה שמחליף אותם סוגר את כל האשכולות. */
  function clusterIdentity() {
    return [state.program, state.intake, state.studyYear, state.term, state.semester]
      .map(function (v) {
        return v === null || v === undefined ? "" : String(v);
      })
      .join("|");
  }

  /** אשכול אחד פתוח לכל היותר: פתיחה של אחד סוגרת את האחר. */
  function toggleCluster(key) {
    runtime.openCluster = runtime.openCluster === key ? null : key;
    applyClusterOpen();
  }

  //: ‏‎hidden="until-found"‎ נתמך? (‏Chrome 102+.) בלעדיו — ‎inert‎ כמו קודם.
  var UNTIL_FOUND = "onbeforematch" in document.documentElement;
  //: אורך התנועה של הקיפול (style.css, ‎.elective-fold‎).
  var CLUSTER_FOLD_MS = 350;

  function reducedMotion() {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  /**
   * ‏מסמן את האשכול הפתוח בלי לבנות מחדש — כך הגובה מונפש (DESIGN.md, 350ms),
   * והפוקוס נשאר על השורה שנלחצה.
   *
   * ‏סגור (2026-10-05): ‎hidden="until-found"‎ על הגוף. הוא אינו מצויר, ולכן גם
   * מחוץ לסדר ה-Tab ולעץ הנגישות — אבל Ctrl+F מוצא את הטקסט, והדפדפן יורה
   * ‏beforematch, שפותח את האשכול דרך toggleCluster (כלל "אחד פתוח" נשמר).
   * ‏בזמן תנועת הסגירה הגוף עדיין מצויר, ולכן עד שהיא נגמרת העטיפה ‎inert‎.
   * ‏בדפדפן בלי until-found הסגור פשוט נשאר ‎inert‎ — ההתנהגות שלפני.
   */
  function applyClusterOpen(instant) {
    if (!ui.electivesGroups) return;
    var sections = ui.electivesGroups.querySelectorAll(".elective-cluster");
    for (var i = 0; i < sections.length; i++) {
      var section = sections[i];
      var open = !!runtime.openCluster && section.dataset.key === runtime.openCluster;
      setClass(section, "is-open", open);
      var btn = section.querySelector(".elective-cluster-head");
      if (btn) btn.setAttribute("aria-expanded", open ? "true" : "false");
      var fold = section.querySelector(".elective-fold");
      var body = section.querySelector(".elective-body");
      if (!fold || !body) continue;
      if (open) {
        clearTimeout(body._foldTimer);
        body._foldTimer = 0;
        if (body.hasAttribute("hidden")) body.removeAttribute("hidden");
        fold.inert = false;
        continue;
      }
      if (!UNTIL_FOUND) {
        fold.inert = true;
        continue;
      }
      if (body.getAttribute("hidden") === "until-found") {
        fold.inert = false;
        continue;
      }
      fold.inert = true;
      if (instant || reducedMotion()) {
        hideUntilFound(fold, body);
      } else if (!body._foldTimer) {
        body._foldTimer = setTimeout(
          (function (s, f, b) {
            return function () {
              b._foldTimer = 0;
              if (!s.classList.contains("is-open")) hideUntilFound(f, b);
            };
          })(section, fold, body),
          CLUSTER_FOLD_MS
        );
      }
    }
  }

  function hideUntilFound(fold, body) {
    body.setAttribute("hidden", "until-found");
    fold.inert = false; // ‏until-found כבר מחוץ ל-Tab ולעץ הנגישות; inert היה מסתיר אותו גם מ-Ctrl+F
  }

  function renderCatalogBrowse() {
    var reason = catalogFallbackReason();
    var active = reason !== "";

    var drives = browseDrivesSearchBox();
    setHidden(ui.browseBox, !active);
    if (ui.search) {
      ui.search.setAttribute(
        "placeholder",
        drives ? BROWSE_PLACEHOLDER : txt(ui.searchPlaceholder)
      );
      // ‏combobox פירושו רשימה נפתחת. כשהתיבה מזינה רשימה קבועה שמתחתיה
      // אין רשימה נפתחת — ולכן גם התפקיד הנגיש משתנה.
      ui.search.setAttribute("role", drives ? "searchbox" : "combobox");
      ui.search.setAttribute(
        "aria-controls",
        drives ? "catalog-results" : "course-search-results"
      );
      if (drives) ui.search.removeAttribute("aria-expanded");
    }
    if (!active) return;

    var note = FALLBACK_NOTE[reason] || FALLBACK_NOTE["empty-semester"];
    if (catalogBrowseBroken()) note += " " + T("app.catalog.browseUnavailable");
    setText(ui.browseNote, note);
    renderPlanHint(
      ui.browseHint,
      runtime.browseBusy || runtime.browseError ? [] : runtime.browseResults
    );

    if (ui.browseList) {
      rebuild(ui.browseList, function (list) {
        if (runtime.browseError) {
          list.appendChild(
            el("p", {
              class: "note",
              text: Tf("app.catalog.browseFailed", { error: runtime.browseError }),
            })
          );
          return;
        }
        if (!runtime.browseResults.length) {
          list.appendChild(
            el("p", {
              class: "note",
              text: runtime.browseBusy
                ? T("app.catalog.loading")
                : runtime.browseQuery
                ? T("app.catalog.noResults")
                : T("app.catalog.empty"),
            })
          );
          return;
        }
        var selected = selectedSet();
        runtime.browseResults.forEach(function (rec) {
          list.appendChild(catalogItem(rec, selected[rec.code] === true));
        });
      });
    }

    var bits = [];
    if (runtime.browseResults.length) {
      bits.push(
        runtime.browseTotal !== null &&
          runtime.browseTotal > runtime.browseResults.length
          ? Tf("app.catalog.showingOfTotal", {
              count: runtime.browseResults.length,
              total: runtime.browseTotal,
            })
          : Tf("app.catalog.showing", { count: runtime.browseResults.length })
      );
    }
    setText(ui.browseState, bits.join(" "));
  }

  /** שורת קטלוג אחת — אותו כרטיס בדיוק, עם שמירת השם והנ"ז בבחירה. */
  function catalogItem(rec, checked) {
    return courseItem(
      {
        code: rec.code,
        name: rec.name,
        credits: rec.credits,
        prereq: [],
        tied_with: [],
        note: "",
        offered: rec.offered !== false,
        has_data: rec.has_data === true,
        fromCatalog: true,
        in_curriculum: rec.in_curriculum === true,
        programs: rec.programs || [],
      },
      checked,
      false,
      {
        quiet: true,
        onToggle: function (on) {
          if (on) addCourse(rec.code, rec.name, rec.credits, { keepQuery: true });
          else toggleCourse(rec.code, false);
        },
      }
    );
  }

  /* --- שלב 3: ימי לימוד ---------------------------------------------- */
  /** שורה אחת ברשימה: ויתור בודד (קורס או חבילה), או שילוב של כמה. */
  function relaxRowText(item) {
    var credits = num(item.credits, 0);
    var days = item.min_days;
    // ‏``units`` מגיע רק בשילובים וב"הכי קרוב"; ויתור בודד הוא יחידה אחת.
    if (Array.isArray(item.units) && item.units.length > 1) {
      var all = (item.names || []).join(" + ");
      // סכום שחסר בו קורס אחד אינו סכום — לא ממציאים מחיר.
      return item.credits_known === false || credits <= 0
        ? Tf("app.days.relaxComboNoCredits", { names: all, days: days })
        : Tf("app.days.relaxCombo", { names: all, credits: credits, days: days });
    }
    var names = (item.names || []).join(", ");
    if (item.codes && item.codes.length > 1) {
      return Tf("app.days.relaxPackage", { names: names, credits: credits, days: days });
    }
    if (credits > 0) {
      return Tf("app.days.relaxOption", { name: names, credits: credits, days: days });
    }
    // נ"ז 0 בידיעון אינו "בחינם" — הוא פשוט לא ידוע. לא ממציאים מחיר.
    return Tf("app.days.relaxOptionNoCredits", { name: names, days: days });
  }

  /**
   * מה יאפשר את יעד הימים — נמדד, ולא מנוחש.
   *
   * הכלל זהה למצב "אין פתרון": מספר מוצג רק אם פתירה אמיתית הפיקה אותו,
   * והשורה אומרת גם מה הוויתור **עולה** — בנקודות זכות. שני קורסים
   * שפותחים את אותו יעד אינם שקולים.
   */
  function renderDaysRelax(s) {
    if (!ui.daysRelax) return;
    var data = (s && s.day_relaxations) || {};
    var items = pickList(data, ["items"], null);
    var checked = pickList(data, ["checked"], null);
    var combos = pickList(data, ["combos"], null);
    var closest = pickList(data, ["closest"], null);
    var target = num(data.target, state.targetDays);
    var show =
      s && s.target_reachable === false &&
      (items.length || checked.length || combos.length || closest.length);
    setHidden(ui.daysRelax, !show);
    if (!show) return;

    // ‏ארבעה מצבים, לפי הסדר (2026-11-09): ויתור בודד שמספיק; שילוב של שניים–
    // ‏שלושה שמספיק; מה שמקרב הכי הרבה; ורק כששום דבר לא מקרב — שורה אחת, בלי
    // כותרת ובלי הסתייגות (docs/DESIGN.md, עיקרון 5).
    var rows = items;
    var title = Tf("app.days.relaxTitle", { days: target });
    var intro = "";
    if (!items.length && combos.length) {
      rows = combos;
      intro = T("app.days.relaxComboIntro");
    } else if (!items.length && closest.length) {
      rows = closest;
      title = Tf("app.days.relaxClosestTitle", { days: target });
      // ‏"אי אפשר" רק כשכל שילוב נמדד עד הסוף; אחרת — "לא מצאנו".
      intro = data.combos_complete === true
        ? Tf("app.days.relaxClosestIntro", { days: target, n: num(data.combo_max_units, 3) })
        : Tf("app.days.relaxClosestIntroPartial", { days: target });
    }
    var none = !rows.length;
    if (none) intro = Tf("app.days.relaxUnreachable", { days: target });
    setHidden(ui.daysRelaxTitle, none);
    setHidden(ui.daysRelaxList, none);
    setHidden(ui.daysRelaxNote, none);
    setHidden(ui.daysRelaxIntro, !intro);
    setText(ui.daysRelaxTitle, none ? "" : title);
    setText(ui.daysRelaxIntro, intro);
    if (none) {
      rebuild(ui.daysRelaxList, function () {});
      setText(ui.daysRelaxNote, "");
      return;
    }

    rebuild(ui.daysRelaxList, function (box) {
      rows.forEach(function (item) {
        // ‏בלי ספירת מערכות (2026-10-23): על מה מוותרים וכמה ימים זה מאפשר.
        var li = el("li", { class: "days-relax-row" }, [
          el("span", { class: "days-relax-what", text: relaxRowText(item) }),
        ]);
        box.appendChild(li);
      });
    });

    // הסתייגות, לא הערת שוליים: המערכת מציעה לוותר על קורסים בלי לדעת
    // אילו מהם חובה לתואר. עד שיהיה סימון כזה (ראי DEFERRED.md), עדיף
    // לומר את זה — פעם אחת, במשפט אחד — מאשר לתת לרשימה להישמע סמכותית
    // מכפי שהיא. מה שנבדק ולא הספיק כבר אינו מוצג.
    setText(ui.daysRelaxNote, T("app.days.relaxNoRequiredInfo"));
  }


  function renderDaysStep() {
    var s = runtime.solve || {};
    var minDays = num(s.min_days, null);

    ui.dayButtons.forEach(function (btn) {
      var n = num(btn.dataset.days, 0);
      btn.setAttribute(
        "aria-checked",
        num(state.targetDays, null) !== null && n === state.targetDays ? "true" : "false"
      );
      // יעד שנמוך מהמינימום האפשרי מסומן — אבל נשאר לחיץ, כי הוא רק העדפה.
      // ‏docs/DESIGN.md אמר "cannot be selected"; הוחלט (2026-09-24) להשאיר
      // אותו לחיץ, כי בחירתו היא הדרך היחידה אל "מה יאפשר N ימים".
      setClass(btn, "is-impossible", minDays !== null && n < minDays);
      // ‏המינימום נאמר על הכפתור עצמו, פעם אחת. אריח "מינימום אפשרי" והערת
      // ‏"המינימום האפשרי הוא N" שחזרו עליו הוסרו בשלב 3 של העיצוב.
      var tag = btn.querySelector(".day-min-tag");
      if (tag) tag.hidden = !(minDays !== null && n === minDays);
      btn.setAttribute(
        "title",
        minDays !== null && n < minDays
          ? Tf("app.days.targetImpossibleTitle", { days: n, min: minDays })
          : ""
      );
    });
    syncRadioTabStop(ui.dayButtons);

    renderDaysRelax(s);
    setClass(ui.daysRow, "has-min", minDays !== null);
    renderAdvancedValues();

    if (ui.daysWarning) {
      if (s.target_reachable === false && minDays !== null) {
        setText(
          ui.daysWarning,
          txt(s.target_message) ||
            Tf("app.days.targetImpossible", {
              days: state.targetDays,
              min: minDays,
            })
        );
        setHidden(ui.daysWarning, false);
      } else {
        setHidden(ui.daysWarning, true);
        setText(ui.daysWarning, "");
      }
    }

    if (ui.chkFriday) ui.chkFriday.checked = state.forbidFriday === true;
    if (ui.inputEarliest && document.activeElement !== ui.inputEarliest) {
      ui.inputEarliest.value =
        state.earliest === null ? "" : fmtTime(state.earliest);
    }
    if (ui.inputLatest && document.activeElement !== ui.inputLatest) {
      ui.inputLatest.value = state.latest === null ? "" : fmtTime(state.latest);
    }

    if (ui.blockedList) {
      rebuild(ui.blockedList, function (box) {
        state.blocked.forEach(function (win, i) {
          var day = Math.round(num(win[0], 0));
          var label = Tf("app.days.blockedWindow", {
            day: dayLetter(day),
            from: fmtTime(win[1]),
            to: fmtTime(win[2]),
          });
          box.appendChild(
            el("button", {
              class: "tag",
              attrs: { type: "button", title: T("app.days.removeBlocked") },
              data: { fk: "blocked-" + i },
              text: label + " ✕",
              on: {
                click: function () {
                  var next = state.blocked.slice();
                  next.splice(i, 1);
                  setState({ blocked: next, activeSchedule: 0 });
                },
              },
            })
          );
        });
      });
    }
  }

  /**
   * ‏השורה שבכותרת "הגדרות נוספות": מה שונה מברירת המחדל, כדי שהגדרה פעילה
   * לא תסתתר מאחורי קיפול סגור. ריקה כשהכול בברירת מחדל. ‏CSS מציג אותה
   * רק כשהקיפול סגור — כשהוא פתוח הפקדים עצמם אומרים את זה.
   */
  function renderAdvancedValues() {
    if (!ui.advancedValues) return;
    var parts = [];
    if (state.forbidFriday === true) parts.push(T("app.days.extras.noFriday"));
    if (state.earliest !== null) {
      parts.push(Tf("app.days.extras.earliest", { time: fmtTime(state.earliest) }));
    }
    if (state.latest !== null) {
      parts.push(Tf("app.days.extras.latest", { time: fmtTime(state.latest) }));
    }
    var blocked = state.blocked.length;
    if (blocked === 1) parts.push(T("app.days.extras.blockedOne"));
    else if (blocked > 1) parts.push(Tf("app.days.extras.blockedMany", { n: blocked }));
    setText(ui.advancedValues, parts.join(" · "));
  }

  /* --- שלב 4: מרצים -------------------------------------------------- */

  function sortedGroups(course) {
    return course.groups.slice().sort(function (a, b) {
      var ka = KIND_ORDER.indexOf(a.kind);
      var kb = KIND_ORDER.indexOf(b.kind);
      if (ka === -1) ka = KIND_ORDER.length;
      if (kb === -1) kb = KIND_ORDER.length;
      if (ka !== kb) return ka - kb;
      return a.group_id < b.group_id ? -1 : a.group_id > b.group_id ? 1 : 0;
    });
  }

  /**
   * לחיצה על שורה: מדרגת את המרצה **בסוג של השורה בלבד** (2026-10-09), או
   * מסירה אותו/ה ממנו ומספרת מחדש. רשימה שטוחה ישנה נכתבת כאן מחדש לפי סוג.
   */
  function toggleLecturer(code, kind, lecturer) {
    var name = txt(lecturer);
    if (!name) return;
    var ranked = deepCopy(state.ranked);
    var per = rankingByKind(code);
    var list = per[kind] ? per[kind].slice() : [];
    var i = list.indexOf(name);
    if (i === -1) {
      list.push(name);
      // הדירוג שזה עתה ניתן — ‏groupRow מקפיץ את העיגול שלו, פעם אחת.
      runtime.popRank = { code: txt(code), kind: txt(kind), lecturer: name, at: Date.now() };
    } else list.splice(i, 1);
    if (list.length) per[kind] = list;
    else delete per[kind];
    if (Object.keys(per).length) ranked[code] = per;
    else delete ranked[code];
    setState({ ranked: ranked, activeSchedule: 0 });
  }

  function renderLecturersStep() {
    if (ui.btnClearRanking) {
      ui.btnClearRanking.disabled = rankedCount() === 0;
    }

    if (ui.lectCourses) {
      rebuild(ui.lectCourses, function (box) {
        if (!state.codes.length) {
          box.appendChild(
            el("p", { class: "note", text: T("app.lecturers.empty") })
          );
          return;
        }

        var missing = notOfferedList();
        var explained = Object.create(null);
        missing.forEach(function (rec) {
          explained[rec.code] = true;
        });
        if (missing.length) {
          var warnBox = el("div", { class: "lect-course" }, [
            el("div", { class: "lect-course-head" }, [
              el("span", { class: "lect-course-title", text: T("app.lecturers.missing.title") }),
            ]),
            // השלב אינו חסום בגללם, ולכן הוא אומר את זה.
            el("p", { class: "note", text: T("app.lecturers.missing.note") }),
          ]);
          missing.forEach(function (rec) {
            var line = el("div", { class: "field-row" }, [
              el("span", {
                class: "note",
                text: Tf("app.lecturers.missing.line", {
                  code: rec.code,
                  name: rec.name || nameOf(rec.code),
                  reason: missingReason(rec, T("app.lecturers.missing.reasonDefault")),
                }),
              }),
            ]);
            // ‏כפתור רק כשיש מה ללחוץ עליו: שליפה מותרת בשרת הזה, **וגם**
            // השרת אמר שלקוד הזה חסרים נתונים שמשיכה עשויה להביא. בלי
            // שניהם זה כפתור שמבטיח משהו שלא יקרה.
            if (runtime.canFetch && rec.needs_scrape) {
              line.appendChild(retryButton(rec.code, T("app.lecturers.retry")));
            }
            warnBox.appendChild(line);
          });
          box.appendChild(warnBox);
        }

        var openCode = openCourseCode();
        state.codes.forEach(function (code) {
          var course = courseDataByCode(code);
          if (!course) {
            if (explained[txt(code)]) return;
            var st = courseStatus(code, true, false);
            var wrap = el("div", { class: "field-row" }, [
              el("span", {
                class: "note",
                text: Tf("app.lecturers.pending.line", {
                  code: code,
                  name: nameOf(code),
                  status: st.text || T("app.lecturers.pending.status"),
                }),
              }),
            ]);
            if (st.retry) wrap.appendChild(retryButton(code, T("app.lecturers.retry")));
            box.appendChild(wrap);
            return;
          }
          box.appendChild(coursePanel(course, txt(code) === openCode));
        });
      });
    }

    renderAttendanceNote();

    if (ui.lectNote) {
      var bits = [];
      var count = rankedCount();
      if (count === 1) bits.push(T("app.lecturers.note.rankedOne"));
      else if (count) bits.push(Tf("app.lecturers.note.ranked", { count: count }));
      setText(
        ui.lectNote,
        bits.length
          ? Tf("app.lecturers.note.summary", { bits: bits.join(" · ") })
          : T("app.lecturers.note.skip")
      );
    }
  }

  /**
   * ‏"N שיעורים ללא חובת נוכחות" — גלולה אחת שנפתחת לרשימה, ושורה אחת
   * שאומרת מה זה אומר (docs/DESIGN.md, Lecturers). כשאין כאלה — כלום.
   * ‏<details> כדי שהפתיחה תעבוד מהמקלדת בלי קוד; מצב הפתיחה נשמר ב-runtime
   * כי כל ציור בונה את הגלולה מחדש.
   */
  function renderAttendanceNote() {
    if (!ui.attendanceOff) return;
    var rows = [];
    // ‏"בלי חפיפות בכלל": שום רכיב אינו משובץ במקביל, ולכן אין מה למנות.
    if (!noOverlaps()) runtime.courses.forEach(function (course) {
      optionalKindsOf(course).forEach(function (kind) {
        rows.push(
          Tf("app.lecturers.attendance.offRow", {
            course: txt(course.name) || nameOf(course.code),
            kind: kind,
          })
        );
      });
    });
    setHidden(ui.attendanceOff, rows.length === 0);
    rebuild(ui.attendanceOff, function (box) {
      if (!rows.length) return;
      var list = el("ul", { class: "attendance-off-list" });
      rows.forEach(function (line) {
        list.appendChild(el("li", { text: line }));
      });
      var details = el("details", { class: "att-off" }, [
        el("summary", {
          class: "att-off-pill",
          data: { fk: "att-off" },
          text:
            rows.length === 1
              ? T("app.lecturers.attendance.offPillOne")
              : Tf("app.lecturers.attendance.offPill", { n: rows.length }),
        }),
        list,
      ]);
      details.open = runtime.attOffOpen === true;
      details.addEventListener("toggle", function () {
        runtime.attOffOpen = details.open;
      });
      box.appendChild(details);
      box.appendChild(
        el("p", { class: "note att-off-line", text: T("app.lecturers.attendance.offLine") })
      );
    });
  }

  /**
   * הקורס הפתוח באקורדיון. אחד בכל פעם; ‏"" = הכול סגור בבחירה מפורשת,
   * ‏null = עוד לא נבחר, ואז הראשון שיש לו נתונים פתוח.
   */
  function openCourseCode() {
    var codes = state.codes.map(txt).filter(function (code) {
      return !!courseDataByCode(code);
    });
    if (runtime.openCourse === "") return "";
    if (runtime.openCourse && codes.indexOf(runtime.openCourse) !== -1) {
      return runtime.openCourse;
    }
    return codes.length ? codes[0] : "";
  }

  /**
   * הסיכום החי שבסוף כותרת הקורס: הדירוג של כל סוג מדורג, או "לא דורג".
   * קורס עם סוג אחד בלבד נשאר "עדיפות: A ← B".
   */
  function courseChoiceText(course) {
    var kinds = kindsOf(course);
    var per = rankingByKind(course.code);
    var ranked = kinds.filter(function (kind) {
      return per[kind] && per[kind].length;
    });
    if (!ranked.length) return T("app.lecturers.choice.none");
    if (kinds.length === 1) {
      return Tf("app.lecturers.choice.ranked", { list: per[ranked[0]].join(" ← ") });
    }
    return ranked
      .map(function (kind) {
        return Tf("app.lecturers.choice.byKind", { kind: kind, list: per[kind].join(" ← ") });
      })
      .join(T("app.lecturers.choice.sep"));
  }

  /**
   * ההערות שהידיעון כותב על הקבוצות — בעיקר משפט חובת הנוכחות — פעם אחת
   * לקורס. עד שלב 4 של העיצוב הן חזרו מתחת למספר הקבוצה בכל שורה.
   */
  function courseNotes(course) {
    // ‏הידיעון מצרף כמה הערות לקבוצה אחת ב-" | ", ולכן "משפט הנוכחות" ו-
    // ‏"משפט הנוכחות | אין מועד קבוע" הן שתי הערות שונות שחוזרות על אותו
    // משפט. מפרקים לחלקים ומציגים כל חלק פעם אחת.
    var seen = [];
    (course.groups || []).forEach(function (g) {
      txt(g.note).split("|").forEach(function (part) {
        var note = part.trim();
        if (note && seen.indexOf(note) === -1) seen.push(note);
      });
    });
    return seen;
  }

  //: משך הגלישה של ראש קורס בשלב המרצים (Scroll behaviour, 3).
  var LECT_GLIDE_MS = 300;
  //: ‏התזוזה הגדולה ביותר של הראש בפריים אחד. גלישה ארוכה מתארכת כדי
  //: ‏להישאר מתחתיה ב-60Hz (‏ease-out מגיע בתחילתו לפי 2 מהמהירות
  //: ‏הממוצעת), ופריים שהדפדפן דילג עליו לא מכפיל אותה.
  var LECT_GLIDE_MAX_STEP = 45;

  /** ‏עוצר גלישה שעוד רצה. */
  function stopLectGlide() {
    var box = ui.lectCourses;
    if (box && box._glideEnd) box._glideEnd();
  }

  /**
   * ‏פתיחת קורס בשלב המרצים (DESIGN.md, Scroll behaviour, 3): הקורס הפתוח
   * ‏נסגר, וראש הקורס שנלחץ גולש בתנועה אחת ממקום הלחיצה אל מתחת לכותרת
   * ‏העמוד, היכן שהוא נדבק — או עד כמה שהעמוד מאפשר. סגירה משאירה את הראש
   * ‏במקומו, ככל שאפשר.
   *
   * ‏FLIP: ‎rebuild()‎ מחליף את האלמנטים, ולכן מעבר CSS עליהם לא יכול לרוץ.
   * ‏גוללים מיד אל היעד, מזיזים את כל רשימת הקורסים בחזרה למקום שבו הראש
   * ‏נראה לפני הלחיצה, ומורידים את ההזזה לאפס פריים אחר פריים. ‏rAF ולא
   * ‏‎transition‎: מעבר רץ לפי השעון, ופריים שדולג הזיז את הראש פי שניים
   * ‏(‏85px בפריים אחד, נמדד). ‎before‎ נמדד לפני ‎render()‎; הראש
   * ‏נמצא מחדש לפי ‏data-fk.
   */
  function glideHead(fk, before, opening) {
    var box = ui.lectCourses;
    if (!box || typeof before !== "number") return;
    var head = null;
    var heads = box.querySelectorAll(".lect-course-head[data-fk]");
    for (var i = 0; i < heads.length; i++) {
      if (heads[i].dataset.fk === fk) head = heads[i];
    }
    if (!head) return;

    // ‏היעד: ראש קורס פתוח נדבק ב-‎--sticky-top‎ (מתחת לכותרת הדקה בצר,
    // ‏בראש המסך ברחב), וגלישה שנעצרת שם לא קופצת כשההדבקה נתפסת.
    var target = before;
    if (opening) {
      target = parseFloat(getComputedStyle(head.parentNode).top);
      if (!isFinite(target)) target = 0;
    }
    // ‏רק גלילה שבאמת מזיזה את העמוד, כמו ב-‏holdDuringFold.
    var y = window.pageYOffset;
    var max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    var to = Math.min(Math.max(0, y + head.getBoundingClientRect().top - target), max);
    if (Math.abs(to - y) >= 0.5) window.scrollTo(0, to);

    var shift = before - head.getBoundingClientRect().top;
    if (Math.abs(shift) < 0.5 || reducedMotion()) return;

    var ms = Math.max(LECT_GLIDE_MS, Math.ceil((Math.abs(shift) * 2 * (1000 / 60)) / LECT_GLIDE_MAX_STEP));
    var at = shift;
    var t0 = null;
    var frame = 0;
    var timer = 0;
    var finish = function () {
      if (box._glideEnd !== finish) return;
      box._glideEnd = null;
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      box.style.transform = "";
      box.style.willChange = "";
    };
    var step = function (now) {
      if (box._glideEnd !== finish) return;
      if (t0 === null) t0 = now;
      var p = Math.min(1, (now - t0) / ms);
      var want = shift * (1 - p) * (1 - p); // ease-out
      at = Math.min(Math.max(want, at - LECT_GLIDE_MAX_STEP), at + LECT_GLIDE_MAX_STEP);
      if (Math.abs(at) < 0.5) {
        finish();
        return;
      }
      box.style.transform = "translateY(" + at + "px)";
      frame = requestAnimationFrame(step);
    };
    box._glideEnd = finish;
    // ‏שכבה משלה: בלעדיה כל פריים צייר את כל הרשימה מחדש (‏25ms לפריים
    // ‏במקום 16.7, נמדד). הפריים הראשון כבר עם ההזזה המלאה: הראש במקום
    // ‏שבו נלחץ.
    box.style.willChange = "transform";
    box.style.transform = "translateY(" + shift + "px)";
    frame = requestAnimationFrame(step);
    // ‏לשונית ברקע אינה מריצה ‏rAF; שם ההזזה פשוט יורדת.
    timer = setTimeout(finish, ms * 3 + 500);
  }

  function coursePanel(course, open) {
    var code = course.code;
    var idx = colorOf(code);
    var bodyId = "lect-body-" + txt(code);

    // ‏פס צבע הקורס, שם, קוד ונ"ז, ובסוף מה נבחר. מספר הקבוצות, סדר
    // העדיפות המלא וגיל הנתונים ישבו כאן עד שלב 4: הראשון נראה בפתיחה,
    // השני בסיכום ובעיגולים, והשלישי נאמר פעם אחת — בכותרת העמוד.
    var head = el(
      "button",
      {
        class: "lect-course-head",
        attrs: {
          type: "button",
          "aria-expanded": open ? "true" : "false",
          "aria-controls": bodyId,
        },
        // ‏"lect-course-" ולא "course-": שלב 2 כבר משתמש ב-"course-<קוד>", ומפתח
        // משותף היה מחזיר את המיקוד לכרטיס הלא נכון אחרי ציור.
        data: { fk: "lect-course-" + code },
        on: {
          click: function () {
            runtime.openCourse = open ? "" : txt(code);
            // ‏איפה שהראש נראה עכשיו, גם באמצע גלישה קודמת.
            var before = head.getBoundingClientRect().top;
            stopLectGlide();
            render();
            glideHead("lect-course-" + code, before, !open);
          },
        },
      },
      [
        el("span", { class: "lect-course-title", text: txt(course.name) || nameOf(code) }),
        el("span", {
          class: "lect-course-meta",
          text:
            txt(code) +
            " · " +
            Tf("app.lecturers.meta.credits", { credits: fmtCredits(creditsOf(code)) }),
        }),
        // הסיכום והחץ יחד, כדי שבמסך צר לא יישבר החץ לשורה משלו.
        el("span", { class: "lect-course-end" }, [
          el("span", { class: "lect-course-choice", text: courseChoiceText(course) }),
          el("span", { class: "lect-course-caret", attrs: { "aria-hidden": "true" } }),
        ]),
      ]
    );

    var body = el("div", { class: "lect-course-body", attrs: { id: bodyId } });
    body.hidden = !open;

    pickList(course, ["warnings"], null)
      .map(function (w) {
        return txt(typeof w === "object" ? w.text || w.message : w);
      })
      .filter(Boolean)
      .forEach(function (w) {
        body.appendChild(el("p", { class: "note", text: w }));
      });

    body.appendChild(attendanceBox(course));

    var table = el("table", { class: "lect-table" }, [
      el("thead", {}, [
        el("tr", {}, [
          el("th", { class: "th-rank", text: T("app.lecturers.table.rank") }),
          el("th", { text: T("app.lecturers.table.lecturer") }),
          el("th", { text: T("app.lecturers.table.kind") }),
          // יום ושעה בתא אחד: הם נקראים תמיד יחד, ושתי עמודות נפרדות
          // רק הרחיבו את הטבלה.
          el("th", { text: T("app.lecturers.table.when") }),
          el("th", { text: T("app.lecturers.table.room") }),
        ]),
      ]),
    ]);
    var tbody = el("tbody");
    sortedGroups(course).forEach(function (group) {
      tbody.appendChild(groupRow(course, group));
    });
    table.appendChild(tbody);
    // ‏אזור עם שם: כשהטבלה רחבה מהמסך היא נגללת בתוך העטיפה, וקורא מסך
    // ‏צריך לדעת איזו טבלה זו (DESIGN.md, Quality floor, 9C).
    body.appendChild(
      el(
        "div",
        {
          class: "lect-table-wrap",
          attrs: {
            role: "region",
            "aria-label": Tf("app.lecturers.table.regionLabel", {
              course: txt(course.name) || nameOf(code),
            }),
          },
        },
        [table]
      )
    );

    return el("section", { class: "lect-course c" + idx + (open ? " is-open" : "") }, [
      el("h3", { class: "lect-course-h" }, [head]),
      body,
    ]);
  }

  /**
   * מתג "חובת נוכחות" לכל סוג רכיב בקורס, ו-ⓘ אחד שפותח את ההסבר במקום.
   * המתג דלוק בהתחלה רק כשהשרת אומר שיש חובת נוכחות (attendanceDefault);
   * כבוי מרשה למנוע לשבץ את הרכיב במקביל לרכיב אחר. ליד המתגים שורה אחת
   * שאומרת מתי להדליק, ומתחתיה הערות הקבוצות של הקורס (courseNotes), כל
   * הערה פעם אחת; ההסבר המלא עבר מאחורי ה-ⓘ.
   */
  function attendanceBox(course) {
    var code = course.code;
    var infoId = "att-info-" + txt(code);
    var infoOpen = runtime.attInfoOpen[txt(code)] === true;
    var box = el("div", { class: "lect-attendance" });
    var row = el("div", { class: "att-row" });

    kindsOf(course).forEach(function (kind) {
      var input = el("input", {
        attrs: { type: "checkbox", role: "switch" },
        data: { fk: "att-" + code + "-" + kind },
        on: {
          change: function (ev) {
            setAttendance(code, kind, ev.target.checked === true);
          },
        },
      });
      input.checked = attendanceRequired(code, kind);
      // ‏"בלי חפיפות בכלל" הופך את המתגים לחסרי משמעות — הם נשארים במצבם
      // השמור (כדי שחזרה ל"החפיפות בסדר" תשחזר אותם) אבל מושבתים.
      input.disabled = noOverlaps();
      row.appendChild(
        el("label", { class: "att-switch" + (input.disabled ? " is-disabled" : "") }, [
          input,
          el("span", { class: "att-switch-track", attrs: { "aria-hidden": "true" } }),
          el("span", { text: Tf("app.lecturers.attendance.label", { kind: kind }) }),
        ])
      );
    });

    row.appendChild(
      el("button", {
        class: "info-btn",
        attrs: {
          type: "button",
          "aria-expanded": infoOpen ? "true" : "false",
          "aria-controls": infoId,
          "aria-label": T("app.lecturers.attendance.infoLabel"),
          title: T("app.lecturers.attendance.infoLabel"),
        },
        data: { fk: "att-info-" + code },
        text: "ⓘ",
        on: {
          click: function () {
            runtime.attInfoOpen[txt(code)] = !infoOpen;
            render();
          },
        },
      })
    );
    box.appendChild(row);
    box.appendChild(el("p", { class: "note att-hint", text: T("app.lecturers.attendance.hint") }));

    courseNotes(course).forEach(function (note) {
      box.appendChild(el("p", { class: "note lect-course-note", text: note }));
    });

    var info = el("div", { class: "att-info", attrs: { id: infoId } });
    info.appendChild(el("p", { text: T("ui.lecturers.attendanceWhatBody") }));
    info.hidden = !infoOpen;
    box.appendChild(info);
    return box;
  }

  function groupRow(course, group) {
    var code = course.code;
    var gid = group.group_id;
    var kind = group.kind;
    var via = viabilityOf(code, kind, gid);
    // ‏קבוצה בלי מועד ברכיב שיש בו קבוצה עם מועד אינה נבחרת לעולם (DESIGN.md,
    // שלב המרצים, 2026-10-03; ‏scheduler.CONSTRAINT_NO_TIME). נקבע כאן מנתוני
    // הקורס עצמם, כדי שהשורה תיחסם גם כשה-viability דולג או ריק.
    var noTime = noTimeExcluded(course, group);
    var dead = via.ok === false || noTime;
    var deadReason = noTime ? T("app.lecturers.row.noTimeLine") : txt(via.reason);
    var rank = rankOf(code, kind, group.lecturer);

    var cls = "";
    if (rank) cls += " is-ranked";
    if (dead) cls += " is-dead";

    // ‏מספר הקבוצה אינו עמודה מאז שלב 4 של העיצוב — הוא הראשון ב-title של
    // השורה.
    var title = [
      Tf("app.lecturers.row.groupTitle", { gid: gid }),
      dead
        ? deadReason
        : txt(group.lecturer)
        ? Tf(rank ? "app.lecturers.row.rankRemove" : "app.lecturers.row.rankAdd", {
            lecturer: group.lecturer,
          })
        : "",
    ]
      .filter(Boolean)
      .join(" · ");

    var tr = el("tr", {
      class: cls.replace(/^ /, ""),
      attrs: { title: title, "aria-disabled": dead ? "true" : null },
      data: { fk: "row-" + code + "-" + kind + "-" + gid },
      on: {
        click: function () {
          if (dead) return;
          toggleLecturer(code, kind, group.lecturer);
        },
      },
    });

    // ‏עיגול הדירוג: ריק ומקווקו = "לחצו לדירוג", מלא וממוספר = הדירוג.
    // ‏הקפיצה רצה רק על הדירוג שזה עתה ניתן. ציור חוזר באמצע (הפתרון חוזר
    // מהשרת) בונה את העיגול מחדש, ולכן ההשהיה השלילית ממשיכה את האנימציה
    // מאיפה שהייתה במקום להתחיל אותה שוב.
    var circle = el("span", {
      class: "rank-circle" + (rank ? " is-ranked" : ""),
      attrs: { "aria-hidden": "true" },
      text: rank ? String(rank) : "",
    });
    var pop = runtime.popRank;
    if (
      rank &&
      pop &&
      pop.code === txt(code) &&
      pop.kind === txt(kind) &&
      pop.lecturer === txt(group.lecturer)
    ) {
      var age = Date.now() - pop.at;
      if (age < 250) {
        circle.classList.add("is-pop");
        circle.style.animationDelay = -age + "ms";
      }
    }
    // ‏העיגול יושב בתוך כפתור, כדי שהדירוג יעבוד גם במקלדת (DESIGN.md, Quality
    // ‏floor, 9C): Tab מגיע אליו, ו-Enter או רווח עושים בדיוק מה שלחיצה על
    // ‏השורה עושה. השם הנגיש אומר מי, איזה סוג, מתי ובאיזה דירוג; שורה מתה
    // ‏נשארת בסדר ה-Tab — אחרת אי אפשר לשמוע למה אי אפשר לבחור בה.
    var when = group.meetings.length
      ? group.meetings
          .map(function (m) {
            return (
              Tf("app.lecturers.dayCell", { day: dayLetter(m.day) }) +
              " " + fmtTime(m.start) + "–" + fmtTime(m.end)
            );
          })
          .join(", ")
      : T("app.lecturers.row.noMeetings");
    var rankBtn = el(
      "button",
      {
        class: "rank-btn",
        attrs: {
          type: "button",
          "aria-pressed": rank ? "true" : "false",
          "aria-disabled": dead ? "true" : null,
          "aria-label": Tf("app.lecturers.row.rankButton", {
            lecturer: txt(group.lecturer) || T("app.lecturers.row.unknownLecturer"),
            kind: kind,
            when: when,
            state: dead
              ? deadReason || T("app.lecturers.row.deadLine")
              : rank
              ? Tf("app.lecturers.row.rankState.ranked", { rank: rank })
              : T("app.lecturers.row.rankState.none"),
          }),
        },
        data: { fk: "rank-" + code + "-" + kind + "-" + gid },
        on: {
          click: function (ev) {
            // ‏השורה כולה לחיצה; בלי זה הלחיצה הייתה מדרגת ומבטלת מיד.
            ev.stopPropagation();
            if (dead) return;
            toggleLecturer(code, kind, group.lecturer);
          },
        },
      },
      [circle]
    );
    tr.appendChild(el("td", { class: "cell-rank" }, [rankBtn]));

    // מרצה, ומתחתיו מה שנאמר על השורה הזאת: הודעת הידיעון ("הקורס מלא")
    // ולמה אי אפשר לבחור בה.
    var lectCell = el("td", { class: "cell-lect" }, [
      el("span", { text: txt(group.lecturer) || T("app.lecturers.row.unknownLecturer") }),
    ]);
    if (group.linked_to && group.linked_to.length) {
      var linked = group.linked_to;
      var linkedLabel = Tf(
        linked.length === 1 ? "app.lecturers.row.linkedOne" : "app.lecturers.row.linkedMany",
        { list: linked.join(", ") }
      );
      lectCell.appendChild(
        el("span", {
          class: "link-badge",
          attrs: { title: linkedLabel, role: "img", "aria-label": linkedLabel },
          text: "🔗",
        })
      );
    }
    if (group.status_note) {
      var statusEl = el("div", { class: "row-sub group-status", text: group.status_note });
      lectCell.appendChild(isFullGroup(group) ? withWarnSign(statusEl) : statusEl);
    }
    if (dead) {
      lectCell.appendChild(
        el("div", {
          class: "row-sub row-dead",
          text: noTime ? T("app.lecturers.row.noTimeLine") : T("app.lecturers.row.deadLine"),
        })
      );
    }
    tr.appendChild(lectCell);

    tr.appendChild(el("td", { text: kind }));

    // יום ושעה בתא אחד, וחדר לצידו — שורה לכל מפגש
    var whenCell = el("td");
    var roomCell = el("td");
    if (!group.meetings.length) {
      whenCell.appendChild(el("div", { text: T("app.lecturers.row.noMeetings") }));
      roomCell.appendChild(el("div", { text: "—" }));
    }
    group.meetings.forEach(function (m) {
      // התא עצמו נשאר ימין-לשמאל בגלל אות היום; רק טווח השעות מבודד
      // ל-LTR, אחרת "12:50–15:50" היה מתהפך לצד האות.
      whenCell.appendChild(
        el("div", { class: "when-line" }, [
          el("span", {
            class: "when-day",
            text: Tf("app.lecturers.dayCell", { day: dayLetter(m.day) }),
          }),
          el("span", { class: "cell-time", text: fmtTime(m.start) + "–" + fmtTime(m.end) }),
        ])
      );
      // ‏<bdi> סביב קוד החדר: "L 706", "EF 506 מע׳", "M 303" הם לטינית
      // בתוך עברית, וסדר התווים שלהם אינו יציב בלי בידוד מפורש.
      roomCell.appendChild(el("div", {}, [ltrCode(roomOf(m) || "—")]));
    });
    tr.appendChild(whenCell);
    tr.appendChild(roomCell);

    return tr;
  }

  /**
   * ‏האם הקבוצה נחסמת בכלל "בלי מועד קבוע": אין לה מפגשים, ולקבוצה אחרת
   * מאותו קורס ומאותו סוג יש. רכיב שאין בו אף קבוצה עם מועד — קבוצותיו
   * נשארות, והקורס מופיע בשורה "ללא מועד קבוע" כמו קודם.
   */
  function noTimeExcluded(course, group) {
    if ((group.meetings || []).length) return false;
    return (course.groups || []).some(function (g) {
      return g.kind === group.kind && (g.meetings || []).length > 0;
    });
  }

  /* --- שלב 6 של העיצוב: החלופות ------------------------------------ */

  //: אפשרויות המיון (DESIGN.md, "Results page", 2). ‏"fit" הוא סדר השרת.
  //: המיון חי בזיכרון בלבד — ‏runtime ולא state — ולכן אינו נשמר ומתאפס
  //: בטעינה, והוא רץ על חמש החלופות שכבר התקבלו בלי לפנות לשרת.
  var ALT_SORTS = ["fit", "gaps", "finish", "days"];

  function altSortKey() {
    return ALT_SORTS.indexOf(runtime.altSort) === -1 ? "fit" : runtime.altSort;
  }

  /**
   * סדר ההצגה: אינדקסים לרשימת השרת. שוויון שומר על סדר השרת — האינדקס
   * עצמו שובר את השוויון, ולכן המיון יציב בכל דפדפן.
   */
  function altOrder(list, key) {
    var order = list.map(function (_, i) {
      return i;
    });
    if (key === "fit") return order;
    var value = function (i) {
      var sch = list[i];
      if (key === "gaps") return num(sch && sch.gap_minutes, 0);
      if (key === "days") return num(sch && sch.days_count, 0);
      var finish = lastFinishOf(sch);
      return finish === null ? Infinity : finish;
    };
    return order.sort(function (a, b) {
      // ‏Infinity - Infinity הוא NaN, ו-NaN || (a - b) נופל לסדר השרת.
      return value(a) - value(b) || a - b;
    });
  }

  /**
   * בחירת חלופה לפי האינדקס שלה ברשימת השרת. ‏{ solve: false }: הבחירה
   * אינה מחשבת מחדש — חמש החלופות כבר כאן.
   */
  function selectAlternative(idx) {
    setState({ activeSchedule: idx }, { solve: false });
  }

  /** הקודמת/הבאה — לפי הסדר הממוין, לא לפי סדר השרת. */
  function stepAlternative(delta) {
    var list = schedules();
    if (!list.length) return;
    var order = altOrder(list, altSortKey());
    var pos = order.indexOf(clamp(state.activeSchedule, 0, list.length - 1));
    var next = order[pos + delta];
    if (next !== undefined) selectAlternative(next);
  }

  /**
   * שורת הכותרת והכרטיסים (פריטים 2–3).
   *
   * ‏הכרטיס נושא את **המספר הקבוע** של החלופה — הדירוג שלה בשרת, 1 עד 5 —
   * ולא את מקומו בסדר הממוין. התווית המבדילה אומרת "דומה למערכת 1", ו-1
   * זה חייב להישאר אותה מערכת גם אחרי מיון.
   */
  function renderAlternatives(list, labels) {
    var show = list.length > 0;
    setHidden(ui.altHead, !show);
    setHidden(ui.altCards, !show);
    if (!show) {
      if (ui.altCards) clear(ui.altCards);
      return;
    }
    var active = clamp(state.activeSchedule, 0, list.length - 1);
    var order = altOrder(list, altSortKey());
    var pos = order.indexOf(active);
    setText(
      ui.altTitle,
      list.length === 1 ? T("app.alts.titleOne") : Tf("app.alts.title", { n: list.length })
    );
    if (ui.altSort) ui.altSort.value = altSortKey();
    // ‏"מעדכן…" ליד הכותרת בזמן חישוב. במסך צר הוא מוסתר ב-CSS: שם כפתור
    // הבנייה הוא מה שמראה שהמערכת מתעדכנת (DESIGN.md, "Layout").
    setHidden(ui.altUpdating, !runtime.solveBusy);
    // ‏התווית המבדילה של הנבחרת, פעם אחת בשורת הכותרת. מוצגת רק כשהכרטיסים
    // הם רצועה דקה ואין בהם תוויות (צעד 2 של סדר ההתאמה, fitScreenGrid).
    if (ui.altLabel) {
      var shownLabel = txt(labels[active]);
      setText(ui.altLabel, shownLabel);
      if (shownLabel) ui.altLabel.setAttribute("title", shownLabel);
      else ui.altLabel.removeAttribute("title");
    }
    setText(ui.altPos, Tf("app.alts.position", { pos: pos + 1, total: list.length }));
    setText(ui.altPosLabel, Tf("app.alts.positionLabel", { pos: pos + 1, total: list.length }));
    if (ui.altPrev) ui.altPrev.disabled = pos <= 0;
    if (ui.altNext) ui.altNext.disabled = pos >= order.length - 1;

    // סקאלת זמן אחת לכל הכרטיסים, כדי שאפשר יהיה להשוות ביניהם במבט.
    var all = [];
    list.forEach(function (sch) {
      all = all.concat(scheduleMeetings(sch));
    });
    var bounds = gridBounds(all);
    // ‏אותן עמודות בכל הכרטיסים: יום ו׳ מופיע בכולם אם הוא בשימוש באחד מהם,
    // אחרת העמודות לא היו מתיישרות בין כרטיס לכרטיס.
    var days = [1, 2, 3, 4, 5];
    if (
      all.some(function (m) {
        return m.day === 6;
      })
    ) {
      days.push(6);
    }
    rebuild(ui.altCards, function (box) {
      order.forEach(function (i) {
        box.appendChild(altCard(list[i], i, labels[i] || "", i === active, bounds, days));
      });
    });
  }

  function altCard(sch, idx, label, selected, bounds, days) {
    var dayCount = num(sch.days_count, 0);
    var finish = lastFinishOf(sch);
    var facts = Tf(dayCount === 1 ? "app.alts.cardFactsOneDay" : "app.alts.cardFacts", {
      days: dayCount,
      time: finish === null ? "—" : fmtTime(finish),
    });
    return el(
      "button",
      {
        class: "alt-card" + (selected ? " is-selected" : ""),
        attrs: {
          type: "button",
          "aria-pressed": selected ? "true" : "false",
          "aria-label": Tf("app.alts.cardLabel", { n: idx + 1, facts: facts, label: label }),
        },
        data: { fk: "alt-" + idx, rank: idx + 1 },
        on: {
          click: function () {
            selectAlternative(idx);
          },
        },
      },
      [
        el("span", { class: "alt-card-name", text: Tf("app.alts.cardName", { n: idx + 1 }) }),
        miniWeek(sch, bounds, days),
        el("span", { class: "alt-card-facts", text: facts }),
        el("span", { class: "alt-card-label", text: label }),
      ]
    );
  }

  /**
   * השבוע בקטן: עמודה ליום (א–ה, ו רק כשיש בו שיעור באחת החלופות), בלוקים
   * בצבעי הקורסים, בלי טקסט. ‏aria-hidden — מה שהוא מראה נאמר בתווית הכרטיס.
   */
  function miniWeek(sch, bounds, days) {
    var meetings = scheduleMeetings(sch);
    var span = Math.max(1, bounds.end - bounds.start);
    var pct = function (v) {
      return (Math.max(0, Math.min(1, v)) * 100).toFixed(2) + "%";
    };
    var lanes = assignLanes(meetings);
    var wrap = el("span", { class: "mini", attrs: { "aria-hidden": "true" } });
    days.forEach(function (d) {
      var col = el("span", { class: "mini-day" });
      meetings.forEach(function (m) {
        if (m.day !== d) return;
        var lane = lanes[meetingKey(m)] || { lane: 0, lanes: 1 };
        col.appendChild(
          el("span", {
            class: "mini-ev c" + colorOf(m.code),
            style: {
              top: pct((m.start - bounds.start) / span),
              height: pct((m.end - m.start) / span),
              "inset-inline-start": pct(lane.lane / lane.lanes),
              width: pct(1 / lane.lanes),
            },
          })
        );
      });
      wrap.appendChild(col);
    });
    return wrap;
  }

  /* --- פרטי שיעור (DESIGN.md, "Results page", 8) --------------------- */

  /**
   * ממלא את פאנל הפרטים שליד המקרא בשיעור (או בשני צדדיה של חפיפה מכוונת),
   * ומסמן את הבלוק בצבע הקורס.
   *
   * מרגע שהבלוק ברשת מציג שם, סוג, שעה, מרצה וחדר, הפאנל הוא המקום שבו
   * מופיע **מספר הקבוצה**, ולכן:
   *   * הבלוקים הם ``<button>`` — יש אליהם דרך במקלדת, לא רק בעכבר.
   *   * התוכן מוכרז (‏aria-live בגוף הפאנל). ‏עד שלב 6 הפאנל היה דיאלוג
   *     והפוקוס עבר אליו; עכשיו הוא חלק מהדף ליד המקרא, והפוקוס נשאר על
   *     הבלוק — כך אפשר לעבור במקלדת מבלוק לבלוק ולשמוע כל אחד.
   *   * ‏Esc (על הרשת או בפאנל) ו"סגירה" מנקים.
   *
   * ‏block הוא האלמנט עצמו. הבלוקים נשמרים בין חלופות, ולכן הבחירה עוברת
   * עם השיעור כשמחליפים חלופה: syncMeetingDetail() פותח אותו שוב.
   */
  function openMeetingDetail(group, isOverlap, block) {
    if (!ui.detail || !ui.detailBody) return;
    var sig = (isOverlap ? "!" : "") + group.map(meetingKey).join(";");
    runtime.detailEl = block || null;
    markSelectedBlock();
    // ‏ציור חוזר של אותו מפגש (כל setState מצייר) אינו בונה את הגוף מחדש —
    // אחרת aria-live היה מכריז את אותו תוכן שוב ושוב.
    if (!ui.detail.hidden && sig === runtime.detailSig) return;
    runtime.detailSig = sig;
    var content = document.createDocumentFragment();
    if (isOverlap) {
      content.appendChild(
        el("p", { class: "detail-overlap" }, [
          el("strong", { text: T("app.detail.overlapTitle") }),
          el("span", { text: " " + T("app.detail.overlapNote") }),
        ])
      );
    }
    group.forEach(function (m) {
      var rows = [
        [T("app.detail.course"), txt(m.name) || nameOf(m.code), m.code, false],
        [T("app.detail.kind"), txt(m.kind), "", false],
        [T("app.detail.group"), txt(m.group_id), "", true],
        [
          T("app.detail.lecturer"),
          txt(m.lecturer) || T("app.detail.unknownLecturer"),
          "",
          false,
        ],
        [T("app.detail.room"), roomOf(m) || T("app.detail.noRoom"), "", true],
        // ‏המצב שהידיעון סימן לקבוצה, כפי שהוא — "הקורס מלא", "מיועד לחוזרים",
        // "בקורס זה קיימת רשימת המתנה". שורה רק כשיש מצב.
        // ‏התמרור (האיבר החמישי) רק ל"הקורס מלא" — לשני האחרים אין סימון.
        txt(m.status_note)
          ? [T("app.detail.status"), txt(m.status_note), "", false, isFullGroup(m)]
          : null,
        [
          T("app.detail.when"),
          Tf("app.detail.whenValue", {
            day: dayLetter(m.day),
            from: fmtTime(m.start),
            to: fmtTime(m.end),
          }),
          "",
        ],
      ];
      var dl = el("dl", { class: "detail-list" });
      rows.forEach(function (row) {
        if (!row) return;
        dl.appendChild(el("dt", { text: row[0] }));
        // ‏<bdi> סביב כל מזהה לטיני בתוך עברית — "L 706", "EF 506 מע׳",
        // "271060310/1". בלי בידוד הם מסתדרים מחדש בצורה בלתי צפויה.
        var dd = el("dd", {}, [
          row[3] ? ltrCode(row[1]) : el("span", { text: row[1] }),
        ]);
        if (row[4]) withWarnSign(dd);
        if (row[2]) {
          // ‏הרווח יושב על השם, בצד שפונה אל הקוד (‎.detail-name‎ ב-style.css). על
          // ‏הקוד עצמו הוא לא יכול לשבת: זה ‎<bdi dir="ltr">‎, ו-inline-start שלו
          // ‏הוא הקצה השמאלי — הרחוק מהשם (DEFERRED.md, נסגר 2026-10-05).
          setClass(dd.firstChild, "detail-name", true);
          var code = ltrCode(row[2]);
          setClass(code, "detail-code", true);
          dd.appendChild(code);
        }
        dl.appendChild(dd);
      });
      var item = el("section", { class: "detail-item c" + colorOf(m.code) }, [dl]);
      if (isOverlap && !attendanceRequired(m.code, m.kind)) {
        item.appendChild(el("p", { class: "note detail-att-off", text: T("app.detail.overlapOff") }));
      }
      content.appendChild(item);
    });
    var fill = function () {
      if (runtime.detailSig !== sig) return; // נבחר משהו אחר בינתיים
      clear(ui.detailBody);
      ui.detailBody.appendChild(content);
    };
    if (ui.detail.hidden) {
      // ‏אזור חי מכריז **שינוי** בתוכן שכבר גלוי. פאנל שנפתח כשהוא כבר מלא
      // אינו מוכרז בחלק מקוראי המסך — ולכן קודם הוא נפתח ריק, ורק אז מתמלא.
      clear(ui.detailBody);
      setHidden(ui.detail, false);
      setTimeout(fill, 50);
    } else {
      fill();
    }
  }

  function closeMeetingDetail() {
    if (!ui.detail) return;
    var block = runtime.detailEl;
    var focusInPanel = ui.detail.contains(document.activeElement);
    setHidden(ui.detail, true);
    runtime.detailEl = null;
    runtime.detailSig = "";
    markSelectedBlock();
    // ‏"סגירה" בפאנל מחזירה את הפוקוס לבלוק שהפאנל תיאר.
    if (focusInPanel && block && block.isConnected) {
      try {
        block.focus();
      } catch (e) {
        /* לא נורא */
      }
    }
  }

  /**
   * קו מתאר בצבע הקורס סביב הבלוק שפרטיו פתוחים — ורק סביבו — ו-aria-current
   * עליו, כדי שגם מי שאינו רואה את הקו יידע איזה בלוק הפאנל מתאר.
   */
  function markSelectedBlock() {
    if (!ui.grid) return;
    var blocks = lessonButtons();
    for (var i = 0; i < blocks.length; i++) {
      var on = blocks[i] === runtime.detailEl;
      setClass(blocks[i], "is-selected", on);
      if (on) blocks[i].setAttribute("aria-current", "true");
      else blocks[i].removeAttribute("aria-current");
    }
  }

  /** בלוקי הרשת וכפתורי רשימת הימים — שתי התצוגות של אותם שיעורים. */
  function lessonButtons() {
    var out = [].slice.call(ui.grid ? ui.grid.querySelectorAll(".ev") : []);
    return out.concat([].slice.call(ui.dayList ? ui.dayList.querySelectorAll(".dl-lesson") : []));
  }

  /** אחרי כל ציור: השיעור שנבחר נפתח שוב בחלופה הנוכחית, או נסגר. */
  function syncMeetingDetail() {
    var block = runtime.detailEl;
    if (!block) return;
    var shown = (ui.grid && ui.grid.contains(block)) || (ui.dayList && ui.dayList.contains(block));
    if (block.isConnected && shown && block._open) block._open();
    else closeMeetingDetail();
  }

  /* --- תנועה בין חלופות (DESIGN.md, "Results page", 6) ---------------- */

  //: ‏550ms, ‏cubic-bezier(.2,.8,.2,1) — DESIGN.md, פריט 6.
  var MOVE_MS = 550;
  var MOVE_EASING = "cubic-bezier(.2,.8,.2,1)";
  //: מזהה האנימציות של התנועה, כדי לא לבלבל אותן עם מעברי הצבע של הבלוק.
  var MOVE_ID = "ev-move";

  /** מיקום כל בלוק ביחס לרשת, לפי האלמנט עצמו. */
  function blockRects(root) {
    var out = new Map();
    if (!root) return out;
    var base = root.getBoundingClientRect();
    var blocks = root.querySelectorAll(".ev");
    for (var i = 0; i < blocks.length; i++) {
      var r = blocks[i].getBoundingClientRect();
      out.set(blocks[i], {
        left: r.left - base.left,
        right: r.right - base.left,
        top: r.top - base.top,
        width: r.width,
        height: r.height,
      });
    }
    return out;
  }

  /** התנועות שרצות עכשיו ברשת. */
  function moveAnimations(root) {
    var out = [];
    if (!root) return out;
    var blocks = root.querySelectorAll(".ev");
    for (var i = 0; i < blocks.length; i++) {
      if (typeof blocks[i].getAnimations !== "function") continue;
      blocks[i].getAnimations().forEach(function (a) {
        if (a.id === MOVE_ID) out.push(a);
      });
    }
    return out;
  }

  /**
   * עוצר תנועה שעוד רצה. נקרא **אחרי** שהמיקומים נמדדו — אז "לפני" הוא המקום
   * שבו הבלוק נראה באמצע הדרך — ולפני שהפריסה החדשה נמדדת, כדי שהיא תימדד
   * בלי הגובה והרוחב שהתנועה הקודמת עוד מחזיקה. בלי זה החלפה שנייה בתוך
   * ‏550ms קפצה בהתחלה ונצמדה בסוף.
   */
  function cancelMoves(root) {
    moveAnimations(root).forEach(function (a) {
      a.cancel();
    });
  }

  /**
   * ‏FLIP: כל בלוק כבר במקומו החדש, ומונפש מהמקום הקודם אליו. מיקום ברשת
   * ‏grid אינו מונפש בעצמו, ולכן התנועה היא translate, והגובה והרוחב מונפשים
   * במפורש — לא scale, שהיה מעוות את הטקסט באמצע התנועה.
   *
   * ‏בלוק עם רוחב מפורש נצמד לצד ההתחלה של התא — ימין ב-RTL — ולכן ההיסט
   * האופקי נמדד מהקצה הימני: ברגע 0 הבלוק ברוחבו הקודם, וקצהו הימני חייב
   * לשבת בדיוק היכן שהיה.
   *
   * ‏בזמן התנועה הגובה של הבלוקים מוחזק, ולכן sizeGrid() אינו מודד אז — הוא
   * מחכה שהתנועה תנחת (ראו שם).
   *
   * ‏prefers-reduced-motion: בלי תנועה בכלל — הבלוקים פשוט במקומם החדש.
   */
  function playMoves(root, before) {
    if (!root || !before) return;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var rtl = getComputedStyle(root).direction === "rtl";
    var now = blockRects(root);
    now.forEach(function (to, b) {
      var from = before.get(b);
      if (!from || typeof b.animate !== "function") return;
      var dx = rtl ? from.right - to.right : from.left - to.left;
      var dy = from.top - to.top;
      if (
        Math.abs(dx) < 0.5 &&
        Math.abs(dy) < 0.5 &&
        Math.abs(from.width - to.width) < 0.5 &&
        Math.abs(from.height - to.height) < 0.5
      ) {
        return;
      }
      var anim = b.animate(
        [
          {
            transform: "translate(" + dx + "px, " + dy + "px)",
            width: from.width + "px",
            height: from.height + "px",
          },
          { transform: "none", width: to.width + "px", height: to.height + "px" },
        ],
        { duration: MOVE_MS, easing: MOVE_EASING }
      );
      anim.id = MOVE_ID;
    });
  }

  /* --- רגע הנחיתה (DESIGN.md, "Scroll behaviour", 6) ------------------- */

  //: ‏≈70ms בין בלוק לבלוק, 500ms לכל אחד.
  var LAND_STAGGER_MS = 70;
  var LAND_MS = 500;
  var LAND_ID = "ev-land";

  /**
   * ‏הבלוקים נחשפים בזה אחר זה, לפי יום ואז לפי שעה: ‏clip-path נפתח מלמעלה
   * ‏למטה. ‏fill: backwards — בלוק שתורו עוד לא הגיע ממתין סגור ולא מופיע
   * ‏לפני זמנו.
   *
   * ‏לא transform ולא opacity: הזזה הייתה משנה את המלבן של הבלוק במשך ~2
   * ‏שניות, וכל מדידה בזמן הזה — ‏FLIP של החלפת חלופה, פרטי השיעור, ההתאמה
   * ‏למסך — הייתה רואה בלוק במקום הלא נכון; ושקיפות היא בדיוק מה ש-
   * ‏tests/test_no_opacity_on_text.py אוסר על טקסט. ‏clip-path אינו משנה את
   * ‏המלבן ואינו מחוויר דבר — הוא רק מסתיר את מה שעוד לא נחשף.
   * ‏prefers-reduced-motion: בלי נחיתה — הבלוקים פשוט במקומם.
   */
  function playLanding(root, only) {
    if (!root || reducedMotion()) return;
    var blocks = Array.prototype.slice.call(root.querySelectorAll(".ev"));
    // ‏‎only‎: רק הבלוקים החדשים נוחתים (אחרי "הוספת יום"); השאר זזים.
    if (only) blocks = blocks.filter(only);
    var at = function (b, prop) {
      return parseInt(b.style[prop], 10) || 0;
    };
    blocks.sort(function (a, b) {
      return at(a, "gridColumnStart") - at(b, "gridColumnStart") ||
        at(a, "gridRowStart") - at(b, "gridRowStart");
    });
    blocks.forEach(function (b, i) {
      if (typeof b.animate !== "function") return;
      var anim = b.animate(
        [{ clipPath: "inset(0 0 100% 0)" }, { clipPath: "inset(0 0 0 0)" }],
        { duration: LAND_MS, delay: i * LAND_STAGGER_MS, easing: MOVE_EASING, fill: "backwards" }
      );
      anim.id = LAND_ID;
    });
  }

  function cancelLanding(root) {
    if (!root) return;
    var blocks = root.querySelectorAll(".ev");
    for (var i = 0; i < blocks.length; i++) {
      if (typeof blocks[i].getAnimations !== "function") continue;
      blocks[i].getAnimations().forEach(function (a) {
        if (a.id === LAND_ID) a.finish();
      });
    }
  }

  /* --- המקרא: הדגשת קורס (DESIGN.md, "Results page", 7) ---------------- */

  /**
   * ריחוף מעל שבב (או פוקוס עליו) מאפיר את הבלוקים של כל שאר הקורסים —
   * בצבע, לא ב-opacity: מילוי ומסגרת בטוקנים ניטרליים וטקסט ב-‎--mut‎,
   * כמו קבוצה מעומעמת בשלב המרצים. לחיצה — ובטלפון, הקשה — קובעת את אותו
   * מצב, ולחיצה נוספת מנקה (aria-pressed על השבב).
   */
  function applyLegendFocus() {
    var list = schedules();
    var sch = activeSchedule();
    var codes = Object.create(null);
    if (sch) {
      pickList(sch, ["picks"], null).forEach(function (p) {
        codes[txt(p.code)] = true;
      });
    }
    // קורס שאינו במערכת הזו אינו יכול להישאר מודגש.
    if (runtime.legendPinned && (!list.length || !codes[runtime.legendPinned])) {
      runtime.legendPinned = "";
    }
    var focus = runtime.legendHover || runtime.legendPinned;
    if (ui.grid) {
      var blocks = lessonButtons();
      for (var i = 0; i < blocks.length; i++) {
        setClass(blocks[i], "is-muted", !!focus && blocks[i].dataset.code !== focus);
      }
    }
    if (ui.legend) {
      var chips = ui.legend.querySelectorAll(".legend-chip[data-code]");
      for (var j = 0; j < chips.length; j++) {
        chips[j].setAttribute(
          "aria-pressed",
          runtime.legendPinned === chips[j].dataset.code ? "true" : "false"
        );
      }
    }
  }

  function legendHandlers(code) {
    var pointer = "";
    var hover = function (on) {
      return function () {
        runtime.legendHover = on ? code : runtime.legendHover === code ? "" : runtime.legendHover;
        applyLegendFocus();
      };
    };
    return {
      pointerdown: function (ev) {
        pointer = ev.pointerType || "";
      },
      mouseenter: hover(true),
      mouseleave: hover(false),
      focus: hover(true),
      blur: hover(false),
      click: function () {
        runtime.legendPinned = runtime.legendPinned === code ? "" : code;
        // ‏בהקשה אין mouseleave שינקה את הריחוף, ולכן אחרי הקשה הריחוף מתאפס
        // וההקשה לבדה קובעת. עם עכבר המצביע עדיין מעל השבב, והריחוף נשאר.
        if (pointer !== "mouse") runtime.legendHover = "";
        pointer = "";
        applyLegendFocus();
      },
    };
  }

  /* --- שלב 3: מה מבדיל בין המערכות ---------------------------------- */

  /**
   * העובדות שמשוות ביניהן. כל מה שאחריו נגזר מכאן, כדי שהטבלה, התוויות
   * וההחלטה "האם יש בכלל הבדל" יסתמכו על אותה רשימה בדיוק.
   */
  function scheduleFacts(sch) {
    var finish = lastFinishOf(sch);
    var credits = scheduleCredits(sch);
    return {
      days: num(sch && sch.days_count, 0),
      finish: finish === null ? 0 : finish,
      gaps: num(sch && sch.gap_minutes, 0),
      credits: num(credits && credits.total, 0),
      lecturers: num(sch && sch.lecturer_hits, 0),
      lecturerTotal: num(sch && sch.lecturer_total, 0),
    };
  }

  /** ‏{"61756|תרגול": "271060310/1", …} — הקבוצות שנבחרו בפועל. */
  function schedulePicks(sch) {
    var map = Object.create(null);
    pickList(sch, ["picks"], null).forEach(function (p) {
      map[txt(p.code) + "|" + txt(p.kind)] = txt(p.group_id);
    });
    return map;
  }

  /** באילו רכיבים שתי מערכות בחרו קבוצה אחרת. */
  function pickDiff(a, b) {
    var pa = schedulePicks(a);
    var pb = schedulePicks(b);
    var keys = uniq(Object.keys(pa).concat(Object.keys(pb)));
    return keys
      .filter(function (k) {
        return pa[k] !== pb[k];
      })
      .map(function (k) {
        return { code: k.split("|")[0], kind: k.split("|")[1] || "" };
      });
  }

  /**
   * תווית שמבדילה כל מערכת מהאחרות — **נגזרת ממה שבאמת שונה**, ולא
   * מרשימה קבועה.
   *
   * הסדר: קודם מחפשים עובדה שבה המערכת הזאת טובה מכולן ויחידה בכך. אם
   * אין — ואם מספר הימים בכלל משתנה בין המערכות — אומרים כמה ימים היא.
   * ואם היא זהה לגמרי לאחרת בכל העובדות, זה מה שנאמר, יחד עם מה שכן
   * שונה ביניהן (קבוצת תרגול אחת, למשל). להמציא הבדל שאינו קיים גרוע
   * מלהודות שאין.
   */
  function differentiators(list) {
    var facts = list.map(scheduleFacts);

    function uniqueBest(key, better) {
      var best = null;
      facts.forEach(function (f) {
        if (best === null || better(f[key], best)) best = f[key];
      });
      var holders = [];
      facts.forEach(function (f, i) {
        if (f[key] === best) holders.push(i);
      });
      return holders.length === 1 ? holders[0] : -1;
    }

    var lower = function (v, best) {
      return v < best;
    };
    var higher = function (v, best) {
      return v > best;
    };

    var labels = list.map(function () {
      return "";
    });
    var claim = function (idx, text) {
      if (idx >= 0 && !labels[idx]) labels[idx] = text;
    };

    // כל המרצים המועדפים — החזק ביותר, כי הוא בקשה מפורשת של הסטודנט/ית.
    facts.forEach(function (f, i) {
      if (f.lecturerTotal > 0 && f.lecturers === f.lecturerTotal) {
        var others = facts.filter(function (g, j) {
          return j !== i && g.lecturers === g.lecturerTotal;
        });
        if (!others.length) claim(i, T("app.compare.allLecturers"));
      }
    });
    claim(uniqueBest("lecturers", higher), T("app.compare.mostLecturers"));
    claim(uniqueBest("days", lower), T("app.compare.bestDays"));
    claim(uniqueBest("finish", lower), T("app.compare.bestFinish"));
    claim(uniqueBest("gaps", lower), T("app.compare.bestGaps"));

    // ‏**קודם** התאומות. מערכת שזהה לקודמת בכל העובדות אינה "4 ימי
    // לימוד" — זו תווית שגם הקודמת נושאת, ושתי לשוניות עם אותו טקסט הן
    // בדיוק חוסר ההבחנה שהשלב הזה בא לתקן. אומרים שהיא דומה, ומה כן שונה.
    facts.forEach(function (f, i) {
      if (labels[i]) return;
      var twin = -1;
      for (var j = 0; j < i; j++) {
        if (sameFacts(facts[j], f)) {
          twin = j;
          break;
        }
      }
      if (twin === -1) return;
      var diff = pickDiff(list[twin], list[i]);
      if (!diff.length) {
        labels[i] = Tf("app.compare.identical", { n: twin + 1 });
      } else if (diff.length === 1) {
        labels[i] = Tf("app.compare.sameAs", {
          n: twin + 1,
          kind: diff[0].kind || T("app.compare.rowSchedule"),
        });
      } else {
        labels[i] = Tf("app.compare.sameAsMany", {
          n: twin + 1,
          count: diff.length,
        });
      }
    });

    // ומה שנשאר: אם מספר הימים בכלל משתנה בין המערכות, הוא ההבדל
    // הקריא ביותר. אחרת — ההתאמה הגבוהה ביותר, או מספר הימים כגיבוי.
    // ‏"הגבוהה ביותר" היא **המקום בסדר**, לא אחוז (2026-10-09): ‏``list`` מגיע
    // כאן תמיד בסדר השרת, ומקום 0 הוא הראשונה בסדר העדיפויות.
    var daysVary =
      uniq(
        facts.map(function (f) {
          return f.days;
        })
      ).length > 1;
    facts.forEach(function (f, i) {
      if (labels[i]) return;
      if (daysVary) {
        labels[i] = Tf("app.compare.daysLabel", { days: f.days });
      } else if (i === 0) {
        labels[i] = T("app.compare.bestOverall");
      } else {
        labels[i] = Tf("app.compare.daysLabel", { days: f.days });
      }
    });
    return labels;
  }

  function sameFacts(a, b) {
    return (
      a.days === b.days &&
      a.finish === b.finish &&
      a.gaps === b.gaps &&
      a.credits === b.credits &&
      a.lecturers === b.lecturers
    );
  }

  /* --- שלב 5: התאמה, קנסות ומרצים -------------------------------- */

  /**
   * רכיבי הניקוד ששוללים נקודות, מהמשפיע ביותר ומטה. אלה רק החורים, הסיום
   * המאוחר, אורך היום והחפיפות — ימי הלימוד והמרצים אינם נקודות מאז
   * 2026-10-09, והם באים מ-``days_over_target`` ומ-``lecturer_misses``.
   */
  function penaltyList(sch) {
    var breakdown = (sch && sch.breakdown) || {};
    var rows = [];
    Object.keys(breakdown).forEach(function (key) {
      var value = num(breakdown[key], 0);
      if (value >= 0) return; // בונוס אינו קנס
      rows.push({ key: key, value: value, size: Math.abs(value) });
    });
    rows.sort(function (a, b) {
      return b.size - a.size;
    });
    return rows;
  }

  /**
   * המרצים בדירוג 1 שאינם במערכת הזו, כפי שהשרת החזיר אותם
   * ‏(``lecturer_misses``: ‏{code, kind, name}) — "X (תרגול)", בלי כפילויות.
   * השרת סופר באותו כלל את ``lecturer_hits``, ולכן השבב והמשפט לא יכולים
   * לסתור זה את זה.
   */
  function missingLecturers(sch) {
    return uniq(
      pickList(sch || {}, ["lecturer_misses"], null).map(function (m) {
        return Tf("app.schedule.lostLecturer", { name: txt(m.name), kind: txt(m.kind) });
      })
    );
  }

  /** ‏scheduler._norm_name: רווחים מצטמצמים לאחד, ובלי הבדל רישיות. */
  function normLecturer(name) {
    return txt(name).split(/\s+/).filter(Boolean).join(" ").toLowerCase();
  }

  /* --- שלב 5: המערכת ------------------------------------------------- */

  function renderScheduleStep() {
    var s = runtime.solve;
    var list = schedules();
    var feasible = s ? num(s.feasible_count, list.length) : null;
    var noTimes = noTimesCase();
    var infeasible = !!s && list.length === 0 && !solveTimedOut() && !noTimes;

    // אותן תוויות משמשות את כרטיסי החלופות ואת שורת הכותרת של ההדפסה:
    // הנייר צריך לומר איזו מערכת זו באותן מילים שבהן היא נבחרה.
    var tabLabels = differentiators(list);

    // ‏החלופות: שורת כותרת וכרטיסים (DESIGN.md, "Results page", 2–3). הן
    // מחליפות את הלשוניות ואת טבלת "מה ההבדל?" (שלב 6, 2026-10-01).
    renderAlternatives(list, tabLabels);

    var sch = activeSchedule();
    // ‏SPEC_V2 §2: חפיפה מכוונת אף פעם לא עוברת בשקט. היא מדווחת מעל הרשת,
    // ומסומנת גם בתוך הרשת עצמה.
    var soft = sch ? softConflictInfo(sch) : null;
    renderSoftConflicts(soft);
    renderOverlapAsk(soft);

    // ‏התשובה שאחרי "הוספת יום" (או אחרי הביטול שלו) הגיעה: הגלולה של המרצים
    // ‏קופצת כשהם חזרו, והרשת זזה למטה (dayBefore).
    var dayMove = runtime.dayMotion;
    var dayArrived = !!dayMove && !!s && s !== dayMove.from && !runtime.solveBusy;
    if (dayArrived) {
      runtime.dayMotion = null;
      if (sch && num(sch.lecturer_hits, 0) > dayMove.hits) runtime.hitsPop = { at: Date.now() };
    }

    // ‏שבבי הנתונים, ומתחתם מה פחות טוב במערכת (DESIGN.md, "Results page", 4).
    if (ui.summary) {
      rebuild(ui.summary, function (box) {
        if (sch) buildStats(box, sch, list);
      });
    }

    // ‏המקרא, ומתחתיו קורס שאין לו מועד קבוע. לקורס כזה אין בלוק ברשת,
    // ולכן אין לו מקום במקרא — שבב בצבע שאינו צובע דבר — והוא נאמר בשורה
    // משלו מתחת (DESIGN.md, "Results page", 5).
    var unscheduled = sch ? unscheduledCourses(sch) : [];
    if (ui.legend) {
      rebuild(ui.legend, function (box) {
        buildLegend(box, sch, {
          interactive: true,
          skip: unscheduled.map(function (u) {
            return u.code;
          }),
        });
      });
    }
    // ‏סמסטר דליל ומערכת שחלק מרכיביה בלי מועד: שורה אחת מעל הרשת שאומרת
    // ‏שהיא חלקית. היא מצטרפת לשורת "ללא מועד קבוע" ואינה מחליפה אותה — שם
    // ‏נאמר אילו רכיבים, כמה נ"ז ואיזו קבוצה מלאה.
    var partial = partialTimes(unscheduled);
    if (ui.partialTimes) {
      setText(ui.partialTimes, partial ? T("app.noTimes.partialSchedule") : "");
      setHidden(ui.partialTimes, !partial);
    }
    if (ui.unscheduled) {
      renderUnscheduled(ui.unscheduled, unscheduled);
      setHidden(ui.unscheduled, !unscheduled.length);
    }

    // ‏הרשת. הבלוקים נשמרים בין ציורים לפי מפתח שיעור, וכשמחליפים חלופה
    // הם זזים מהמקום הקודם אל החדש (DESIGN.md, "Results page", 6). רק החלפת
    // חלופה מאותה תשובה של השרת זזה; חישוב חדש מצייר במקום.
    var shownIdx = clamp(state.activeSchedule, 0, Math.max(0, list.length - 1));
    // ‏מתחת ל-1000px הרשת אינה על המסך, ורשימת הימים מתחלפת בלי תנועה:
    // ‏התנועה והנחיתה שייכות לרשת בלבד (DESIGN.md, "Results page", 5).
    var listMode = isListMode();
    // ‏התשובה שאחרי "הוספת יום" (או אחרי הביטול שלו): גם היא זזה, כמו החלפת חלופה,
    // ‏והבלוק החדש — שאין לו "לפני" — נוחת לבדו. מתחת ל-1000px רק הגלולה קופצת.
    var dayBefore = dayArrived && !listMode && sch ? dayMove.before : null;
    var switching =
      !listMode && !!sch && runtime.gridShown.solve === s && runtime.gridShown.idx !== shownIdx;
    if (dayBefore) {
      cancelLanding(ui.grid);
      cancelMoves(ui.grid);
    }
    // ‏נחיתה שעוד רצה מסתיימת מיד: בלוק חשוף למחצה אינו נקודת מוצא לתנועה.
    if (switching) cancelLanding(ui.grid);
    var before = switching ? blockRects(ui.grid) : null;
    if (switching) cancelMoves(ui.grid);
    if (ui.grid) {
      if (sch) buildGrid(ui.grid, sch, soft, { persist: true });
      else clear(ui.grid);
    }
    // ‏רגע הנחיתה (Scroll behaviour, 6): פעם אחת לכל בנייה — תשובה חדשה של
    // ‏השרת אחרי טעינה, אחרי "בנה מערכות" או אחרי שלא הייתה מערכת. לא בהחלפת
    // ‏חלופה (שזזה), ולא בעדכון חי של מערכת שכבר מוצגת.
    if (!sch) {
      runtime.landPending = true;
    } else if (runtime.landPending && runtime.gridShown.solve !== s) {
      runtime.landPending = false;
      if (!listMode) playLanding(ui.grid);
    }
    runtime.gridShown = { solve: s, idx: sch ? shownIdx : -1 };
    setHidden(ui.gridScroll, !sch);
    renderDayList(sch, soft, shownIdx);
    renderPlaceholderWeek();
    applyLegendFocus();
    syncMeetingDetail();
    if (before) {
      // ‏הגובה נמדד כאן ולא בפריים הבא: התנועה צריכה לנחות על המקום הסופי,
      // והגובה שנגזר מהתוכן יכול להשתנות בין חלופות.
      sizeGrids();
      playMoves(ui.grid, before);
    } else if (dayBefore) {
      sizeGrids();
      playMoves(ui.grid, dayBefore);
      playLanding(ui.grid, function (b) {
        return !dayBefore.has(b);
      });
    }
    // ‏גובה השעה נמדד אחרי הפריסה, לא כאן. ראו sizeGrid().
    requestGridSizing();

    // שורת הכותרת של הדף המודפס. מוסתרת על המסך, ולכן היא נבנית תמיד
    // ואינה תלויה במצב כלשהו — הדפסה יכולה להתחיל בכל רגע.
    if (ui.printHead) {
      var idx = num(state.activeSchedule, 0);
      ui.printHead.textContent = sch
        ? Tf("app.grid.printHead", {
            name: Tf("app.schedule.tabLabel", {
              n: idx + 1,
              label: tabLabels[idx] || "",
            }),
            date: todayLabel(),
          })
        : "";
    }

    // ‏השכבה פתוחה והמערכת צוירה מחדש (חישוב חי): היא מציגה את מה שנבחר עכשיו.
    if (sheetOpen()) renderSheet();

    // ‏אין מועדים: הודעה אחת במקום שבועות ריקים, ולא "אין מערכת אפשרית" —
    // ‏הבחירות תקינות, רק הידיעון עוד לא פרסם ימים ושעות.
    if (ui.noTimesEmpty) {
      setHidden(ui.noTimesEmpty, !noTimes);
      setText(ui.noTimesEmptySub, noTimes ? noTimesBody(noTimes) : "");
    }

    // אין פתרון
    if (ui.empty) {
      setHidden(ui.empty, !infeasible);
      if (infeasible) {
        if (ui.reasons) {
          rebuild(ui.reasons, function (box) {
            var reasons = pickList(s, ["reasons"], null);
            if (!reasons.length) {
              box.appendChild(
                el("li", { text: T("app.schedule.noReasons") })
              );
            }
            // ‏הסיבות מסבירות את העבר; ההצעות שמעליהן הן מה שעושים. לכן
            // כולן מאחורי "פרטים", סגור — הזוג החוסם ושעות החפיפה זמינים
            // למי שרוצה, ולא דוחקים את הפעולה (2026-11-09).
            var texts = reasons.map(function (r) {
              return txt(typeof r === "object" ? r.text || r.reason : r);
            });
            if (texts.length) {
              var more = el("details", { class: "reasons-more" }, [
                el("summary", { text: T("app.schedule.details") }),
                el(
                  "ul",
                  { class: "reasons" },
                  texts.map(function (t) {
                    return el("li", { text: t });
                  })
                ),
              ]);
              box.appendChild(el("li", { class: "reasons-more-wrap" }, [more]));
            }
          });
        }
        renderRelaxations(s);
        renderRelaxUndo();
        if (ui.suggestions) {
          rebuild(ui.suggestions, function (box) {
            var swaps = pickList(s, ["swaps"], null);
            pickList(s, ["suggestions"], null).forEach(function (r) {
              var text = txt(typeof r === "object" ? r.text || r.tip : r);
              // ‏הצעת החלפה מגיעה גם כמחרוזת (לשורת הפקודה) וגם כרשומה ב-
              // ‏``swaps``; כאן היא מצוירת מהרשומה, עם כפתור.
              var swap = swaps.filter(function (sw) {
                return txt(sw && sw.text) === text;
              })[0];
              box.appendChild(swap ? swapSuggestion(swap) : el("li", { text: text }));
            });
          });
        }
      }
    }

    // הערה מתחת לרשת
    if (ui.scheduleNote) {
      var note = "";
      if (!state.codes.length) {
        note = T("app.schedule.noteNoCourses");
      } else if (runtime.solveBusy && !s) {
        note = T("app.schedule.noteSolving");
      } else if (runtime.solveRateLimited) {
        // ‏לא "החישוב נכשל": הוא ממתין, והנוסח אומר זאת בעצמו.
        note = runtime.solveError;
      } else if (runtime.solveError) {
        note = Tf("app.schedule.noteFailed", { error: runtime.solveError });
      }
      // ‏"מוצגות 5 המערכות המובילות" הוסר (2026-10-01): שורת הכותרת של
      // החלופות כבר אומרת "5 מערכות מובילות".
      // חישוב שרץ מקבל כפתור עצירה לידו. מסך שאי אפשר לצאת ממנו הוא
      // מסך נעול, גם אם ההמתנה קצרה ברוב המקרים.
      rebuild(ui.scheduleNote, function (box) {
        if (note) box.appendChild(el("span", { class: "note-text", text: note }));
        if (runtime.solveBusy) {
          box.appendChild(
            el("button", {
              class: "btn btn-ghost btn-sm",
              attrs: {
                type: "button",
                title: T("app.schedule.solvingCancelTitle"),
              },
              data: { fk: "solve-cancel" },
              text: T("app.schedule.solvingCancel"),
              on: { click: cancelSolve },
            })
          );
        } else if (runtime.solveError) {
          // שגיאה מגיעה עם דרך החוצה, לא רק עם תיאור.
          box.appendChild(
            el("button", {
              class: "btn btn-outline btn-sm",
              attrs: { type: "button" },
              data: { fk: "solve-retry" },
              text: T("app.errors.retry"),
              on: {
                click: function () {
                  runtime.solveError = null;
                  runtime.solveRateLimited = false;
                  scheduleSolve(0);
                },
              },
            })
          );
        }
      });
    }
  }

  /**
   * שבבי הנתונים של המערכת שנבחרה, ומתחתם משפט אחד: מה פחות טוב במערכת הזו.
   *
   * ‏DESIGN.md, "Results page", פריט 4 (2026-09-30; ההתאמה — 2026-10-09).
   * הימים ואותיותיהם, שעת הסיום, זמן ההמתנה, הנ"ז (כולל קורסים בלי נתון),
   * כל קנס ומה שהוא מודד, מי מהמרצים המועדפים חסר, וכמה מהם נכנסו.
   *
   * ‏**אין אחוז התאמה** (2026-10-09). הסדר הוא לפי עדיפות — ימים, מרצים,
   * חפיפות, ורק אז הניקוד — ולכן אחוז מהניקוד היה יכול להציב חלופה נמוכה
   * מעל גבוהה. "ההתאמה הגבוהה ביותר" נאמר רק על הראשונה בסדר השרת, ולשאר
   * אין שבב התאמה.
   *
   * ‏הסדר קבוע: (התאמה,) ימים, סיום, חלונות, נ"ז — ואחריהם, כשיש העדפות
   * מרצים, כמה מהם נכנסו.
   */
  function buildStats(box, sch, list) {
    var idx = clamp(state.activeSchedule, 0, Math.max(0, list.length - 1));
    var missing = num(sch.lecturer_total, 0) > 0 ? missingLecturers(sch) : [];
    var hits = Tf("app.schedule.lecturersHits", {
      hits: num(sch.lecturer_hits, 0),
      total: num(sch.lecturer_total, 0),
    });

    var pills = el("div", {
      class: "stat-pills",
      attrs: { role: "list", "aria-label": T("app.schedule.statsLabel") },
    });
    var add = function (key, kids, title) {
      pills.appendChild(
        el(
          "span",
          {
            class: "stat-pill" + (key === "fit" ? " fit" : ""),
            attrs: { role: "listitem", title: title },
            data: { stat: key },
          },
          kids
        )
      );
    };

    // ‏1. ההתאמה — רק לראשונה בסדר השרת, ובלי מספר.
    if (idx === 0) {
      add(
        "fit",
        [
          el("strong", { class: "fit-value fit-value--best", text: T("app.compare.bestOverall") }),
          DEBUG
            ? el("span", {
                class: "fit-note ltr",
                text: Tf("app.schedule.rawScore", { score: fmtNumber(sch.score) }),
              })
            : null,
        ],
        T("app.schedule.fitBestTitle")
      );
    }

    // ‏2. ימים, עם האותיות — "4 ימים" לבד אינו אומר אם יום ו׳ פנוי.
    var days = Array.isArray(sch.days)
      ? sch.days.slice()
      : uniq(
          scheduleMeetings(sch).map(function (m) {
            return m.day;
          })
        );
    days.sort(function (a, b) {
      return a - b;
    });
    var dayCount = num(sch.days_count, days.length);
    if (dayCount > 0) {
      var letters = days.map(dayLetter).join(" ");
      add("days", [
        el("span", {
          text: dayCount === 1
            ? Tf("app.schedule.pillDaysOne", { letters: letters })
            : Tf("app.schedule.pillDays", { n: dayCount, letters: letters }),
        }),
      ]);
    }

    // 3. שעת הסיום.
    var finish = lastFinishOf(sch);
    if (finish !== null) {
      add("finish", [
        el("span", { text: Tf("app.schedule.pillFinish", { time: fmtTime(finish) }) }),
      ]);
    }

    // 4. החלונות — ובלי חלונות, זה מה שנאמר, ולא "0:00 שעות".
    var gaps = Math.round(num(sch.gap_minutes, 0));
    add("gaps", [
      el("span", {
        text: gaps > 0
          ? Tf("app.schedule.pillGaps", { duration: fmtDuration(gaps) })
          : T("app.schedule.pillNoGaps"),
      }),
    ]);

    // ‏5. נ"ז — כולל כמה קורסים בלי נתון, כמו בכל סכום אחר באתר.
    add("credits", [
      el("span", { text: creditsText(scheduleCredits(sch), { unit: true, short: true }) }),
    ]);
    // ‏6. כמה מהמרצים המועדפים נכנסו — רק כשיש העדפות, ותמיד גלוי: בטלפון
    // אין תווית הצפה, ו-"3 מתוך 3" הוא מידע גם כששום דבר לא חסר.
    if (num(sch.lecturer_total, 0) > 0) {
      add("lecturers", [el("span", { text: hits })]);
      // ‏אחרי "הוספת יום" המרצים חזרו: אותה קפיצה כמו דירוג שזה עתה ניתן. ציור
      // ‏חוזר באמצע ממשיך אותה מאיפה שהייתה, כמו בעיגול הדירוג.
      var pop = runtime.hitsPop;
      var age = pop ? Date.now() - pop.at : Infinity;
      if (age < 250) {
        pills.lastChild.classList.add("is-pop");
        pills.lastChild.style.animationDelay = -age + "ms";
      }
    }
    box.appendChild(pills);

    // ---- מה פחות טוב במערכת הזו: משפט אחד, בסדר העדיפויות ----
    // ‏במילים של הסטודנט/ית ולא במונחי הניקוד (DESIGN.md, פריט 4, 2026-10-01):
    // ‏"מסתיימת מאוחר" ולא "סיום מאוחר". הסדר (2026-10-09) הוא סדר ההכרעה:
    // ימים מעל היעד, המרצים, החפיפות, ורק אז חלונות, סיום מאוחר ואורך היום
    // — מהמשפיע ביותר ומטה. רכיב שמוצג כאפס בכל החלופות אינו אומר דבר,
    // ולכן הוא לא נמנה. מה שכל רכיב מודד בתווית ההצפה.
    var penalties = penaltyList(sch).filter(function (row) {
      return !breakdownAlwaysZero(list, row.key);
    });
    var items = [];
    if (num(sch.days_over_target, 0) > 0) {
      items.push({
        key: "days",
        text: T("app.schedule.lost.days"),
        title: T("app.score.explain.days", ""),
      });
    }
    // ‏המרצים המועדפים שלא נכנסו, בשמם ובסוג: לפי השם מחליטים אם לוותר.
    // ‏כשידוע למה (יום נוסף, או דירוג מת) הם נאמרים בשורה משלהם מעל, עם
    // ‏"הוספת יום" — ולא כאן, כדי שלא ייאמרו פעמיים (2026-10-27).
    var dayLine = missing.length ? dayLineFor(sch) : null;
    if (missing.length && !dayLine) {
      items.push({
        key: "lecturer",
        text: Tf(missing.length === 1 ? "app.schedule.lost.lecturer" : "app.schedule.lost.lecturers", {
          names: missing.join(", "),
        }),
        title: T("app.score.explain.lecturer", ""),
      });
    }
    penalties
      .filter(function (row) {
        return row.key === "soft_conflict";
      })
      .concat(
        penalties.filter(function (row) {
          return row.key !== "soft_conflict";
        })
      )
      .forEach(function (row) {
        items.push({
          key: row.key,
          text: T("app.schedule.lost." + row.key, T("app.score.breakdown." + row.key, row.key)),
          title: T("app.score.explain." + row.key, ""),
        });
      });
    // ‏הראשון ברשימה הוא מה שהכריע — אותה תווית הצפה כמו קודם.
    if (items.length) {
      items[0].title =
        Tf("app.schedule.topPenalty", { label: items[0].text }) +
        (items[0].title ? "\n" + items[0].title : "");
    }
    appendDayUndo(box);
    if (dayLine) appendDayLine(box, dayLine, missing);
    if (!items.length) {
      appendFullGroupsLine(box, sch);
      return;
    }

    // ‏הנוסח נשמר שלם ב-JSON, ו-{list} מוחלף כאן ברשימה שכל פריט בה נושא
    // את ההסבר שלו — אותה טכניקה כמו {author} בשורת התחתית.
    var parts = String(T("app.schedule.penaltiesLine")).split("{list}");
    var line = el("p", { class: "fit-lost" });
    line.appendChild(document.createTextNode(parts[0] || ""));
    items.forEach(function (item, i) {
      if (i) line.appendChild(document.createTextNode(", "));
      line.appendChild(
        el("span", {
          class: "fit-lost-item",
          attrs: { title: item.title },
          data: { penalty: item.key },
          text: item.text,
        })
      );
    });
    line.appendChild(document.createTextNode(parts[1] || ""));
    box.appendChild(line);
    appendFullGroupsLine(box, sch);
  }

  /* --- "הוספת יום": המרצה שדירגת עולה יום (2026-10-27) ------------------- */

  /**
   * ‏למה מרצה בדירוג 1 חסר במערכת הזו, ומה עושים — או null כשלא ידוע.
   *
   * ‏‎first_choices_days‎ (‏N) הוא מספר הימים הקטן ביותר של מערכת שבה כל סוג
   * מדורג מקבל את המרצה הראשון שלו. ביעד N המערכת הראשונה היא כזו, מכוח הסדר
   * עצמו (ימים מעל היעד, ואז המרצים). לכן הכפתור מוצג רק כשהחלופה הזו בפחות
   * ימים מ-N, וכשהיעד עוד מתחת ל-N — אחרת "להעלות ל-N" לא היה משנה דבר.
   * הלחיצה נוחתת תמיד על הראשונה.
   *
   * ‏בלי N ודירוג שכל קבוצותיו מתות (דירוג ישן, אחרי שנוסף קורס או נחסם
   * חלון): השורה בלי כפתור, "לא משאיר מערכת אפשרית". בלי N מכל סיבה אחרת —
   * ‏null, והמרצים נשארים בשורת "מה פחות טוב" כמו קודם.
   */
  function dayLineFor(sch) {
    var s = runtime.solve;
    var misses = pickList(sch || {}, ["lecturer_misses"], null);
    if (!s || !misses.length) return null;
    var names = uniq(
      misses.map(function (m) {
        return txt(m.name);
      })
    );
    var N = num(s.first_choices_days, null);
    var days = num(sch.days_count, Array.isArray(sch.days) ? sch.days.length : 0);
    var target = num(state.targetDays, null) === null ? 6 : state.targetDays;
    if (N !== null && N > days && N > target && N <= 6) {
      // ‏הסיבה נאמרת רק כשהשרת מצא שהיא נכונה על המרצים שחסרים כאן עצמם —
      // ‏לא כשאפשר היה לקבל אותם בלי יום, בוויתור על מרצה אחר בדירוג 1.
      return {
        type: "day", N: N, n: N - days, names: names, old: state.targetDays,
        reason: sch.first_choices_reason_day === true,
      };
    }
    if (N === null && misses.every(missIsDead)) return { type: "dead" };
    return null;
  }

  /** ‏כל הקבוצות של המרצה הזה, בסוג הזה, מתות בתשובה הנוכחית. */
  function missIsDead(m) {
    var course = courseDataByCode(m.code);
    var groups = ((course && course.groups) || []).filter(function (g) {
      return txt(g.kind) === txt(m.kind) && normLecturer(g.lecturer) === normLecturer(m.name);
    });
    return (
      groups.length > 0 &&
      groups.every(function (g) {
        return viabilityOf(m.code, g.kind, g.group_id).ok === false;
      })
    );
  }

  /** ‏"א", "א וב", "א, ב וג". */
  function joinNames(names) {
    if (names.length < 2) return names.join("");
    return names.slice(0, -1).join(", ") + T("app.schedule.dayLine.and") + names[names.length - 1];
  }

  /**
   * ‏השורה מתחת לשבבי הנתונים: "בלי X (הרצאה) · צריך יום לימוד נוסף [הוספת יום] ⓘ",
   * ‏ובלי הסיבה כשהיא אינה נכונה על X לבדו (``first_choices_reason_day``).
   * ‏השמות ב-‎--ink‎, הסיבה ב-‎--sec‎, בלי מסגרת ובלי רקע. הכפתור וה-ⓘ לא
   * ‏נפרדים זה מזה בשבירת שורה; ההסבר נפתח במקום, מתחת לשורה.
   */
  function appendDayLine(box, info, missing) {
    var line = el("p", { class: "fit-day" }, [
      el("span", {
        class: "fit-day-names",
        text: Tf("app.schedule.dayLine.without", { names: missing.join(", ") }),
      }),
    ]);
    var why =
      info.type === "dead"
        ? T("app.lecturers.row.deadLine")
        : !info.reason
        ? ""
        : info.n === 1
        ? T("app.schedule.dayLine.needsDay")
        : Tf("app.schedule.dayLine.needsDays", { n: info.n });
    if (why) line.appendChild(el("span", { class: "fit-day-why", text: " · " + why }));
    box.appendChild(line);
    if (info.type !== "day") return;

    var label = Tf("app.schedule.dayLine.label", { N: info.N, names: joinNames(info.names) });
    var open = runtime.dayWhyOpen === true;
    var wrap = el("span", { class: "day-add-wrap" });
    var button = wrap.appendChild(
      el("button", {
        class: "day-add",
        attrs: { type: "button", "aria-label": label, title: label },
        data: { fk: "day-add" },
        text: info.n === 1 ? T("app.schedule.dayLine.add") : Tf("app.schedule.dayLine.addMany", { n: info.n }),
        on: {
          click: function () {
            takeDay(info);
          },
        },
      })
    );
    // ‏הפעם הראשונה בעמוד שבה מופיע הכפתור: אותה קפיצה כמו דירוג שזה עתה ניתן,
    // ‏פעם אחת ולא בכל ציור. ציור חוזר בתוך 250ms ממשיך אותה מאיפה שהייתה.
    if (!runtime.dayAddSeen) runtime.dayAddSeen = Date.now();
    var age = Date.now() - runtime.dayAddSeen;
    if (age < 250) {
      button.classList.add("is-pop");
      button.style.animationDelay = -age + "ms";
    }
    wrap.appendChild(
      el("button", {
        class: "info-btn day-why-btn",
        attrs: {
          type: "button",
          "aria-expanded": open ? "true" : "false",
          "aria-controls": "day-why",
          "aria-label": T("app.schedule.dayLine.infoLabel"),
          title: T("app.schedule.dayLine.infoLabel"),
        },
        data: { fk: "day-why" },
        text: "ⓘ",
        on: {
          click: function () {
            runtime.dayWhyOpen = !open;
            render();
          },
        },
      })
    );
    line.appendChild(wrap);

    // ‏הכלל עצמו, ולא המקרה: הסיבה כבר בשורה, וזה נכון בכל מקרה.
    var panel = el("div", { class: "att-info day-why", attrs: { id: "day-why" } }, [
      el("p", { text: T("app.schedule.dayLine.why") }),
    ]);
    panel.hidden = !open;
    box.appendChild(panel);
  }

  /**
   * ‏הלחיצה: יעד הימים עולה ל-N והמערכת הראשונה נבחרת — אותה קריאה כמו
   * ‏כפתורי הימים. מה שהיה על הרשת נמדד עכשיו, כדי שכשהתשובה תגיע הבלוקים
   * ‏יזוזו אל מקומם החדש (renderScheduleStep).
   */
  function takeDay(info) {
    var sch = activeSchedule();
    runtime.dayWhyOpen = false;
    armDayMotion(sch ? num(sch.lecturer_hits, 0) : 0);
    runtime.dayUndo = { old: info.old, to: info.N, key: null };
    setState({ targetDays: info.N, activeSchedule: 0 });
    runtime.dayUndo.key = dayUndoKey();
    render();
  }

  function armDayMotion(hits) {
    runtime.dayMotion = {
      from: runtime.solve,
      before: isListMode() ? null : blockRects(ui.grid),
      hits: hits,
    };
  }

  /** ‏מה שנשלח לשרת. שינוי בכל אחד מהם הוא "שינוי הגדרות" והביטול נעלם. */
  function dayUndoKey() {
    return JSON.stringify(buildSolveBody());
  }

  function dayUndoValid() {
    var u = runtime.dayUndo;
    return (
      !!u &&
      u.key !== null &&
      state.targetDays === u.to &&
      num(state.activeSchedule, 0) === 0 &&
      dayUndoKey() === u.key
    );
  }

  /**
   * ‏"חזרה ל-{old} ימים" — במקום שבו היה השבב, רק עד השינוי הבא. ביטול שמחזיר
   * ‏מצב שכבר אינו קיים גרוע מהיעדר ביטול (כמו relaxUndoValid).
   */
  function appendDayUndo(box) {
    if (!dayUndoValid()) {
      if (runtime.dayUndo && runtime.dayUndo.key !== null) runtime.dayUndo = null;
      return;
    }
    var u = runtime.dayUndo;
    box.appendChild(
      el("p", { class: "fit-undo" }, [
        el("button", {
          class: "link-btn",
          attrs: { type: "button" },
          data: { fk: "day-undo" },
          text: Tf("app.schedule.dayLine.undo", { old: u.old }),
          on: {
            click: function () {
              var sch = activeSchedule();
              runtime.dayUndo = null;
              armDayMotion(sch ? num(sch.lecturer_hits, 0) : 0);
              setState({ targetDays: u.old, activeSchedule: 0 });
            },
          },
        }),
      ])
    );
  }

  /**
   * ‏"חלק מהקבוצות במערכת הזו מלאות…" — שורה אחת מתחת לנתונים, כשבחלופה
   * הנבחרת יש לפחות קבוצה מלאה אחת (DESIGN.md, פריט 4, 2026-10-02). הבלוק כבר
   * אומר "קבוצה מלאה"; השורה אומרת מה זה אומר לרישום. הקבוצות המלאות נשארות
   * אפשריות — ההחרגה נמדדה ונדחתה (docs/PROPOSAL_FULL_GROUPS.md). נספרות כל
   * הבחירות, גם קבוצה בלי מועד קבוע, באותה השוואה מדויקת של isFullGroup.
   */
  function appendFullGroupsLine(box, sch) {
    if (!pickList(sch, ["picks"], null).some(isFullGroup)) return;
    box.appendChild(withWarnSign(el("p", { class: "fit-full", text: T("app.schedule.fullGroupsLine") })));
  }

  /**
   * שורת ההגדרות מעל התוצאה (DESIGN.md, "Results page", פריט 1): שבב לכל
   * שלב, באותו טקסט שהשלב מציג כשהוא מקופל — מקור אחד, ולא ניסוח שני —
   * ובסופה "עריכת ההגדרות", שמחזירה אל השלבים.
   *
   * ‏בפריסה הרחבה השורה תוסתר (שלב 7): שם השלבים עצמם על המסך.
   */
  function renderSettingsPills(steps, show) {
    if (!ui.settingsPills) return;
    setHidden(ui.settingsPills, !show);
    rebuild(ui.settingsPills, function (box) {
      if (!show) return;
      steps.forEach(function (step) {
        if (step.key === "schedule" || !step.text) return;
        // ‏סיכום שלב 1 הוא שנה וסמסטר בלבד — המסלול כתוב בתיבה שמעליו. כאן
        // אין תיבה, ולכן המסלול נכנס לשבב (DESIGN.md: "program, courses…").
        var text = step.key === "year" && identityChosen() && txt(state.program)
          ? Tf("app.schedule.settingsProgram", { program: txt(state.program), summary: step.text })
          : step.text;
        box.appendChild(
          el("span", { class: "settings-pill", data: { step: step.key }, text: text })
        );
      });
      box.appendChild(
        el("button", {
          class: "settings-edit",
          attrs: { type: "button" },
          data: { fk: "settings-edit" },
          text: T("app.schedule.settingsEdit"),
          on: { click: returnToSteps },
        })
      );
    });
  }

  /** "עריכת ההגדרות": חזרה אל השלב הראשון, כמו שכפתור הבנייה לוקח אל התוצאה. */
  function returnToSteps() {
    var first = ui.steps && ui.steps.year;
    if (!first) return;
    if (first.scrollIntoView) first.scrollIntoView({ block: "start" });
    var toggle = ui.stepToggles && ui.stepToggles.year;
    if (toggle && toggle.focus) {
      try {
        toggle.focus({ preventScroll: true });
      } catch (e) {
        toggle.focus();
      }
    }
  }

  /**
   * כל רכיב בלי מועד במערכת הזו — פרויקט גמר, סמינר בתיאום, שו"ת בלי מועד —
   * פריט לכל קורס (DESIGN.md, "Results page", 5; ‏2026-10-03).
   *
   * * קורס שאין לו אף מפגש: שם, סוגי השיעור ונ"ז, כמו קודם.
   * * קורס שחלק מרכיביו משובצים: שם וסוגי הרכיבים *בלי* מועד בלבד, ובלי נ"ז —
   *   הנ"ז שייכות לקורס כולו, והחלקים שיש להם מועד כבר על הרשת. עד 2026-10-03
   *   קורס כזה לא נמנה כאן כלל, והרכיב בלי המועד לא הופיע בשום מקום בדף.
   *
   * ‏"קבוצה מלאה" נאמרת לפי הרכיבים בלי המועד בלבד: לקבוצה עם מועד יש בלוק
   * שנושא אותה.
   */
  function unscheduledCourses(sch) {
    var byCode = Object.create(null);
    var order = [];
    pickList(sch, ["picks"], null).forEach(function (p) {
      var code = txt(p.code);
      if (!code) return;
      if (!byCode[code]) {
        byCode[code] = {
          code: code,
          name: txt(p.name) || nameOf(code),
          kinds: [],
          credits: null,
          timed: false,
          full: false,
        };
        order.push(code);
      }
      var rec = byCode[code];
      if (rec.credits === null) rec.credits = creditsNumber(p.credits);
      if (Array.isArray(p.meetings) && p.meetings.length) {
        rec.timed = true;
        return;
      }
      if (isFullGroup(p)) rec.full = true;
      var kind = txt(p.kind);
      if (kind && rec.kinds.indexOf(kind) === -1) rec.kinds.push(kind);
    });
    return order
      .map(function (code) {
        var rec = byCode[code];
        // ‏בלי נ"ז לקורס שחלקו משובץ — ‏unscheduledLine בוחר אז בנוסח בלי נ"ז.
        if (rec.timed) rec.credits = null;
        return rec;
      })
      .filter(function (rec) {
        return rec.kinds.length > 0;
      });
  }

  /**
   * ‏"ללא מועד קבוע: <שם> (<סוג>, N נ"ז)", פריט לכל קורס כזה. נבנה כצמתים ולא
   * כמחרוזת, כדי שהתמרור יישב לפני "קבוצה מלאה"; ה-textContent זהה למחרוזת.
   */
  function renderUnscheduled(box, list) {
    clear(box);
    if (!list.length) return;
    var text = function (value) {
      if (value) box.appendChild(document.createTextNode(value));
    };
    var outer = T("app.grid.unscheduled").split("{list}");
    text(outer[0]);
    list.forEach(function (rec, i) {
      if (i) text(", ");
      var kind = rec.kinds.join(", ");
      var item = rec.credits === null
        ? Tf("app.grid.unscheduledItemNoCredits", { name: rec.name, kind: kind })
        : Tf("app.grid.unscheduledItem", {
            name: rec.name,
            kind: kind,
            credits: Tf("app.credits.withUnit", { value: fmtNumber(rec.credits) }),
          });
      if (!rec.full) {
        text(item);
        return;
      }
      // ‏קבוצה מלאה נאמרת גם כאן — לקורס בלי מועד אין בלוק שיישא אותה.
      var parts = Tf("app.grid.unscheduledFull", { item: item }).split("{status}");
      text(parts[0]);
      box.appendChild(
        withWarnSign(el("span", { class: "unscheduled-full", text: T("app.grid.groupFull") }))
      );
      text(parts.slice(1).join("{status}"));
    });
    text(outer.slice(1).join("{list}"));
  }

  /**
   * מה מרכיב את הניקוד, כטקסט לתיאור הכלי.
   * הניקוד הוא סכום של רכיבים חתומים: ``lecturer`` הוא בונוס חיובי וכל
   * השאר קנסות שליליים. לכן אין לו תקרה ידועה, והוא כמעט תמיד שלילי —
   * מספר שבלי ההסבר הזה אינו אומר דבר.
   */
  function scoreTitle(sch) {
    var b = (sch && sch.breakdown) || {};
    var lines = Object.keys(b).map(function (k) {
      var v = num(b[k], 0);
      return "· " + (BREAKDOWN_HE[k] || k) + ": " + (v > 0 ? "+" : "") + fmtNumber(v);
    });
    return Tf("app.schedule.scoreTitle", {
      total: fmtNumber(sch ? sch.score : 0),
      lines: lines.length ? lines.join("\n") + "\n" : "",
    });
  }

  /**
   * האם רכיב הניקוד הזה מוצג כאפס בכל אחת מהחלופות.
   * ההשוואה היא על הטקסט שיוצג ולא על הערך הגולמי: מדד ש-fmtNumber מעגל
   * ל-"0" בכל החלופות הוא עמודה של אפסים על המסך, ואין מה ללמוד ממנה.
   */
  function breakdownAlwaysZero(list, key) {
    return list.every(function (s) {
      return fmtNumber(num((s.breakdown || {})[key], 0)) === "0";
    });
  }

  /** סיכום נ"ז למערכת אחת, כולל ספירת הקורסים שאין להם נתון. */
  function scheduleCredits(sch) {
    var seen = Object.create(null);
    var total = 0;
    var known = 0;
    var unknown = 0;
    pickList(sch, ["picks"], null).forEach(function (p) {
      var code = txt(p.code);
      if (seen[code]) return;
      seen[code] = true;
      var v = pickCredits(creditsFromRecord(p), creditsOf(code));
      if (v === null) unknown++;
      else {
        total += v;
        known++;
      }
    });
    return { total: total, known: known, unknown: unknown };
  }

  /** כל המפגשים של מערכת אחת, שטוחים, עם פרטי הקורס. */
  function scheduleMeetings(sch) {
    var out = [];
    pickList(sch, ["picks"], null).forEach(function (pick) {
      var code = txt(pick.code);
      pickList(pick, ["meetings"], null).forEach(function (raw) {
        var m = normalizeMeeting(raw);
        out.push({
          code: code,
          name: txt(pick.name) || nameOf(code),
          kind: txt(pick.kind),
          group_id: txt(pick.group_id),
          lecturer: txt(pick.lecturer),
          status_note: txt(pick.status_note),
          day: m.day,
          start: m.start,
          end: m.end,
          room: [m.building, m.room].filter(Boolean).join(" "),
        });
      });
    });
    return out.sort(function (a, b) {
      return a.day - b.day || a.start - b.start;
    });
  }

  /**
   * הרשת השבועית, בדיוק לפי החוזה שב-index.html:
   *   עמודה 1 = שעות (יושבת מימין בזכות dir=rtl), ימים א..ו = עמודות day+1,
   *   שורה 1 = כותרות, וכל שורה נוספת = 15 דקות.
   */
  /** מפתח יציב למפגש בודד בתוך מערכת אחת. */
  function meetingKey(m) {
    return m.code + "|" + m.group_id + "|" + m.day + "|" + m.start + "|" + m.end;
  }

  function meetingSide(m) {
    return Tf("app.overlap.meetingSide", {
      code: m.code,
      kind: m.kind,
      group: m.group_id,
      day: dayLetter(m.day),
      start: fmtTime(m.start),
      end: fmtTime(m.end),
    });
  }

  function meetingShort(m) {
    return Tf("app.overlap.meetingShort", {
      code: m.code,
      kind: m.kind,
      group: m.group_id,
    });
  }

  /** ‏"61753 אלגוריתמים (הרצאה)" — קוד, שם, ואז סוג השיעור. */
  function overlapSide(m) {
    return Tf("app.overlap.side", {
      code: txt(m.code),
      name: txt(m.name) || nameOf(m.code),
      kind: txt(m.kind),
    });
  }

  /**
   * שורה אחת לכל חפיפה: מי מול מי, מתי, ולמה זה הותר.
   * הכותרת שמעל כבר אומרת שמדובר בחפיפות מכוונות, ולכן השורה לא חוזרת
   * על כך, ומקדישה את המקום לשמות הקורסים ולסיבה.
   */
  function softConflictLine(a, b) {
    var optional = [];
    if (!attendanceRequired(a.code, a.kind)) {
      optional.push(txt(a.name) || nameOf(a.code));
    }
    if (!attendanceRequired(b.code, b.kind)) {
      optional.push(txt(b.name) || nameOf(b.code));
    }
    var why = optional.length
      ? Tf(optional.length === 1 ? "app.overlap.whyOptional" : "app.overlap.whyOptionalMany", {
          names: optional.join(T("app.overlap.whyJoin")),
        })
      : T("app.overlap.whyUnknown");
    // חלון החפיפה עצמו, לא טווח המפגש: זה מה שבאמת מתנגש.
    var from = Math.max(num(a.start, 0), num(b.start, 0));
    var to = Math.min(num(a.end, 0), num(b.end, 0));
    return Tf("app.overlap.row", {
      a: overlapSide(a),
      b: overlapSide(b),
      day: dayLetter(a.day),
      from: fmtTime(from),
      to: fmtTime(to),
      why: why,
    });
  }

  /**
   * החפיפות בתוך מערכת אחת.
   *
   * הזיהוי נעשה כאן מהמפגשים עצמם, ולא רק מהשדה שהשרת שולח: בלוק שחופף בפועל
   * חייב להיראות חופף ברשת, גם אם הדיווח מהשרת חסר או בפורמט אחר. נוסח הדיווח
   * מגיע מ-``soft_conflict_report`` כשהוא קיים, ואחרת נבנה כאן.
   */
  function softConflictInfo(sch) {
    var meetings = scheduleMeetings(sch);
    var pairs = [];
    var marks = Object.create(null);
    var minutes = 0;

    for (var i = 0; i < meetings.length; i++) {
      for (var j = i + 1; j < meetings.length; j++) {
        var a = meetings[i];
        var b = meetings[j];
        if (a.day !== b.day) continue;
        if (a.start >= b.end || b.start >= a.end) continue;
        if (a.code === b.code && a.group_id === b.group_id) continue;
        pairs.push([a, b]);
        minutes += Math.min(a.end, b.end) - Math.max(a.start, b.start);
        var ka = meetingKey(a);
        var kb = meetingKey(b);
        marks[ka] = marks[ka] ? marks[ka] + ", " + meetingShort(b) : meetingShort(b);
        marks[kb] = marks[kb] ? marks[kb] + ", " + meetingShort(a) : meetingShort(a);
      }
    }

    // ‏השורות נבנות כאן, מהזוגות עצמם — ולא מ-``soft_conflict_report``.
    // הדיווח מהשרת הוא פרוזה שנכתבה למסוף: קודים בלי שם הקורס, "180 דקות",
    // ומקף רגיל במקום מקף שעות. כאן יש את שם הקורס, את חלון החפיפה עצמו
    // ואת הסיבה שהיא הותרה. הדיווח נשאר כגיבוי בלבד, למקרה שהשרת ראה
    // חפיפה שהזיהוי כאן לא ראה.
    var lines = pairs.map(function (pair) {
      return softConflictLine(pair[0], pair[1]);
    });
    var report = lines.length ? null : sch.soft_conflict_report;
    if (typeof report === "string") {
      // הדיווח מהשרת עשוי להימשך על כמה שורות מוזחות; מאחדים אותן לפריט אחד.
      report.split("\n").forEach(function (raw) {
        var line = txt(raw);
        if (!line.trim()) return;
        if (/^\s/.test(line) && lines.length) {
          lines[lines.length - 1] += " " + line.trim();
        } else {
          lines.push(line.trim());
        }
      });
    } else if (report) {
      lines = asList(report, null)
        .map(function (rec) {
          return txt(
            rec && typeof rec === "object"
              ? rec.text || rec.line || rec.message || rec.reason
              : rec
          ).trim();
        })
        .filter(Boolean);
    }
    var reported = num(sch.soft_conflicts, null);
    return {
      count: reported === null ? pairs.length : Math.max(reported, pairs.length),
      pairs: pairs,
      marks: marks,
      lines: lines,
      minutes: num(sch.soft_conflict_minutes, minutes),
    };
  }

  /**
   * ‏"האם לאפשר חפיפה?" — מוצג כשהמערכת המוצגת חופפת (אותו תנאי שבו תיבת
   * החפיפות מוצגת), או כשהשאלה כבר נענתה: אחרי "לא" אין עוד חפיפה שתציג
   * אותה, והתשובה חייבת להישאר ניתנת לשינוי. לפני תשובה שני הכפתורים
   * משניים; אחריה הנבחר ראשי, עם ✓ ו-‎aria-pressed="true"‎.
   */
  function renderOverlapAsk(info) {
    if (!ui.overlapAsk) return;
    var overlapping = !!info && info.count > 0 && info.lines.length > 0;
    var answered = state.overlaps === "allow" || state.overlaps === "none";
    setHidden(ui.overlapAsk, !(overlapping || (answered && identityChosen())));
    ui.overlapChoices.forEach(function (btn) {
      var chosen = btn.getAttribute("data-choice") === state.overlaps;
      btn.setAttribute("aria-pressed", chosen ? "true" : "false");
      setClass(btn, "btn-primary", chosen);
      var mark = btn.querySelector(".overlap-check");
      if (mark) setHidden(mark, !chosen);
    });
  }

  /**
   * תשובה לשאלה. פתירה מחדש רק כשגוף הבקשה משתנה — כלומר כשעוברים אל
   * "לא" או ממנו. "כן" מתוך "טרם נענתה" שולח בדיוק את מה שכבר נשלח.
   */
  function chooseOverlaps(value) {
    if (value !== "allow" && value !== "none") return;
    if (state.overlaps === value) return;
    var resolve = (state.overlaps === "none") !== (value === "none");
    var patch = { overlaps: value };
    if (resolve) patch.activeSchedule = 0;
    setState(patch, { solve: resolve });
  }

  /** הדיווח מעל הרשת. לעולם לא בפינה, ולעולם לא מקופל. */
  function renderSoftConflicts(info) {
    if (!ui.softBox) return;
    var show = !!info && info.count > 0 && info.lines.length > 0;
    setHidden(ui.softBox, !show);
    if (!show) {
      setText(ui.softSub, "");
      if (ui.softList) clear(ui.softList);
      return;
    }
    // ‏"חפיפה מכוונת אחת (2:00 שעות)" — הכותרת נושאת את הספירה ואת סך
    // הזמן, והשורות שמתחתיה נושאות את הפרטים. אין חזרה ביניהן.
    var head = info.minutes > 0
      ? (info.count === 1
          ? Tf("app.overlap.headOne", { span: fmtDuration(info.minutes) })
          : Tf("app.overlap.headMany", {
              count: info.count,
              span: fmtDuration(info.minutes),
            }))
      : (info.count === 1
          ? T("app.overlap.headOneNoSpan")
          : Tf("app.overlap.headManyNoSpan", { count: info.count }));
    setText(ui.softTitle, head);
    setText(ui.softSub, "");
    rebuild(ui.softList, function (box) {
      info.lines.forEach(function (line) {
        box.appendChild(el("li", { text: line }));
      });
    });
  }

  /**
   * חלוקת רוחב למפגשים חופפים באותו יום.
   * ‏CSS Grid מצייר שני פריטים באותו תא זה על גבי זה, ואז אחד מהם פשוט נעלם —
   * וזה בדיוק המידע שאסור להסתיר. לכן כל אשכול חופף מתחלק ל"נתיבים".
   */
  function assignLanes(meetings) {
    var out = Object.create(null);
    var byDay = Object.create(null);
    meetings.forEach(function (m) {
      var key = String(m.day);
      if (!byDay[key]) byDay[key] = [];
      byDay[key].push(m);
    });

    Object.keys(byDay).forEach(function (key) {
      var list = byDay[key].slice().sort(function (a, b) {
        return a.start - b.start || a.end - b.end;
      });
      var cluster = [];
      var clusterEnd = -1;

      var flush = function () {
        if (!cluster.length) return;
        var laneEnds = [];
        var placed = [];
        cluster.forEach(function (m) {
          var lane = 0;
          while (lane < laneEnds.length && laneEnds[lane] > m.start) lane++;
          laneEnds[lane] = m.end;
          placed.push({ m: m, lane: lane });
        });
        placed.forEach(function (rec) {
          out[meetingKey(rec.m)] = { lane: rec.lane, lanes: laneEnds.length };
        });
        cluster = [];
        clusterEnd = -1;
      };

      list.forEach(function (m) {
        if (cluster.length && m.start >= clusterEnd) flush();
        cluster.push(m);
        clusterEnd = Math.max(clusterEnd, m.end);
      });
      flush();
    });
    return out;
  }

  /**
   * מקרא הצבעים. משותף לשלב 5 ולשכבה — אותה פונקציית ``colorOf``, ולכן
   * אותו גוון לאותו קוד קורס בשני המקומות ובקובץ שנוצר במסוף.
   */
  function buildLegend(root, sch, opts) {
    if (!sch) return;
    var skip = (opts && opts.skip) || [];
    // הסימון החזותי של חפיפה מכוונת מוסבר כאן. מסגרת מקווקוות בלי מקרא
    // היא קישוט, לא מידע.
    var info = softConflictInfo(sch);
    if (info && info.count > 0) {
      root.appendChild(
        el("span", {
          class: "legend-chip legend-chip--overlap",
          text: T("app.grid.legendOverlap"),
        })
      );
    }
    var seen = Object.create(null);
    pickList(sch, ["picks"], null).forEach(function (p) {
      var code = txt(p.code);
      if (seen[code] || skip.indexOf(code) !== -1) return;
      seen[code] = true;
      // ‏DESIGN.md, "Results page", פריט 7: צבע, שם ונ"ז.
      var credits = creditsNumber(p.credits);
      var name = txt(p.name) || nameOf(code);
      // ‏במקרא של שלב 5 השבב הוא כפתור שמדגיש את הקורס ברשת (פריט 7);
      // בשכבה הוא נשאר תווית — השכבה אינה משתנה עד שלבים 7–8.
      var interactive = !!(opts && opts.interactive);
      root.appendChild(
        el(interactive ? "button" : "span", {
          class: "legend-chip c" + colorOf(code),
          attrs: interactive ? { type: "button", "aria-pressed": "false" } : null,
          data: interactive ? { code: code, fk: "legend-" + code } : { code: code },
          on: interactive ? legendHandlers(code) : null,
          text: credits === null
            ? Tf("app.grid.legendChipNoCredits", { code: code, name: name })
            : Tf("app.grid.legendChip", {
                code: code,
                name: name,
                credits: Tf("app.credits.withUnit", { value: fmtNumber(credits) }),
              }),
        })
      );
    });
  }

  /**
   * טווח השעות של הרשת.
   *
   * הרשת מציגה את מה שמשובץ בפועל, בתוספת חצי שעה מכל צד — יום שנגמר
   * ב-15:50 לא צריך לצייר עד 20:00. המתג "הצג את כל השעות" שהחזיר את
   * היום המלא הוסר 2026-09-10; ראו DEFERRED.md.
   *
   * גם כשחוצים, הטווח נגזר מהמפגשים: מערכת שבאמת נמשכת 08:00–20:00 תצויר
   * במלואה, כולל החור הגדול באמצע. החור הזה **אמיתי**, והסתרתו הייתה
   * שקר — הקיצוץ מסיר שוליים ריקים, לא זמן שקיים.
   */
  function gridBounds(meetings) {
    if (!meetings.length) {
      return { start: GRID_DEFAULT_START, end: GRID_DEFAULT_END };
    }
    var first = Infinity;
    var last = -Infinity;
    meetings.forEach(function (m) {
      first = Math.min(first, num(m.start, 0));
      last = Math.max(last, num(m.end, 0));
    });
    // הטווח המלא: חלון היום, מורחב אם השיעורים חורגים ממנו.
    var fullStart = Math.min(GRID_DEFAULT_START, Math.floor(first / 60) * 60);
    var fullEnd = Math.max(GRID_DEFAULT_END, Math.ceil(last / 60) * 60);
    // חצי שעה מכל צד, מיושר לחצאי שעה כדי שתוויות השעה יישארו במקומן —
    // ו**לעולם לא מעבר לטווח המלא**. בלי החסימה הזאת יום שנגמר ב-19:50
    // היה מקבל ריפוד עד 20:30, כלומר רשת גבוהה מחלון היום עצמו. כשהיה
    // כאן מתג "הצג את כל השעות" זו הייתה תקלה חמורה יותר — המקוצצת יצאה
    // גבוהה מהמלאה — והחסימה נשארת גם בלעדיו.
    return {
      start: Math.max(fullStart, Math.floor((first - 30) / 30) * 30),
      end: Math.min(fullEnd, Math.ceil((last + 30) / 30) * 30),
    };
  }

  /** באילו ימים אין ולו שיעור אחד. */
  function emptyDays(meetings) {
    var used = Object.create(null);
    meetings.forEach(function (m) {
      used[num(m.day, 0)] = true;
    });
    return DAYS.filter(function (d) {
      return !used[d];
    });
  }

  /**
   * קוד חדר לתצוגה: ‏"709 L" -> "L 709".
   *
   * הידיעון שומר מספר ואז אות בניין, ואיש בבראודה לא אומר חדר ככה.
   * ההיפוך נעשה **בתצוגה בלבד** — הערך השמור אינו משתנה, וכל השוואה
   * מול הנתונים חייבת להשתמש בו ולא במה שמופיע על המסך.
   *
   * מה שאחרי הקוד נשאר במקומו: ‏"102 M מע'" -> "M 102 מע'".
   * מחרוזת שאינה בתבנית הזאת מוחזרת כמות שהיא — עדיף להציג משהו לא
   * מהופך מאשר לנחש.
   */
  var ROOM_RE = /^(\d+)\s+([A-Za-z]+)(.*)$/;

  function formatRoom(raw) {
    var text = txt(raw).trim();
    var m = ROOM_RE.exec(text);
    return m ? m[2] + " " + m[1] + m[3] : text;
  }

  /** הערך השמור, בלי היפוך — למי שצריך להשוות מול הנתונים. */
  function rawRoomOf(m) {
    return [txt(m && m.building), txt(m && m.room)].filter(Boolean).join(" ");
  }

  /** הערך להצגה. */
  function roomOf(m) {
    return formatRoom(rawRoomOf(m));
  }

  /**
   * החדר כפי שהוא מוצג בבלוק: הקוד ("L 706") כיחידה אחת שאינה נשברת, ומה
   * שאחריו ("מע' רשתות") כטקסט רגיל שרשאי להישבר. קוד שנשבר באמצע נקרא
   * כשני דברים — "L" בשורה אחת ו-"706" בשורה הבאה.
   *
   * ‏מחרוזת שאינה בתבנית "מספר אות" מוצגת כמות שהיא, בלי איסור שבירה: אין
   * בה קוד להגן עליו, ושם חדר ארוך בלי שבירה היה גולש מהבלוק.
   */
  function roomNode(m) {
    var text = roomOf(m);
    var parts = ROOM_RE.exec(txt(rawRoomOf(m)).trim());
    if (!parts) return el("span", { class: "ev-room" }, [ltrCode(text)]);
    var code = ltrCode(parts[2] + " " + parts[1]);
    setClass(code, "code--id", true);
    var rest = txt(parts[3]).trim();
    return el("span", { class: "ev-room" }, [
      code,
      rest ? document.createTextNode(" ") : null,
      rest ? el("span", { class: "ev-room-note", text: rest }) : null,
    ]);
  }

  /**
   * מזהה לטיני בתוך שורה עברית — קוד חדר, מספר קבוצה, קוד קורס.
   *
   * ‏<bdi> לבדו מבודד את הרצף אבל משאיר את כיוונו ל-``dir=auto``, שנקבע
   * לפי התו החזק הראשון. במחרוזת כמו "709 L" התו הראשון הוא ספרה — חלשה —
   * ובהקשר ימין-לשמאל הרצף כולו התהפך ל-"L 709". ‏dir="ltr" מפורש קובע
   * את הכיוון במקום לנחש אותו, ולכן הקוד מוצג בדיוק כפי שהוא שמור.
   */
  function ltrCode(text) {
    return el("bdi", { class: "code", attrs: { dir: "ltr" }, text: txt(text) });
  }

  /**
   * ‏opts.persist: הבלוקים הקיימים נשמרים לפי מפתח שיעור ומתעדכנים במקומם,
   * במקום להיבנות מחדש (DESIGN.md, "Results page", 6). כך אותו אלמנט עובר
   * מהמקום שלו בחלופה אחת למקום שלו בחלופה הבאה, והתנועה שלו מראה מה זז —
   * ראו playMoves(). הרקע (כותרות, שעות ומשבצות) נבנה מחדש תמיד.
   */
  function buildGrid(root, sch, soft, opts) {
    opts = opts || {};
    var meetings = scheduleMeetings(sch);
    var focused = document.activeElement;
    var oldBlocks = [];
    [].slice.call(root.children).forEach(function (node) {
      if (opts.persist && node.classList.contains("ev") && node.dataset.base) {
        oldBlocks.push(node);
      } else {
        root.removeChild(node);
      }
    });
    var bg = document.createDocumentFragment();
    var bounds = gridBounds(meetings);
    var gridStart = bounds.start;
    var gridEnd = bounds.end;
    if (gridEnd <= gridStart) gridEnd = gridStart + 60;
    var slots = Math.ceil((gridEnd - gridStart) / SLOT_MINUTES);
    var blank = emptyDays(meetings);
    var blankSet = Object.create(null);
    blank.forEach(function (d) {
      blankSet[d] = true;
    });

    // יום ריק מצטמצם לרצועה צרה במקום לתפוס עמודה מלאה של כלום. הוא לא
    // נעלם: המערכת השבועית חייבת להיראות כשבוע, וגם "אין שיעורים ביום ו׳"
    // הוא מידע.
    // ‏יום ו׳ ריק מקבל משתנה משלו: במסך רחב אין לו עמודה בכלל (DESIGN.md,
    // ‏"Layout", צעד 1), ו-‎.is-fri‎ מסתיר את התאים שלו שם. ברירת המחדל של
    // המשתנה היא ‎--day-empty‎, ולכן בטלפון ועל הנייר שום דבר אינו משתנה.
    root.style.setProperty(
      "grid-template-columns",
      "var(--time-col) " +
        DAYS.map(function (d) {
          if (!blankSet[d]) return "minmax(var(--day-min), 1fr)";
          return d === FRIDAY ? "var(--day-empty-fri)" : "var(--day-empty)";
        }).join(" ")
    );

    bg.appendChild(el("div", { class: "hd", text: T("app.grid.hourHeader") }));
    DAYS.forEach(function (d) {
      bg.appendChild(
        el(
          "div",
          {
            class: "hd" + (blankSet[d] ? " is-empty" + (d === FRIDAY ? " is-fri" : "") : ""),
            attrs: { title: blankSet[d] ? T("app.grid.emptyDay") : dayName(d) },
          },
          [
            el("span", { text: Tf("app.grid.dayHeader", { day: dayLetter(d) }) }),
            blankSet[d]
              ? el("span", { class: "hd-empty", text: T("app.grid.emptyDay") })
              : null,
          ]
        )
      );
    });

    for (var i = 0; i < slots; i++) {
      var minute = gridStart + i * SLOT_MINUTES;
      var onHour = minute % 60 === 0;
      bg.appendChild(
        el("div", {
          class: "tl" + (onHour ? " hour" : ""),
          style: { "grid-row": String(i + 2), "grid-column": "1" },
          text: onHour ? fmtTime(minute) : "",
        })
      );
      for (var d = 0; d < DAYS.length; d++) {
        bg.appendChild(
          el("div", {
            class:
              "slot" +
              (onHour ? " hour" : "") +
              (blankSet[DAYS[d]] ? " is-empty" + (DAYS[d] === FRIDAY ? " is-fri" : "") : ""),
            style: {
              "grid-row": String(i + 2),
              "grid-column": String(DAYS[d] + 1),
            },
          })
        );
      }
    }

    root.insertBefore(bg, root.firstChild);

    // ‏בלוק לכל מפגש. חפיפה מכוונת חוזרת להיות שתי עמודות בחצי רוחב:
    // מיזוג לבלוק אחד הסתיר **אילו** שני קורסים מתנגשים, וזו בדיוק
    // השאלה שעומדת להכרעה. מה שהפך את החצאים לבלתי קריאים היה עומס
    // הטקסט, והוא ירד — לא הרוחב.
    var lanes = assignLanes(meetings);
    var marks = (soft && soft.marks) || {};
    var ordinals = Object.create(null);
    var plan = meetings.map(function (m) {
      return {
        lesson: lessonKey(m, ordinals),
        base: m.code + "|" + m.kind,
        slot: m.day + "|" + m.start + "|" + m.end,
      };
    });
    var reuse = matchBlocks(plan, oldBlocks);
    meetings.forEach(function (m, mi) {
      var key = meetingKey(m);
      var lesson = plan[mi].lesson;
      var from = num(m.start, 0);
      var to = num(m.end, 0);
      var startSlot = Math.floor((from - gridStart) / SLOT_MINUTES);
      var endSlot = Math.ceil((to - gridStart) / SLOT_MINUTES);
      if (endSlot <= startSlot) endSlot = startSlot + 1;
      var clash = txt(marks[key]);

      var style = {
        "grid-row": startSlot + 2 + " / " + (endSlot + 2),
        "grid-column": String(m.day + 1),
      };
      var lane = lanes[key];
      if (lane && lane.lanes > 1) {
        style["margin-inline-start"] =
          ((lane.lane * 100) / lane.lanes).toFixed(2) + "%";
        style["margin-inline-end"] =
          (((lane.lanes - lane.lane - 1) * 100) / lane.lanes).toFixed(2) + "%";
      }

      var name = txt(m.name) || nameOf(m.code);
      var room = roomOf(m);
      var lecturer = txt(m.lecturer);
      // ‏השם הנגיש נושא את כל מה שבבלוק — גם את הסוג ואת המרצה. במסך רחב
      // בלוק קצר מוותר על שורות (fitScreenGrid), והשם הזה, ה-title והפאנל
      // הם מה שנשאר מהן.
      var label = Tf(txt(m.kind) ? "app.grid.openDetailKind" : "app.grid.openDetail", {
        name: name,
        kind: txt(m.kind),
        day: dayLetter(m.day),
        from: fmtTime(from),
        to: fmtTime(to),
        room: room || T("app.detail.noRoom"),
      });
      label += lessonLabelTail(m, meetings, marks);

      // ‏שלוש שורות, ואף אחת אינה יורדת (DESIGN.md, "Results page", 5):
      // ‏(1) שם הקורס, (2) סוג · שעה, (3) מרצה · חדר. גובה השעה נמדד כך
      // שכל בלוק מציג את שלושתן במלואן — ראו sizeGrid().
      var sep = function (a, b) {
        return a && b ? document.createTextNode(" · ") : null;
      };
      var kindEl = txt(m.kind) ? el("span", { class: "ev-kind", text: txt(m.kind) }) : null;
      var timeEl = el("span", {
        class: "cell-time",
        text: fmtTime(from) + "–" + fmtTime(to),
      });
      // השם המלא, ונשבר לשתי שורות אם צריך. קיצור ל"ד״ר סוקולובסקי"
      // חוסך שורה אבל מוחק בדיוק את מה שמבדיל בין שני מרצים באותו שם
      // משפחה — וזה מה שבוחרים לפיו.
      var lectEl = lecturer ? el("span", { class: "ev-lect", text: lecturer }) : null;
      var roomEl = room ? roomNode(m) : null;
      // ‏קבוצה מלאה — בסוף השורה השלישית (DESIGN.md, "Results page", 5).
      var fullEl = isFullGroup(m)
        ? withWarnSign(el("span", { class: "ev-full", text: T("app.grid.groupFull") }))
        : null;

      // ‏<button> ולא <div>: מספר הקבוצה נמצא רק בפאנל, ולכן חייבת להיות
      // אליו דרך במקלדת.
      var block = el(
        "button",
        {
          class: "ev c" + colorOf(m.code) + (clash ? " is-soft" : ""),
          style: style,
          attrs: { type: "button", "aria-label": label, title: label },
          data: {
            fk: "ev-" + lesson,
            lesson: lesson,
            base: plan[mi].base,
            slot: plan[mi].slot,
            code: m.code,
            rows: endSlot - startSlot,
          },
        },
        [
          el("b", { class: "ev-line ev-name", text: name }),
          el("span", { class: "ev-line ev-when" }, [
            kindEl,
            sep(kindEl, timeEl),
            timeEl,
            // תג החפיפה בסוף השורה, ולא שורה רביעית משלו.
            clash
              ? el("span", { class: "ev-badge", text: T("app.grid.clashBadge") })
              : null,
          ]),
          lectEl || roomEl || fullEl
            ? el("span", { class: "ev-line ev-who" }, [
                lectEl,
                sep(lectEl, roomEl),
                roomEl,
                sep(lectEl || roomEl, fullEl),
                fullEl,
              ])
            : null,
        ]
      );
      var target = reuse.assign[mi];
      if (target) {
        morphInto(target, block);
      } else {
        target = block;
        target.addEventListener("click", function () {
          if (target._open) target._open();
        });
      }
      // ‏המטפל מתחלף בכל ציור: אלמנט שנשמר פותח את המפגש של החלופה הנוכחית.
      // החפיפה נפתחת עם שני הצדדים, גם כשלוחצים על אחד מהם.
      target._open = function () {
        openMeetingDetail(overlapPartners(m, meetings, marks), !!clash, target);
      };
      root.appendChild(target);
    });
    reuse.leftover.forEach(function (node) {
      root.removeChild(node);
    });
    // ‏הזזת אלמנט ב-DOM מורידה ממנו את הפוקוס. בלוק שנשמר מחזיר אותו.
    if (focused && focused.isConnected && document.activeElement !== focused) {
      try {
        focused.focus({ preventScroll: true });
      } catch (e) {
        focused.focus();
      }
    }
  }

  /**
   * סוף השם הנגיש של שיעור — מרצה, קבוצה מלאה וחפיפה — זהה ברשת וברשימת
   * הימים, כדי שמי שמאזין לדף ישמע את אותו מידע בשתי התצוגות.
   */
  function lessonLabelTail(m, meetings, marks) {
    var tail = "";
    var lecturer = txt(m.lecturer);
    var clash = txt(marks[meetingKey(m)]);
    if (lecturer) tail += " · " + Tf("app.grid.labelLecturer", { lecturer: lecturer });
    if (isFullGroup(m)) tail += " · " + T("app.grid.groupFull");
    if (clash) {
      var others = overlapPartners(m, meetings, marks)
        .slice(1)
        .map(function (o) {
          return txt(o.name) || nameOf(o.code);
        });
      // הצד השני בשם ולא בקוד: מי שמאזין לדף שומע את אותו מידע שמי
      // שרואה אותו מקבל משני הבלוקים זה לצד זה.
      tail +=
        " · " +
        Tf("app.grid.clashSummary", {
          list: others.length ? others.join(", ") : clash,
        });
    }
    return tail;
  }

  /* --- רשימת הימים: המערכת מתחת ל-1000px (DESIGN.md, "Results page", 5) --- */

  //: ‏מתחת לזה המערכת שבדף היא רשימה לפי ימים, ומ-1000px ומעלה — הרשת.
  //: ‏מסך בלבד: הנייר הוא תמיד הרשת. אותו קו כמו ב-style.css.
  var LIST_QUERY = "screen and (max-width: 999.98px)";

  function isListMode() {
    return !!(window.matchMedia && window.matchMedia(LIST_QUERY).matches);
  }

  /**
   * ‏"חלון 2 שעות", "חלון שעה וחצי", "חלון 40 דקות" — אורך החלון במילים.
   */
  function gapText(minutes) {
    var total = Math.max(0, Math.round(num(minutes, 0)));
    var h = Math.floor(total / 60);
    var m = total % 60;
    var key;
    if (!h) key = m === 30 ? "half" : "minutes";
    else if (h === 1) key = !m ? "hour" : m === 30 ? "hourHalf" : "hourMinutes";
    else key = !m ? "hours" : m === 30 ? "hoursHalf" : "hoursMinutes";
    return Tf("app.dayList.gap." + key, { h: h, m: m });
  }

  /**
   * המפגשים של יום אחד לפי שעת ההתחלה, וכל חלון לפני המפגש שאחריו.
   *
   * ‏חלון הוא בדיוק מה ש-``Selection.gap_intervals()`` (src/models.py) סופר:
   * התחלה אחרי הסוף המאוחר ביותר עד כה. כך שורות החלון של מערכת מסתכמות
   * ב-``gap_minutes`` שהשרת מחזיר עליה, ולא בהגדרה שנייה של "חלון".
   */
  function dayLessons(meetings, day) {
    var list = meetings
      .filter(function (m) {
        return m.day === day;
      })
      .sort(function (a, b) {
        return a.start - b.start || a.end - b.end;
      });
    var cursor = null;
    return list.map(function (m) {
      var gap = cursor !== null && m.start > cursor ? m.start - cursor : 0;
      cursor = cursor === null ? m.end : Math.max(cursor, m.end);
      return { m: m, gap: gap };
    });
  }

  /**
   * רשימת הימים: כותרת לכל יום ומתחתיה שיעוריו, כל שיעור כפתור שפותח את
   * פרטיו בדיוק כמו בלוק ברשת. נבנית מאותם מפגשים ומאותו סימון חפיפה
   * שהרשת נבנית מהם. מתחלפת בלי תנועה — התנועה והנחיתה שייכות לרשת.
   */
  function buildDayList(root, sch, soft) {
    var meetings = scheduleMeetings(sch);
    var marks = (soft && soft.marks) || {};
    var blank = Object.create(null);
    emptyDays(meetings).forEach(function (d) {
      blank[d] = true;
    });
    var ordinals = Object.create(null);
    var lessonOf = new Map();
    meetings.forEach(function (m) {
      lessonOf.set(m, lessonKey(m, ordinals));
    });
    DAYS.forEach(function (d) {
      // יום ו׳ ריק אינו מופיע, כמו ברשת.
      if (blank[d] && d === FRIDAY) return;
      if (blank[d]) {
        root.appendChild(
          el("section", { class: "dl-day is-empty", data: { day: d } }, [
            el("h4", {
              class: "dl-day-title",
              text: Tf("app.dayList.emptyDay", { day: dayName(d) }),
            }),
          ])
        );
        return;
      }
      var ul = el("ul", { class: "dl-lessons" });
      dayLessons(meetings, d).forEach(function (row) {
        var m = row.m;
        var name = txt(m.name) || nameOf(m.code);
        var room = roomOf(m);
        var kind = txt(m.kind);
        var clash = txt(marks[meetingKey(m)]);
        var hours = fmtTime(m.start) + "–" + fmtTime(m.end);
        var label =
          Tf(kind ? "app.dayList.lessonLabel" : "app.dayList.lessonLabelNoKind", {
            day: dayName(d),
            from: fmtTime(m.start),
            to: fmtTime(m.end),
            name: name,
            kind: kind,
            room: room || T("app.detail.noRoom"),
          }) + lessonLabelTail(m, meetings, marks);
        var kindEl = kind ? el("span", { class: "dl-kind", text: kind }) : null;
        var roomEl = room ? roomNode(m) : null;
        var fullEl = isFullGroup(m)
          ? withWarnSign(el("span", { class: "dl-full", text: T("app.grid.groupFull") }))
          : null;
        var sep = function (a, b) {
          return a && b ? document.createTextNode(" · ") : null;
        };
        var button = el(
          "button",
          {
            class: "dl-lesson c" + colorOf(m.code) + (clash ? " is-soft" : ""),
            attrs: { type: "button", "aria-label": label, title: label },
            data: {
              lesson: lessonOf.get(m),
              slot: m.day + "|" + m.start + "|" + m.end,
              code: m.code,
              fk: "dl-" + lessonOf.get(m),
            },
          },
          [
            el("span", { class: "dl-line dl-hours" }, [
              el("span", { class: "cell-time", text: hours }),
              clash ? el("span", { class: "ev-badge", text: T("app.grid.clashBadge") }) : null,
            ]),
            el("b", { class: "dl-line dl-name", text: name }),
            kindEl || roomEl || fullEl
              ? el("span", { class: "dl-line dl-where" }, [
                  kindEl,
                  sep(kindEl, roomEl),
                  roomEl,
                  sep(kindEl || roomEl, fullEl),
                  fullEl,
                ])
              : null,
          ]
        );
        button._open = function () {
          openMeetingDetail(overlapPartners(m, meetings, marks), !!clash, button);
        };
        button.addEventListener("click", function () {
          button._open();
        });
        ul.appendChild(
          el("li", { class: "dl-item" }, [
            row.gap ? el("p", { class: "dl-gap", text: gapText(row.gap) }) : null,
            button,
          ])
        );
      });
      root.appendChild(
        el("section", { class: "dl-day", data: { day: d } }, [
          el("h4", { class: "dl-day-title", text: dayName(d) }),
          ul,
        ])
      );
    });
  }

  /**
   * ‏מצייר את הרשימה רק כשהמערכת שמוצגת התחלפה — לא בכל render(). בנייה
   * מחדש בכל ציור הייתה מפילה את הפוקוס מהכפתור ומנתקת את השיעור שפרטיו
   * פתוחים. כשהיא מתחלפת, השיעור שהיה פתוח (לפי מפתח השיעור, כמו בלוק
   * שנשמר ברשת) נשאר פתוח בחלופה החדשה, והפוקוס עובר אליו.
   */
  function renderDayList(sch, soft, shownIdx) {
    var root = ui.dayList;
    if (!root) return;
    setHidden(root, !sch);
    var s = runtime.solve;
    var shown = runtime.listShown || {};
    if (sch && shown.solve === s && shown.idx === shownIdx && root.firstChild) return;
    var open = runtime.detailEl && root.contains(runtime.detailEl) ? runtime.detailEl : null;
    var hadFocus = !!open && document.activeElement === open;
    clear(root);
    runtime.listShown = { solve: s, idx: sch ? shownIdx : -1 };
    if (!sch) return;
    buildDayList(root, sch, soft);
    if (!open) return;
    var again = root.querySelector('.dl-lesson[data-lesson="' + open.dataset.lesson + '"]');
    runtime.detailEl = again || open;
    if (again && hadFocus) {
      try {
        again.focus({ preventScroll: true });
      } catch (e) {
        again.focus();
      }
    }
  }

  /**
   * מפתח שיעור: קורס, סוג השיעור, ומספרו בתוך הרכיב (הרצאה פעמיים בשבוע היא
   * שני שיעורים). בניגוד ל-meetingKey אין בו קבוצה, יום או שעה — הם בדיוק
   * מה שמשתנה בין חלופות, והמפתח הוא מה שנשאר.
   */
  function lessonKey(m, ordinals) {
    var base = m.code + "|" + m.kind;
    ordinals[base] = (ordinals[base] || 0) + 1;
    return base + "|" + ordinals[base];
  }

  /**
   * איזה בלוק קיים ממשיך כל מפגש חדש. קודם מפגש של אותו שיעור (קורס וסוג)
   * **באותו יום ושעה** — הוא לא זז, ואסור שיזוז; רק אחר כך השאר, לפי הסדר.
   * בלי המעבר הראשון הרצאה שנפגשת פעמיים בשבוע, ושרק אחד ממפגשיה עבר,
   * הייתה מזיזה את שני הבלוקים — בניגוד ל-"so the student sees exactly
   * what moved".
   */
  function matchBlocks(plan, olds) {
    var byBase = Object.create(null);
    olds.forEach(function (node) {
      var base = node.dataset.base;
      (byBase[base] = byBase[base] || []).push(node);
    });
    var assign = plan.map(function () {
      return null;
    });
    var take = function (sameSlot) {
      plan.forEach(function (p, i) {
        if (assign[i]) return;
        var pool = byBase[p.base] || [];
        for (var j = 0; j < pool.length; j++) {
          if (pool[j] && (!sameSlot || pool[j].dataset.slot === p.slot)) {
            assign[i] = pool[j];
            pool[j] = null;
            return;
          }
        }
      });
    };
    take(true);
    take(false);
    var leftover = [];
    Object.keys(byBase).forEach(function (base) {
      byBase[base].forEach(function (node) {
        if (node) leftover.push(node);
      });
    });
    return { assign: assign, leftover: leftover };
  }

  /** מעביר אל target את התכונות והילדים של fresh, בלי להחליף את האלמנט. */
  function morphInto(target, fresh) {
    var i;
    for (i = target.attributes.length - 1; i >= 0; i--) {
      var name = target.attributes[i].name;
      if (!fresh.hasAttribute(name)) target.removeAttribute(name);
    }
    for (i = 0; i < fresh.attributes.length; i++) {
      var a = fresh.attributes[i];
      if (target.getAttribute(a.name) !== a.value) target.setAttribute(a.name, a.value);
    }
    while (target.firstChild) target.removeChild(target.firstChild);
    while (fresh.firstChild) target.appendChild(fresh.firstChild);
  }

  /** גיל בימים של חותמת ISO, או null אם אי אפשר לקרוא אותה. */
  function ageInDays(stamp) {
    var text = txt(stamp);
    if (!text) return null;
    var when = Date.parse(text);
    if (isNaN(when)) return null;
    return (Date.now() - when) / 86400000;
  }

  /** תאריך היום כ-‏"5.9.2026" — הסדר שבו כותבים תאריך בעברית. */
  function todayLabel() {
    var d = new Date();
    return d.getDate() + "." + (d.getMonth() + 1) + "." + d.getFullYear();
  }

  /** מפגש, ואיתו מי שחופף לו בכוונה — כדי שהפאנל יראה את שני הצדדים. */
  function overlapPartners(m, meetings, marks) {
    if (!txt(marks[meetingKey(m)])) return [m];
    return [m].concat(
      meetings.filter(function (other) {
        if (other === m) return false;
        if (other.day !== m.day) return false;
        if (other.start >= m.end || m.start >= other.end) return false;
        return !!txt(marks[meetingKey(other)]);
      })
    );
  }

  /**
   * גובה השעה נגזר מהתוכן: הגובה הקטן ביותר שבו **כל** בלוק ברשת מציג את
   * שלוש השורות שלו במלואן. שום שורה אינה יורדת ושום דבר אינו נחתך
   * (DESIGN.md, "Results page", פריט 5, 2026-09-30).
   *
   * ‏החליף את fitBlocks(), שהוריד שורות מבלוק שלא נכנס. הוא רץ בתוך
   * renderScheduleStep, מיד אחרי הבנייה — ולכן מדד פריסה שעוד לא הייתה
   * הסופית: הגופן Heebo נטען אחריו ורחב מגופן הגיבוי, והרשת עוד לא הייתה
   * ברוחבה. הוא מצא "נכנס", לא רץ שוב, והבלוק הציג חצי שורה חתוכה
   * (DEFERRED.md, "Grid blocks ship with lecturer names sliced in half").
   * כאן המדידה רצה אחרי הפריסה — ב-requestAnimationFrame — ושוב בכל פעם
   * שהיא יכולה להשתנות: שינוי רוחב (ResizeObserver), סיום טעינת גופן,
   * ומעבר להדפסה. ראו wireRefit().
   *
   * ‏איך: לרגע אחד כל בלוק מקבל את גובהו הטבעי (‎.is-measuring‎ ב-CSS), והגובה
   * הזה מחולק במספר משבצות ה-15 דקות שהבלוק תופס. המקסימום הוא ‎--slot-h‎
   * של הרשת הזו. הרוחב אינו תלוי בגובה, ולכן מדידה אחת מספיקה — ובכל זאת
   * התוצאה נבדקת, ומשבצת מתווספת פיקסל אם בלוק כלשהו עדיין גולש.
   */
  //: רצפה בלבד, לא גובה קבוע: רשת שכל שיעוריה ארוכים לא נדחסת עד שתוויות
  //: השעה נוגעות זו בזו.
  var SLOT_H_FLOOR = 12;

  function sizeGrid(root, floor) {
    if (!root) return;
    var blocks = root.querySelectorAll(".ev");
    // ‏רשת ריקה או מוסתרת: אין מה למדוד, ומדידה של אפס הייתה קובעת גובה
    // אפס. כשהיא תופיע, ה-ResizeObserver יקרא לכאן שוב.
    if (!blocks.length || !root.getClientRects().length) {
      root.style.removeProperty("--slot-h");
      return false;
    }
    // ‏בזמן תנועה בין חלופות הגובה והרוחב של הבלוקים הם של התנועה, לא של
    // התוכן — ערכי אנימציה גוברים גם על ‎.is-measuring‎. מדידה עכשיו הייתה
    // מחזירה את גובה החלופה הקודמת. לכן מחכים שהתנועה תנחת ומודדים אז;
    // ובהדפסה, שאין לה זמן לחכות, התנועה מסתיימת מיד.
    var moving = moveAnimations(root);
    if (moving.length) {
      if (window.matchMedia && window.matchMedia("print").matches) {
        moving.forEach(function (a) {
          a.finish();
        });
      } else {
        if (!root._sizeAfterMove) {
          root._sizeAfterMove = true;
          Promise.all(
            moving.map(function (a) {
              return a.finished.catch(function () {
                return null; // בוטלה בהחלפה הבאה — שגם היא תמדוד
              });
            })
          ).then(function () {
            root._sizeAfterMove = false;
            requestGridSizing();
          });
        }
        return false;
      }
    }
    setClass(root, "is-measuring", true);
    // ‏floor: רק השכבה "צפייה במערכת המלאה" מורידה אותו, כדי שהשבוע כולו
    // ייכנס לגובה החלון (fitSheetToWindow). כל השאר — 12px.
    var need = floor === undefined ? SLOT_H_FLOOR : floor;
    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i];
      var rows = Math.max(1, num(b.dataset.rows, 1));
      var cs = getComputedStyle(b);
      var outer =
        b.getBoundingClientRect().height +
        num(parseFloat(cs.marginTop), 0) +
        num(parseFloat(cs.marginBottom), 0);
      need = Math.max(need, outer / rows);
    }
    setClass(root, "is-measuring", false);

    var slot = Math.ceil(need - 0.01);
    root.style.setProperty("--slot-h", slot + "px");
    // ‏scrollHeight ו-clientHeight מעוגלים לפיקסל שלם, ולכן בלוק שנכנס
    // בדיוק יכול להיראות גולש בחצי פיקסל. לא מנחשים: בודקים ומוסיפים.
    for (var guard = 0; guard < 4 && anyBlockOverflows(blocks); guard++) {
      slot += 1;
      root.style.setProperty("--slot-h", slot + "px");
    }
    return true;
  }

  function anyBlockOverflows(blocks) {
    for (var i = 0; i < blocks.length; i++) {
      if (blocks[i].scrollHeight > blocks[i].clientHeight) return true;
    }
    return false;
  }

  /** רשת שלב 5 — ובהדפסה, עמוד אחד כשאפשר. */
  function sizeGrids() {
    if (gridSizingFrame && window.cancelAnimationFrame) {
      window.cancelAnimationFrame(gridSizingFrame);
    }
    gridSizingFrame = 0;
    fitScreenGrid();
    fitGridToPage();
    scrollGridToFirstLesson();
    updatePinnedDays();
  }

  /**
   * השבוע כולו על המסך (DESIGN.md, "Layout", סדר ההתאמה; ‏≥1200px, מסך בלבד).
   *
   * כל מדידה מתחילה מאפס: גובה שעה מהתוכן, שלוש שורות בכל בלוק, כרטיסים
   * מלאים. משם, כל צעד רק אם הקודם לא הספיק:
   *   1. תמיד (CSS): אין עמודה ליום ו׳ ריק, כותרת הימים בשורה אחת.
   *   2. הכרטיסים הופכים לרצועה דקה (‎.is-strip‎), ומודדים שוב.
   *   3. גובה השעה הוא מה שנכנס, ובלוק נמוך מוותר על שורה 3 ואז על שורה 2 —
   *      שורה שלמה או כלום. שם הקורס נשאר תמיד, במלואו.
   *   4. כשגם שם קורס כלשהו אינו נכנס: חזרה לגובה מהתוכן ולשלוש שורות,
   *      והרשת נגללת בתוכה. הרצועה נשארת.
   * הצעד שחל נרשם ב-data-fit של ‎#step-schedule‎.
   *
   * ‏מה שהפיל את fitBlocks() (DEFERRED.md, "Grid blocks ship with lecturer
   * names sliced in half") היה מדידה לפני שהפריסה התייצבה. כאן כל המדידות
   * רצות מתוך sizeGrids — אחרי הפריסה, ושוב בכל שינוי רוחב, גופן ומעבר
   * להדפסה — ובסוף נבדק שאף בלוק אינו גולש. בלוק שגולש מוותר על שורה נוספת,
   * ואם גם שורת השם לבדה גולשת, חוזרים לצעד 4. אין חיתוך באמצע שורה.
   *
   * ‏הכל קורה בתוך אותו פריים, לפני הציור, ולכן ההחזרה לאפס אינה נראית.
   * והתוצאה דטרמיניסטית: מדידה חוזרת מאותו מצב מגיעה לאותו צעד, כך
   * שה-ResizeObserver אינו נכנס ללולאה בין שני צעדים.
   */
  function fitScreenGrid() {
    var grid = ui.grid;
    var box = ui.gridScroll;
    var col = ui.steps && ui.steps.schedule;
    if (!grid) return;
    var printing = !!(window.matchMedia && window.matchMedia("print").matches);
    // ‏בזמן תנועה בין חלופות לא מודדים ולא מאפסים — sizeGrid מחכה לנחיתה
    // ומבקש מדידה חוזרת אחריה.
    if (!printing && moveAnimations(grid).length) {
      sizeGrid(grid);
      return;
    }
    clearShortLines(grid);
    if (col) setClass(col, "is-strip", false);
    // ‏"צפייה במערכת המלאה": במסך צר תמיד, ברחב רק בצעד 4. ברחב הכפתור
    // מוסתר לאורך כל המדידה ומוצג רק בסופה, כדי שהצעד ייקבע תמיד באותו
    // מצב של שורת הכותרת — אחרת כפתור שנשאר מהמדידה הקודמת היה יכול
    // לגלוש לשורה שנייה, להקטין את התיבה, ולהשאיר את הרשת בצעד 4.
    var wide = isWide();
    setHidden(ui.btnFull, wide);
    var measured = sizeGrid(grid);
    if (!col) return;
    if (!wide || !measured || !box || box.hidden) {
      col.removeAttribute("data-fit");
      return;
    }
    if (gridFits(box)) return col.setAttribute("data-fit", "1");
    setClass(col, "is-strip", true);
    if (gridFits(box)) return col.setAttribute("data-fit", "2");
    if (shortenBlocks(grid, box)) return col.setAttribute("data-fit", "3");
    clearShortLines(grid);
    sizeGrid(grid);
    col.setAttribute("data-fit", "4");
    setHidden(ui.btnFull, false);
  }

  function gridFits(box) {
    return box.scrollHeight <= box.clientHeight + 1;
  }

  function clearShortLines(grid) {
    var blocks = grid.querySelectorAll(".ev[data-lines]");
    for (var i = 0; i < blocks.length; i++) blocks[i].removeAttribute("data-lines");
    setClass(grid, "fit-m1", false);
    setClass(grid, "fit-m2", false);
  }

  //: שעה = ארבע משבצות של 15 דקות.
  var SLOTS_PER_HOUR = 60 / SLOT_MINUTES;

  /**
   * צעד 3. מחזיר false כשאין לו פתרון — אז fitScreenGrid עובר לצעד 4.
   *
   * לכל בלוק נמדד הגובה הטבעי שלו בשלוש שורות, בשתיים ובאחת, וההחלטה לכל
   * בלוק היא כמה שורות נכנסות בשטח שלו בגובה השעה החדש.
   */
  function shortenBlocks(grid, box) {
    var blocks = grid.querySelectorAll(".ev");
    var slots = grid.querySelectorAll(".tl").length;
    var head = grid.querySelector(".hd");
    if (!blocks.length || !slots || !head) return false;
    var avail = box.clientHeight - head.getBoundingClientRect().height;
    // ‏רבע פיקסל מטה: עיגול כלפי מעלה היה משאיר את הרשת גבוהה מהתיבה בשבריר.
    var slot = Math.floor((avail / slots) * 4) / 4;
    if (!(slot > 0)) return false;

    // ‏תוויות השעה: השעה כולה (ארבע משבצות) חייבת להכיל את התווית.
    var hour = grid.querySelector(".tl.hour");
    if (hour) {
      var range = document.createRange();
      range.selectNodeContents(hour);
      var labelH = range.getBoundingClientRect().height + 2;
      if (slot * SLOTS_PER_HOUR < labelH) return false;
    }

    var heights = [[], [], []]; // ‏[שורה אחת, שתיים, שלוש]
    setClass(grid, "is-measuring", true);
    [["", 2], ["fit-m2", 1], ["fit-m1", 0]].forEach(function (pass) {
      if (pass[0]) setClass(grid, pass[0], true);
      for (var j = 0; j < blocks.length; j++) {
        var cs = getComputedStyle(blocks[j]);
        heights[pass[1]][j] =
          blocks[j].getBoundingClientRect().height +
          num(parseFloat(cs.marginTop), 0) +
          num(parseFloat(cs.marginBottom), 0);
      }
    });
    setClass(grid, "is-measuring", false);
    setClass(grid, "fit-m1", false);
    setClass(grid, "fit-m2", false);

    var lines = [];
    var i;
    for (i = 0; i < blocks.length; i++) {
      var room = Math.max(1, num(blocks[i].dataset.rows, 1)) * slot;
      if (heights[0][i] > room) return false; // ‏גם שם הקורס לבדו אינו נכנס
      lines[i] = heights[2][i] <= room ? 3 : heights[1][i] <= room ? 2 : 1;
    }
    grid.style.setProperty("--slot-h", slot + "px");
    for (i = 0; i < blocks.length; i++) {
      if (lines[i] < 3) blocks[i].setAttribute("data-lines", String(lines[i]));
    }
    // ‏הבדיקה, לא ההנחה: בלוק שעדיין גולש (עיגול) מוותר על שורה נוספת.
    for (var pass = 0; pass < 2; pass++) {
      var over = false;
      for (i = 0; i < blocks.length; i++) {
        if (blocks[i].scrollHeight <= blocks[i].clientHeight) continue;
        over = true;
        if (lines[i] === 1) return false;
        lines[i] -= 1;
        blocks[i].setAttribute("data-lines", String(lines[i]));
      }
      if (!over) break;
    }
    return !anyBlockOverflows(blocks) && gridFits(box);
  }

  /* --- הפריסה הרחבה (DESIGN.md, "Layout", ‏≥1200px) -------------------- */

  //: אותו תנאי בדיוק כמו בלוק הפריסה הרחבה ב-style.css. ‏"screen" ולא רק
  //: רוחב: הדפסה מחלון רחב אינה פריסה רחבה, והנייר אינו משתנה.
  var WIDE_QUERY = "screen and (min-width: 1200px)";

  function isWide() {
    return !!(window.matchMedia && window.matchMedia(WIDE_QUERY).matches);
  }

  /**
   * רשת שגבוהה מהתיבה שלה נגללת בתוכה (צעד 4 של סדר ההתאמה), ונפתחת
   * גלולה אל השיעור הראשון. "נפתחת": פעם אחת לכל מערכת שמוצגת — גלילה של
   * הסטודנט/ית אינה נדרסת בכל מדידה חוזרת.
   */
  function scrollGridToFirstLesson() {
    var box = ui.gridScroll;
    var grid = ui.grid;
    if (!box || !grid || !isWide()) return;
    var shown = runtime.gridShown || {};
    if (shown.idx === undefined || shown.idx < 0) return;
    if (box.scrollHeight <= box.clientHeight + 1) return;
    if (runtime.gridScrolledFor &&
        runtime.gridScrolledFor.solve === shown.solve &&
        runtime.gridScrolledFor.idx === shown.idx) return;
    var blocks = grid.querySelectorAll(".ev");
    if (!blocks.length) return;
    // ‏מהשורה של הבלוק ולא ממיקומו על המסך: בזמן תנועה בין חלופות המיקום
    // הוא של התנועה. שורה 1 היא כותרות הימים, וכל שורה אחריה 15 דקות.
    var first = Infinity;
    for (var i = 0; i < blocks.length; i++) {
      first = Math.min(first, parseInt(blocks[i].style.gridRowStart, 10) || 2);
    }
    // ‏הרשת כבר מתחילה חצי שעה (שתי משבצות) לפני השיעור הראשון — gridBounds —
    // ולכן ברוב המקרים זה 0. וזה בדיוק העניין: מערכת קודמת שנגללה למטה אינה
    // משאירה את הבאה גלולה.
    var slot = parseFloat(grid.style.getPropertyValue("--slot-h")) || 0;
    box.scrollTop = Math.max(0, (first - 2 - 2) * slot);
    runtime.gridScrolledFor = { solve: shown.solve, idx: shown.idx };
  }

  /**
   * ‏הכותרת הדקה והסרגל התחתון קיימים רק בצר: כשהחלון מתרחב הם נעלמים,
   * ‏וכשהוא מצטמצם הם חוזרים לפי מיקום הגלילה.
   */
  function onWideChange() {
    updateHeaderThin();
    renderHeaderStep();
    renderBottomBar();
    updatePinnedDays();
    requestGridSizing();
  }

  /** השבוע הריק שלפני הבחירה: א׳–ה׳, בלי שעות. נבנה פעם אחת. */
  function renderPlaceholderWeek() {
    if (!ui.placeholder) return;
    // ‏סמסטר בלי מועדים: ההודעה שבמקום התוצאות כבר אומרת מה יקרה, ושבוע
    // ‏ריק עם "המערכת תופיע כאן" היה מבטיח מה שאי אפשר עדיין.
    setHidden(ui.placeholder, state.codes.length > 0 || !!noTimesCase());
    if (!ui.placeholderDays || ui.placeholderDays.childNodes.length) return;
    [1, 2, 3, 4, 5].forEach(function (d) {
      ui.placeholderDays.appendChild(
        el("div", { class: "week-empty-day" }, [
          el("span", { class: "week-empty-hd", text: Tf("app.grid.dayHeader", { day: dayLetter(d) }) }),
        ])
      );
    });
  }

  //: ‏A4 לאורך: הצד הארוך הוא 297 מ"מ, וזה גובה העמוד המודפס. ‏@page
  //: מכריז בדיוק על הגודל הזה (style.css), ולכן זה לא ניחוש.
  var PRINT_PAGE_PX = (297 * 96) / 25.4;
  var PRINT_FONT_MAX = 13;
  var PRINT_FONT_MIN = 10;
  var PRINT_FONT_STEP = 0.5;

  /**
   * עמוד אחד כשאפשר — על ידי גופן, לא על ידי השמטה.
   *
   * רשת שנשפכת לעמוד שני נשברת באמצע שעה, ושורת כותרות הימים נשארת
   * מאחור: אין דרך ב-CSS לחזור על שורת כותרות ברשת grid (‏thead עושה זאת
   * בטבלה, ‏position: fixed אינו חוזר בעמודים נוספים ב-Chrome). לכן הפתרון
   * אינו לנהל את השבירה אלא לא להגיע אליה.
   *
   * ‏עד 2026-09-30 הפונקציה הקטינה את גובה המשבצת עד 12px, ו-fitBlocks()
   * הוריד את השורות שלא נכנסו. עכשיו גובה השעה נגזר מהתוכן (sizeGrid), ולכן
   * מה שמוקטן הוא גופן הבלוקים — בצעדים של 0.5px, מ-13px ועד 10px — ואחרי כל
   * צעד גובה השעה נמדד מחדש, ושלוש השורות נשארות בכל בלוק. זה החריג היחיד
   * לרצפת ה-13px, והוא חל על הנייר בלבד (DESIGN.md, "Results page", Print).
   *
   * ‏כשגם 10px אינו מספיק, הגופן חוזר ל-13px והדף מתחלק לשני עמודים: עמוד
   * אחד שקשה לקרוא אינו שיפור על שני עמודים קריאים — ואם העמוד האחד אינו
   * מתקבל בתמורה, אין סיבה לשלם בקריאות.
   */
  function fitGridToPage() {
    var grid = ui.grid;
    if (!grid) return;
    grid.style.removeProperty("--ev-font-print");
    if (!window.matchMedia || !window.matchMedia("print").matches) return;
    fitFontToPage(grid, function () {
      return document.body.scrollHeight;
    });
  }

  /**
   * ההתאמה עצמה: גופן הבלוקים יורד בצעדים של 0.5px, ואחרי כל צעד גובה השעה
   * נמדד מחדש מהתוכן, עד שהגובה נכנס. שלוש השורות נשארות בכל בלוק.
   *
   * ‏בלי opts — ההדפסה, בדיוק כמו תמיד: מ-13px עד 10px, ואם גם 10px אינו
   * מספיק, חזרה ל-13px ושני עמודים. אותה פונקציה משמשת את גיליון ה-A4 של
   * השכבה (כך שהוא מראה בדיוק את מה שיודפס) ואת התאמת השכבה לגובה החלון
   * (opts: limit, max, min, floor, ‏keepMin — להישאר בגופן הקטן ביותר).
   * מחזירה את הגופן שנקבע, ב-px.
   */
  function fitFontToPage(grid, pageHeight, opts) {
    opts = opts || {};
    var limit = opts.limit === undefined ? PRINT_PAGE_PX : opts.limit;
    var max = opts.max === undefined ? PRINT_FONT_MAX : opts.max;
    var min = opts.min === undefined ? PRINT_FONT_MIN : opts.min;
    if (!grid.querySelector(".ev")) return max;
    for (var f = max; f >= min; f -= PRINT_FONT_STEP) {
      grid.style.setProperty("--ev-font-print", f + "px");
      sizeGrid(grid, opts.floor);
      if (pageHeight() <= limit) return f;
    }
    if (opts.keepMin) return min;
    grid.style.removeProperty("--ev-font-print");
    sizeGrid(grid, opts.floor);
    return PRINT_FONT_MAX;
  }

  /* --- המערכת המלאה (DESIGN.md, "Results page", 2) ----------------------- */

  //: ‏הרצפה של ההתאמה לחלון. אין לה משמעות של קריאות — "הגדלה" היא התשובה
  //: לזה — רק גבול ללולאה. מתחת לה השכבה נשארת בגופן הזה ונגללת.
  var SHEET_FIT_MIN = 3;

  function printSheet() {
    try {
      window.print();
    } catch (e) {
      /* דפדפן בלי הדפסה — לא נורא */
    }
  }

  function sheetOpen() {
    return !!ui.sheetLayer && !ui.sheetLayer.hidden;
  }

  function wireSheetLayer() {
    if (!ui.btnFull || !ui.sheetLayer) return;
    ui.btnFull.addEventListener("click", openSheet);
    if (ui.sheetClose) ui.sheetClose.addEventListener("click", closeSheet);
    if (ui.sheetPrint) ui.sheetPrint.addEventListener("click", printSheet);
    if (ui.sheetZoom) {
      ui.sheetZoom.addEventListener("click", function () {
        setSheetZoom(!runtime.sheetZoom);
      });
    }
    // ‏הבלוקים בשכבה נבנים ב-buildGrid, ולכן נושאים את פתיחת פרטי השיעור.
    // הפאנל שייך לדף שמתחת לשכבה; כאן לחיצה אינה עושה דבר.
    [ui.sheetGrid, ui.sheetFitGrid].forEach(function (grid) {
      if (!grid) return;
      grid.addEventListener(
        "click",
        function (ev) {
          ev.stopPropagation();
        },
        true
      );
    });
    // ‏על המסמך ולא על השכבה: לחיצה על רקע הסרגל מעבירה את הפוקוס ל-body,
    // ‏ו-Esc משם עדיין צריך לסגור.
    document.addEventListener("keydown", function (ev) {
      if (!sheetOpen()) return;
      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        closeSheet();
      } else if (ev.key === "Tab") {
        trapSheetFocus(ev);
      }
    });
    // ‏חלון שמשנה גודל (סיבוב טלפון) מתאים את השבוע מחדש לגובה החדש.
    var frame = 0;
    window.addEventListener("resize", function () {
      if (!sheetOpen() || frame) return;
      frame = window.requestAnimationFrame(function () {
        frame = 0;
        fitSheetToWindow();
      });
    });
  }

  /** ‏Tab ו-Shift+Tab מסתובבים בתוך השכבה בלבד. */
  function trapSheetFocus(ev) {
    var items = [ui.sheetZoom, ui.sheetPrint, ui.sheetClose, ui.sheetScroll].filter(Boolean);
    if (!items.length) return;
    var first = items[0];
    var last = items[items.length - 1];
    var at = document.activeElement;
    var inside = ui.sheetLayer.contains(at);
    if (ev.shiftKey && (at === first || !inside)) {
      ev.preventDefault();
      last.focus();
    } else if (!ev.shiftKey && (at === last || !inside)) {
      ev.preventDefault();
      first.focus();
    }
  }

  function openSheet() {
    if (!ui.sheetLayer || sheetOpen() || !activeSchedule()) return;
    runtime.sheetReturn = document.activeElement;
    // ‏כל מה שמחוץ לשכבה יוצא מסדר ה-Tab ומעץ הנגישות. מה שכבר היה inert
    // נשאר כך גם אחרי הסגירה.
    runtime.sheetInert = [];
    [].slice.call(document.body.children).forEach(function (node) {
      if (node === ui.sheetLayer || node.inert || node.tagName === "SCRIPT") return;
      node.inert = true;
      runtime.sheetInert.push(node);
    });
    setClass(document.documentElement, "has-sheet", true);
    setHidden(ui.sheetLayer, false);
    // ‏כל פתיחה מתחילה בהתאמה לחלון.
    setSheetZoom(false, true);
    renderSheet();
    if (ui.sheetClose) ui.sheetClose.focus();
  }

  function closeSheet() {
    if (!sheetOpen()) return;
    setHidden(ui.sheetLayer, true);
    setClass(document.documentElement, "has-sheet", false);
    (runtime.sheetInert || []).forEach(function (node) {
      node.inert = false;
    });
    runtime.sheetInert = [];
    if (ui.sheetGrid) clear(ui.sheetGrid);
    if (ui.sheetFitGrid) clear(ui.sheetFitGrid);
    var back = runtime.sheetReturn;
    runtime.sheetReturn = null;
    // ‏הכפתור שפתח; ואם הוא כבר אינו על המסך (החלון הורחב ויצא מצעד 4),
    // ‏"הדפסה" שלידו.
    if (!back || !back.isConnected || !back.getClientRects().length) back = ui.btnPrint;
    if (back) back.focus();
  }

  /**
   * החלופה שנבחרה, פעמיים, ושתיהן מ-buildGrid():
   *  - **גיליון ה-A4** (‎#sheet-grid‎) — פריסת הנייר, מותאם בדיוק כמו בהדפסה.
   *    הגופן שלו הוא "גודל ההדפסה", והוא מה ש"הגדלה" מראה, בגודלו האמיתי.
   *  - **השבוע בגודל החלון** (‎#sheet-fit-grid‎) — מה שמוצג בפתיחה.
   *    ‏fitSheetToWindow() מתאים את הגופן שלו לגובה החלון, ולעולם לא מעל
   *    גודל ההדפסה.
   * נקרא בפתיחה, ושוב בכל ציור של המערכת כשהשכבה פתוחה.
   */
  function renderSheet() {
    if (!sheetOpen() || !ui.sheet || !ui.sheetGrid) return;
    var sch = activeSchedule();
    if (!sch) return closeSheet();
    setText(ui.sheetTitle, Tf("app.sheet.title", { n: num(state.activeSchedule, 0) + 1 }));
    setText(ui.sheetHead, ui.printHead ? ui.printHead.textContent : "");
    // ‏המערכת חלקית (partialTimes): השכבה אומרת זאת כמו הדף, בשתי התצוגות שלה.
    // ‏לפני המדידה — השורה היא חלק מהגובה שנכנס לחלון ולעמוד.
    var partial = ui.partialTimes && !ui.partialTimes.hidden ? ui.partialTimes.textContent : "";
    [ui.sheetPartial, ui.sheetFitPartial].forEach(function (line) {
      if (!line) return;
      setText(line, partial);
      setHidden(line, !partial);
    });
    var soft = softConflictInfo(sch);
    // ‏הגיליון נמדד גם כשהוא מוסתר (visibility, לא display) — זה גודל ההדפסה.
    setClass(ui.sheet, "is-fitted", false);
    clear(ui.sheetGrid);
    buildGrid(ui.sheetGrid, sch, soft);
    runtime.sheetPrintFont = fitFontToPage(ui.sheetGrid, function () {
      return ui.sheet.scrollHeight;
    });
    setClass(ui.sheet, "is-fitted", true);
    if (ui.sheetFitGrid) {
      clear(ui.sheetFitGrid);
      buildGrid(ui.sheetFitGrid, sch, soft);
    }
    // ‏השכבה היא תמונה: הבלוקים נקראים בשמם המלא, אבל אינם עצירות Tab —
    // הפרטים שלהם שייכים לרשת שבדף.
    [].slice.call(ui.sheetLayer.querySelectorAll(".ev")).forEach(function (b) {
      b.tabIndex = -1;
    });
    fitSheetToWindow();
  }

  /**
   * השבוע כולו בגובה החלון, בלי גלילה: אותה לולאה של ההדפסה
   * (fitFontToPage), כשהגבול הוא גובה האזור שמתחת לסרגל במקום גובה העמוד.
   * מתחילה בגודל ההדפסה ויורדת ככל שצריך; שלוש השורות נשארות בכל בלוק.
   * רצפת המשבצת היא תווית השעה (רבע ממנה), לא 12px — אחרת שבוע של 12 שעות
   * לא היה נכנס לחלון נמוך בשום גופן.
   */
  function fitSheetToWindow() {
    var grid = ui.sheetFitGrid;
    var box = ui.sheetScroll;
    if (!grid || !box || !sheetOpen() || runtime.sheetZoom) return;
    if (!grid.querySelector(".ev")) return;
    var floor = 1;
    var hour = grid.querySelector(".tl.hour");
    if (hour) {
      var range = document.createRange();
      range.selectNodeContents(hour);
      floor = Math.ceil((range.getBoundingClientRect().height + 2) / SLOTS_PER_HOUR);
    }
    var frame = ui.sheetFit || grid;
    runtime.sheetFitFont = fitFontToPage(
      grid,
      function () {
        return frame.getBoundingClientRect().height;
      },
      {
        limit: box.clientHeight,
        max: num(runtime.sheetPrintFont, PRINT_FONT_MAX),
        min: SHEET_FIT_MIN,
        floor: floor,
        keepMin: true,
      }
    );
  }

  /** ‏"הגדלה": הגיליון בגודל ההדפסה ונגלל; לחיצה נוספת — חזרה להתאמה. */
  function setSheetZoom(on, quiet) {
    runtime.sheetZoom = !!on;
    setClass(ui.sheetLayer, "is-zoomed", runtime.sheetZoom);
    if (ui.sheetZoom) ui.sheetZoom.setAttribute("aria-pressed", runtime.sheetZoom ? "true" : "false");
    if (ui.sheetScroll) {
      ui.sheetScroll.scrollTop = 0;
      ui.sheetScroll.scrollLeft = 0;
    }
    if (!quiet && !runtime.sheetZoom) fitSheetToWindow();
  }

  /**
   * מדידה בפריים הבא, אחרי שהפריסה של הציור הנוכחי קרתה — ולפני שהוא
   * נצבע, כך שהגובה הזמני לעולם אינו נראה. כמה בקשות באותו פריים הן מדידה
   * אחת.
   */
  var gridSizingFrame = 0;

  function requestGridSizing() {
    if (gridSizingFrame) return;
    if (!window.requestAnimationFrame) {
      sizeGrids();
      return;
    }
    gridSizingFrame = window.requestAnimationFrame(function () {
      gridSizingFrame = 0;
      sizeGrids();
    });
  }


  /* --- ויתורים נמדדים ------------------------------------------------ */

  /** שם האילוץ, בלשון "לוותר על X". */
  function relaxLabel(item) {
    var d = item.detail || {};
    if (item.kind === "friday") return T("app.relax.kind.friday");
    if (item.kind === "earliest")
      return Tf("app.relax.kind.earliest", { time: fmtTime(num(d.was, 0)) });
    if (item.kind === "latest")
      return Tf("app.relax.kind.latest", { time: fmtTime(num(d.was, 0)) });
    if (item.kind === "blocked")
      return Tf("app.relax.kind.blocked", {
        day: dayName(num(d.day, 0)),
        from: fmtTime(num(d.start, 0)),
        to: fmtTime(num(d.end, 0)),
      });
    return txt(item.kind);
  }

  /** שם האילוץ בלשון "מה מוחזר" — לכפתור הביטול. */
  function relaxRestoreName(kind, detail) {
    var d = detail || {};
    if (kind === "friday") return T("app.relax.restoreName.friday");
    if (kind === "swap")
      return Tf("app.relax.restoreName.swap", { course: courseRefText(d.from, d.fromName) });
    if (kind === "earliest")
      return Tf("app.relax.restoreName.earliest", { time: fmtTime(num(d.was, 0)) });
    if (kind === "latest")
      return Tf("app.relax.restoreName.latest", { time: fmtTime(num(d.was, 0)) });
    if (kind === "blocked")
      return Tf("app.relax.restoreName.blocked", {
        day: dayName(num(d.day, 0)),
        from: fmtTime(num(d.start, 0)),
        to: fmtTime(num(d.end, 0)),
      });
    return txt(kind);
  }

  /**
   * המחיר, כפי שנמדד מהמערכות שהוויתור באמת פתח.
   *
   * ‏"12 מערכות" בלי "וכולן עם יום שישי" מוכר את הוויתור בלי המחיר שלו.
   */
  function relaxCost(cost) {
    var c = cost || {};
    var n = num(c.n, 0);
    var of = num(c.of, 0);
    if (c.metric === "friday") {
      if (!n) return T("app.relax.cost.fridayNone");
      return n >= of
        ? T("app.relax.cost.fridayAll")
        : Tf("app.relax.cost.fridaySome", { n: n, of: of });
    }
    if (c.metric === "starts_at")
      return Tf("app.relax.cost.startsAt", { time: fmtTime(num(c.minutes, 0)) });
    if (c.metric === "ends_at")
      return Tf("app.relax.cost.endsAt", { time: fmtTime(num(c.minutes, 0)) });
    if (c.metric === "uses_window") {
      if (!n) return T("app.relax.cost.windowNone");
      return n >= of
        ? T("app.relax.cost.windowAll")
        : Tf("app.relax.cost.windowSome", { n: n, of: of });
    }
    return "";
  }

  /** כמה נפתח — או למה אין מספר. ‏null אינו 0. */
  function relaxOpens(item) {
    if (item.schedules === null || item.schedules === undefined)
      return { text: T("app.relax.unmeasured"), title: T("app.relax.unmeasuredTitle") };
    if (!item.schedules) return { text: T("app.relax.useless"), title: "" };
    return {
      text:
        item.schedules === 1
          ? T("app.relax.opensOne")
          : Tf("app.relax.opens", { n: item.schedules }),
      title: "",
    };
  }

  /**
   * מחיל ויתור, וזוכר **את ההיפוך שלו בלבד**.
   *
   * לא צילום של כל ההעדפות: ביטול שמשחזר מצב שלם היה דורס כל שינוי אחר
   * שנעשה בינתיים. היפוך ממוקד לא יכול לעשות את זה — הוא נוגע רק
   * באילוץ שהורפה.
   */
  function applyRelaxation(item) {
    var deltas = [item.apply];
    if (item.combines_with) deltas.push(item.combines_with.apply);
    var patch = {};
    var restores = [];
    deltas.forEach(function (delta, i) {
      var kind = i === 0 ? item.kind : item.combines_with.kind;
      var detail = i === 0 ? item.detail : item.combines_with.detail;
      restores.push({ kind: kind, detail: detail, was: relaxSnapshot(delta) });
      Object.keys(delta).forEach(function (key) {
        if (key === "forbid_friday") patch.forbidFriday = delta[key];
        else if (key === "earliest") patch.earliest = delta[key];
        else if (key === "latest") patch.latest = delta[key];
        else if (key === "drop_blocked_window") {
          var w = delta[key];
          patch.blocked = (patch.blocked || state.blocked || []).filter(function (b) {
            return !(b[0] === w[0] && b[1] === w[1] && b[2] === w[2]);
          });
        }
      });
    });
    runtime.lastRelax = { restores: restores, applied: patch };
    setState(patch);
    toast(
      Tf("app.relax.applied", {
        what: restores.map(function (r) { return relaxRestoreName(r.kind, r.detail); })
                      .join(" ו"),
        n: num(item.schedules, 0),
      }),
      "ok"
    );
  }

  /** ‏"11026 פיזיקה 2ב" — לטוסט ולהודעת הביטול, שהם טקסט רציף. */
  function courseRefText(code, name) {
    return Tf("app.schedule.swapCourse", { code: txt(code), name: txt(name) });
  }

  /**
   * ‏"11026 פיזיקה 2ב שייך לתוכנית של ביוטכנולוגיה. בתוכנית שלך: פיזיקה 2 IE
   * ‏(11210)" וכפתור "להחליף". השם ב-‎<bdi>‎ והקוד ב-ltrCode, כמו ב"בתוכנית
   * ‏שלך" של החיפוש: "IE" לטיני בתוך עברית, ובלי בידוד הסוגריים מתהפכים.
   */
  function swapSuggestion(sw) {
    var owners = (sw.from_programs || []).map(txt).filter(Boolean);
    var line = el("span", { class: "swap-text" });
    fillNodes(line, owners.length ? T("app.schedule.swap") : T("app.schedule.swapNoOwner"), {
      from: fillNodes(document.createDocumentFragment(), T("app.schedule.swapFrom"), {
        code: ltrCode(sw.from),
        name: el("bdi", { text: txt(sw.from_name) }),
      }),
      owners: document.createTextNode(owners.join(", ")),
      to: fillNodes(document.createDocumentFragment(), T("app.schedule.swapTo"), {
        code: ltrCode(sw.to),
        name: el("bdi", { text: txt(sw.to_name) }),
      }),
    });
    return el("li", { class: "suggestion-swap" }, [
      line,
      el("button", {
        class: "btn btn-outline btn-sm swap-apply",
        attrs: {
          type: "button",
          title: Tf("app.schedule.swapApplyTitle", {
            from: courseRefText(sw.from, sw.from_name),
            to: courseRefText(sw.to, sw.to_name),
          }),
        },
        data: { fk: "swap-" + txt(sw.from) },
        text: T("app.schedule.swapApply"),
        on: { click: function () { applySwap(sw); } },
      }),
    ]);
  }

  /**
   * ‏החלפה בלחיצה: מוריד את הקורס שמחוץ לתוכנית ומוסיף את התאום שלו —
   * ‏``toggleCourse`` ו-``addCourse``, אותן פעולות כמו ביד. נזכרת ב-
   * ‏``runtime.lastRelax`` כמו ויתור, ולכן מקבלת את אותה הודעת ביטול.
   * ‏הדירוג של המרצים בקורס שירד נשמר בצד, כדי שהביטול יחזיר גם אותו.
   */
  function applySwap(sw) {
    var from = txt(sw.from);
    var to = txt(sw.to);
    if (!from || !to || state.codes.indexOf(from) === -1) return;
    runtime.lastRelax = {
      restores: [
        {
          kind: "swap",
          detail: {
            from: from,
            fromName: txt(sw.from_name),
            to: to,
            toName: txt(sw.to_name),
            ranked: state.ranked[from] ? deepCopy(state.ranked[from]) : null,
          },
        },
      ],
      applied: { swap: { from: from, to: to } },
    };
    toggleCourse(from, false);
    addCourse(to, sw.to_name, sw.to_credits, { keepQuery: true });
    toast(
      Tf("app.relax.swapped", {
        from: courseRefText(from, sw.from_name),
        to: courseRefText(to, sw.to_name),
      }),
      "ok"
    );
  }

  /** מחזיר את הקורס שהוחלף, ואת הדירוג שהיה לו. */
  function undoSwap(last) {
    var d = last.restores[0].detail;
    runtime.lastRelax = null;
    toggleCourse(d.to, false);
    // ‏בלי נ"ז: ``state.known`` עדיין זוכר את מה שהיה לקורס לפני ההחלפה.
    addCourse(d.from, d.fromName, null, { keepQuery: true });
    if (d.ranked) {
      setState(function (st) {
        st.ranked = Object.assign({}, st.ranked);
        st.ranked[d.from] = d.ranked;
      });
    }
    toast(
      Tf("app.relax.swapUndone", {
        from: courseRefText(d.from, d.fromName),
        to: courseRefText(d.to, d.toName),
      }),
      "ok"
    );
  }

  /** מה היה לפני הוויתור — ערך יחיד, לא מצב שלם. */
  function relaxSnapshot(delta) {
    var was = {};
    Object.keys(delta).forEach(function (key) {
      if (key === "forbid_friday") was.forbidFriday = state.forbidFriday;
      else if (key === "earliest") was.earliest = state.earliest;
      else if (key === "latest") was.latest = state.latest;
      else if (key === "drop_blocked_window") was.window = delta[key];
    });
    return was;
  }

  /**
   * האם הביטול עדיין תקף.
   *
   * תקף = האילוץ עדיין נמצא במצב שהוויתור הביא אותו אליו. אם שינית אותו
   * שוב בעצמך, הביטול **נעלם** — ביטול שמחזיר מצב שכבר לא קיים גרוע
   * מהיעדר ביטול.
   */
  function relaxUndoValid() {
    var last = runtime.lastRelax;
    if (!last) return false;
    var patch = last.applied || {};
    if (patch.swap) {
      // ‏תקף כל עוד הקורס החדש בבחירה והישן לא — כלומר לא שינית את זה ביד.
      var codes = state.codes || [];
      return codes.indexOf(patch.swap.to) !== -1 && codes.indexOf(patch.swap.from) === -1;
    }
    var keys = Object.keys(patch);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k === "blocked") {
        if ((state.blocked || []).length !== (patch.blocked || []).length) return false;
      } else if (state[k] !== patch[k]) {
        return false;
      }
    }
    return true;
  }

  /** מחזיר בדיוק את מה שהורפה, ותו לא. */
  function undoRelaxation() {
    var last = runtime.lastRelax;
    if (!last || !relaxUndoValid()) return;
    if (last.applied && last.applied.swap) {
      undoSwap(last);
      return;
    }
    var patch = {};
    var names = [];
    last.restores.forEach(function (r) {
      names.push(relaxRestoreName(r.kind, r.detail));
      var was = r.was || {};
      if ("forbidFriday" in was) patch.forbidFriday = was.forbidFriday;
      if ("earliest" in was) patch.earliest = was.earliest;
      if ("latest" in was) patch.latest = was.latest;
      if (was.window) {
        patch.blocked = (patch.blocked || state.blocked || []).concat([was.window]);
      }
    });
    runtime.lastRelax = null;
    setState(patch);
    toast(Tf("app.relax.undone", { what: names.join(" ו") }), "ok");
  }

  /**
   * הודעת הביטול, במקום שרואים כשיש תוצאות.
   *
   * נעלמת מעצמה כשהאילוץ שהורפה שונה שוב ידנית — ראי ``relaxUndoValid``.
   * ביטול שמחזיר מצב שכבר אינו קיים גרוע מהיעדר ביטול.
   */
  function renderRelaxUndo() {
    if (!ui.relaxUndo) return;
    var ok = relaxUndoValid();
    setHidden(ui.relaxUndo, !ok);
    if (!ok) return;
    var restores = runtime.lastRelax.restores || [];
    var names = restores.map(function (r) {
      return relaxRestoreName(r.kind, r.detail);
    });
    // ‏החלפה אינה ויתור, ולכן משפט משלה: "החלפת את … ב-…".
    var swapped = restores.length === 1 && restores[0].kind === "swap" ? restores[0].detail : null;
    rebuild(ui.relaxUndo, function (box) {
      box.appendChild(
        el("span", {
          class: "relax-undo-text",
          text: swapped
            ? Tf("app.relax.swapNotice", {
                from: courseRefText(swapped.from, swapped.fromName),
                to: courseRefText(swapped.to, swapped.toName),
              })
            : Tf("app.relax.undoNotice", { what: names.join(" ו") }),
        })
      );
      box.appendChild(
        el("button", {
          class: "btn btn-outline btn-sm",
          attrs: { type: "button" },
          data: { fk: "relax-undo" },
          // שם מה שחוזר, ולא "בטל".
          text: Tf("app.relax.undo", { what: names.join(" ו") }),
          on: { click: undoRelaxation },
        })
      );
    });
  }

  /** מצייר את הוויתורים שנמדדו. */
  function renderRelaxations(s) {
    if (!ui.relax) return;
    var data = (s && s.relaxations) || {};
    var items = pickList(data, ["items"], null);
    var pairs = data.pairs_only === true;
    setHidden(ui.relax, !items.length);
    if (!items.length) return;

    setText(ui.relaxTitle, pairs ? T("app.relax.titlePairs") : T("app.relax.title"));
    setText(ui.relaxIntro, pairs ? T("app.relax.introPairs") : T("app.relax.intro"));

    rebuild(ui.relaxList, function (box) {
      items.forEach(function (item, idx) {
        var opens = relaxOpens(item);
        var cost = relaxCost(item.cost);
        // זוג נכתב בשתי שורות עם סוגר, ולא במשפט אחד ארוך. זו השורה
        // הכי קשה לקריאה במסך הזה, והיא בדיוק זו שסטודנט/ית תקועים
        // מגיעים אליה — לכן היא מקבלת את המקום ולא חוסכת בו.
        var what = item.combines_with
          ? el("div", { class: "relax-pair" }, [
              el("span", { class: "relax-pair-line", text: relaxLabel(item) }),
              el("span", {
                class: "relax-pair-line",
                text: relaxLabel(item.combines_with),
              }),
              el("span", { class: "relax-pair-both", text: T("app.relax.pairBoth") }),
            ])
          : el("b", { text: relaxLabel(item) });

        var row = el("div", { class: "relax-row" }, [
          el("div", { class: "relax-what" }, [
            what,
            el("span", {
              class: "relax-opens" + (item.schedules ? "" : " is-quiet"),
              text: opens.text,
              attrs: opens.title ? { title: opens.title } : {},
            }),
            cost ? el("span", { class: "relax-cost", text: cost }) : null,
          ]),
          item.schedules
            ? el("button", {
                class: "btn btn-outline btn-sm",
                attrs: {
                  type: "button",
                  title: T("app.relax.applyTitle"),
                },
                data: { fk: "relax-" + idx },
                text: item.combines_with ? T("app.relax.pairApply") : T("app.relax.apply"),
                on: { click: function () { applyRelaxation(item); } },
              })
            : null,
        ]);
        box.appendChild(row);
      });
    });

    var checked = pickList(data, ["checked"], null);
    setText(
      ui.relaxChecked,
      checked.length
        ? Tf("app.relax.checkedNone", {
            list: checked.map(relaxLabel).join(", "),
          })
        : ""
    );
  }

  /* --- מצב חמשת השלבים ------------------------------------------------ */

  /**
   * מצב סעיף אחד: ‏"default" / "chosen" / "conflict".
   *
   * ‏conflict גובר תמיד — הגדרה שאי אפשר לקיים היא הדבר היחיד שדורש
   * פעולה, ולכן היא צריכה להיראות אחרת גם מסעיף שנבחר וגם מסעיף שלא.
   */
  function sectionState(key) {
    var s = runtime.solve;
    var conflict = false;
    if (key === "days") {
      conflict = !!(s && s.target_reachable === false);
    } else if (key === "courses") {
      conflict =
        pickList(s || {}, ["tied_missing"], null).length > 0 ||
        runtime.notOffered.length > 0;
    }
    if (conflict) return "conflict";
    return sectionIsDefault(key) ? "default" : "chosen";
  }

  /** האם יש בכלל ערך בתוך המפה — מפתח עם אובייקט או מערך ריק אינו בחירה. */
  function hasAnyEntry(map, isSet) {
    var m = map || {};
    return Object.keys(m).some(function (k) {
      return isSet(m[k]);
    });
  }

  /**
   * האם הסעיף עדיין מציג את ברירת המחדל.
   *
   * ‏משווים ערכים, ולא זוכרים נגיעה. ``state.touched`` היה דביק: מרגע
   * שנגעת בסעיף הוא נשאר ירוק לתמיד, גם אחרי שהחזרת הכול לברירת המחדל —
   * ולמי שחוזר/ת אחרי יום כל ארבעת הסעיפים היו ירוקים, כלומר הסימון חדל
   * לשאת מידע. זה בדיוק מה ששלב 5 בא לתקן.
   *
   * ‏ברירת המחדל של "קורסים" אינה רשימה ריקה אלא ההמלצה של הסמסטר, ולכן
   * הסטייה נמדדת במקור: הוספה ידנית או ביטול של קורס מומלץ.
   */
  function sectionIsDefault(key) {
    var b = runtime.baseline;
    if (!b) return true; // לפני bootstrap אין מול מה להשוות

    if (key === "year") {
      // ‏זהות, לא העדפה: אין ברירת מחדל להשוות אליה. אפור עד שנבחרו
      // שלושתם, ירוק אחריהם.
      return !identityChosen();
    }
    if (key === "courses") {
      // ‏אין סימון מראש, ולכן אין מקרה מיוחד: ריק = לא בחרה, מסומן = בחרה.
      return (state.codes || []).length === 0;
    }
    if (key === "days") {
      return (
        num(state.targetDays, null) === null &&
        !!state.forbidFriday === !!b.forbidFriday &&
        state.earliest === b.earliest &&
        state.latest === b.latest &&
        (state.blocked || []).length === 0
      );
    }
    if (key === "lecturers") {
      // ‏מפתח חסר = ברירת המחדל, ולכן רק ערך ששונה ממנה הוא בחירה.
      var waived = Object.keys(state.attendance || {}).some(function (code) {
        var byKind = state.attendance[code] || {};
        return Object.keys(byKind).some(function (k) {
          var v = byKind[k];
          return (v === true || v === false) && v !== attendanceDefault(code, k);
        });
      });
      var ranked = hasAnyEntry(state.ranked, rankingHasNames);
      return !waived && !ranked;
    }
    return true;
  }

  /** שורת הסיכום של שלב 1: הזהות, ואחריה ההתמחות והמסלול — או מה שחסר. */
  function yearStepText() {
    var identity = usesPlanSemester()
      ? !identityChosen()
        ? T("app.steps.year.emptyIntake")
        : Tf("app.steps.year.selectedIntake", {
            intake: intakeLabel(),
            label: planSemesterLabel(),
          })
      : !identityChosen()
        ? T("app.steps.year.empty")
        : Tf("app.steps.year.selected", {
            year: YEAR_LABELS[state.studyYear] || "",
            term: txt(state.term),
          });
    if (!identityChosen()) return identity;
    var missing = trackMissing();
    if (missing) return Tf("app.steps.year.trackMissing", { what: missing });
    var track = [chosenSpecialization(), chosenRoute(), chosenSecondary()]
      .filter(Boolean)
      .join(" · ");
    return track ? Tf("app.steps.year.withTrack", { identity: identity, track: track }) : identity;
  }

  function renderStepStates() {
    var hasCodes = state.codes.length > 0;
    var hasData = runtime.courses.length > 0;
    // ‏שלב 4 היה נעול על ``hasData`` לבדו, ולכן מי שבחר/ה **רק** קורסים
    // שאין להם קבוצות נתקע/ה על "ממתין לנתוני הקבוצות" לנצח — וזו המתנה
    // למשהו שלא יגיע. כשלכל קוד שנבחר כבר יש תשובה (נתונים, או הסבר למה
    // אין), אין למה להמתין: השלב נפתח ומציג את ההסבר.
    var answered = allSelectedAnswered();
    var lecturersLocked = !hasData && !answered;
    var list = schedules();
    var s = runtime.solve;

    var steps = [
      {
        key: "year",
        // בחירת שנה+סמסטר היא שלב שלם גם כשאין לה סמסטר בתוכנית
        // (תוכנית קצרה מ-8 סמסטרים, קיץ, או אין תוכנית כלל).
        locked: false,
        // ‏תיבת התמחות/מסלול שמוצגת היא חובה: בלעדיה השלב אינו מושלם.
        complete: identityChosen() && !trackMissing(),
        // שנה וסמסטר בלבד. התרגום לסמסטר בתוכנית הלימודים יושב בשבב
        // שמתחת, ואמירתו כאן שוב הייתה אותה שורה פעמיים במרחק שורה.
        // ‏מסלול עם מועדי כניסה אומר כאן מועד + תווית הסמסטר, כי שנה
        // אין לו: "חורף · סמסטר 4 · סמסטר א׳ (חורף)".
        text: yearStepText(),
      },
      {
        key: "courses",
        // ‏רשימת הקורסים נגזרת מהמסלול ומהסמסטר. בלעדיהם אין מה להציע,
        // ולכן השלב נעול עם שורה שאומרת מה חסר — אותו דפוס בדיוק כמו
        // "‏ממתין לקורסים" בשלבים שאחריו.
        locked: !identityChosen(),
        complete: identityChosen() && hasCodes,
        text: !identityChosen()
          ? T("app.steps.courses.waitingForIdentity")
          : hasCodes
          ? Tf("app.steps.courses.selected", {
              count: state.codes.length,
              credits: totalCreditsText({ unit: true, short: true }),
            })
          : catalogFallbackActive()
          ? T("app.steps.courses.emptyCatalog")
          : T("app.steps.courses.empty"),
      },
      {
        key: "days",
        locked: !hasCodes,
        complete: hasCodes && !!s,
        // ‏בלי יעד אין מה להציב ב-"יעד {target} ימים" — השורה הייתה אומרת
        // ‏"יעד null ימים". אומרים שהיעד עוד לא נבחר.
        text: !hasCodes
          ? T("app.steps.days.waitingForCourses")
          : num(state.targetDays, null) === null
          ? T("app.days.pickTarget")
          : s && num(s.min_days, null) !== null
          ? Tf("app.steps.days.targetWithMin", {
              target: state.targetDays,
              min: s.min_days,
            })
          : Tf("app.steps.days.target", { target: state.targetDays }),
      },
      {
        key: "lecturers",
        locked: lecturersLocked,
        complete: hasData && (rankedCount() > 0 || list.length > 0),
        // נאמר תמיד, גם כשהוא אפס: כשהשלב מקופל זו כל האמירה שנשארת עליו.
        text: !hasData
          ? lecturersLocked
            ? T("app.steps.lecturers.waitingForData")
            : T("app.steps.lecturers.noGroupData")
          : Tf("app.steps.lecturers.summary", {
              ranked:
                rankedCount() === 0
                  ? T("app.steps.lecturers.ranked.none")
                  : rankedCount() === 1
                  ? T("app.steps.lecturers.ranked.one")
                  : Tf("app.steps.lecturers.ranked.many", { count: rankedCount() }),
            }),
      },
      {
        key: "schedule",
        locked: !hasCodes,
        complete: list.length > 0,
        text: !hasCodes
          ? T("app.steps.schedule.waitingForCourses")
          : list.length
          ? Tf("app.steps.schedule.showing", {
              index: clamp(state.activeSchedule, 0, list.length - 1) + 1,
              total: list.length,
            })
          : noTimesCase()
          ? T("app.noTimes.title")
          : runtime.solveBusy
          ? T("app.steps.schedule.solving")
          : T("app.steps.schedule.none"),
      },
    ];

    var flow = (runtime.stepFlow = computeStepFlow());

    steps.forEach(function (step) {
      var node = ui.steps[step.key];
      setText(ui.stepStates[step.key], step.text);
      // שורת הסיכום היא אותו טקסט בדיוק — היא פשוט זו שנראית כשמקופל,
      // ומשמשת גם כשם הנגיש של הכפתור.
      setText(ui.stepSummaries[step.key], step.text);
      if (!node) return;
      if (step.key === "schedule") {
        // ‏המערכת אינה חלק מהזרימה: היא הפעילה כשאין שלב פתוח.
        setClass(node, "is-locked", step.locked);
        setClass(node, "is-complete", step.complete && !step.locked);
        setClass(node, "is-active", !flow.open);
        return;
      }
      // ‏DESIGN.md, ‏Flow: הושלם רק אחרי "המשך", שלב אחד פתוח, והבאים
      // ‏נעולים. ‏is-default / is-conflict נשארים סימון של הערכים עצמם.
      var status = flow.status[step.key];
      var locked = status === "locked";
      var collapsed = status === "complete";
      var isActive = status === "open";
      var mark = sectionState(step.key);
      setClass(node, "is-locked", locked);
      setClass(node, "is-default", mark === "default" && !locked);
      setClass(node, "is-conflict", mark === "conflict" && !locked);
      setClass(node, "is-complete", collapsed);
      setClass(node, "is-active", isActive);
      setClass(node, "is-collapsed", collapsed);
      var nextBtn = ui.stepNext[step.key];
      if (nextBtn) nextBtn.disabled = !stepValid(step.key);
      if (step.key === "courses") {
        // ‏השלב נפתח (ממקופל או מנעול): כל האשכולות סגורים (DESIGN.md,
        // ‏"Elective clusters", 2026-10-05).
        var coursesOpen = isActive;
        if (coursesOpen && runtime.coursesStepOpen === false) {
          runtime.openCluster = null;
          applyClusterOpen();
        }
        runtime.coursesStepOpen = coursesOpen;
      }
      var toggle = ui.stepToggles[step.key];
      if (toggle) {
        toggle.setAttribute("aria-expanded", isActive ? "true" : "false");
        if (isActive) toggle.setAttribute("aria-current", "step");
        else toggle.removeAttribute("aria-current");
        // ‏שלב נעול אינו לחיץ ואינו בסדר ה-Tab.
        if (locked) {
          toggle.setAttribute("aria-disabled", "true");
          toggle.setAttribute("tabindex", "-1");
        } else {
          toggle.removeAttribute("aria-disabled");
          toggle.removeAttribute("tabindex");
        }
      }
      if (locked) node.setAttribute("aria-disabled", "true");
      else node.removeAttribute("aria-disabled");
    });
    // ‏מאותם טקסטים בדיוק: שבב ההגדרות אינו ניסוח שני של סיכום השלב.
    renderSettingsPills(steps, hasCodes && !!s);
  }

  /**
   * מסמן ויזואלית כל אלמנט שנותר בו מפתח נוסח חסר.
   *
   * ‏T() כבר מחזיר ⟦path⟧ ורושם ליומן, אבל מחרוזת בתוך טקסט עדיין יכולה
   * להיקרא כמו תוכן. כאן היא מקבלת מסגרת אדומה, וגם ``document.title``
   * מקבל סימן — כדי שגם צילום מסך יסגיר את התקלה.
   */
  function markMissingStrings() {
    var marked = document.querySelectorAll(".missing-string");
    for (var i = 0; i < marked.length; i++) {
      setClass(marked[i], "missing-string", false);
    }
    // הסימון הוויזואלי הוא כלי פיתוח. במצב רגיל אין מסגרות אדומות
    // על המסך — רק שורה ביומן.
    if (!DEBUG) return;
    if (!MISSING_STRINGS.length && !STRINGS_EMPTY) return;
    var walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
      null
    );
    var node;
    while ((node = walker.nextNode())) {
      if (node.nodeValue && node.nodeValue.indexOf("⟦") !== -1) {
        if (node.parentElement) setClass(node.parentElement, "missing-string", true);
      }
    }
  }

  /* =====================================================================
   * 11. הפעלה
   * ===================================================================== */

  /**
   * מדידה חוזרת של גובה השעה בכל פעם שהפריסה יכולה להשתנות: רוחב, גופן
   * והדפסה. ראו sizeGrid().
   */
  /**
   * ‏גובה התחתית אל ‎--footer-room‎. ברחב היא יושבת בעמודת השלבים, והרשת
   * ‏שומרת לה מקום, כדי ששום דבר לא יהיה מתחת לעמודת המערכת הדביקה
   * ‏(style.css, הפריסה הרחבה). ‏ResizeObserver: הטקסט נכתב אחרי הטעינה.
   */
  function watchFooterRoom() {
    var footer = document.querySelector(".app-footer");
    if (!footer) return;
    var apply = function () {
      document.documentElement.style.setProperty("--footer-room", footer.offsetHeight + "px");
    };
    apply();
    if (window.ResizeObserver) new ResizeObserver(apply).observe(footer);
  }

  function wireRefit() {
    window.addEventListener("resize", requestGridSizing);
    // ‏הרוחב של מיכל הרשת משתנה גם בלי שינוי חלון — כשהשכבה נפתחת, או
    // כשהמיכל יוצא ממצב מוסתר. ‏ResizeObserver רואה את זה; resize לא.
    // ‏המדידה נדחית לפריים הבא ולא רצה בתוך ה-callback, כדי שהשינוי שהיא
    // עושה בגובה לא ייצור לולאת ResizeObserver.
    if (window.ResizeObserver) {
      var ro = new ResizeObserver(requestGridSizing);
      if (ui.gridScroll) ro.observe(ui.gridScroll);
    }
    // ‏Heebo רחב מגופן הגיבוי. מדידה שקדמה לטעינתו קבעה גובה לטקסט צר
    // מזה שבסוף צויר — זו אחת משתי הסיבות לחיתוך שב-DEFERRED.
    if (document.fonts) {
      if (document.fonts.ready) document.fonts.ready.then(requestGridSizing);
      if (document.fonts.addEventListener) {
        document.fonts.addEventListener("loadingdone", requestGridSizing);
      }
    }
    // ‏matchMedia ולא beforeprint: כשהאירוע הזה נורה גיליון ההדפסה כבר
    // חל, ולכן המדידה היא של הנייר. ב-beforeprint היא עדיין של המסך.
    // ‏כאן בלי השהיה — ההדפסה יכולה להיצלם לפני הפריים הבא.
    if (!window.matchMedia) return;
    var mq = window.matchMedia("print");
    if (mq.addEventListener) mq.addEventListener("change", sizeGrids);
    else if (mq.addListener) mq.addListener(sizeGrids);
    var wide = window.matchMedia(WIDE_QUERY);
    if (wide.addEventListener) wide.addEventListener("change", onWideChange);
    else if (wide.addListener) wide.addListener(onWideChange);
  }

  /**
   * ‏רושם את הלחיצה שבתהליך בשביל ‏rebuild(). ‏נמדד 2026-10-23: שינוי מצב
   * ‏בונה את שלב המרצים מחדש כשהחישוב מתחיל וכשתשובתו חוזרת, ומתג שנלחץ
   * ‏באותו רגע לא השתנה — ‏mousedown על צומת אחד, ‏mouseup על מחליפו, ובלי
   * ‏click. ‏ברווח זה אותו דבר: ‏keyup נוחת על צומת חדש שלא קיבל את ה-keydown.
   *
   * ‏השחרור מנקה מיד, בתוך pointerup/keyup עצמם: הדפדפן שולח את ה-click
   * ‏אחריהם באותה משימה, והמטפל שלו כבר מצייר הכול כרגיל. מה שדולג ולא
   * ‏צויר על ידו מצויר ב-setTimeout שאחרי ה-click — לא לפניו, כי ציור שם
   * ‏היה מחליף את הצומת ובולע את הלחיצה בדיוק כמו קודם.
   */
  function wirePressGuard() {
    var release = function () {
      if (!press.target) return;
      press.target = null;
      clearTimeout(press.timer);
      setTimeout(function () {
        if (press.deferred && !press.target) render();
      }, 0);
    };
    var hold = function (target) {
      press.target = target;
      clearTimeout(press.timer);
      press.timer = setTimeout(release, PRESS_HOLD_MAX_MS);
    };
    var opts = { capture: true, passive: true };
    document.addEventListener(
      "pointerdown",
      function (ev) {
        if (ev.isPrimary !== false && ev.target && ev.target.nodeType === 1) hold(ev.target);
      },
      opts
    );
    document.addEventListener("pointerup", release, opts);
    document.addEventListener("pointercancel", release, opts);
    // ‏רווח מפעיל מתג או כפתור ב-keyup. בשדה טקסט הוא סתם תו.
    document.addEventListener(
      "keydown",
      function (ev) {
        var t = ev.target;
        if (ev.key !== " " || !t || t.nodeType !== 1 || t.isContentEditable) return;
        if (t.tagName === "TEXTAREA") return;
        if (t.tagName === "INPUT" && !/^(checkbox|radio|button|submit|reset)$/.test(t.type)) return;
        hold(t);
      },
      opts
    );
    document.addEventListener(
      "keyup",
      function (ev) {
        if (ev.key === " ") release();
      },
      opts
    );
    window.addEventListener("blur", release);
  }

  function boot() {
    runtime.restored = loadState();
    // לאיזה סמסטר הבחירה השמורה שייכת. האימוץ החד-פעמי ב-
    // ``applyRecommendedDefaults`` נשען על זה: בחירה ששייכת לסמסטר 5 אינה
    // תשובה לשאלה "מה מומלץ בסמסטר 3", ואימוץ שלה שם היה רושם את כל ההמלצה
    // החדשה כ"בוטלה" ומשאיר את הרשימה ריקה.
    runtime.adoptSemester = runtime.restored ? txt(state.semester) : "";
    cacheElements();
    wireEvents();
    wirePressGuard();
    wireRefit();
    watchFooterRoom();
    refreshColorMap();
    render();
    fetchBootstrap();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }

  // ידית קטנה לניפוי מהקונסולה — לא נדרשת לתפעול.
  window.slotwise = {
    // ‏היפוך קוד החדר, חשוף לבדיקה: "709 L" -> "L 709".
    formatRoom: formatRoom,
    // ‏מה שבדיקת הדפדפן שואלת: אילו מפתחות נוסח לא נמצאו.
    missingStrings: function () {
      return MISSING_STRINGS.slice();
    },
    stringsEmpty: function () {
      return STRINGS_EMPTY;
    },
    getState: function () {
      return deepCopy(state);
    },
    getRuntime: function () {
      return runtime;
    },
    solveNow: function () {
      return doSolve();
    },
    reset: function () {
      clearSavedState();
      window.location.reload();
    },
  };
})();
