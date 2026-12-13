<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/slotwise-logo-dark.png">
    <img src="docs/readme/slotwise-logo-light.png" alt="SlotWise" width="340">
  </picture>
</p>

<p align="center">
  <b>Intelligent timetable generation for Braude College students — built around your courses, preferred lecturers, and campus days.</b>
</p>

<p align="center">
  <a href="https://slotwise.co.il"><b>Open SlotWise → slotwise.co.il</b></a>
  <br>
  <sub>Free · Hebrew interface · No account, no password</sub>
</p>

<p align="center">
  <sub>Created by <a href="https://www.linkedin.com/in/neta-baron">Neta Baron</a>, Software Engineering student at Braude College</sub>
</p>

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/timetable-dark.png">
  <img src="docs/readme/timetable-light.png" alt="SlotWise showing the best of five ranked timetables for a third-year Software Engineering semester: four days on campus, the weekly grid, and the lecturer-ranking step beside it">
</picture>

<p align="center"><sub>Third-year Software Engineering, semester A: the six recommended courses on four days, the fewest possible. The interface is in Hebrew; lecturer names in these screenshots are replaced with numbered aliases.</sub></p>

SlotWise turns Braude's public course catalogue into ready-made timetables. You
choose your courses, how many days you want on campus and which lecturers you
prefer; it shows up to five of the best timetables, with one group for every
lecture, tutorial and lab and no overlaps you haven't allowed. Underneath is an
exact search over combinations that can run into the tens of millions.

<p align="center">
  <a href="#why-i-built-it">Why I built it</a> ·
  <a href="#what-it-does">What it does</a> ·
  <a href="#the-engineering-problem">The engineering problem</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#quick-start">Run it locally</a>
</p>

---

## Why I built it

Every semester I spent hours in Braude's course catalogue, the *yedion*,
opening one course page at a time and trying to fit the lecturers I wanted, the
courses my program required and as few campus days as possible into one week.
Each course has several lecture, tutorial and lab groups, and some of them only
work together. When I finally had a timetable, I still didn't know whether a
better one existed, or whether four days had ever been possible.

So I built a tool for my own Software Engineering timetable. It now covers all
eight of Braude's degree programs and runs as a public website for any student.

## What it does

You pick your program, year and semester. SlotWise pre-selects the courses your
curriculum recommends for that semester, you adjust the list, say how many days
you want to be on campus, and rank the lecturers you prefer. It searches the
valid combinations of groups and shows the best timetables, up to five. Every
change re-solves immediately.

- **Timetables generated for you.** One group for every lecture, tutorial and
  lab, with no overlaps except the ones you allow (below) and every linked group
  respected: a lecture that requires a specific tutorial always comes with it.
- **Lecturer preferences.** Rank lecturers separately for each course
  component. A lecturer you ranked first is never traded away for shorter
  gaps.
- **Fewer days on campus.** Set a target number of days. SlotWise marks the
  smallest number that is actually possible, and when a preferred lecturer
  needs one more day, it says so and offers to add it.
- **Attendance-aware overlaps.** Mark a lesson as not requiring attendance and
  it may overlap another one, which sometimes saves a whole day.
- **Up to five ranked alternatives**, or fewer when fewer valid timetables
  exist. Each one says how it differs from the best (for
  example, "like timetable 1 except for one tutorial group") and what is weaker
  about it: a late finish, long days, gaps between classes.
- **Curriculum built in.** Recommended courses per program and semester,
  prerequisites, elective rules, a link to each course's syllabus and to the
  program's study plan. Groups the yedion lists as full are marked.
- **A clear weekly view.** Color-coded grid with an expanded view, light,
  dark or system theme, and an agenda by day on phones.
- **Print or save as PDF.** A print layout that puts the week on one A4 page.
- **Up-to-date course data.** The catalogue is rebuilt from the yedion every
  night and goes live once it passes validation and is deployed. The site shows
  the date of the catalogue it is serving.
- **Explains a dead end.** If no timetable fits, it names the courses, groups
  and hours that collide and suggests what to relax.

<table>
  <tr>
    <td align="center" width="33%"><img src="docs/readme/mobile-days.png" alt="Choosing a target number of campus days on a phone, with the minimum possible marked" width="240"><br><sub>Choose your days</sub></td>
    <td align="center" width="33%"><img src="docs/readme/mobile-results.png" alt="Five ranked timetables on a phone, with an option to add a day for a preferred lecturer" width="240"><br><sub>Compare alternatives</sub></td>
    <td align="center" width="33%"><img src="docs/readme/mobile-agenda.png" alt="The chosen timetable as a day-by-day agenda on a phone" width="240"><br><sub>Your week, day by day</sub></td>
  </tr>
