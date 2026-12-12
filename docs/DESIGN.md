# SlotWise UI redesign

Describes the shipped design. It was implemented in the phases listed at the end. Where it is silent, the earlier behaviour was kept.

## Principles

1. **All content stays; presentation changes.** Nothing a student can learn today disappears. Every piece of information appears once, in the place where it is used.
2. **Color belongs to the courses and the logo.** The interface uses a single ink color (the logo navy in light mode) on neutral surfaces. Saturated color is reserved for the course colors, each used identically in the steps and in the timetable, and for the logo (see Logo and favicon). One approved exception: the full-group warning sign (Tokens, Color, "Warning sign").
3. **Motion explains, it does not decorate.** Motion is used only in response to the user's action: a step or course opening and closing, a rank being assigned, timetable blocks moving between alternatives. No scroll-triggered entrances, no glow, no gradients, no ambient animation.
4. **The active step is the only loud thing.** Completed steps collapse to one summary line, upcoming steps are muted.
5. **Nothing to offer is one line.** When a feature has nothing to offer, it says so in one line instead of explaining what it checked. For example, when no drop brings the study-days minimum any closer to the target, the "מה יאפשר N ימים" panel is only "אי אפשר להגיע ל-N ימים, גם בוויתור על קורס אחד." When a single drop falls short but something still helps, the panel offers that instead: the cheapest combination of up to three drops that reaches the target, or else the drops that come closest (2026-11-09).
6. **A note is one line, for the student** (decided 2026-09-27). Every note in the interface (semester notes, cluster notes, course-card notes) is at most one line, written for the student, and carries no internal data: no field names (`track`, `note`, `code`), no raw values, no extraction or reconciliation detail, no source file names or page numbers. That material stays in the data files and, where a person needs it, in `docs/PROGRAM_REVIEW.md`.

## Tokens

### Color

Light (default):

| Token | Value | Use |
|---|---|---|
| `--bg` | `#f4f4f1` | page background |
| `--sf` | `#ffffff` | surfaces (panels, course cards) |
| `--ln` | `#ebebe6` | grid lines, row dividers |
| `--bd` | `#e3e3dd` | borders |
| `--ink` | `#0d1d3d` | primary text, active step border, primary button, selected state (the logo navy) |
| `--sec` | `#6e6e73` | secondary text |
| `--mut` | `#a3a3a8` | muted text, upcoming steps, hour labels |

Dark:

| Token | Value |
|---|---|
| `--bg` | `#0e0f11` |
| `--sf` | `#17181b` |
| `--ln` | `#222327` |
| `--bd` | `#2a2b30` |
| `--ink` | `#f2f2f0` |
| `--sec` | `#9a9aa1` |
| `--mut` | `#5d5e64` |

In dark mode, elements that use `--ink` as a background use `--sf` as their text color (the pair inverts).

**Course palette** (decided 2026-09-30; **supersedes** the earlier 8-colour palette and the "tint = `color-mix` 13%" rule). Course colors are the site's existing ten: `--course-0` … `--course-9`, each with `-bd` and `-fg` (light), and `--dark-course-*` (dark), in `style.css`. They are assigned by `buildColorMap()` in `app.js`, unchanged. Wherever this document says a course's "tint" or "course color", it means that course's `--course-N` fill and `--course-N-bd` border. No hex values are listed here: `style.css` is the single source for them (see CLAUDE.md).

The existing light/dark/system toggle stays and drives these tokens.

**Warning sign** (decided 2026-10-13; an approved exception to principle 2). Every place that says a group is full shows a small warning sign next to the text: a yellow triangle with a black "!" inside and a thin black outline. The outline is what gives the yellow its contrast on a light page. A sign does not change colour, so it is the same in light mode, in dark mode and in print. Two tokens, defined once in `:root` and not themed: `--warn-sign-fill` (the yellow) and `--warn-sign-ink` (near-black, for the "!" and the outline). They are separate from `--warn-ink`, which is the themed text colour of banners and notes and turns light in dark mode. The sign is one inline SVG built by one helper in `app.js` (no image file, no CDN, no opacity), about 1em tall, aligned with the text, with a small gap on the side facing the text that works in RTL. The sign and the first word of its text never break apart: they share one `nowrap` span, and the rest of the text wraps as before. It is `aria-hidden`; the text next to it ("קבוצה מלאה", "הקורס מלא", or the full-groups line) stays and carries the meaning. Contrast: the "!" on the yellow at least 4.5:1, and the outline at least 3:1 against the light page background. **In dark mode the yellow is the edge** (decided 2026-10-13): a near-black outline on the dark page is about 1:1, and the sign keeps one colour in every mode, so what must reach 3:1 there is the yellow against the dark page background. Measured with `#ffcc00` and `#1a1a1a`: "!" on yellow 11.51:1; outline on the light `--bg` 15.79:1 (17.4:1 on `--sf`); yellow on the dark `--bg` 12.68:1 (11.74:1 on `--sf`).

Where it appears, always and only for a full group (`isFullGroup()`, `status_note` exactly "הקורס מלא"):

1. The timetable block's "קבוצה מלאה" (`.ev-full`), and the same marker in the day list below 1000px.
2. The lecturers step: the group row's status line (`.group-status`), when the group is full.
3. The results line "חלק מהקבוצות במערכת הזו מלאות, ואי אפשר להירשם אליהן." (`.fit-full`).
4. The lesson details: the status row, when the status is "הקורס מלא". The other statuses get no sign.
5. The no-fixed-time line: its "קבוצה מלאה" ("ללא מועד קבוע: <name> (<type>, N נ״ז) · קבוצה מלאה").

### Type

- Family: **Heebo** (OFL, self-hosted), weights 400, 500, 600, 700, 800. Fallback: `system-ui, sans-serif`.
- Scale: step title 20px/800; results heading 18px/800; wordmark 26px (23px on narrow screens) in DM Serif Display, see Logo and favicon; body 13–14px/400–500; secondary 12–13px; tiny labels 11px.
- Sentence case everywhere. No all-caps labels.

### Shape and spacing

- Radius: panels 12px, course cards 10px, buttons 8–10px, timetable blocks 7px, pills 999px.
- No shadows except the segmented-control indicator (if used). Separation comes from borders and surface color.
- Base spacing unit 4px; panel padding 12–16px; gap between steps 8px.

## Logo and favicon

The SlotWise logo is a mark (a calendar with gold binder rings, a clock, a teal check and a small sparkle) followed by the wordmark "SlotWise". It is the only place outside the courses where the interface uses saturated color.

Files live in `src/web/static/brand/`:

| File | Use |
|---|---|
| `mark-light.svg` | Header mark, light mode |
| `mark-dark.svg` | Header mark, dark mode |
| `favicon.svg` | Simplified mark (calendar, gold rings, teal check) for browser tabs; switches itself to its dark variant with `prefers-color-scheme: dark` |
| `favicon.ico` | Fallback favicon, 16/32/48px, light variant |
| `apple-touch-icon.png` | 180px home-screen icon on a solid cream background |

**Favicon set.** Every page's `<head>` links all three: `favicon.ico` (`sizes="any"`), `favicon.svg` (`type="image/svg+xml"`) and `apple-touch-icon.png` (`rel="apple-touch-icon"`). The tab icon follows the OS setting, not the site's theme toggle; a favicon cannot see the page's theme.

