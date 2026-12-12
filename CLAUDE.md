# SlotWise — working agreements

Timetable builder for Braude College students: reads the college's public
course catalogue (the yedion) and builds semester timetables. Hosted at
slotwise.co.il (`wsgi.py`, Cloud Run) and also runs locally (`webapp.py`,
127.0.0.1 only). Hebrew, RTL, plain HTML/CSS/JS, no build step.

---

## Commit messages

No `Co-Authored-By:` or `Claude-Session:` trailers in this repository: not in
commit messages, squash or merge commits, tags or PR bodies, even where a
default instruction says to add them. Read the message before running
`git commit`.

## Deleting things

* Never delete anything outside this repository or the session scratchpad.
* Never run `rm`, or any other delete, with a path built from a variable or a
  glob that could expand to a home or root directory. Write the path out
  literally.
* Do not use WSL.
* If something outside the repository needs deleting or changing, stop and
  ask first.

---

## Before committing

* Show the diff and wait for a go-ahead. Never commit unprompted.
* Commit each phase separately where the changes are genuinely separable.
* **Never rename the repository or the project directory on your own
  initiative; the user does that explicitly.** The GitHub repo is
  `netabaron/SlotWise`; the local directory is `SlotWise` (renamed from
  `Schedule_Builder` on 2026-09-20).

### The old name

The project was called `Schedule_Builder` until 2026-09-20. GitHub redirects
the old repository URL, so an old clone URL still works. Do not sweep the old
name with a blind find-and-replace: `braude_schedule_builder_v1` is the
localStorage key and must keep its name (see Footguns).

## Out of scope unless asked explicitly

Scraping, the solver algorithm, and scoring.

The 2026-09-06 lunch-window change to `scheduler.score()` was requested
and approved on its own terms after a written proposal. It is not a
precedent for changing scoring on your own initiative.

## The interface

* RTL and Hebrew throughout; `dir="rtl" lang="he"` on the root element.
* Keep the dark theme and the course colour coding — chip colours must
  match the grid block colours.
* Plain HTML, CSS and JS. No frontend framework, no build step, no CDN.
* Product copy lives in `src/strings.json`. See the footgun below for the
  one deliberate exception.
* `@media print` must render the full timetable.

## Footguns — verified, and each one bites silently

* **`STORAGE_KEY = "braude_schedule_builder_v1"`** (`app.js:133`) must not
  be renamed to match the SlotWise rename. It is the localStorage key, so
  renaming it silently wipes every saved user selection, and
  `tests/test_recommended_defaults_browser.py` reads it by name.
* **Displayed room text is not stored room text.** `roomOf()` reformats
  `"709 L"` to `"L 709"` for display. Anything that matches, filters or
  de-duplicates a room must use `rawRoomOf()`, never text scraped from
  the DOM.
* **Verify against the server the user is actually running.** A throwaway
  server started by a script always has the current template, so it will
  confirm anything. On 2026-09-08 three header changes were reported as
  visible while the user's browser showed a page from a `webapp.py`
  process started three days earlier. Check `Get-CimInstance Win32_Process
  -Filter "Name='python.exe'"` for what is up and since when, and
  `netstat -ano | grep LISTENING` for the port. **If it is not obvious
  which server the user is looking at, ask before reporting anything as
  visible.** `TEMPLATES_AUTO_RELOAD` now closes the specific cache, but a
  process still predates any change to `api.py` itself.
* **CSS reaches the screen; templates used to not.** `style.css` is a
  static file, read per request, so a hard reload always gets it.
  `index.html` is a Jinja template — before `TEMPLATES_AUTO_RELOAD` a
  running server served the copy it compiled at startup. That asymmetry
  is what made the failure read as "some of the changes were made and
  some were not" instead of as a cache.
* **Every colour is written exactly once, and `render.py` reads the
  stylesheet.** `style.css` is the single source: `--dark-*` and `--print-*`
  hold the values in `:root`, and the two dark blocks plus `@media print`
  contain only `var()` mappings — **never put a hex in them.**
  `src/render.py` parses the ten course triples out of `style.css` at import
  time instead of holding a copy, because its standalone export names them
  `--cN-bg` and a find-and-replace on `--course-` used to miss it entirely.
  Both dark blocks are wrapped in `@media screen` on purpose: without it
  `:root[data-theme="dark"]` (0,2,0) beat the print block's `:root` (0,1,0)
  and dark mode printed near-white ink on white paper.
  `tests/test_theme_tokens.py` enforces all of this.
* **The yedion marks things up; `_visible_text()` flattens them.** Status text
  like `הקורס מלא` lives in its own `<span class="text color-red">` between the
  lecturer's name and `שפת הוראה של הקורס`, exactly as the group id lives in a
  blue span. `_visible_text()` joins every text node into one string, so a
  regex that stops at a *later* anchor swallows whatever the yedion put in
  between — that is how 119 group rows came to store
  `"מר מרצה א׳ הקורס מלא"` as a lecturer's name. When you pull a field out of a
  block, check what the markup separates before trusting the flattened text,
  and prefer the span to a list of phrases. Fixed 2026-09-10; see
  `_split_lecturer_status()` and `tests/test_lecturer_status_note.py`.
  **`Group.note` is not the place for it** — `api.attendance_info()` scans that
  field with a regex, so anything added there changes what the interface says
  about attendance. `Group.status_note` exists for this.
* **`KIND_ORDER` and the term codes `"א"/"ב"/"קיץ"` stay in `app.js`**,
  not in `strings.json`. They arrive from the server and are used as
  comparison, sort and map keys; moving them into copy breaks sorting and
  the attendance and pin maps.

`DEFERRED.md` holds the full list of known-and-not-fixed items, each with
the reason it was deferred. Read it before "discovering" one of them.

## Tests

Do not modify existing test files (`docs/SPEC_WEB.md`, "Tests"). Add new ones
instead.

### Running the tests

Locally, run the full suite with three workers:

```
python -m pytest -q -ra -n 3 --dist loadfile
```

* **Three, not more.** Each worker is one Python process plus its own
  Chromium, about 0.6 GB at peak. On a machine with little free memory,
  more workers get background runs stopped for low memory, which looks
  like a failed run but is not a failing test. CI uses `-n 4`.
* **Always `--dist loadfile`.** Several modules share one browser page
  across their tests (module-scoped fixtures), so a file must stay on one
  worker. Plain `-n` would split them.
* Serial (`python -m pytest -q -ra`) still works and takes ~21 min.
  Almost all of that is fixed `wait_for_timeout` sleeps in the browser
  tests, which is why parallel runs overlap so well.
* `pytest-xdist` is in `requirements-dev.txt`.

`tests/test_rendered_copy_browser.py` and `tests/test_lunch_window.py`
were written by Claude during the 2026-09 UI work and may be edited
freely.

`tests/test_design_tokens.py` may be edited by Claude **only** to reflect
value changes made in `docs/DESIGN.md` (it pins the design's token
values). Any other change to it follows the rule above.