</table>

## The engineering problem

A timetable is one group for every component of every course you take, and
the options multiply. In the first semester of Industrial Engineering and
Management, the six recommended courses offer enough groups that there are
**54,432,000** ways to pick one group for every component. That is the raw
product, counted before anything is checked. Most of those combinations are
not valid timetables, because groups overlap or a lecture requires a specific
tutorial, but a search still has to rule them out.

The first solver was exact but brute force. It enumerated every legal
combination and scored each one, and it walked the whole tree again to test
whether each group could appear in any timetable at all. That was fast for
most semesters, but first-year service courses such as calculus and physics
offer six to ten groups per component. With the page's default settings,
which let lessons that don't require attendance overlap, almost nothing could
be pruned. In a local benchmark the Industrial Engineering request above did
not finish within the benchmark's 60-second cutoff. On the hosted server,
requests like it hit Gunicorn's 30-second worker timeout and failed.

The rewrite kept the guarantee of an exact answer whenever the search runs to
completion, and changed how the search
reaches it:

- **Branch and bound against the current fifth place.** Timetables are ranked
  level by level: days over the target, then lecturer ranks, then overlaps,
  then a score for gaps and late finishes. That makes it possible to bound
  every completion of a partial timetable. A branch is skipped only when every
  completion is strictly worse than the timetable now in fifth place; ties are
  never cut.
- **Viability by probing.** To learn whether a group can appear in any valid
  timetable, the solver fixes that group and stops at the first complete
  timetable it finds, instead of listing them all.
- **The fewest possible days**, found by branch and bound, and a count of valid
  timetables that stops at 10,000.
- **A 20-second request deadline as a safety net.** If it is reached, the
  request returns the best timetables found so far, possibly fewer than five,
  and the page warns that better ones may exist, instead of the request
  timing out.

The same request then finished in **1.93 seconds**, on the same machine and
the same catalogue. Four other first-year semesters that had exceeded the
cutoff took under a second. To check that the answers had not changed, a test
compares the new solver with a copy of the old full enumeration: ten course
selections under eight preference settings each, checked through both the
solver and the API. They return the same timetables, in the same order, with
the same scores.

> These figures are one historical local benchmark (20 October 2026, the
> 18 October catalogue, a local machine, the Flask test client), described in
> [docs/SOLVER_PERFORMANCE.md](docs/SOLVER_PERFORMANCE.md). They are not
> production response times. The regression tests now pin the number of
> search nodes per request rather than seconds, because wall-clock time
> varies from machine to machine.

## Architecture

```mermaid
flowchart LR
    subgraph nightly["Nightly · GitHub Actions"]
        Y["Braude yedion<br/>public course pages"] --> B["build_catalog.py<br/>fetch · parse · 6 validation gates"]
    end
    B -->|"commits data/catalog/"| M["GitHub<br/>main branch"]
    M -->|"every push"| CI["CI<br/>tests · Docker image check"]
    M -->|"push to main"| CB["Cloud Build<br/>Docker image"]
    CB --> RUN["Google Cloud Run<br/>Gunicorn · Flask · scheduling engine"]
    U["Browser<br/>HTML · CSS · JS<br/>preferences in localStorage"] <-->|"/api/solve"| RUN
```

- **Frontend:** plain HTML, CSS and JavaScript, with no framework, no build
  step and no CDN. Hebrew and right-to-left throughout. Product copy lives in
  `src/strings.json`.
- **Backend:** Python and Flask (`src/web/api.py`). The server keeps no
  per-user state: each solve request carries everything it needs.
- **Scheduling engine:** `src/scheduler.py`, covering constraints, ranking,
  the search and the explanation when nothing fits.
- **Catalogue processing:** `src/yedion_http.py` fetches the public course
  pages with plain HTTP and no sign-in. `src/parser.py` turns them into
  courses, groups and meetings, and `src/curriculum.py` reads the degree
  plans.
- **Automated updates:** a nightly workflow rebuilds the catalogue and commits
  it only if it passes validation; that commit then deploys. A weekly workflow compares the curricula with the
  college's published study plans and reports differences in a GitHub issue.
- **Hosting:** a Docker image (`python:3.12-slim`) running Gunicorn, deployed
  to Google Cloud Run in `europe-west1`. A push to `main`, including the
  nightly catalogue commit, triggers Cloud Build, which deploys it.

## How it works