**Header logo.** The mark (34px, 30px on narrow screens) followed by the wordmark "SlotWise" in **DM Serif Display**, 26px (23px on narrow screens), weight 400, about 1.3x the previous logo text. "Slot" and "Wise" are two colors:

| | "Slot" | "Wise" | Mark |
|---|---|---|---|
| Light | `#0d1d3d` | `#0e5a5e` | `mark-light.svg` |
| Dark | `#ecebe6` | `#3fb8ad` | `mark-dark.svg` |

The ring around the clock (`.brand-halo`) is filled with the header's background token (`--panel`) in both modes, so it separates the clock from the calendar without showing as a halo against the header; the fixed fill in the SVG files is only for using them standalone. Both mark variants are inlined in the header and CSS shows the one for the active theme, so the mark and the wordmark follow the site's theme toggle (light/dark/system), not only the OS setting. The inlined markup must stay identical to the two files. The wordmark colors are the tokens `--brand-slot` (light: `var(--ink)`) and `--brand-wise`, with dark values in `--dark-brand-*`.

Both fonts are self-hosted in `src/web/static/fonts/` with their OFL licences. The app makes no external requests, so nothing is loaded from Google Fonts.

**Brand colors.** Navy `#0d1d3d` (also the light-mode `--ink`), teal `#0e5a5e` (dark mode `#3fb8ad`), gold `#c9a45c` (dark mode `#d4b06a`), cream `#fbf8f1`.

## Layout

The layout depends on screen width. Both layouts use the same components.

**Wide screens (≥1200px): side by side.** The steps column sits at the inline start (right, RTL), about 400px wide. The timetable column takes the rest of the width. Because the schedule already rebuilds live, every change in the steps is visible immediately next to it.

The timetable column (decided 2026-10-03; supersedes "sticky below the header, at most one viewport tall, scrolling internally if needed"):

- **Sticky, exactly one viewport tall.** On wide screens the page header is not sticky: it scrolls away with the page, and the timetable column sticks to the top of the viewport. Top to bottom it holds: the header row (item 2 under Results page), the alternative previews (item 3), the stats pills and their lines (item 4), the timetable, and the legend (item 7). The header row, previews, stats and legend keep their own height; the timetable gets the rest.
- **It never slides up at the end of the page** (decided 2026-10-07). A sticky element cannot leave its container, so anything below the steps grid would push the timetable column up once the page is scrolled to the end; with one step open (Phase 8) that is reached all the time. On wide screens the footer therefore sits at the bottom of the steps column (spanning the outer gutter, the column and the gap between the columns, so the hosted footer stays one line), and its space is reserved inside the grid. Nothing is below the timetable column, and it stays pinned to the top at every scroll position.
- **The whole week fits the user's screen.** The timetable adapts to the screen the student actually has, at any size, and is re-fitted whenever the window size, the selected alternative or the schedule changes. When the week does not fit with every block showing all three lines, these steps are applied in this order, each only if the previous one was not enough:
  1. **Always (wide only):** Friday has no column when it has no lessons (today it is a narrow column reading "אין שיעורים"), and the day header row is one line. ראשון–חמישי always keep their columns; a free day stays visible as an empty column.
  2. **Previews become a thin strip:** each card is its name and its mini week on one row. The "N ימים, עד HH:MM" line is dropped from the cards (the stats pills show it for the selected alternative), and the differentiator label of the **selected** alternative is shown once, as one line next to "5 מערכות מובילות".
  3. **Short blocks drop whole lines:** the hour height becomes what fits, and a block too short for three lines drops line 3 (lecturer · room) first, then line 2 (lesson type · time). The course name always stays, in full. A line is dropped whole or kept whole; nothing is ever clipped mid-line. A shortened block still carries its full content in its accessible name, and clicking it shows everything in the lesson details.
  4. **Floor: the timetable scrolls.** When even the course name of some block would not fit, the timetable goes back to the content-driven hour height, with all three lines in every block, and scrolls vertically inside its own box. The weekday row stays pinned (Scroll behaviour, item 5), and the timetable opens scrolled to the first lesson.
- **Screen only.** All of the above applies to the screen. Print is computed separately and is unchanged: every block keeps all three lines on paper, at every screen size (see Print).
- **Before there is a schedule** (no courses chosen yet), the column shows an empty week (ראשון–חמישי) and one line: "בחרו קורסים, והמערכת תופיע כאן".
- The no-possible-schedule state, the soft-conflicts panel and the relax-undo line take the timetable's place in the column, as they do today.

```
┌──────────────────────────────────────────────────────────────┐
│ [icon] SlotWise                          freshness   [theme] │
├──────────────────────────────┬───────────────────────────────┤
│ timetable (sticky)           │ ✓ מסלול   summary      שינוי  │
│  5 מערכות מובילות [sort] ‹ › │ ✓ קורסים  summary      שינוי  │
│  [prev][prev][prev][prev]    │ ┌───────────────────────────┐ │
│  stats pills                 │ │ 3 active step             │ │
│  ┌────────────────────────┐  │ │   helper, controls        │ │
│  │ א  ב  ג  ד  ה          │  │ └───────────────────────────┘ │
│  │ blocks with full info  │  │ 4 מרצים (upcoming)            │
│  └────────────────────────┘  │                               │
│  legend  |  lesson details   │                               │
└──────────────────────────────┴───────────────────────────────┘
```

On wide screens the "בנה מערכת" button, the floating bar (`#sticky-bar`) and the settings pills are not shown: the steps are on screen and the timetable is always current. The "הצג מערכת" overlay is not reachable there either (its button lives in the floating bar); if it is open when the window widens past the breakpoint, it closes. On narrow screens the floating bar and the overlay stayed until Phase 8, which replaced them with the bottom bar (Scroll behaviour, item 4) and removed the overlay. While a solve is running, the timetable header row shows a quiet "מעדכן…" in `--sec` (was `--mut` until 2026-10-12, see Quality floor) next to "5 מערכות מובילות" instead of the build button.

**Narrow screens (<1200px, including phones): one scrolling column.** Steps first, then the "בנה מערכת" button, then the results section (settings pills, alternatives, timetable, legend, details) below.

```
┌───────────────────────────────────────────────┐
│ [icon] SlotWise        freshness   [theme]    │  header
├───────────────────────────────────────────────┤
│ ✓ מסלול   summary                    שינוי    │  completed step (one line)
│ ✓ קורסים  summary                    שינוי    │
│ ┌───────────────────────────────────────────┐ │
│ │ 3  Step title                             │ │  active step (ink border)
│ │    one-line helper                        │ │
│ │    controls                               │ │
│ └───────────────────────────────────────────┘ │
│ 4  מרצים                                      │  upcoming step (muted)
│              [ בנה מערכת ]                    │
│ results section                               │
└───────────────────────────────────────────────┘
```

RTL throughout; English strings (footer) are marked `dir="ltr"`. If the full block content (see Results) no longer fits at the low end of the wide range, raise the breakpoint rather than drop content.

## Steps

### General step behaviour

