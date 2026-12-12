# Yedion ground truth — verified against a live instance

> **Read §9 first.** The course-search pages are public and read-only; no sign-in is needed. The
> login-based steps in §8 describe the original plan and are
> superseded by the plain HTTP protocol in §9, which is what the app uses.

**This document supersedes SPEC.md section 4 wherever they disagree.** The page structure was first
studied on another college's instance of the same product (the Yedion / מידע-נט system by
yedion.co.il): it is publicly reachable at the Academic College of Tel Aviv-Yaffo
(`https://mtamn.mta.ac.il/yedion/`), which made it possible to study the markup without touching
Braude's server. Braude's `Enter_Search` page (see `yedion-search.png`) is visually identical
panel-for-panel, so the templates are the same family.

**Caveat that must stay in the code:** the samples in `tests/fixtures/real_yedion/` are from MTA,
not Braude. The *structure* is what we rely on; institution-specific wording may differ slightly.
The parser must therefore stay tolerant, and the first real Braude fetch must dump raw HTML to
`data/raw/` so we can diff against these fixtures.

---

## 1. The search is a plain GET. No form-filling required.

The Enter_Search page posts a form with two hidden fields, `PRGNAME` and `ARGUMENTS`, but the same
endpoint answers **GET** requests. Verified working:

```
https://info.braude.ac.il/yedion/fireflyweb.aspx?prgname=S_LOOK_FOR_NOSE&arguments=-N61753
```

That is dramatically more robust than clicking through the WebForms UI. Use it as the primary
strategy; keep the form-filling path only as a fallback.

### The full API surface of the search page

Harvested from the `data-progname` / `data-arguments` attributes on the page's buttons:

| prgname | arguments | what it does |
| --- | --- | --- |
| `S_LOOK_FOR_NOSE` | `-N<course_code>` | **search by course code — this is the one we need** |
| `S_LOOK_FOR_NOSE_AB` | `-A<hebrew_letter>` | list all courses starting with a letter |
| `S_YFineDate` | `R1C7,R1C5,R1C6` | search by day + hours |
| `S_MASLUL` | `R1C9` | search by track (מגמה) |
| `S_EXAMS` | `R1C28,R1C29,R1C30` | exam dates |
| `S_GROUP` | `R1C20,R1C21,R1C22` | search by group |
| `S_CourseDetails` | `-N<course>,-N<sem>,-N<kind>,-N<group>,-N` | drill into one group |
| `Enter_Search` | `-A,R1C19,-AT` | apply the semester filter |
| `Enter_Search` | `-A,,-A,ChangeYear` | switch academic year |

Argument type prefixes: `-N` numeric, `-A` alphanumeric. Course codes always take `-N`.

Form control ids on the search page (confirmed twice — once on the live MTA page, and once by an
open-source project, `AvielMalayev/BraudeCurriculumBot`, whose code uses the same ids for Braude):

- `#SubjectCode` — the course-code text input (`maxlength=7`)
- `#searchButton` — the submit button (seen in that project)
- `#ChangeYear` — the academic-year `<select>`
- `#R1C19` — the semester filter `<select>`

## 2. Results are Bootstrap DIV grids, **not `<table>` elements**

This is the single most important correction. A `<table>`-based parser finds **zero** rows.
Every result page contains `<div class="row">` / `<div class="col">` and no `<table>` at all.

### Course result page shape (`S_LOOK_FOR_NOSE`)