1. **Fetch.** The yedion's course-search screen is readable without signing in,
   so the fetcher is plain `urllib`: one polite GET per course code, no browser
   and no credentials. Every page is written to `data/raw/` *before* it is
   parsed, so a parser fix can be re-run without touching the college's server.
2. **Parse and store.** Each page becomes `Meeting ⊂ Group ⊂ Course` in a JSON
   database under `data/db/`. Each refresh diffs against what was stored and
   reports what moved: a lecturer, a time, a group.
3. **Solve.** An exact branch-and-bound search over every legal selection,
   described under [The engineering problem](#the-engineering-problem). Exact
   rather than heuristic, because only a complete search can say "no timetable
   satisfies this", "four days is impossible, five is the minimum", or "these
   really are the top five".
4. **Show.** A Flask app serves a five-step Hebrew RTL interface: program and
   semester → courses → target days → lecturers → the grid. Every change
   re-solves immediately.

A catalog of every course the college opens this year ships in the repo, so a
fresh clone has data on the first run. All eight Braude degree programs are
listed, each with a parsed curriculum, so the course list for a given semester
comes pre-filled rather than typed.

<details>
<summary>Course data on a local install</summary>

<br>

`data/catalog/` is rebuilt nightly by a GitHub Actions workflow and committed,
and the app serves it directly. The hosted site serves the catalog its image was
built with and never fetches from the yedion per request. **`git pull` is how a
local install gets fresh course data.** A record you scraped yourself only keeps
winning while it is newer than the catalog's build date, so the date in the
header is the catalog's, not a stale timestamp left in `data/db`. To rebuild
`data/db` itself from the catalog you just pulled:
`python scripts/seed_dev_data.py --force`. See DEPLOY.md, "Where the freshness
date comes from".

</details>

<details>
<summary><b>What the engine enforces: the full scheduling rules</b></summary>

<br>

Hard constraints reject a combination outright:

- **No overlaps**, as a half-open interval `[start, end)`: a class ending at
  10:15 and one starting at 10:15 do not collide. The one exception: a lesson
  you marked as not requiring attendance may overlap another lesson.
- **Linked groups.** The yedion marks "groups related to this course": a given
  lecture requires a given tutorial. Ignoring it would produce timetables you
  cannot actually register for.
- **Tied courses.** Courses the curriculum declares inseparable are taken
  together or not at all; a missing one is a loud error, not a wrong timetable.
- **One group per component:** exactly one lecture, one tutorial, one lab.
- **Semester filter.** A course can open in both semesters and the yedion shows
  both on one page; only the requested semester's meetings are kept.
- **Your availability:** earliest start, latest finish, blocked windows, and an
  optional "no Friday".

Soft preferences decide the order of the timetables that remain. They are
compared **by priority, not summed**: each step settles the order completely,
and the next step only breaks ties left by the one before it.

1. **Days over the target.** Fewer is better. Every day with a lesson counts,
   including a day whose lessons are all marked as not requiring attendance.
2. **Lecturer ranks.** Only components you ranked lecturers for count. The
   timetable with more components at rank 1 wins; on a tie, the one where more
   of those are lectures (lecture or שו"ת). Then the same for rank 2, rank 3,
   and so on. A lecturer not on your list counts below your last rank.
3. **Intentional overlaps.** Fewer is better. An overlap can only involve a
   lesson you marked as not requiring attendance.
4. **Gaps, late finish and day length**, the only step that adds up points:

   ```
   score = − 4 × gap_hours           (the fixed 12:20–12:50 lunch window is free)
           − 4 × hours_past_14:00    (each day, from 14:00 to its last class)
           − 1 × day_span_hours      (each day, first class to last, summed)
   ```

   Higher is better. Only the part of a gap inside the lunch window is free; a
   class that runs straight through it earns nothing. The breakdown also shows
   −6 per intentional overlap, but by this step every timetable being compared
   has the same number of them, so it never changes the order.
5. **Tie-breakers:** fewer campus days, fewer total gap minutes, shorter total
   day span, then a fixed key built from the group ids, so the order is
   identical on every run.

So a lecturer at rank 1 is never traded for gap hours. Say the target is four
days. Timetable A has four days, your rank-1 lecturer and three hours of gaps;
B has four days, your rank-2 lecturer and no gaps. A wins at step 2 and the
gaps never come into it. A five-day timetable with every lecturer at rank 1
and no gaps loses to both at step 1.

The day target is **soft**: if four days is impossible you get the best
timetables among those that use the fewest possible days, with your lecturer
ranks honoured inside that set, not a failure. If nothing is feasible, the
solver raises with a concrete explanation (which course, which group, which
day and hour collide) plus suggested relaxations.

</details>

## Testing and reliability

- **2,665 automated tests** (as collected in CI on 13 December 2026) cover the parser, the scheduling engine, the
  store, the API and the interface. They include regression tests for bugs
  that were fixed, and an exactness test that checks the solver against a
  reference full enumeration.
- **Browser tests.** Interface rules that live in `app.js`, such as layout,
  print, the phone agenda and the displayed copy, are tested by driving
  Chromium through Playwright.
- **No network, frozen data.** Nothing in the suite fetches from the yedion.
  Tests read a fixed copy of the catalogue, so the nightly build cannot break
  them; one invariants test checks the real catalogue.
- **Continuous integration on every push.** The full suite runs on Ubuntu with
  Python 3.12, with a guard that fails the run if fewer tests than expected
  were collected. A second job builds the production Docker image, waits for
  its health check, and queries the catalogue endpoint.
- **Latest result on `main`** (13 December 2026): **2,615 passed, 0 failed,
  50 skipped.** The skips are expected in CI: those tests need source files
  that are not in the repository (curriculum PDFs, saved yedion pages), or are
  parameter combinations with nothing to check.
- **Validated data.** The nightly catalogue build passes six validation gates
  and is written atomically. A partial or blocked scrape never replaces the
  previous catalogue.
- **Automated deployment.** A push to `main` builds the image with Cloud Build
  and deploys it to Cloud Run.
- **In production:** a per-IP rate limit on the API, a Locust load test that
  can be run against the live site, and an HTTPS uptime check with alerting.

## Quick start

The easiest way is the hosted site: **[slotwise.co.il](https://slotwise.co.il)**.

To run it locally instead:

```bash
# Python 3.10+
git clone https://github.com/netabaron/SlotWise.git
cd SlotWise
python -m pip install -r requirements.txt
python main.py
```

That starts the local server and opens the app. There is nothing to configure:
pick a program and semester in step 1 and go. Copying `data/profile.example.json`
to `data/profile.json` pre-fills those choices, but it is optional.

The other requirements files are for other jobs:

| File | For |
| --- | --- |
| `requirements.txt` | the app itself, local or hosted |
| `requirements-dev.txt` | the test suite (pytest, pytest-xdist) |
| `requirements-scraper.txt` | Playwright: the `--browser` fetch fallback and the browser tests (then `python -m playwright install chromium`) |
| `requirements-loadtest.txt` | Locust, for the load test only |

The terminal flow, the scheduled refresh job and offline re-parsing are
documented in **[docs/CLI.md](docs/CLI.md)**. Hosting is documented in
**[DEPLOY.md](DEPLOY.md)**.

## Running the tests

```bash
python -m pip install -r requirements.txt -r requirements-dev.txt -r requirements-scraper.txt
python -m playwright install chromium
python -m pytest -q -n 4 --dist loadfile
```

Keep `--dist loadfile`: several modules share one browser page across their
tests, so each file has to stay on one worker. Without `-n` the suite runs
serially, which works but is much slower. Browser tests skip themselves when
no browser is installed. CI is defined in `.github/workflows/ci.yml`.

## Privacy

### The hosted site

- **No accounts, no password.** There is no sign-up and no login field anywhere,
  and the site never contacts the yedion on your behalf: it serves a catalog
  that was built ahead of time.
- **Your preferences are saved in your browser**, in `localStorage`. To build a
  timetable, the browser sends your selected courses and scheduling preferences
  to the server, which computes the timetables and sends them back.
- **A per-IP rate limit** on `/api/*` stops one client from flooding the
  server. Its usage counters live in each server worker's memory; the app does
  not write them to disk. The app's access-log line records method, path,
  status, size and duration, not the client's IP address (`gunicorn.conf.py`).
  Cloud Run's own platform request logs are outside the app's control; what
  they hold and keep depends on the hosting configuration (see DEPLOY.md,
  "Logs: what they hold").
- **Hosted on Google Cloud Run, region `europe-west1`** (Belgium).

### Running it locally

- **Nothing is hosted.** The server binds to `127.0.0.1` only, and the only
  outside traffic is the fetch from the yedion. Your selections live in your
  browser's `localStorage`.
- **The app never handles your password.** The default fetch path is anonymous:
  the yedion's course search answers a plain GET. The cookie jar lives in
  memory and is never written to disk.
- On the optional `--browser` fallback path you sign in yourself, in a real
  browser window. Even there nothing reads, asks for or stores credentials, and a
  page that is not from `info.braude.ac.il` is **never written to disk**, not as
  HTML and not as a screenshot, so an autofilled login page cannot reach
  `data/raw/`.

## About the academic data

SlotWise plans a timetable; it does not register you or reserve a place.

- A new catalogue is built from the public yedion every night. It replaces the
  live one only after it passes validation and is deployed, so a change the
  college makes appears after the next successful build; if a build fails, the
  site keeps serving the previous catalogue. The catalogue's date is shown in
  the site's header.
- Groups the yedion lists as full stay selectable and are marked.
- Some groups have no fixed meeting time, such as projects, sport and some
  general courses. They are listed without a time, count toward credits and
  never clash. When the college has not yet published times for most groups in
  a semester, the site warns that any timetable is partial.
- Curricula were parsed from the college's published study plans, and their
  mandatory courses are checked weekly against them. Open differences are
  tracked in
  [issue #4](https://github.com/netabaron/SlotWise/issues/4).
- Always confirm your choices against the official yedion and your
  department's requirements before registering.

## Project layout

<details>
<summary>Where things live</summary>

```
main.py                 launcher: the browser app by default, --cli for the terminal
webapp.py               the local Flask server (127.0.0.1)
wsgi.py                 the hosted entry point: network off, binds 0.0.0.0
gunicorn.conf.py        gunicorn settings for the hosted server
Dockerfile              the image Cloud Run serves
src/yedion_http.py      login-free fetcher: stdlib only, verified year protocol
src/parser.py           yedion HTML -> model; models.py = Meeting / Group / Course
src/scheduler.py        the engine: constraints, scoring, search, infeasibility diagnosis
src/store.py            JSON database: freshness, change detection, atomic writes
src/curriculum.py       curricula, prerequisites, tied courses; discovery.py = live catalog
src/rate_limit.py       per-IP limit on /api/*, charged in CPU seconds (hosted only)
src/web/                the JSON API and the interface (plain HTML/CSS/JS)
build_catalog.py        builds data/catalog/ from the yedion
refresh.py              the scheduled refresh job; reparse.py re-parses saved HTML offline
data/catalog/           the shipped catalog, so a fresh clone has data
scripts/                verify_catalog.py, seed_dev_data.py, update_test_fixture.py,
                        check_curricula.py, check_syllabi.py, solver_sweep.py
scripts/loadtest/       the Locust load test and its pass/fail thresholds
.github/workflows/      ci.yml (every push), build-catalog.yml (nightly),
                        check-curricula.yml (weekly), check-syllabi.yml and
                        loadtest.yml (manual only)
docs/                   CLI reference, the verified yedion protocol, the specs,
                        the design, the development log
tests/                  the test suite
```

</details>

Further reading: [the design](docs/DESIGN.md) ·
[solver performance](docs/SOLVER_PERFORMANCE.md) ·
[how the yedion behaves](docs/GROUND_TRUTH.md) ·
[hosting and operations](DEPLOY.md) · [the CLI](docs/CLI.md) ·
[the development log](docs/DEVELOPMENT_LOG.md)

## Roadmap

Done:

- Hosted at [slotwise.co.il](https://slotwise.co.il) on Cloud Run and Gunicorn,
  with a per-IP rate limit and a load test
- A nightly catalog build, committed by GitHub Actions
- A parsed curriculum for all eight degree programs

Next:

- **Export to `.ics` calendar**, to drop the finished timetable straight into
  Google Calendar
- Exam dates in the model, so timetables can be scored on exam spacing too
- Semester ב timetabling: the groups are published, but so far the yedion
  lists meeting times for very few of them

## About

I'm Neta Baron, a Software Engineering student at Braude College and the
creator of SlotWise. · [LinkedIn](https://www.linkedin.com/in/neta-baron)

I initiated and led the project, from identifying the problem and defining the
requirements to product design, scheduling decisions, validation, and
production deployment.

Development was supported by AI-assisted tools, primarily
[Claude Code](https://claude.com/claude-code), with Codex used for independent
code review, testing, and release verification.

`docs/` keeps the record of the decisions and why they were made: start with
[the development log](docs/DEVELOPMENT_LOG.md) and [the design](docs/DESIGN.md).

Found something wrong? Use the **Report an issue** link at the bottom of the
site, or open a [GitHub issue](https://github.com/netabaron/SlotWise/issues).

SlotWise is an independent student project. It is not an official Braude
College service, and it is not affiliated with or endorsed by the college.

## Copyright

Copyright © 2026 Neta Baron. All rights reserved.

The interface fonts, Heebo and DM Serif Display, are used under the SIL Open
Font License; the license texts are in `src/web/static/fonts/`.