- **Completed:** one line: check dot (ink background), step name in `--sec`, summary in 500 weight, "שינוי" link at the end. Clicking "שינוי" reopens the step.
- **Active:** full panel with a 1px `--ink` border. Number dot, title (20px/800), **one** line of helper text, then the controls. The orange summary line shown today under each title is removed while the step is open; the controls themselves show the current value.
- **Upcoming:** one muted line with an outlined number dot.
- The row of progress pills at the top of the page is removed; the stepper itself shows progress.
- Opening and closing a step animates height (`grid-template-rows: 0fr → 1fr`, 350ms, `cubic-bezier(.2,.8,.2,1)`).
- **A step is completed only when the user confirms it.** The active step ends with a "המשך" button at its bottom; a step counts as completed only after the user presses it. Valid default values alone never complete a step. The lecturers step is optional, so its "המשך" works with no rankings. Live rebuild is unchanged: the schedule keeps updating on every change, regardless of step state. Implemented in Phase 8, not before.
- **Flow** (decided 2026-10-05). Only one step is open at a time. Upcoming steps are locked: muted and not clickable until reached through "המשך". A step that has been completed once can be reopened at any time with "שינוי". After "המשך" on the last step (lecturers), on narrow screens every step collapses and the page scrolls to the results; on wide screens the step collapses and nothing scrolls.
- **Completion is remembered** (decided 2026-10-05). Which steps the student completed is saved with their other choices, as a new field under the same localStorage key (the key is never renamed). A returning student sees completed steps collapsed and the schedule ready. A step whose saved values are no longer valid reopens as the active step.

### Program, year and semester

Keep the current controls and behaviour; apply tokens, type and the general step behaviour only, with these additions (decided 2026-09-26):

- **Specialization picker.** Appears only for programs that have specializations, and only from the semester where the curriculum diverges: Civil and Industrial from semester 3, Mechanical from semester 5, Electrical from semester 7. When shown it is required, and marked with an `--ink` border like the active control. Industrial also shows the line "את ההתמחות בוחרים עד סוף שנה א׳".
- **Electrical, from semester 7:** two pickers, "סוג תכן הנדסי" (בתעשייה / מחקרי / פרויקט גמר) and "התמחות ראשית". A third, "התמחות משנית", appears only when the design route is מחקרי or פרויקט גמר.
- **Industrial, תכן ותפעול specialization, from semester 7:** one more picker for the route: "התמחות בתעשייה" or "פרויקט גמר".
- **"Other program" option** stays, labelled "מסלול אחר" (2026-09-27; it was briefly "לא מופיע ברשימה — עבודה מהקטלוג בלבד"). Its behaviour does not change: the student works from the catalog only.

### Courses