```html
<div class="Table container fcontainer">
  <div class="row"><div class="col">
    <h2 class="TextAlignCenter"> קורס  מתמטיקה ב' שנה"ל תשפ"ז</h2>   <!-- course name + year -->
  </div></div>
  <div class="row"><div class="col">

    <!-- ===== one block PER GROUP, repeated ===== -->
    <div class="TextAlignRight">
      קורס מסוג שיעור/ציון קורס                            <!-- KIND, free text -->
      <span style="color: blue"> קבוצה : 27103001 &nbsp; </span>   <!-- GROUP ID -->
      מרצה הקורס : ד&quot;ר מרצה א׳                        <!-- LECTURER -->
      <button data-progname="S_CourseDetails"
              data-arguments="-N271030,-N2,-N1,-N27103001,-N">פרטים נוספים</button>
    </div>
    <strong><span style="color: green">
       שיעור א' - מסלול בוקר ( קבוצות הקשורות לקורס זה : 27103002 )
    </span></strong>                                        <!-- GROUP LABEL + LINKED GROUPS -->
    <div class="card ... MasterTable"><h2 class="card-header-H2"> מערכת שעות </h2>
      <div class="Table container ncontainer WithSearch">
        <div class="row">                                   <!-- HEADER ROW -->
          <div class="col">סמסטר</div>
          <div class="col">יום בשבוע</div>
          <div class="col">שעת התחלה </div>
          <div class="col">שעת סיום</div>
          <div class="col">מרצה</div>
          <div class="col">חדר לימוד</div>
        </div>
        <div class="row">                                   <!-- one DATA ROW per MEETING -->
          <div class="col">&nbsp;ב</div>
          <div class="col">&nbsp;יום שני</div>
          <div class="col">&nbsp;14:15</div>
          <div class="col">&nbsp;15:45</div>
          <div class="col">&nbsp;ד&quot;ר מרצה א׳</div>
          <div class="col">&nbsp;</div>
        </div>
      </div>
    </div>
    <br>
    <!-- ===== next group block ===== -->
  </div></div>
</div>
```

## 3. Field-by-field extraction rules

| Model field | Where it comes from |
| --- | --- |
| `Course.name` | `h2.TextAlignCenter`, strip the leading `קורס` and the trailing `שנה"ל תשפ"X` |
| `Group.kind` | text after `קורס מסוג` in the `div.TextAlignRight` |
| `Group.group_id` | text after `קבוצה :` inside `span[style*="color: blue"]` |
| `Group.lecturer` | text after `מרצה הקורס :` in the same `div.TextAlignRight` |
| `Group.linked_to` | ids listed after `קבוצות הקשורות לקורס זה :` in the green `<strong><span>` |
| `Group.note` | the green label text with the linked-groups clause removed (e.g. `שיעור א' - מסלול בוקר`) |
| `Meeting.day` | col 2, e.g. `יום שני` |
| `Meeting.start` | col 3, e.g. `14:15` |
| `Meeting.end` | col 4, e.g. `15:45` — **separate columns, NOT a single range string** |
| `Meeting.room` | col 6, `חדר לימוד`, often empty |
| semester of meeting | col 1 (`א` / `ב` / `קיץ`) — **filter on this** |

### Kind mapping (Yedion wording → our KIND_* constants)

| Yedion text | numeric code seen | our constant |
| --- | --- | --- |
| `שיעור/ציון קורס`, `שיעור`, `הרצאה` | 1 | `KIND_LECTURE` = הרצאה |
| `תרגיל`, `תרגול` | 7 | `KIND_TUTORIAL` = תרגול |
| `מעבדה`, `מעב'` | — | `KIND_LAB` = מעבדה |
| `פרויקט`, `פרוייקט` | — | `KIND_PROJECT` = פרויקט |
| `מפגש לימודי`, anything else | 18 | `KIND_OTHER` = אחר |

The numeric code is the 3rd argument of the `S_CourseDetails` button and is a useful cross-check,
but **the Hebrew text label is the primary signal** — codes may differ per institution.

## 4. Text-cleaning rules that are NOT optional

1. Every `div.col` value is prefixed with `&nbsp;` → strip U+00A0 (NBSP) as well as ordinary whitespace.
2. Lecturer names contain `&quot;` (`ד&quot;ר` → `ד"ר`). Use `html.unescape` on all extracted text.
3. The group label may contain a nested parenthetical; strip `( קבוצות הקשורות ... )` before using
   it as `note`.