- **Helper line:** "סמנו את הקורסים שתלמדו בסמסטר."
- **Search and credits:** the search field's placeholder is "הוספת קורס מהידיעון, גם מסמסטר קודם". A live credit counter ("N נ״ז") sits next to it and replaces the "סך נקודות זכות" tile.
- **Recommended courses:** the paragraph about recommended courses becomes a heading "מומלצים לסמסטר X", with "לפי תכנית הלימודים" as secondary text and a "סמנו הכל" link. The list of unchecked ("בוטלו") courses is removed; the cards already show their state.
- **Credit-total mismatch:** where the curriculum's printed credit total for the semester does not match its rows, the only line under the heading is "סך הנקודות המומלץ לסמסטר הזה שונה בין השנתון לידיעון" (2026-09-27). The explanation of each mismatch is not shown; it stays in the semester's `note` in the data file, and the full texts are recorded in `docs/PROGRAM_REVIEW.md`.
- **Course card:** checkbox, name (600) with the code in muted text, credits at the end; one line with the lesson structure and prerequisites; and an optional muted "מחליף את …" line. The "בתוכנית-סמסטר X" tag on each card is removed. A selected card gets its course color as the inline-start stripe and tint: the same color the course will have in the timetable.
- **Linked courses:** each linked card keeps today's "קורס צמוד" badge in its current color (darkened in light mode on 2026-10-12 for AA, see Quality floor), plus one short line "נבחר יחד עם …". Selecting one still selects all of them. The long per-card sentence and the paragraph below the cards are removed.
- **Semester notes:** a gold note at the top of the step, shown only in semesters where the curriculum places an elective or general-course slot, e.g. "בסמסטר הזה מומלץ לבחור קורסי בחירה" or "בסמסטר הזה מומלץ לבחור קורס כללי (קורס כללי 2)". Colors: light text and icon `#876b2c` (was `#9a7a32`, raised to AA on 2026-10-12, see Quality floor), background `#faf3e3`, border `#e8d6ab`; dark `#d4b06a`, `#2a2418`, `#4a3f28`. Where the curriculum says "any semester" instead of naming one, show one quiet info line, not a gold note.
- **Specialization badge:** a recommended course that is mandatory only in the chosen specialization carries a "חובה בהתמחות X" badge, an `--ink` outline pill. It is separate from the "קורס צמוד" badge; a card can carry both.
- **Elective clusters** (decided 2026-09-27; **supersedes** the 2026-09-26 "Elective requirements" decision, under which the program's rules were listed in a box with their source and a "בסמסטר הזה: X" count, with no "met" states).
  - The requirements list is removed from the interface, and so is the subtitle "דרישות לתואר, לפי תכנית הלימודים". The heading "קורסי בחירה" stays above the clusters. `elective_rules` and `elective_lists` stay in the data unchanged; only the display changes.
  - **Each cluster is one line that opens on click** (decided 2026-10-05; supersedes "a box with its name, its minimum as a pill, and its courses as chips", which made the section up to 2718px tall in the 400px steps column for Software Engineering). The line holds the cluster's name, its minimum pill (with the ✓ as before) and, at the end, "נבחרו N" when N of its courses are selected, otherwise "N קורסים". Clicking it opens the cluster's chips and every note that belongs under it (only-one-of, composition, text rules). Only one cluster is open at a time; opening one closes the other. All clusters are closed when the step opens and whenever the program, year or semester changes. The heading "קורסי בחירה" and the lines under it are not collapsible. Same behaviour on wide and narrow screens.
  - **"At least N courses from cluster X"** rules are not written out: the cluster's minimum pill already says it. When N courses of that cluster are selected in the current semester, the pill gets a teal ✓ (`--brand-wise`): "לפחות קורס אחד" at one, "לפחות 2 קורסים" at two (decided 2026-09-27, for every minimum pill). Courses that the rule counts as one (`count_one_of`, e.g. 51535/51537) count once. The app still does not know what was taken in earlier semesters, so the ✓ means "chosen this semester", not "requirement met".
  - **A group that exists only in a rule** (Industrial, תכן ותפעול: "at least 2 from the special group", per route) is its own cluster box, "רשימת בחירה מחייבת" (renamed 2026-09-28: `industry.pdf` gives the group no name, only "לפחות שניים מקורסי הבחירה חייבים להיות מהקבוצה הבאה"), with its minimum pill ("לפחות 2 קורסים") and the same ✓. The rule's `cluster_title` asks for this.
  - **A card note from a rule** (`course_notes`): one line on that course's card, not under the cluster — e.g. 51170, "לאחוזון 80 ומעלה, באישור רמ״ח".
  - **Mandatory in the specialization, outside the semester plan** (`mandatory_in_specialization`; Civil, ניהול הבנייה: 500210, 51600): the "חובה בהתמחות X" badge appears on the course's chip in the cluster box and on its card once added.
  - **"Only one of" rules** (`mutually_exclusive`, `only_one_counts`, including "whoever took X cannot register for Y") are shown as a one-line gold note under the cluster that contains those courses, e.g. "אפשר לקחת רק אחד מ-62002 ו-62023". When the courses sit in more than one cluster, the note appears under every cluster that holds at least one of them (decided 2026-09-27 for Industrial 251966/51515 and Software 251100/251965).
  - **Which rules are shown** (principle, decided 2026-09-27): show the rules that decide which courses to pick or which of them count — composition ("of them, at least 3 hardware"), caps ("up to 4 credits of entrepreneurship"), "only one of". Do not show degree-level totals of credits or of course counts ("at least 20 credits in the main specialization", "at least 7 electives", "28.5 credits"). Each shown rule is one line.
  - **Composition** rules (a minimum over part of one cluster, e.g. Electrical, Computers: "מתוכם לפחות 3 מתחום החומרה ולפחות 3 מתחום התוכנה"; 1 + 1 for the secondary) are one line under that cluster.
  - Text rules are shown only when the data marks them `"show": true`. Approved on 2026-09-27: IS "one elective must be an English seminar" and Math "3.0 credits of mathematical electives" as one line under the heading (no list); Mechanical's 4-credit entrepreneurship cap as one line under the enrichment cluster (its list). Not shown: Electrical's and Mechanical's credit totals, Industrial's "at least 7/8 electives" and "a course cannot count in two clusters".
  - Rules that do not affect choosing courses for a semester (e.g. converting credits for social activity or reserve duty) are not shown.
  - Source citations (file name and page) are not shown. They stay in the data.
  - A program with no clusters in its data shows no clusters.

### Study days

- Buttons for each possible number of days. The selected one is filled `--ink`.
- The minimum possible value gets a small "מינימום" label under it.
- Values below the minimum are dashed and muted, **but stay selectable** (decided 2026-09-24): selecting one is the only way to see the warning and the "מה יאפשר N ימים" panel that lists which courses to drop to reach it. When selected, it is filled `--ink` like any selection.
- The explanatory sentence shown today becomes the one-line helper; nothing else repeats it.

### Lecturers

**Ranking is the only control** (decided 2026-10-09; supersedes pinning). The pin button, the pinned row and the "נעוץ: A" summary are removed. Hard constraints (blocked times, no Friday, conflicts) are unchanged. There is no way to choose between two groups of the same lecturer; that loss was accepted (DEFERRED.md, "No way to choose between two groups of the same lecturer").

- Helper line: "לחצו על מרצים לפי סדר העדפה, בכל סוג שיעור בנפרד."
- "איפוס" is a small text link in the step header, not a large button. It clears the rankings ("איפוס הדירוג").
- The legend (first preference / no-solution) is removed. The controls explain themselves: an empty dashed circle means "click to rank", a filled numbered circle is the rank.
- **Ranking is per kind** (decided 2026-10-09). A lecture and a tutorial (and a lab, a project, any other kind) are ranked separately: clicking a row ranks that lecturer for that row's kind only, even when the same person teaches another kind of the same course. Saved as `{code: {kind: [names]}}` under the unchanged `STORAGE_KEY`; a saved flat list `{code: [names]}` from before stays as saved and is read, in its order, for every kind that its lecturers teach (as one click ranked a lecturer in every kind before); it is rewritten per kind the first time the student changes that course's ranking.
- **How a ranking chooses** (decided 2026-10-09; supersedes trading lecturer points against days and gaps). Schedules are ordered by priority, never by summing points across levels:
  1. the study-days target: fewer days over the target. Every day with a lesson counts, including a day whose lessons are all without mandatory attendance (decided 2026-10-09; supersedes not counting such a day). The attendance switch only decides which lessons may overlap;
  2. lecturer ranks: more ranked kinds at rank 1 wins; on a tie, more lectures (lecture and שו"ת) at rank 1; then the same for rank 2, rank 3, and so on. A lecturer not on the list counts below the last rank;
  3. fewer intentional overlaps. An overlap only ever involves a lesson whose attendance switch is off ("Inside a course" below), so it may be used to save a day or to honour a ranked lecturer;
  4. only then gaps, late finish and compactness, weighted against each other as today.

  So rank 1 is always chosen unless every way of getting it costs a day; then rank 2, and so on. When the target cannot be reached at all, the ranks are honoured within the schedules that use the fewest possible days.
- **Saved pins** (decided 2026-10-09): a pin saved before this change becomes rank 1 for that group's lecturer in that kind (unless that kind is already ranked), the pin is deleted, and one toast says so once: "הנעיצות שנשמרו הפכו לדירוג: המרצה של כל קבוצה נעוצה מדורג/ת עכשיו ראשון/ה." `/api/solve` no longer accepts or returns pins.
- The list of sessions without mandatory attendance collapses into one pill ("N שיעורים ללא חובת נוכחות") that expands the list, followed by one short line explaining what that means.
- **Course card (accordion):** 4px course-color stripe, course name (600), code and credits in `--sec` (was `--mut` until 2026-10-12, see Quality floor), and at the end a live summary of the current choice: "לא דורג", or the ranking of each ranked kind, "הרצאה: A ← B · תרגול: C" (a course with a single kind keeps "עדיפות: A ← B"). Only one course is open at a time.
- **Inside a course:** a mandatory-attendance switch with an ⓘ that reveals the existing explanation inline. The sentence about attendance (currently repeated on every group row) appears once here, not per row.
- **The switch starts off** (decided 2026-10-10; supersedes starting on): a kind's switch starts on only when the yedion note of one of its groups says attendance is required, and off otherwise. On the fixture store (Software Engineering year 3 semester א, recommended courses) that is 1 of 12 kinds, 11069 שו"ת. The yedion rule has one source, `from_yedion` in `api.attendance_info()`, which the page reads; the page has no copy of it. The server is unchanged — a kind missing from `attendance` still means required — so the page sends an explicit `false` for every kind whose switch is off. Next to the switches, one line: "אם יש בשיעור חובת נוכחות, הדליקו." The copy never mentions the yedion. Saved choices under the unchanged `STORAGE_KEY` are kept, and only a kind the student never changed takes the new default. A kind switched off and back on before this change was saved as untouched, so it takes the new default too (accepted 2026-10-10). Measured 2026-10-10 on the fixture store, top 5 at target 4 and at target 3: with no ranking, no alternative contains an overlap either way and #1 is unchanged; with each of the 34 rank-1 pairs (a lecture lecturer and a tutorial lecturer of different courses), 38 of 170 alternatives contain an overlap (0 before), and #1 changes in 5 pairs, always to honour the second ranked lecturer, with the same number of days and the same finish time.
- **Group rows:** rank circle, lecturer, type, day and time, room. Group number moves to the lesson-details view on the results page (or a tooltip here); it is not a column.
- Clicking a row assigns the next rank in that row's kind; clicking a ranked row removes it and renumbers that kind. Every row of the same lecturer and kind shows the same rank. Rank assignment has a short pop (250ms scale to 1.2 and back).
- A group that leaves no possible schedule is dimmed, is not clickable, and carries a one-line reason under the lecturer's name ("לא משאיר מערכת אפשרית"). This replaces the pink legend color. It is dimmed **with color, not opacity** (decided 2026-09-24): text in `--mut`, the rank circle faded. Opacity on text is banned by `tests/test_no_opacity_on_text.py`, which exists because faded text failed contrast.
- **A group with no meeting time** (decided 2026-10-03): when another group of the same course and kind has meetings, the solver never chooses it. Its row is shown exactly like a group that leaves no possible schedule — dimmed with color, not clickable, not rankable — but its one line reads "אין לקבוצה מועד קבוע" instead of "לא משאיר מערכת אפשרית". When no group of that component has meetings, its groups stay normal rows, and the course appears on the results page as before.
- "עודכן לפני X שעות" is shown once, in the header, not per course.

## Results page

Shown after "בנה מערכת", and kept up to date by the existing live rebuild. Uses the existing solve response, which already returns several ranked alternatives. **The number of alternatives stays 5**, the current `top_n`; it is not raised (decided 2026-09-30; supersedes "request enough alternatives to fill the previews").

Items 2–5 below were decided 2026-09-30 and **supersede** the earlier text of items 2–5.

1. **Settings pills:** one row of pills summarising every step (program, courses and credits, days, lecturer preferences), with "עריכת ההגדרות" at the end, which returns to the steps.
2. **Header row:** "5 מערכות מובילות", a sort select, previous/next buttons with "1/5" between them, and a small "הדפסה" button. "נמצאו N מערכות" is **not** shown: `feasible_count` must not be displayed (see DEFERRED.md, "`feasible_count` counts intentional overlaps too").
   - Sort options: "התאמה" (the default: the server's order, which is the priority order of Lecturers, "How a ranking chooses", since 2026-10-09), "פחות חלונות", "סיום מוקדם", "פחות ימים" (shortened 2026-10-08 from "התאמה להעדפות", "הכי פחות חלונות", "מסיים הכי מוקדם", "הכי פחות ימים", so the phone header row fits; one set of labels on every screen size). Sorting runs in the browser only, over the 5 alternatives received; it does not call the server. Ties keep the server's order.
   - **"צפייה במערכת המלאה ⤢"** (decided 2026-10-07): a second button next to "הדפסה"; "הדפסה" always stays. On narrow screens (<1200px) it is always shown. On wide screens it is shown only while the timetable is at fitting step 4 (it scrolls inside its box; Layout, "The whole week fits the user's screen"). It opens a full-window layer with the selected alternative. **The whole week, without scrolling** (decided 2026-10-08; supersedes the A4 sheet scaled to the window width, and the 1× scale decided earlier the same day): on screen the layer is not an A4 sheet. The timetable fills the window under the top bar, with no page margins and no sheet header, and its block font is fitted to the window's height the same way print fits the page (`fitFontToPage()`): every block keeps all three lines, at whatever size makes the whole week fit, never larger than the print size (the font the print fitting picks for this schedule), and no block is clipped. Hour labels and day headers keep their size. **"הגדלה"** (a toggle in the top bar, `aria-pressed`) shows the A4 sheet at the print size instead, at its real size, scrolling; pressing it again returns to the fitted week, and every opening starts fitted. Pinch-zoom works on touch screens. Measured 2026-10-08 on the fixture store (Software Engineering year 3 semester א, recommended courses, alternative 1; print size 10.5px), block font in the fitted week, with no vertical or horizontal scroll at any of them: 390x844 — 5px; 360x800 — 4.5px; 1366x768 — 10px; 1440x650 — 7px; 1440x900 — 10.5px; 1920x1080 — 10.5px (at 1440x900 and 1920x1080 the button is not shown, since the timetable fits on the page). The layer's top bar holds "מערכת N", "הגדלה", "הדפסה / PDF" (prints the A4 sheet exactly as the page's print does; on phones the system print dialog offers saving as PDF) and a close button; Esc closes it and focus returns to the button. It replaces the "הצג מערכת" overlay removed in Phase 8B. Saving as an image is deferred (DEFERRED.md, "Save the timetable as an image").
   - **Phone header row** (decided 2026-10-07; sizes decided 2026-10-08): "5 מערכות מובילות", the sort select and ‹ 1/5 › stay on one line at 385px and wider; "הדפסה" and "צפייה במערכת המלאה ⤢" sit on their own row directly below it. On wide screens both buttons stay in the header row.
     - **The pager reads "1/5"** on every screen size, with "1 מתוך 5" dropped from the text; its accessible name stays in full ("מערכת 1 מתוך 5"). Its buttons stay 32px.
     - **On narrow screens** (<1200px) the title is 15px and the gap between the three items is 8px. The "מיון" label is visually hidden there and stays the select's accessible label. All other text stays ≥13px.
     - **Below 385px** only the sort select moves to a second line; the title and the pager stay together on the first. Nothing else shrinks. Measured 2026-10-08 with these labels: the row needs 334.6px; at 390px it has 340px, at 360px 310px. With the 25px gutters it fits from 384.6px, so the line is drawn at 385px rather than the 380px first decided: at 380–384px the pager alone would wrap.
3. **Alternative previews:** one card per alternative (5). Each card is a miniature of the week (5 columns, blocks in course colors, no text), the line "N ימים, עד HH:MM" under it, and under that the existing differentiator label the tabs show today (e.g. "דומה למערכת 1, בהבדל של קבוצת תרגול אחת"). The selected card has an `--ink` border. Clicking a card selects that alternative. The cards **replace** the alternative tabs and the "מה ההבדל?" comparison table, which is removed.
4. **Stats pills** for the selected alternative, in this order: "ההתאמה הגבוהה ביותר" on the server's first alternative only, days on campus, finish time, total gap hours ("בלי חלונות" when zero), credits. **No fit percentage** (decided 2026-10-09; supersedes "otherwise התאמה N%"): the order is by priority (Lecturers, "How a ranking chooses"), and a percentage of the remaining points could rank a lower alternative above a higher one. The other alternatives have no fit pill; their differentiator label (item 3) says what differs. The label stays with that alternative under every sort option. A sixth pill, "N מתוך N מרצים מועדפים", follows credits whenever lecturer preferences exist (decided 2026-09-30); it is always visible, not only in a tooltip, because phones have no tooltips. It counts each ranked kind of each course once (decided 2026-10-09; it counted courses before), and N is the number of those at rank 1. **No line for a day without mandatory attendance** (decided 2026-10-09; supersedes the line of 2026-10-08): every day with a lesson counts toward the study-days target (Lecturers, "How a ranking chooses", item 1), so the days pill, "יותר ימים ממה שביקשת" and the target all count the same days, and there is nothing to explain. Under the pills, one plain sentence that a student understands (decided 2026-10-01; supersedes the line "מה הוריד מההתאמה: …" in the scoring terms): "מה פחות טוב במערכת הזו: …", listing what lowered the fit in the student's words — "מסתיימת מאוחר", "ימי לימוד ארוכים", "חלונות בין שיעורים", "יותר ימים ממה שביקשת", "שיעורים חופפים" — and, for preferred lecturers who are not in the schedule, "בלי המרצה שבחרת: X (תרגול)" ("בלי המרצים שבחרת: X (הרצאה), Y (תרגול)" for more than one; X is the rank-1 name of that course and kind). **Order** (decided 2026-10-09; supersedes "heaviest first"): by the priority order — "יותר ימים ממה שביקשת", then the lecturers, then "שיעורים חופפים", then gaps, late finish and long days, heaviest first among those three. The server returns the missing rank-1 lecturers with each alternative; the page does not recompute them. It reads the same on the top schedule. When nothing lowered the fit, the line is omitted. **Full groups** (decided 2026-10-02): when the selected alternative contains at least one full group (item 5's definition: `status_note` exactly "הקורס מלא", with or without a meeting time), one more line follows, directly under the pills when the sentence above is omitted: "חלק מהקבוצות במערכת הזו מלאות, ואי אפשר להירשם אליהן." It changes with the selected alternative and is omitted when that alternative has no full group. Full groups stay selectable; excluding them was measured and deferred (docs/PROPOSAL_FULL_GROUPS.md).
5. **Timetable:** days ראשון–חמישי as columns (RTL), hours as rows with `--ln` hairlines. Each lesson block has three lines: (1) course name, (2) lesson type · time, (3) lecturer · room. Block colors are the existing ones: `--course-N` fill, 1px `--course-N-bd` border, `--course-N-fg` text. **The hour height is set so that every block shows all three lines in full:** no line is dropped and nothing is clipped. The one exception is the wide-screen fitting order (Layout, step 3, decided 2026-10-03), where a short block may drop whole lines on screen only; nothing is ever clipped mid-line, and print is unaffected. `fitBlocks()`'s line dropping is removed (see DEFERRED.md, "Grid blocks ship with lecturer names sliced in half"). The height comes from the content, not from a fixed number. For reference, measured 2026-09-30 on Software Engineering semester 5 (the six recommended courses): 76px per hour at 1440px wide (912px for 08:00–20:00), and 112px per hour at 1200px wide. This supersedes "start from ~48px per hour". Re-measured 2026-10-03 on the same schedule, one-column layout: 64px per hour at 1440px wide. On wide screens the hour height is further limited by the screen (see Layout, "The whole week fits the user's screen"). Nothing is moved out of the block; the lesson-details panel (item 8) is an extra, not a replacement. Days with no lessons are simply empty.
   - **No fixed meeting time:** one line under the legend lists every component of the selected alternative that has no fixed meeting time (decided 2026-10-03; before, only courses with no timed component at all were listed). A course with no timed component at all reads "<name> (<type>, N נ״ז)"; a course whose other components are timed reads "<name> (<type>)", naming only its components without a time and no credits, since its timed parts are on the grid. For example: "ללא מועד קבוע: מבוא לפיזיקה אקדמית (שו"ת)".
   - **Full groups** (decided 2026-10-01; clarified 2026-10-02): a group is full when its `status_note` — the yedion's own status text, kept apart from `note` — is exactly "הקורס מלא". Its block ends line 3 with "קבוצה מלאה": "<lecturer> · <room> · קבוצה מלאה", and the content-driven hour height still fits all three lines. The no-fixed-time line carries it too: "ללא מועד קבוע: <name> (<type>, N נ״ז) · קבוצה מלאה". The other two statuses, "מיועד לחוזרים" and "בקורס זה קיימת רשימת המתנה", are information, not a reason a group is unavailable: they appear only in the lesson details (item 8), in the yedion's own words, with no short form, no mark on the block and no penalty. The lesson details show any status, whatever it says.
   - **No count line under the timetable** (decided 2026-10-01): "מוצגות 5 המערכות המובילות" is removed; the header row already says "5 מערכות מובילות".
   - **Unchanged:** the soft-conflicts panel, the "no possible schedule" state with its relaxations, and the relax-undo line stay where they are today, in place of the timetable.
   - **Below 1000px: a list by day** (decided 2026-10-08; breakpoint decided 2026-10-10). Below 1000px wide the in-page timetable is a list by day, not a grid. At 1000px and wider the grid stays exactly as described above. Print is always the grid, at every screen size. Measured 2026-10-10 on the fixture store (Software Engineering year 3 semester א, recommended courses): every block shows three unclipped lines at any width, but the grid needs 805px and scrolls sideways inside its box below 903px with an empty Friday, and about 990px with a Friday lesson; 1000px covers both, and tablets in portrait get the list.
     - Each day is a heading ("ראשון"…), then its lessons in time order. Each lesson has three lines: (1) hours, (2) course name, (3) kind · room (`roomOf()`, as displayed in the grid). It has an inline-start bar in the course's own colour and the course fill as its background: the same `--course-N` tokens as the chips and the grid blocks.
     - Between two lessons with a gap, one thin muted line with the gap's length ("חלון 2 שעות", "חלון שעה וחצי"…). A gap is what the solver counts as one (`gap_intervals()`), so the lines of a schedule add up to its gap hours.
     - A day with no lessons is one line, "<day> · אין שיעורים". An empty Friday is not listed (the grid's rule).
     - Overlapping lessons are listed in start order, each marked with the grid's overlap marking (the dashed outline and the "חפיפה" badge).
     - Tapping a lesson opens the lesson details, as a block does in the grid (item 8), including the overlap note under a lesson whose attendance switch is off.
     - The no-fixed-time line, the legend and everything else under the timetable stay. "צפייה במערכת המלאה ⤢" stays, unchanged.
     - Switching alternatives replaces the list without animation: the move animation (item 6) and the landing (Scroll behaviour, 6) are grid-only. `prefers-reduced-motion` is unaffected.
     - Semantics: each day is a heading and its lessons a list. Each lesson is a button whose accessible name includes the day, hours, course, kind and room.
6. **Switching alternatives:** blocks are persistent elements keyed by lesson and animate `top`, `right` and `height` to their new position (550ms, `cubic-bezier(.2,.8,.2,1)`), so the student sees exactly what moved. Grid only: the day list below 1000px (item 5) is replaced without animation.
7. **Course legend:** color, name, credits. Hovering a legend chip greys out every other course's blocks with colour, not opacity: fill and border in neutral tokens, text in `--mut` — the same treatment as the dimmed group rows in the lecturers step. On touch screens, tapping a chip toggles the same state, and tapping again clears it. (Decided 2026-10-01; supersedes "dims all other blocks to 18% opacity", since opacity on text is banned by `tests/test_no_opacity_on_text.py`.)
8. **Lesson details:** clicking a block outlines it in its course color and shows lecturer, day and time, room and group number in a details panel next to the legend. For an overlap (decided 2026-10-10) the panel shows both lessons, and under each lesson whose attendance switch is off: "השיעור הזה מסומן בלי חובת נוכחות. אם יש בו חובה, הדליקו את המתג בשלב המרצים." The overlap list above the timetable names those lessons as "מסומן בלי חובת נוכחות"; neither says the student marked them. **On wide screens** (decided 2026-10-03) the panel takes the legend's place, in the legend's height, with its fields side by side, so opening it never changes the timetable's size or moves a block; closing it brings the legend back.

Items 6 and 8 are unchanged by the 2026-09-30 decisions; item 7 was revised on 2026-10-01. The sticky bar and the "הצג מערכת" overlay were not changed in Phases 5–6. Both were later removed on every width (2026-10-03 for wide screens, see Layout; Phase 8 for narrow screens, see Scroll behaviour, item 4).

**Print** (decided 2026-09-30). The printed sheet is the timetable on portrait A4, and every block keeps all three lines: nothing is dropped or clipped on paper either. To fit the week on one page, the block font on paper scales down in 0.5px steps from 13px, with a floor of 10px, and the hour height is re-measured from the content at each step. This is the one exception to the 13px block-text floor, and it applies to print only; the screen stays at 13px. If the week does not fit even at 10px, the sheet prints at 13px on two pages. The wide-screen fitting (Layout, "The whole week fits the user's screen") never reaches paper: a block shortened on screen prints with all three lines (decided 2026-10-03). The empty-day header stays as it is. Room codes never wrap mid-code ("L 706" stays on one line). Measured on Software Engineering semester 5: one page at 10.5px.

## Scroll behaviour

No scroll-triggered entrance animations. Only these, each because it saves the user a scroll or a question. Items 1 and 4 apply to the narrow layout only; 2, 3 and 6 apply to both (on wide screens, 2 and 3 scroll the steps column). Item 5 applies to both: on wide screens, whenever the timetable scrolls inside its box (Layout, step 4 of the fitting order).

1. **Shrinking header.** After ~20px of scroll the header becomes a thin sticky bar (smaller logo and padding, bottom border) and shows "שלב X מתוך Y". When every step is completed, the thin header shows no step count.
2. **Auto-scroll to the next step.** Completing a step collapses it, opens the next one and smooth-scrolls it into view below the header. "שינוי" on a completed step scrolls to that step, reopens it and briefly outlines it. **Only when needed** (decided 2026-10-07): "המשך" and "שינוי" scroll only when the step's top is not already in view, that is, in the top 40% of the screen below the header; a step already in place does not move the page. The narrow last-step scroll to the results (General step behaviour, Flow) stays unconditional. **No jump while the step above folds** (decided 2026-10-13): while the closing step folds, the next step's head is held at its place on the screen, frame by frame, and only after the fold does the page scroll it below the header, in one smooth move (one instant move under `prefers-reduced-motion`).
3. **Sticky course header.** In the lecturers step, the open course's header sticks below the page header while its group rows scroll. **Opening a course glides its head below the header** (decided 2026-10-16; supersedes "keeps its head in place" of 2026-10-13, which could not hold when the course closing above was taller than the scroll position): opening a course closes the previous one, and the new course's head glides in one smooth motion (about 300ms, ease-out) from where it was clicked to just below the page header, where it sticks. If the page is too short to reach that, it glides as far as the page allows. No frame-to-frame jump: a long glide takes longer, so that no frame moves the head more than 45px. Under `prefers-reduced-motion` it goes there instantly.
4. **Bottom bar** (decided 2026-10-05; supersedes "Floating build button"). Narrow screens only. A bar fixed at the bottom of the viewport shows a one-line summary of the selected schedule ("N ימים · עד HH:MM") and a "בנה מערכת" button that does exactly what the in-page button does. It is shown only when a schedule exists and neither the in-page button nor the results section is on screen (IntersectionObserver), and slides away otherwise. While it is shown, the page gets bottom padding equal to its height, so it never covers content. The button styling is as before: filled `--ink` with `--sf` text in both modes, hover `#2a2a2e` light / `#d9d9d6` dark, visible focus ring; the in-page button matches. The top floating bar (`#sticky-bar`, numbered circles and "הצג מערכת") and the "הצג מערכת" overlay are removed on every width. From the results, "עריכת ההגדרות" returns to the steps.
5. **Sticky weekday row.** When the timetable scrolls vertically, the ראשון–חמישי header row stays pinned. Below 1000px there is no grid on screen (Results page, item 5), so this applies from 1000px up.
6. **One landing moment.** The first time the results page shows a schedule, the blocks land one after another (≈70ms stagger, 500ms each). This happens once per build, not when switching alternatives (which uses the move animation) and not on scroll. Grid only: the day list below 1000px does not land.

## Quality floor

- Contrast: body text AA against its surface in both modes.
- Visible keyboard focus on every interactive element; ranking, accordions and alternative cards are operable by keyboard.
- `prefers-reduced-motion`: all transitions and the rank pop become instant.
- **Mobile:** single column. Below 1000px the timetable is a list by day (Results page, item 5); the page never scrolls horizontally. Alternative previews scroll horizontally. Group rows collapse room into the time line.

**Phase 9C decisions** (decided 2026-10-12, after the mobile and accessibility audit on the fixture store, Software Engineering year 3 semester א, recommended courses; ratios are WCAG contrast computed from the rendered colours):

- **Text contrast.** Body text is AA (4.5:1) in both modes, and so is a control's border where it is the control's only edge (3:1). Concretely:
  - The course code and credits in a lecturers-step course header are `--sec`, not `--mut` (were 2.51:1 light, 2.75:1 dark).
  - The light gold ink is `#876b2c`, not `#9a7a32`: 5.04:1 on `--sf`, 4.56:1 on the gold note's own background (`#9a7a32` gave 4.04:1 and 3.65:1). Dark is unchanged.
  - The light `--tie-line` ("קורס צמוד") is `#5e4490`, not `#6d4fa6`, so the tag stays transparent over a selected card and is at least 5.06:1 on every one of the ten course fills (the old value fell to 4.12:1). Dark is unchanged (at least 4.65:1).
  - The search field's placeholder is `--sec` (Chrome's default grey gave 3.85:1 in dark).
  - Control borders (`--line-strong`: inputs, selects, ghost buttons, the study-days buttons) are `--sec`, not `--mut` (were 2.51:1 light, 2.75:1 dark). So is the dashed border of an empty rank circle in the lecturers step, its only edge.
  - "מעדכן…" next to "5 מערכות מובילות" is `--sec`, not `--mut` (Layout, "While a solve is running"; `--mut` gave 2.51:1 light).
  - **Kept as designed:** the greyed-out courses while a legend chip is active stay in `--mut` (item 7 of Results page); the `--bd` borders of alternative cards, the pager, the theme toggle and the lecturers' course cards stay, since each of those is identified by its content.
- **Keyboard.** Every lecturer row has a rank button (the rank circle), reachable by Tab and operated by Enter or Space exactly like a click on the row; its accessible name says the lecturer, kind, time and the current rank, and `aria-pressed` says whether it is ranked. A dead row's button is focusable but does nothing, and its name gives the reason. The theme toggle and the study-days buttons are radio groups: one Tab stop each, the arrow keys move and select (RTL: ← is next), Home and End go to the ends. The course search moves through its results with the arrow keys (`aria-activedescendant`), and Enter adds the highlighted one. Focus is never dropped to the page: after "סמנו הכל" it moves to the "מומלצים" heading, after adding a course from the search back to the search field, and a rebuilt elective chip or cluster header keeps it. On narrow screens, after the last "המשך" focus moves to the results heading, where the page scrolled. Esc on a focused lesson in the day list closes its details, as it does on the grid.
- **Visible focus.** No focus ring may be clipped away: the lecturers' course header draws its ring inside itself. On narrow screens, while the bottom bar is shown, the page reserves its height as scroll padding, so a focused control is never scrolled under it.
- **Screen readers.** One polite status line, not shown on screen, says "מעדכן…" when a solve starts and, when it ends, "המערכת עודכנה: N ימים, עד HH:MM" (or that there is no schedule). The active step's header carries `aria-current="step"`. "מה יאפשר N ימים" is a level-3 heading. The lecturers' group table is a named region.
- **Small text.** Screen text under 12px is raised to 12px (the "מינימום" label, the specialization badge on an elective chip, the attendance pill's caret); 12px stays. Print, the A4 sheet and the fitted full view keep their own sizes.
- **Not done, by decision:** the bottom bar's "בנה מערכת" is not reachable by Tab on phones (it is last in the page, and tabbing that far reaches the results, which hides it); the in-page button does the same.

## Existing behaviour to preserve

- **Live rebuild already exists.** Every settings change goes through `setState` → `syncData` → `scheduleSolve`, which calls `/api/solve` after `SOLVE_DEBOUNCE_MS` (150ms) and cancels the previous browser request. The build button calls `doSolve()` immediately and scrolls to the result. The redesign keeps this exactly; it only changes presentation.
- **Choosing which alternative is shown** already exists and does not re-solve (`{ solve: false }`). The new alternatives UI replaces its presentation, not its logic.
- **All existing settings stay**, including those not drawn in the mockups: no Friday, earliest and latest hour, allow soft conflicts, blocked time windows. They live in the study-days step under a collapsed "הגדרות נוספות" disclosure, closed by default, with a one-line summary of any non-default values when closed.

## Solver: exact pruned search

Decided 2026-10-20, after measuring first-year selections that ended in gunicorn's HTML 500 (measurements: docs/SOLVER_PERFORMANCE.md). **Same schedules in the same order, only faster**; scoring and the score order (Lecturers, "How a ranking chooses") are unchanged.

- **Top schedules:** `solve()` searches the same tree in the same order and skips a branch only when a lower bound on every completion is strictly worse than the current `top_n`-th schedule, at the first level where they differ: days over target, lecturer ranks (an unchosen ranked kind counts as rank 1), intentional overlaps, then the score (span and late finish only grow, gaps count as 0; this last level is used only when every weight is non-negative). Ties are never cut.
- **Viability:** each group is tested by fixing it in its own slot and stopping at the first complete schedule, not by enumerating every schedule and filtering. `linked_to` is enforced exactly as before.
- **Minimum days** by branch-and-bound; **`feasible_count`** is counted up to 10,000 (`FEASIBLE_COUNT_CAP`) and above that returned as 10,000 with `feasible_count_capped: true`. It is not displayed (Results page, item 2).
- **Deadline:** the whole `/api/solve` request stops after 20 s (`SOLVE_DEADLINE_S`), below gunicorn's 30 s worker timeout. It returns the best schedules found so far with `timed_out: true` and `truncated` on each one, and never a 500. The schedules are searched first, then viability, then the course-drop suggestions, so that a cut falls on what matters least. The page shows one warning banner: "החישוב ארך יותר מדי ונעצר לפני שהסתיים, ולכן ייתכן שיש מערכות טובות יותר ממה שמוצג כאן. אפשר לנסות שוב, או לצמצם את הבחירה — למשל להוריד קורס אחד." With no schedule found it does not show "no possible schedule", which was not proven. After the pruned search no measured selection comes near the deadline.
- **Proof:** `tests/test_solver_exactness.py` compares against a full enumeration copied from the algorithm as it was: 10 selections × 8 preference sets (attendance on and off, per-kind and flat rankings, day targets 2–6, blocked windows, Friday, earliest/latest, custom and negative weights, `top_n` 1, 5 and 12). It checks the same schedules, order, scores and breakdowns, the same minimum days, and the same viability with its reasons. It passed against the old solver before the change and against the new one after.

## Out of scope for now

- Cancelling a solve in the browser does not stop the server's work. Since 2026-10-20 that work is capped by the 20 s deadline (Solver: exact pruned search).

## Implementation phases

Each phase was its own commit, kept all existing tests green, added tests where behaviour changed, and was checked in the browser in both modes and at phone width before moving on. **Status: all phases below are done.**

1. **Tokens and type.** *Done.* Introduce the color tokens for both modes and Heebo. No layout changes.
2. **Stepper.** *Done.* General step behaviour: completed/active/upcoming states, remove the progress pills and the per-step summary line while open, animated open/close.
3. **Study days** step as specified. *Done.*
4. **Lecturers** step as specified. *Done.*
   - **Courses step** as specified under Steps → Courses. *Done.* Includes specializations (the pickers under Program, year and semester, the specialization badge, the semester notes and the elective requirements), built after its data work (specialization, elective-rule and semester-slot data in the program files). Listed after Phase 4 without a number of its own, so that the phase numbers referenced elsewhere (e.g. "Phase 8") stay valid.
5. **Results page** (updated 2026-09-30): *Done.* Settings pills (item 1, narrow screens only), three-line blocks, content-driven hour height with no dropped lines, stats pills, legend, the no-fixed-time line. The fit pill and the "מה הוריד מההתאמה" line shipped here and were later removed or replaced (historical: fit percentage removed in Phase 10; the line became "מה פחות טוב במערכת הזו").
6. **Alternatives** (updated 2026-09-30): *Done.* 5 preview cards with the differentiator label, the 4 sort options, previous/next, removal of the tabs and the "מה ההבדל?" comparison table, the move animation, lesson details.
7. **Wide layout** (updated 2026-10-03): *Done.* Side-by-side steps and the one-viewport sticky timetable column at ≥1200px, with the four-step fitting order, the lesson details in the legend's place, the empty-week state and "מעדכן…"; hiding the build button, floating bar, "הצג מערכת" overlay and settings pills there. Print stays all three lines at every screen size, with a test that proves it from a window where the screen shortens blocks.
8. **Scroll behaviour** as specified, per layout. *Done.*
9. **Mobile and accessibility pass** across everything above. *Done* (Part A below; Part C decisions under Quality floor).
   - **Part A: the timetable as a day list below 1000px** (decided 2026-10-08; breakpoint 2026-10-10; Results page, item 5, "Below 1000px: a list by day"). Supersedes "decide how timetable blocks show all three lines at phone width (e.g. horizontal scroll with a minimum column width, or one day at a time with day tabs)" (2026-09-30). Protected tests change (approved 2026-10-10), each keeping what it proves: tests of grid behaviour at phone width move to 1024 wide, where the narrow grid still shows, and the room-code test to 1000, the narrowest width where the grid shows; full-view and phone-header tests stay at 390/360 and wait for the results instead of the grid, and compare the sheet with the day list where they compared it with the in-page grid; tests that print from A4 width wait for the results the same way, and tests that narrowed the window to 760 or 900 and measured the grid narrow it to 1000.
10. **Lecturer order** (decided 2026-10-09): *Done.* the priority order (Lecturers, "How a ranking chooses"), ranking per kind, pinning removed from the step and from `/api/solve`, saved pins converted to ranks, the fit percentage removed, and "מה פחות טוב במערכת הזו" in priority order. Unlike the phases above it changes protected tests, each one listed and approved before it is edited.
11. **Every day counts** (decided 2026-10-09): *Done.* every day with a lesson counts toward the study-days target (Lecturers, "How a ranking chooses", item 1), and the line about a day without mandatory attendance is removed from the results page together with `skippable_days` in `/api/solve`. The test of that line is deleted (approved 2026-10-09) and replaced by one that the line is gone.
12. **Attendance starts off** (decided 2026-10-10): *Done.* the switch starts on only where the yedion says attendance is required (Lecturers, "The switch starts off"), the page sends an explicit `false` for every other kind, and the copy next to the switch and to an overlap says so without mentioning the yedion. Three protected tests change (approved 2026-10-10): the pill test starts from every switch on, the dead-row test turns the 61759 lecture on, and the priority-order test keeps its case with every switch on, so that an alternative still misses a lecturer.
13. **Full-group warning sign** (decided 2026-10-13): *Done.* the sign in Tokens, Color, "Warning sign", in its five places, with a new browser test. No protected test changes.