4. Group ids are `<course_code><NN>` concatenated (course 271030 → group `27103001`). Keep the full
   string as `group_id`; do not try to shorten it.
5. Day strings are full names with a `יום` prefix (`יום שני`). Braude's own catalog uses letters
   (`יום ג`). Support both.

## 5. Distinguishing a header row from a data row

A `div.row` inside `div.Table.ncontainer` is a **header** if its first `div.col` text (after cleaning)
equals `סמסטר`. Otherwise it is a meeting. Do not rely on position — some courses have a leading
blank row.

## 6. Empty / not-offered results

Querying a code that does not exist, or is not offered in the selected year, returns a **200 page
with the right title and zero group blocks**. That is the signal for "not offered" — it is NOT an
error. Report it to the student explicitly. This is, for example, how the tool finds out whether
**61753 אלגוריתמים is actually opened in סמסטר א' תשפ"ז**.

## 7. Fixtures saved in `tests/fixtures/real_yedion/`

| file | what it exercises |
| --- | --- |
| `enter_search_page.html` | the search form, all progname/arguments pairs, year + semester selects |
| `single_group.html` | one group, one meeting, empty room (course 93263) |
| `three_groups.html` | three groups (course 651112) |
| `four_groups.html` | four groups (course 211164) |
| `multi_group_lecture_tutorial.html` | **the important one** — course 271030 מתמטיקה ב': 2 lecture groups + 3 tutorial groups, with `קבוצות הקשורות` linking lectures to tutorials |

The parser must parse all five without warnings other than genuinely-empty optional fields.

---

## 8. Academic-year switching — VERIFIED end-to-end

> The year switch itself is still current. The login-based steps under "What this means for the
> scraper" are superseded by §9.

The screenshot `yedion-search.png` shows Braude defaulting to **תשפ"ו** while the year `<select>` offers
**2027 - תשפ"ז**. So the scraper *must* switch the year before scraping, or it will silently
return last year's timetable. This was verified against the live MTA instance:

**Step 1 — switch the year (POST, sets session state):**

```
POST /yedion/fireflyweb.aspx
    PRGNAME   = Enter_Search
    ARGUMENTS = -A,,-A,ChangeYear
    ChangeYear = 2026            <-- the gregorian year from the <option value="...">
```

Result: the page header flipped from `חיפוש קורסים במערכת תשפ"ז` to `חיפוש קורסים במערכת תשפ"ו`
and both year `<select>` elements came back with `2026` selected.

**Step 2 — every subsequent GET inherits that year from the session cookie:**

```
GET /yedion/fireflyweb.aspx?prgname=S_LOOK_FOR_NOSE&arguments=-N271030
```

returned `קורס מתמטיקה ב' שנה"ל תשפ"ו` with **15** groups, where the same GET before the switch
returned `שנה"ל תשפ"ז` with **5**. The year is genuinely session state, not a URL parameter.

### What this means for the scraper

1. Log in via Playwright (persistent context) — the human types the credentials.
2. Navigate to `Enter_Search`.
3. Set the year. Preferred: drive the real `#ChangeYear` select and click the `מעבר שנה` button.
   Fallback: issue the POST above through the authenticated `page.request` context.
4. **Assert** the page header now names the year you wanted. Abort loudly if it does not — a
   silently-wrong year is the worst possible failure for this tool.
5. Then `page.goto()` the plain `S_LOOK_FOR_NOSE` URL per course code.
6. **Re-verify per course page**: the `h2.TextAlignCenter` contains `שנה"ל תשפ"X`. If it does not
   match the requested year, raise rather than parse.

The tool needs **תשפ"ז = 2027** (academic year 2026/27).

### Semester filtering

Do **not** rely on the `R1C19` semester filter control. Every meeting row carries its own
`סמסטר` column (`א` / `ב` / `קיץ`), so filter client-side after parsing. That is both simpler and
verifiable, and it is how the tool determines whether a course such as **61753 אלגוריתמים** — a
curriculum semester-4 (spring) course — is also opened in **סמסטר א'**.

---

## 9. The course-search pages are public and read-only — verified 2026-08-31

**This supersedes the sign-in premise in sections 1 and 8.** The course-search pages are public and
read-only; no sign-in is needed.

The `prgname=Enter_Search` form page sends visitors who are not signed in to the college's sign-in
gateway, which is what led to the original assumption that everything required signing in. The
pages that carry the course data do not: **`S_LOOK_FOR_NOSE` and `S_LOOK_FOR_NOSE_AB` are public,
read-only pages.**

### The working protocol (no sign-in)

```
0. GET  fireflyweb.aspx?prgname=S_LOOK_FOR_NOSE&arguments=-N<any code>   <- WARM-UP, required
1. POST fireflyweb.aspx   PRGNAME=Enter_Search
                          ARGUMENTS=-A,,-A,ChangeYear
                          ChangeYear=2027
2. GET  fireflyweb.aspx?prgname=S_LOOK_FOR_NOSE&arguments=-N<code>       <- per course
   GET  fireflyweb.aspx?prgname=S_LOOK_FOR_NOSE_AB&arguments=-A          <- whole catalog
```

**Step 0 is not optional.** The year POST only sticks once a session exists. Without the warm-up
GET the POST returns 200 and the header even shows תשפ"ז, but every later GET silently comes back
as **תשפ"ו** — the wrong year, with no error. This was observed directly: skipping the warm-up gave
`11069: 4 groups (תשפ"ו)` where the correct answer is `2 groups (תשפ"ז)`.

Session cookies set: `Yedion.MySession`, `TS0188c6f2`. A plain `http.cookiejar.CookieJar` is enough.

### Verification

With a fresh cookie jar and no credentials of any kind, the six courses of a sample
Software Engineering semester-5 selection were fetched for סמסטר א' תשפ"ז and parsed:

| code | public fetch | earlier signed-in fetch | match |
| --- | --- | --- | --- |
| 11069 | 2 groups | 2 | ✓ |
| 61753 | 4 | 4 | ✓ |
| 61756 | 7 | 7 | ✓ |
| 61757 | 6 | 6 | ✓ |
| 61832 | 5 | 5 | ✓ |
| 62027 | 3 | 3 | ✓ |

**6/6 identical.** The catalog also parses without sign-in (591 courses for תשפ"ו, 571 for תשפ"ז).

### What this changes

- A daily refresh can be **fully unattended**. No session to expire, no manual sign-in, no
  `needs_login` exit path in the normal case.
- No Playwright and no browser window in the refresh path — which also removes the scraper's
  console output that was leaking onto the screen during a refresh.
- Nothing here touches credentials, because there are none to touch.

### What to keep anyway

- **Politeness is now more important, not less.** Nothing on the server side paces these
  requests, so the client must pace itself: a delay between requests, refresh only what is stale,
  and one request for the whole catalog.
- **Keep the Playwright path as a fallback.** If the college ever places these pages behind
  sign-in, the browser route with a manual sign-in still works and should be selectable.
- The year assertion stays mandatory. The failure mode this protocol has — a silently wrong year
  when the warm-up is skipped — is exactly the one the assertion catches.

---

## 10. COURSE SYLLABI ARE STATIC PDFs AT A PREDICTABLE URL — verified 2026-11-16

The "פרטים נוספים" button on every group block of a `S_LOOK_FOR_NOSE` result opens
`S_CourseDetails`. That screen carries one row with the syllabus link. Nothing else on the
yedion does — the search page has the "פרשיית לימוד" text but no link.

### The button is a POST, but the screen also answers a GET

The button has no `onclick`. `yedion2026h.js` (`initClickButtons`) catches every
`button[data-progname]`, copies `data-progname` / `data-arguments` into the hidden
`PRGNAME` / `ARGUMENTS` inputs of `<form name="form" action="fireflyweb.aspx" method="post">`
and submits it to `_self`:

    POST /yedion/fireflyweb.aspx   PRGNAME=S_CourseDetails
                                   ARGUMENTS=-N61757,-N1,-N1,-N271060310,-N

The GET form from §1 returns the same page and the same link:

    GET  fireflyweb.aspx?prgname=S_CourseDetails&arguments=-N61757,-N1,-N1,-N0,-N

Live Braude buttons sometimes carry a value in the 5th slot (`-N61757,-N1,-N8,-N271060310,-N1`).
The syllabus link is the same whichever button is used.

### The link

    <article class="row"><div class="col">סילבוס : <a href="/info/2027/0061757.pdf"
        class="btn btn-primary rounded" target="_blank"> קישור לסילבוס הקורס ...</a>

    https://info.braude.ac.il/info/<gregorian year>/<course code zero-padded to 7>.pdf

| code | faculty | fetched | result |
| --- | --- | --- | --- |
| 61757 | software | `https://info.braude.ac.il/info/2027/0061757.pdf` | 200 `application/pdf`, `%PDF-1.7`, 146,937 B |
| 11001 | basic sciences | `https://info.braude.ac.il/info/2027/0011001.pdf` | 200 `application/pdf`, `%PDF-1.7`, 198,253 B |
| 421110 | civil | `https://info.braude.ac.il/info/2027/0421110.pdf` | 200 `application/pdf`, `%PDF-1.7`, 209,486 B |
| 22305 | mechanical | `https://info.braude.ac.il/info/2027/0022305.pdf` | 200 `application/pdf`, `%PDF-1.7`, 302,571 B |

57 of the 68 `data/raw/details_*.html` dumps (local raw dumps, gitignored) carry the row, and all 57 links follow the same
pattern (51 for 2027, 6 for 2026).

**The padding is not optional.** `https://info.braude.ac.il/info/2027/61757.pdf` is a 404.

### No sign-in, no POST, no session

The PDFs live outside `/yedion/` and are plain static files. Every one above was fetched with
a fresh, empty cookie jar, no Referer, and no §9 warm-up. The response sets the load
balancer's `TS0188c6f2` cookie but does not require it. There is no `Content-Disposition`,
so the browser shows the PDF inline.

### The year is in the path — and it is the session's year

The year segment is the academic year the details page was rendered for, in the same
gregorian form as `ChangeYear` (2027 = תשפ"ז). With a session switched to `ChangeYear=2026`,
the same 61757 details page said `שנה"ל: תשפ"ו` and linked `/info/2026/0061757.pdf`.

Old years stay online and are different documents: `https://info.braude.ac.il/info/2026/0061757.pdf`
is 200, `%PDF-1.6`, 172,424 B, Last-Modified 28 Jan 2026. **Take the year from the catalog
being shown (`year_gregorian`), never from a constant.** A stale constant silently serves
last year's syllabus.

No semester or group appears anywhere in the URL.

### A course with no syllabus

The details screen simply omits the `סילבוס :` row — no placeholder, no message
(11092 ספורט 2, תשפ"ז). The built URL then returns IIS's English error page:
`https://info.braude.ac.il/info/2027/0011092.pdf` → **404**, `text/html`, 1,245 B,
`404 - File or directory not found.` A code that does not exist
(`https://info.braude.ac.il/info/2027/0099999.pdf`) gives the same 404.

**The set changes during the year.** The dumps of 421110, 11002, 31033 and 421310 taken on
4–5 Sep 2026 had no row. On 2026-11-16 all four PDFs returned 200, with Last-Modified 6–7 Sep
2026. "No syllabus" usually means "not uploaded yet", not "never".

### How this was verified

Plain HTTP from a standalone script (urllib + CookieJar, `yedion_http.py`'s User-Agent and
headers). No browser, no sign-in, 31 sequential requests about 2.5 s apart. How the button
navigates was read from `yedion2026h.js` and replayed as the POST, not clicked. PDFs were
confirmed by `Content-Type` and the `%PDF` magic bytes.
