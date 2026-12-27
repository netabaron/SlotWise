# -*- coding: utf-8 -*-
"""
‏src/web/api.py — שכבת ה-HTTP של SlotWise (the JSON translation layer).

מה הקובץ הזה כן עושה
--------------------
מתרגם בקשות HTTP לקריאות למודולים שכבר עובדים, ומחזיר JSON. זהו.

מה הקובץ הזה **לא** עושה
------------------------
לא מפענח HTML, לא מנקד מערכות, לא מחפש צירופים, לא קורא לידיעון ולא נוגע
בסיסמאות. לכל אלה כבר יש מודול, והוא נקרא — לא משוכפל:

===========================  =========================================
צורך                         מי עושה את זה בפועל
===========================  =========================================
תוכנית לימודים               ``curriculum.load_curriculum`` / ``semester_courses``
                             / ``find_course`` / ``tied_group``
קטלוג חי                     ``store.Store.search_catalog`` / ``load_catalog``
                             + ``discovery.annotate_with_curriculum``
נתוני קבוצות + טריות         ``store.Store.load_course`` / ``course_meta`` / ``freshness``
גרידה + התחברות ידנית        ``refresh.main`` (שקורא ל-``scraper.BraudeScraper``)
פענוח מחדש בלי רשת           ``reparse.main``
מנוע השיבוץ                  ``scheduler.Preferences`` / ``solve``
                             / ``enumerate_selections`` / ``diagnose_infeasibility``
                             / ``relax_suggestions``
מודל הנתונים                 ``models.Course/Group/Meeting/Selection/ScoredSchedule``
===========================  =========================================

כללי ברזל
---------
* ‏127.0.0.1 בלבד. אף פעם לא 0.0.0.0. השרת הזה משרת אדם אחד במחשב אחד.
* אין טיפול בסיסמאות. ההתחברות היא חלון דפדפן אמיתי; ה-API רק *מתחיל*
  אותו ומדווח על ההתקדמות. אין שדה סיסמה, אין קליטה, אין העברה.
* כל תשובה היא JSON. גם תקלה. אף פעם לא דף traceback של Flask.
* "אין פתרון" הוא **תשובה תקינה** ומוחזר ב-200 עם הסברים — לא 5xx.
* כל טקסט מופנה למשתמש/ת הוא עברית ניטרלית מגדרית (צורות מקור: "יש לבחור").
* כל קריאת קובץ עם ``encoding="utf-8"`` — ב-Windows ברירת המחדל היא cp1255.

מוסכמות (מ-``models.py``)
--------------------------
יום: 1=ראשון … 6=שישי. שעה: דקות מחצות (08:30 → 510). חפיפה חצי-פתוחה.
"""

from __future__ import annotations

import contextlib
import copy
import dataclasses
import hashlib
import importlib
import json
import logging
import os
import re
import sys
import threading
import time
from datetime import datetime, timezone
from functools import wraps
from pathlib import Path
from typing import Any, Callable, Iterable

# ---------------------------------------------------------------------------
# 0. נתיבים ו-sys.path
#    כל מודולי הפרויקט מייבאים זה את זה שטוח ("import models"), בדיוק כמו
#    ש-main.py מסדר. הקובץ הזה דואג לזה בעצמו כדי ש-
#    "from web.api import create_app" יעבוד גם בלי main.py.
# ---------------------------------------------------------------------------
_THIS_FILE = Path(__file__).resolve()
SRC_DIR: Path = _THIS_FILE.parents[1]
PROJECT_ROOT: Path = _THIS_FILE.parents[2]

if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    except Exception:  # noqa: BLE001 - צינור/מסוף שאי אפשר להגדיר מחדש, וזה בסדר
        pass

from flask import (  # noqa: E402
    Blueprint,
    Flask,
    jsonify,
    redirect,
    render_template,
    request,
    send_from_directory,
)
from werkzeug.exceptions import HTTPException  # noqa: E402

import curriculum as curriculum_mod  # noqa: E402
import discovery as discovery_mod  # noqa: E402
import models  # noqa: E402
import parser as parser_mod  # noqa: E402
import rate_limit as rate_limit_mod  # noqa: E402
import scheduler as scheduler_mod  # noqa: E402
import store as store_mod  # noqa: E402
import strings as strings_mod  # noqa: E402
import syllabus as syllabus_mod  # noqa: E402

LOG = logging.getLogger("slotwise.web")

# ---------------------------------------------------------------------------
# 1. קבועים
# ---------------------------------------------------------------------------

#: קוד קורס בבראודה — 4 עד 7 ספרות (11069 בן 5, 251961 בן 6).
CODE_RE = re.compile(r"^\d{4,7}$")

#: תקרת קבוצות שעבורה עוד שווה לחשב viability (‏~1ms לקבוצה).
MAX_VIABILITY_GROUPS = 300

#: כמה מערכות מחזירים כברירת מחדל, וכמה לכל היותר.
DEFAULT_TOP_N = 5
MAX_TOP_N = 50

#: מגבלת הזמן של ‏/api/solve כולה, בשניות. ‏**מתחת ל-``timeout = 30`` של
#: ‏gunicorn.conf.py בכוונה**: מעליו gunicorn הורג את ה-worker באמצע החיפוש
#: וכותב בעצמו ‏500 ב-HTML, שהאפליקציה אינה רואה כלל (נמדד 2026-10-20,
#: ‏docs/SOLVER_PERFORMANCE.md). כשהמגבלה נגמרת מוחזרות המערכות הטובות ביותר
#: שנמצאו, עם ``timed_out: true``. ‏רשת ביטחון בלבד: אחרי החיפוש הגוזם אף
#: בחירה מדודה אינה מתקרבת אליה.
SOLVE_DEADLINE_S: float = 20.0

#: ‏``feasible_count`` נספר עד כאן ולא מעבר. הדף אינו מציג אותו מאז
#: ‏2026-09-10 (DEFERRED.md); השרת צריך ממנו רק "יש או אין". מעל המכסה
#: מוחזרת המכסה עם ``feasible_count_capped: true``.
FEASIBLE_COUNT_CAP = 10_000

#: תקרת קורסים בבקשה אחת — גדר נגד בקשה שתתקע את השרת.
MAX_CODES = 20

#: דקות ביממה.
MINUTES_IN_DAY = 24 * 60

#: הסיבה הסטנדרטית לקבוצה שמובילה למבוי סתום.
DEAD_END_REASON = "בחירה זו משאירה את המערכת בלי פתרון"

#: כמה שליפות "על-פי-דרישה" מותרות בבקשה אחת ל-/api/courses.
#: הידיעון פתוח לקריאה בלי התחברות (GROUND_TRUTH §9) — כלומר **שום דבר לא
#: מווסת אותנו חוץ מאיתנו**. תקרה + השהיה הן הנימוס שלנו כלפי שרת הקולג'.
MAX_ONDEMAND_FETCHES = 12

#: השהיה בין בקשות רשות עוקבות, בשניות.
FETCH_DELAY_S = 1.2

#: תקרת זמן לבקשת HTTP אחת.
FETCH_TIMEOUT_S = 45.0

#: חלון הטריות של **פרטי הקורס** (‏S_CourseDetails): שבעה ימים, לא יממה.
#: נ"ז, שעות ותנאי קדם משתנים אחת לשנה בערך, בעוד שהמערכת עצמה משתנה תוך כדי
#: סמסטר. חלון של 24 שעות היה מכפיל את מספר הבקשות לשרת המכללה בשביל נתון
#: שכמעט אינו זז. ‏SPEC_MULTIFACULTY §2.
DETAILS_MAX_AGE_HOURS = 24.0 * 7

#: כמה שליפות **פרטים** מותרות בבקשה אחת. תמיד רק לקורסים שנבחרו בפועל —
#: לעולם לא לכל הקטלוג.
MAX_ONDEMAND_DETAIL_FETCHES = 12

#: כמה פרטי קורס מותר לטעון קוד-קוד כשה-Store אינו חושף טעינה בבת אחת.
#: גדר נגד עמוד עיון שיקרא את אותו קובץ מאתיים פעם.
MAX_DETAILS_LOOKUPS = 64

#: עיון בקטלוג: כמה תוצאות כברירת מחדל וכמה לכל היותר.
DEFAULT_BROWSE_LIMIT = 50
MAX_BROWSE_LIMIT = 200

#: מקורות הנ"ז, לפי סדר העדיפות שב-SPEC_MULTIFACULTY §3.
CREDITS_SOURCE_CURRICULUM = "curriculum"
CREDITS_SOURCE_YEDION = "yedion"
CREDITS_SOURCE_UNKNOWN = "unknown"

#: מה שמוצג במקום נ"ז שאינן ידועות. **לעולם לא 0.0** — מכיוון ש-86% מהקטלוג
#: אינם בתוכנית הלימודים, סכום ששותק עליהם הוא שקר, וסכום שאומר "לא ידוע"
#: הוא תשובה. ‏SPEC_MULTIFACULTY §3.
CREDITS_UNKNOWN_TEXT = "—"

#: מה שאומרים פעם אחת, בפשטות, כשאין תוכנית לימודים טעונה.
CURRICULUM_MISSING_NOTE = (
    "תוכנית הלימודים של המחלקה אינה טעונה — אפשר לבחור כל קורס מהקטלוג"
)

#: כמה שניות מותר למטמון משותף (‏Cloudflare) להחזיק תשובה קריאה-בלבד.
#: ‏חמש דקות: הקטלוג משתנה פעם בלילה לכל היותר, אבל תשובה ישנה ליותר מכך
#: מתחילה לסתור את מה שהכותרת אומרת על תאריך הבנייה.
PUBLIC_CACHE_SECONDS = 300

#: נכסים סטטיים. ‏**שמות הקבצים עדיין בלי חתימה** (‏/static/app.js ולא
#: ‏/static/app.<hash>.js), אבל התבנית מוסיפה ``?v=<גיבוב תוכן>`` — ראו
#: ‏``_asset_version``. זה סוגר את החור שההערה הזאת תיארה כאן עד
#: ‏2026-09-20: פריסה החליפה את התוכן מאחורי אותה כתובת, ומבקר חוזר הריץ
#: ‏JS ישן עד תפוגת המטמון. ‏**זה לא נשאר תיאורטי** — באותו יום מחיקת
#: מפתחות נוסח הצטרפה לזה והכותרת יצאה ריקה אצל מי שכבר היה לו הקובץ.
#:
#: ‏יממה נשארת הפשרה שנבחרה. ‏``immutable`` אפשרי עכשיו מבחינה טכנית, והוא
#: לא נלקח בכוונה: זו החלטת אירוח, והיא שייכת ל-DEPLOY.md ולא לכאן.
STATIC_CACHE_SECONDS = 24 * 60 * 60

#: נקודות הקצה שמותר להגיש ממטמון משותף: ‏GET, קריאה בלבד, ותשובתן זהה לכל
#: מי ששואל. ‏**רשימת היתר ולא רשימת איסור** — ברירת המחדל היא ``no-store``,
#: כדי שנקודת קצה חדשה לא תודלף למטמון רק מפני שאיש לא חשב עליה.
#:
#: ‏``api.bootstrap`` אינו כאן בכוונה: הוא מחזיר את ``data/profile.json``,
#: והוא המועמד הסביר ביותר לצבור תוכן תלוי-משתמש בעתיד.
CACHEABLE_GET_ENDPOINTS: frozenset[str] = frozenset({
    "api.catalog_meta",
    "api.catalog_search",
    "api.catalog_browse",
    "api.semester_courses",
    "api.program_electives",
})

#: למה אין תוכנית לימודים למסלול. ‏"" = יש תוכנית.
#:
#: ‏עד כאן הממשק לא יכול היה להבחין בין "המכללה אינה מפרסמת תוכנית למסלול
#: הזה" לבין "היא כן מפרסמת, אבל לא בצורה שאפשר להציג כרשימה אחת לסמסטר".
#: שתי התשובות היו אותו ``curriculum_available: false`` ואותו נוסח כללי,
#: והסטודנט/ית נפלו לעיון בקטלוג בלי לדעת למה.
CURRICULUM_ABSENCE_NONE = ""
CURRICULUM_ABSENCE_MISSING = "no_curriculum"
CURRICULUM_ABSENCE_NOT_REPRESENTABLE = "not_representable"
#: יש תוכנית, ואפילו יותר מאחת — אבל היא נבחרת לפי מועד הכניסה, ומועד
#: הכניסה עוד לא נבחר. זו אינה היעדר תוכנית אלא שאלה פתוחה, ולכן היא
#: מקבלת ערך משלה: הנוסח מבקש לבחור מועד במקום להציע את הקטלוג.
CURRICULUM_ABSENCE_INTAKE_REQUIRED = "intake_required"

#: מסלולים שהמכללה **כן** מפרסמת להם תוכנית, אבל היא אינה ניתנת לייצוג
#: כרשימה אחת לכל סמסטר — ולכן אין כאן קובץ תוכנית, בכוונה.
#:
#: ‏**ריק כרגע.** מתמטיקה שימושית ישבה כאן עד 2026-09-21: השנתון מדפיס לה
#: את התוכנית פעמיים, אחת לכל מועד כניסה (חורף/אביב), בלי ולו סמסטר אחד
#: משותף. זה לא השתנה — מה שהשתנה הוא שאין צורך לבחור אחת מהן שרירותית:
#: ‏``intakes`` ב-``programs.json`` מציג את שתיהן ונותן לסטודנט/ית לבחור,
#: וכל מועד הוא קובץ תוכנית מלא משלו. המנגנון נשאר למקרה הבא שבו המכללה
#: אכן מפרסמת משהו שאי אפשר להציג כרשימה לסמסטר.
CURRICULUM_ABSENCE_BY_PROGRAM: dict[str, str] = {}

#: מה שאומרים כשהתוכנית טעונה אבל אין בה קורסים לסמסטר שנבחר.
CURRICULUM_EMPTY_SEMESTER_NOTE = (
    "אין קורסים לסמסטר הזה בתוכנית הלימודים — אפשר לבחור כל קורס מהקטלוג"
)

#: הערת ידיעון שמעידה על חובת נוכחות. ‏11069 כותב "חובת הנוכחות בקורס היא
#: מרגע הרישום לקורס" — לכן ה"ה" הידיעה חייבת להיות אופציונלית. "חובה לקחת
#: בצמוד לקורס זה" (61756) הוא **לא** ביטוי של נוכחות ואסור לו להיתפס כאן.
ATTENDANCE_NOTE_RE = re.compile(
    r"חוב[הת]\s*ה?נוכחות|נוכחות\s*ה?חובה|חובה\s*להשתתף|חוב[הת]\s*ה?השתתפות"
)

#: תוויות שנת לימודים (שנה א׳–ד׳) — לשלב 1 בממשק.
YEAR_LABELS: dict[int, str] = {1: "שנה א׳", 2: "שנה ב׳", 3: "שנה ג׳", 4: "שנה ד׳"}

#: תוויות סמסטר.
TERM_LABELS: dict[str, str] = {
    "א": "סמסטר א׳ (חורף)",
    "ב": "סמסטר ב׳ (אביב)",
    "קיץ": "סמסטר קיץ",
}

#: מיפוי שנה עברית → לועזית, לצורך החלפת השנה בידיעון (GROUND_TRUTH §8).
HEBREW_YEAR_TO_GREGORIAN: dict[str, str] = {
    'תשפ"ה': "2025",
    'תשפ"ו': "2026",
    'תשפ"ז': "2027",
    'תשפ"ח': "2028",
    'תשפ"ט': "2029",
}


# ---------------------------------------------------------------------------
# הגדרות מהסביבה — שכבת ברירת המחדל של ``create_app``
#
# ‏עד 2026-09-20 ישבו שתי הפונקציות האלה ב-``wsgi.py``, ולכן
# ‏``SLOTWISE_MAX_AGE_HOURS`` השפיע על התמונה המתארחת אבל לא על ‏``webapp.py``:
# ‏המפעיל המקומי קיבל את ברירות המחדל הקשיחות שהיו כאן. זה היה הבדל בין
# מקומי למתארח שאף אחד לא ביקש — הן קוראות את אותם קבצים, ולכן הן צריכות
# לקרוא גם את אותם משתנים. ‏``wsgi.py`` עדיין דורס את מה שהוא חייב לדרוס
# (‏``allow_network=False``), ודריסה מפורשת ל-``create_app`` תמיד מנצחת.
#
# ‏``SLOTWISE_CATALOG_DIR`` **אינו** כאן ולא יכול להיות: ``shipped_catalog``
# קורא אותו בזמן ייבוא, הרבה לפני ש-``create_app`` נקרא. ראו ‏DEPLOY.md.
# ---------------------------------------------------------------------------
def env_path(name: str, default: Path) -> str:
    """נתיב מהסביבה, או ברירת המחדל שבתוך הפרויקט."""
    raw = str(os.environ.get(name, "") or "").strip()
    return str(Path(raw).expanduser()) if raw else str(default)


def env_float(name: str, default: float) -> float:
    """מספר מהסביבה. **ערך פגום זורק, ולא נופל לברירת מחדל.**

    חלון טריות הוא הגדרת נכונות: ‏``SLOTWISE_MAX_AGE_HOURS=twentyfour``
    שהופך בשקט ל-24.0 הוא בדיוק סוג ברירת המחדל השקטה שגורמת לקטלוג ישן
    להיראות טרי.
    """
    raw = str(os.environ.get(name, "") or "").strip()
    if not raw:
        return float(default)
    try:
        return float(raw)
    except ValueError as exc:
        raise ValueError(f"{name} must be a number of hours, got {raw!r}") from exc


# ===========================================================================
# 2. שגיאות ה-API
# ===========================================================================
class ApiError(Exception):
    """תקלה צפויה שהמשתמש/ת אמור/ה לראות — עברית למעלה, טכני בפנים.

    ``status`` הוא קוד ה-HTTP, ``message`` העברית, ו-``detail`` ההסבר הטכני
    (אנגלית). לעולם לא נשלח traceback לדפדפן.
    """

    def __init__(self, status: int, message: str, detail: str = "") -> None:
        super().__init__(message)
        self.status = int(status)
        self.message = str(message)
        self.detail = str(detail)


def _fail(status: int, message: str, detail: str = ""):
    """בונה תשובת שגיאה אחידה: ``{"ok": false, "error": ..., "detail": ...}``."""
    payload = {"ok": False, "error": message, "detail": detail}
    response = jsonify(payload)
    response.status_code = int(status)
    return response


def _ok(payload: dict[str, Any] | None = None, status: int = 200):
    """בונה תשובת הצלחה אחידה: ``{"ok": true, ...}``."""
    body: dict[str, Any] = {"ok": True}
    if payload:
        body.update(payload)
    response = jsonify(body)
    response.status_code = int(status)
    return response


def _endpoint(view: Callable) -> Callable:
    """עוטף handler כך שאף חריגה לא תגיע לדפדפן כדף HTML.

    ``ApiError`` → הקוד והעברית שנבחרו. ``HTTPException`` → JSON באותו קוד.
    כל השאר → 500 עם הודעה עברית כללית, ושורת לוג מלאה בצד השרת (כולל
    ה-traceback) כדי שאפשר יהיה לתקן.
    """

    @wraps(view)
    def wrapper(*args, **kwargs):
        try:
            return view(*args, **kwargs)
        except ApiError as exc:
            # ‏בלי ‏detail ובלי ‏message: הם מצטטים את הבקשה (קודי קורס, שעות,
            # ‏מילות חיפוש) והולכים ממילא לדפדפן ששלח אותה. ביומן — רק מה קרה.
            LOG.warning("API %s %s -> %d", request.method, request.path, exc.status)
            return _fail(exc.status, exc.message, exc.detail)
        except HTTPException as exc:  # 404 / 405 / 413 וכו'
            return _fail(
                exc.code or 500,
                _http_message_he(exc.code or 500),
                f"{type(exc).__name__}: {exc.description}",
            )
        except Exception as exc:  # noqa: BLE001 - רשת ביטחון אחרונה
            LOG.exception("שגיאה לא צפויה ב-%s %s", request.method, request.path)
            return _fail(
                500,
                "אירעה תקלה בלתי צפויה בשרת. הנתונים לא נפגעו — אפשר לנסות שוב, "
                "ואם זה חוזר כדאי להסתכל בחלון הטרמינל שבו רץ השרת.",
                f"{type(exc).__name__}: {exc}",
            )

    return wrapper


def _http_message_he(code: int) -> str:
    """הודעה עברית קצרה לקודי HTTP נפוצים."""
    return {
        400: "הבקשה אינה תקינה.",
        404: "הכתובת המבוקשת אינה קיימת בשרת.",
        405: "שיטת הבקשה אינה נתמכת בכתובת הזו.",
        413: "גוף הבקשה גדול מדי.",
        429: "יותר מדי בקשות בזמן קצר. אפשר לנסות שוב בעוד כמה שניות.",
        500: "אירעה תקלה בלתי צפויה בשרת.",
    }.get(int(code), "אירעה תקלה בשרת.")


# ===========================================================================
# 3. סריאליזציה — פונקציות טהורות, נבדקות ישירות
# ===========================================================================
def meeting_to_json(meeting: models.Meeting) -> dict[str, Any]:
    """מפגש בודד → dict. טהורה.

    כוללת גם את שדות התצוגה (אות היום, שעות כטקסט) כדי שה-JS לא יצטרך
    לשכפל את מוסכמות ה-``models``.
    """
    return {
        "day": meeting.day,
        "day_letter": models.DAY_LETTERS_HE.get(meeting.day, "?"),
        "day_name": models.DAY_NAMES_HE.get(meeting.day, ""),
        "start": meeting.start,
        "end": meeting.end,
        "start_text": models.fmt_time(meeting.start),
        "end_text": models.fmt_time(meeting.end),
        "duration": meeting.duration(),
        "room": meeting.room,
        "building": meeting.building,
        "semester": meeting.semester,
    }


def group_to_json(group: models.Group) -> dict[str, Any]:
    """קבוצה אחת → dict. טהורה."""
    meetings = sorted(group.meetings, key=lambda m: (m.day, m.start, m.end))
    return {
        "course_code": group.course_code,
        "group_id": group.group_id,
        "kind": group.kind,
        "lecturer": group.lecturer,
        "note": group.note,
        # ‏שדה נפרד מ-``note`` בכוונה — ראו ההערה ב-``models.Group``.
        "status_note": group.status_note,
        "linked_to": list(group.linked_to),
        "days": sorted(group.days()),
        "total_minutes": group.total_minutes(),
        "meetings": [meeting_to_json(m) for m in meetings],
    }


def _group_sort_key(group: models.Group) -> tuple[int, str]:
    """סדר תצוגה יציב: לפי סוג הרכיב (KIND_ORDER) ואז לפי מספר הקבוצה."""
    try:
        rank = models.KIND_ORDER.index(group.kind)
    except ValueError:
        rank = len(models.KIND_ORDER)
    return (rank, group.group_id)


def course_to_json(course: models.Course, extra: dict[str, Any] | None = None) -> dict[str, Any]:
    """קורס וכל קבוצותיו → dict. טהורה.

    ``extra`` ממוזג פנימה כמו שהוא — שם נכנסים שדות ההקשר (טריות, אזהרות,
    האם מוצע השנה) שאינם חלק מהמודל עצמו, וגם ``credits``/``credits_source``
    המוכרעים (``course_facts``) כשהקורא/ת יודע/ת יותר מהמודל.

    ‏``credits`` כאן הוא ``None`` — ולא ‏0.0 — כשאין נ"ז ידועות: ‏0.0 הוא מה
    שהפענוח מחזיר כשלא מצא את השורה, ולהציג אותו כאילו הוא נתון זו שקר קטן
    שמצטבר לסכום שגוי. ‏SPEC_MULTIFACULTY §3.
    """
    groups = sorted(course.groups, key=_group_sort_key)
    resolved, credits_src = _course_credits(course)
    payload: dict[str, Any] = {
        "code": course.code,
        "name": course.name,
        "credits": resolved,
        "credits_source": credits_src,
        "credits_text": credits_text(resolved),
        "tied_with": list(course.tied_with),
        "kinds": course.kinds(),
        "group_count": len(course.groups),
        "lecturers": course.lecturers(),
        "groups": [group_to_json(g) for g in groups],
    }
    if extra:
        payload.update(extra)
    return payload


def _course_credits(course: Any) -> tuple[float | None, str]:
    """הנ"ז המוכרעות של קורס שנבנה, ומקורן — ``(None, "unknown")`` כשאין.

    ‏``_build_courses`` תולה על הקורס את התוצאה של ``resolve_credits``; מי
    שקיבל קורס ממקום אחר (בדיקה, מודול אחר) נופל בחזרה לערך שבמודל, שם
    ‏0.0 פירושו "לא נמצא בדף".
    """
    if course is None:
        return None, CREDITS_SOURCE_UNKNOWN
    if hasattr(course, "credits_resolved"):
        value = getattr(course, "credits_resolved")
        source = str(getattr(course, "credits_source", "") or CREDITS_SOURCE_UNKNOWN)
        return (value if value is None else float(value)), source
    fallback = _known_credits(getattr(course, "credits", None))
    return fallback, (CREDITS_SOURCE_YEDION if fallback is not None else CREDITS_SOURCE_UNKNOWN)


def _course_index(courses: Any) -> dict[str, models.Course]:
    """‏{קוד: Course} מרשימה, ממילון, או מ-None."""
    if not courses:
        return {}
    if isinstance(courses, dict):
        return {str(k): v for k, v in courses.items()}
    return {c.code: c for c in courses}



# ---------------------------------------------------------------------------
# 3א. חפיפות מכוונות (soft conflicts) — הצגה בלבד
#
# ההחלטה *אם* חפיפה מותרת שייכת למנוע (``scheduler.conflict_is_hard``), ואין
# מחליטים עליה כאן מחדש. מה שנעשה כאן הוא לתרגם חפיפה שהמנוע כבר אישר לטקסט
# עברי שאפשר להראות — כי חפיפה שעוברת בשקט היא בדיוק מה שאסור לקרות:
# מוותרים כאן על נוכחות תמורת זמן, וחייבים לראות בדיוק על מה ויתרו.
# ---------------------------------------------------------------------------
def _meeting_text(meeting: models.Meeting) -> str:
    """'יום ד 08:30-10:30' — בלי חדר, לשורת ההסבר."""
    letter = models.DAY_LETTERS_HE.get(meeting.day, "?")
    return f"יום {letter} {models.fmt_time(meeting.start)}-{models.fmt_time(meeting.end)}"


def _group_text(group: models.Group) -> str:
    """הצד של החפיפה כטקסט: קוד, סוג רכיב ומספר קבוצה."""
    return f"{group.course_code} {group.kind} קב' {group.group_id}"


def _overlap_window(
    a: models.Group, b: models.Group
) -> tuple[int, int, int, models.Meeting, models.Meeting] | None:
    """החפיפה המוקדמת ביותר בין שתי קבוצות: ``(יום, התחלה, סוף, מפגש, מפגש)``."""
    best: tuple[int, int, int, models.Meeting, models.Meeting] | None = None
    for first in a.meetings:
        for second in b.meetings:
            if not first.overlaps(second):
                continue
            window = (
                first.day,
                max(first.start, second.start),
                min(first.end, second.end),
                first,
                second,
            )
            if best is None or window[:2] < best[:2]:
                best = window
    return best


def _overlapping_pairs(selection: models.Selection) -> list[tuple[models.Group, models.Group]]:
    """זוגות הקבוצות החופפות בבחירה.

    מעדיף את ``Selection.overlapping_pairs`` (מודל הנתונים), ונופל חזרה לאותה
    השוואה זוגית ש-``Selection.is_feasible`` עושה — כדי שהדיווח יעבוד גם לפני
    שהמתודה נוספה למודל, ולא ישתוק בדיוק כשיש מה לומר.
    """
    method = getattr(selection, "overlapping_pairs", None)
    if callable(method):
        try:
            return [(a, b) for a, b in (method() or [])]
        except Exception:  # noqa: BLE001 - דיווח לא מפיל תשובה
            LOG.exception("Selection.overlapping_pairs נכשל")
    groups = list(selection.groups)
    return [
        (a, b)
        for i, a in enumerate(groups)
        for b in groups[i + 1 :]
        if a.conflicts_with(b)
    ]


def _attendance_required(prefs: Any, group: models.Group) -> bool:
    """האם הרכיב הזה דורש נוכחות. חסר = **כן** (ברירת המחדל הזהירה)."""
    helper = getattr(scheduler_mod, "attendance_required", None)
    if callable(helper):
        try:
            return bool(helper(prefs, group))
        except Exception:  # noqa: BLE001
            pass
    table = getattr(prefs, "attendance", None) or {}
    try:
        return bool(table.get(group.course_code, {}).get(group.kind, True))
    except Exception:  # noqa: BLE001
        return True


def _describe_soft_conflicts(sched: models.ScoredSchedule, prefs: Any) -> list[str]:
    """שורות ההסבר של המנוע, אם הן קיימות. אחרת רשימה ריקה.

    החתימה במנוע היא ``describe_soft_conflicts(selection, prefs)``; שאר הצורות
    נשארות כרשת ביטחון בלבד. ``TypeError``/``AttributeError`` מהניסיון הראשון
    פירושם "צורה לא מתאימה" — ממשיכים לצורה הבאה במקום לוותר על הדיווח.
    """
    fn = getattr(scheduler_mod, "describe_soft_conflicts", None)
    if not callable(fn):
        return []
    for args in ((sched.selection, prefs), (sched, prefs), (sched.selection,), (sched,)):
        try:
            lines = fn(*args)
        except (TypeError, AttributeError):
            continue
        except Exception:  # noqa: BLE001 - דיווח לא מפיל תשובה
            LOG.exception("describe_soft_conflicts נכשל")
            return []
        return [str(line) for line in (lines or [])]
    return []


def _engine_count(name: str, sched: models.ScoredSchedule) -> int | None:
    """קורא מונה חפיפות מהמנוע (``soft_conflicts_of`` וחברו). ``None`` = אין."""
    fn = getattr(scheduler_mod, name, None)
    if callable(fn):
        try:
            return int(fn(sched))
        except Exception:  # noqa: BLE001
            return None
    return None


def _soft_conflict_line(
    a: models.Group, b: models.Group, window: tuple, prefs: Any
) -> str:
    """שורת הסבר עברית לחפיפה אחת — הנוסח מ-SPEC_V2 §2.

    בשימוש רק כשהמנוע לא סיפק ניסוח משלו. זו הצגה, לא לוגיקת שיבוץ.
    """
    meeting_a, meeting_b = window[3], window[4]
    waived = [g for g in (a, b) if not _attendance_required(prefs, g)]
    if waived:
        assumption = " ו-".join(f"{g.course_code} {g.kind}" for g in waived)
        tail = f"— נבחר בהנחה שאין חובת נוכחות ב-{assumption}."
    else:
        tail = "— חפיפה שאושרה במפורש בהגדרות הנוכחות."
    return (
        f"חפיפה מכוונת: {_group_text(a)} ({_meeting_text(meeting_a)})\n"
        f"מול {_group_text(b)} ({_meeting_text(meeting_b)})\n"
        f"{tail}"
    )


def soft_conflicts_to_json(
    sched: models.ScoredSchedule, prefs: Any = None
) -> dict[str, Any]:
    """סיכום החפיפות המכוונות של מערכת אחת: כמה, כמה דקות, ומה בדיוק."""
    detail: list[dict[str, Any]] = []
    minutes = 0
    for a, b in _overlapping_pairs(sched.selection):
        window = _overlap_window(a, b)
        if window is None:  # pragma: no cover - דווח כחופף בלי חפיפה בפועל
            continue
        day, start, end, meeting_a, meeting_b = window
        minutes += max(0, end - start)
        detail.append(
            {
                "day": day,
                "day_letter": models.DAY_LETTERS_HE.get(day, "?"),
                "start": start,
                "end": end,
                "start_text": models.fmt_time(start),
                "end_text": models.fmt_time(end),
                "minutes": max(0, end - start),
                "a": {
                    "code": a.course_code,
                    "kind": a.kind,
                    "group_id": a.group_id,
                    "lecturer": a.lecturer,
                    "text": _group_text(a),
                    "meeting_text": _meeting_text(meeting_a),
                    "attendance_required": _attendance_required(prefs, a),
                },
                "b": {
                    "code": b.course_code,
                    "kind": b.kind,
                    "group_id": b.group_id,
                    "lecturer": b.lecturer,
                    "text": _group_text(b),
                    "meeting_text": _meeting_text(meeting_b),
                    "attendance_required": _attendance_required(prefs, b),
                },
                "text": _soft_conflict_line(a, b, window, prefs),
            }
        )

    report = _describe_soft_conflicts(sched, prefs) if detail else []
    if detail and not report:
        # המנוע לא ניסח — לא משתיקים. מנסחים כאן, לפי SPEC_V2 §2.
        report = [item["text"] for item in detail]

    # התשובה של המנוע קודמת לספירה שלנו — הוא זה שהחליט מה נחשב חפיפה רכה.
    count = _engine_count("soft_conflicts_of", sched)
    if count is None:
        count = getattr(sched, "soft_conflicts", None)
    total_minutes = _engine_count("soft_conflict_minutes_of", sched)
    if total_minutes is None:
        total_minutes = getattr(sched, "soft_conflict_minutes", None)
    return {
        "soft_conflicts": int(count if count is not None else len(detail)),
        "soft_conflict_minutes": int(total_minutes if total_minutes is not None else minutes),
        "soft_conflict_pairs": detail,
        "soft_conflict_report": report,
    }


def schedule_to_json(
    sched: models.ScoredSchedule, courses: Any = None, prefs: Any = None
) -> dict[str, Any]:
    """מערכת מנוקדת → dict. טהורה.

    ``courses`` (רשימה או מילון של ``Course``) משמש רק כדי לצרף שם ונ"ז לכל
    בחירה; בלעדיו השדות האלה יחזרו ריקים, והמבנה נשאר זהה.

    ``prefs`` מוסיף את דיווח החפיפות המכוונות (מי ויתר על נוכחות ולמה); בלעדיו
    הספירה עדיין נכונה, רק בלי שמות הרכיבים שוויתרו.
    """
    index = _course_index(courses)
    picks: list[dict[str, Any]] = []
    for group in sorted(sched.selection.groups, key=lambda g: (g.course_code, _group_sort_key(g))):
        course = index.get(group.course_code)
        picks.append(
            {
                "code": group.course_code,
                "name": course.name if course is not None else "",
                "kind": group.kind,
                "group_id": group.group_id,
                "lecturer": group.lecturer,
                "credits": _course_credits(course)[0],
                "note": group.note,
                # ‏המצב שהידיעון סימן לקבוצה ("הקורס מלא" ודומיו), בשדה משלו —
                # כמו ב-``group_to_json``. דף התוצאה מציג קבוצה מלאה על הבלוק;
                # ‏``note`` אינו המקום, כי ``attendance_info`` סורק אותו (CLAUDE.md).
                "status_note": group.status_note,
                "linked_to": list(group.linked_to),
                "meetings": [
                    meeting_to_json(m)
                    for m in sorted(group.meetings, key=lambda m: (m.day, m.start, m.end))
                ],
            }
        )

    days = sorted(sched.selection.days_used())
    # נ"ז נספרות פעם אחת לכל קורס, לא פעם אחת לכל רכיב — ורק כשהן ידועות.
    seen: set[str] = set()
    per_course: list[Any] = []
    for pick in picks:
        if pick["code"] not in seen:
            seen.add(pick["code"])
            per_course.append(pick["credits"])
    summary = credits_summary(per_course)
    credits_total = summary["total"]

    return {
        "score": round(float(sched.score), 4),
        "days_count": int(sched.days_count),
        "days": days,
        "day_letters": [models.DAY_LETTERS_HE.get(d, "?") for d in days],
        "gap_minutes": int(sched.gap_minutes),
        "span_minutes": int(sched.selection.span_minutes()),
        "lecturer_hits": int(sched.lecturer_hits),
        "lecturer_total": int(sched.lecturer_total),
        # ‏שתי הרמות שקודמות לניקוד (docs/DESIGN.md → Lecturers, "How a ranking
        # chooses", 2026-10-09). הן אינן ב-``breakdown`` כי אינן נקודות.
        "days_over_target": scheduler_mod.days_over_target_of(sched),
        "lecturer_ranks": [
            {
                "code": r["code"],
                "kind": r["kind"],
                "names": list(r["names"]),
                "got": r["got"],
                "rank": int(r["rank"]),
            }
            for r in scheduler_mod.lecturer_ranks_of(sched)
        ],
        # ‏"בלי המרצה שבחרת: X (תרגול)" — מחושב כאן, לא בדפדפן, כדי שהשבב
        # והמשפט לא יוכלו לסתור את הספירה.
        "lecturer_misses": scheduler_mod.lecturer_misses_of(sched),
        "breakdown": {k: round(float(v), 4) for k, v in (sched.breakdown or {}).items()},
        # סכום של מה שידוע בלבד, ולצידו כמה קורסים לא נספרו ולמה.
        "credits": credits_total,
        "credits_summary": summary,
        "credits_unknown": summary["unknown"],
        "credits_complete": summary["complete"],
        "credits_text": summary["text"],
        "truncated": bool(getattr(sched, "truncated", False)),
        "summary": sched.summary(),
        "picks": picks,
        # חפיפה מכוונת חייבת להיראות. אף פעם לא בשקט.
        **soft_conflicts_to_json(sched, prefs),
    }


# ===========================================================================
# 4. קריאה ואימות של גוף הבקשה
# ===========================================================================
def _read_body(required: bool = True) -> dict[str, Any]:
    """גוף הבקשה כ-dict, או ``ApiError`` 400 עם הודעה עברית.

    * גוף ריק לגמרי — שגיאה כש-``required``, ואחרת ``{}`` (כל השדות אופציונליים).
    * גוף שאינו JSON תקין — תמיד שגיאה, גם כשלא חובה. עדיף להגיד "לא הבנתי"
      מאשר להתעלם בשקט ממה שהמשתמש/ת התכוון/ה לשלוח.
    """
    try:
        raw = request.get_data(cache=True) or b""
    except Exception as exc:  # noqa: BLE001
        raise ApiError(400, "לא ניתן לקרוא את גוף הבקשה.", f"{type(exc).__name__}: {exc}") from exc

    if not raw.strip():
        if required:
            raise ApiError(
                400,
                "לא התקבל גוף בקשה. יש לשלוח אובייקט JSON עם הפרטים.",
                "empty request body",
            )
        return {}

    data = request.get_json(silent=True, force=True)
    if data is None:
        raise ApiError(
            400,
            "גוף הבקשה אינו JSON תקין. יש לשלוח אובייקט JSON.",
            "malformed JSON body",
        )
    if not isinstance(data, dict):
        raise ApiError(
            400,
            "גוף הבקשה חייב להיות אובייקט JSON (מילון), לא רשימה או ערך בודד.",
            f"expected a JSON object, got {type(data).__name__}",
        )
    return data


def clean_code(value: Any, *, field: str = "code") -> str:
    """מאמת קוד קורס: מחרוזת של 4–7 ספרות. אחרת ``ApiError`` 400."""
    text = str(value if value is not None else "").strip()
    if not CODE_RE.match(text):
        raise ApiError(
            400,
            f"קוד קורס אינו תקין: {text or '(ריק)'}. קוד קורס הוא מספר בן 4 עד 7 ספרות.",
            f"invalid course code in {field!r}: {value!r}",
        )
    return text


def _day_relaxations_json(
    courses: list,
    prefs: Any,
    target_days: int,
    base_min: int | None = None,
    plan: set[str] | None = None,
) -> dict[str, Any]:
    """אילו ויתורים על קורסים יפתחו את יעד הימים.

    ‏``checked`` הם אלה שנמדדו ואינם פותחים — "בדקנו את כולם" הוא מה
    שהופך "אף ויתור בודד אינו מספיק" לדיווח ולא להתחמקות.
    ‏``base_min`` — המינימום שהבקשה כבר מדדה, כדי שלא יימדד שוב.

    ‏``items`` ו-``checked`` הם הוויתורים הבודדים, בדיוק כמו קודם. כשאין
    ‏``items`` (2026-11-09): ‏``combos`` — שילובים שפותחים את היעד, ו-
    ‏``closest`` — כשגם שילוב אינו פותח, מה שמקרב הכי הרבה. ‏``plan`` הם קודי
    התוכנית של הסטודנט/ית: בנ"ז שוות, ויתור על קורס שאינו בה קודם.
    """
    try:
        report = scheduler_mod.day_relaxations(
            courses, prefs, target_days, base_min=base_min, plan=plan
        )
    except Exception as exc:  # noqa: BLE001 - אבחון לא מפיל תשובה
        LOG.exception("day_relaxations נכשל")
        return {"items": [], "checked": [], "error": str(exc)}

    def one(o: Any) -> dict[str, Any]:
        return {
            "codes": list(o.codes),
            "names": list(o.names),
            "credits": o.credits,
            # ‏None נשאר null: חיפוש שלא הסתיים אינו מספר.
            "min_days": o.min_days,
        }

    def step(o: Any) -> dict[str, Any]:
        # ‏``units``: הממשק מצייר שילוב ("לוותר על A + B") אחרת מוויתור בודד.
        return {
            **one(o),
            "units": [list(u) for u in o.units],
            "credits_known": bool(o.credits_known),
        }

    return {
        "items": [one(o) for o in report.helpful()],
        "checked": [one(o) for o in report.measured_useless()],
        "combos": [step(o) for o in report.combos],
        "closest": [step(o) for o in report.closest],
        "combos_complete": report.combos_complete,
        # ‏"גם בוויתור על עד N קורסים" — מה שנבדק בפועל, ולא מספר בנוסח.
        "combo_max_units": scheduler_mod.COMBO_MAX_UNITS,
        "target": report.target,
    }


def _relaxation_json(item: Any) -> dict[str, Any]:
    """ויתור אחד, בצורה שהלקוח מרנדר ממנה משפט."""
    return {
        "kind": item.kind,
        "detail": dict(item.detail or {}),
        "apply": dict(item.apply or {}),
        # ‏None עובר כ-null ונשאר null: "לא נמדד" אינו 0, ואסור שהממשק
        # יציג מספר על חיפוש שלא הסתיים.
        "schedules": item.schedules,
        "cost": dict(item.cost or {}),
        "combines_with": dict(item.combines_with) if item.combines_with else None,
    }


def _relaxations_json(courses: list, prefs: Any) -> dict[str, Any]:
    """‏{"items": [...], "pairs_only": bool, "checked": [...]}.

    ``checked`` הם הוויתורים שנמדדו במפורש כלא-עוזרים. הם נשלחים בכוונה:
    "בדקנו כל אחד לחוד ואף אחד לא פותר" הוא מה שהופך את "שילוב של שניים
    כן" למשפט שאפשר להבין.
    """
    try:
        report = scheduler_mod.relaxations(courses, prefs)
    except Exception as exc:  # noqa: BLE001 - אבחון לא מפיל תשובה
        LOG.exception("relaxations נכשל")
        return {"items": [], "pairs_only": False, "checked": [], "error": str(exc)}
    return {
        "items": [_relaxation_json(r) for r in report.best()],
        "pairs_only": bool(report.pairs_only),
        "checked": [_relaxation_json(r) for r in report.measured_useless()],
    }


def _origin_of(meta: Any) -> str:
    """מאיפה הרשומה הגיעה: ``"shipped"`` או ``"db"``.

    ‏``shipped_catalog`` מסמן את הרשומות שלו ב-``source_url`` קבוע, ולכן
    אין צורך לנחש לפי היעדר שדות.
    """
    try:
        from shipped_catalog import SHIPPED_SOURCE  # type: ignore
    except Exception:  # noqa: BLE001
        return "db"
    return "shipped" if getattr(meta, "source_url", "") == SHIPPED_SOURCE else "db"


def _clean_codes(value: Any, *, field: str = "codes", allow_empty: bool = False) -> list[str]:
    """רשימת קודים מאומתת, בלי כפילויות, בסדר שהתקבל."""
    if value is None:
        items: list[Any] = []
    elif isinstance(value, str):
        items = [part for part in re.split(r"[,\s]+", value) if part]
    elif isinstance(value, (list, tuple)):
        items = list(value)
    else:
        raise ApiError(
            400,
            "רשימת הקורסים אינה בפורמט הנכון — יש לשלוח רשימה של קודים.",
            f"{field}: expected a list of codes, got {type(value).__name__}",
        )

    if len(items) > MAX_CODES:
        raise ApiError(
            400,
            f"נשלחו יותר מדי קורסים בבקשה אחת ({len(items)}). המקסימום הוא {MAX_CODES}.",
            f"{field}: too many codes ({len(items)})",
        )

    out: list[str] = []
    for item in items:
        code = clean_code(item, field=field)
        if code not in out:
            out.append(code)
    if not out and not allow_empty:
        raise ApiError(
            400,
            "יש לבחור לפחות קורס אחד.",
            f"{field}: empty course list",
        )
    return out


def _as_int(value: Any, *, field: str, default: int | None = None,
            low: int | None = None, high: int | None = None) -> int:
    """מספר שלם מאומת, עם טווח."""
    if value is None or value == "":
        if default is None:
            raise ApiError(400, f"חסר ערך בשדה {field}.", f"{field}: missing")
        return int(default)
    try:
        number = int(value)
    except (TypeError, ValueError) as exc:
        raise ApiError(
            400, f"הערך בשדה {field} אינו מספר תקין.", f"{field}: not an int ({value!r})"
        ) from exc
    if low is not None and number < low:
        raise ApiError(
            400, f"הערך בשדה {field} קטן מהמותר ({low}).", f"{field}={number} < {low}"
        )
    if high is not None and number > high:
        raise ApiError(
            400, f"הערך בשדה {field} גדול מהמותר ({high}).", f"{field}={number} > {high}"
        )
    return number


def _as_minutes(value: Any, *, field: str, default: int) -> int:
    """שעה כדקות מחצות. מקבל 510, ‏"08:30", ‏"8:30" או ``None``."""
    if value is None or value == "":
        return int(default)
    if isinstance(value, bool):
        raise ApiError(400, f"הערך בשדה {field} אינו שעה תקינה.", f"{field}: bool")
    if isinstance(value, (int, float)):
        minutes = int(value)
    else:
        text = str(value).strip()
        match = re.match(r"^(\d{1,2})[:.](\d{2})$", text)
        if match:
            minutes = int(match.group(1)) * 60 + int(match.group(2))
        elif text.isdigit():
            minutes = int(text)
        else:
            raise ApiError(
                400,
                f"הערך בשדה {field} אינו שעה תקינה. יש לשלוח דקות מחצות (510) או HH:MM.",
                f"{field}: cannot parse {value!r}",
            )
    if not 0 <= minutes <= MINUTES_IN_DAY:
        raise ApiError(
            400,
            f"השעה בשדה {field} חורגת מהיממה.",
            f"{field}={minutes} out of range",
        )
    return minutes


def _as_bool(value: Any, default: bool = False) -> bool:
    if value is None:
        return bool(default)
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    return str(value).strip().lower() in {"1", "true", "yes", "on", "כן"}


def _clean_blocked(value: Any) -> list[tuple[int, int, int]]:
    """‏[[יום, התחלה, סוף], ...] → רשימת שלשות מאומתת."""
    if value in (None, ""):
        return []
    if not isinstance(value, (list, tuple)):
        raise ApiError(
            400,
            "רשימת החלונות החסומים אינה בפורמט הנכון.",
            f"blocked: expected a list, got {type(value).__name__}",
        )
    windows: list[tuple[int, int, int]] = []
    for i, item in enumerate(value):
        if isinstance(item, dict):
            day, start, end = item.get("day"), item.get("start"), item.get("end")
        elif isinstance(item, (list, tuple)) and len(item) == 3:
            day, start, end = item
        else:
            raise ApiError(
                400,
                "כל חלון חסום צריך להיות [יום, שעת התחלה, שעת סיום].",
                f"blocked[{i}]: bad shape {item!r}",
            )
        day_i = _as_int(day, field=f"blocked[{i}].day", low=1, high=6)
        start_i = _as_minutes(start, field=f"blocked[{i}].start", default=0)
        end_i = _as_minutes(end, field=f"blocked[{i}].end", default=0)
        if start_i >= end_i:
            raise ApiError(
                400,
                "בחלון חסום, שעת הסיום חייבת להיות אחרי שעת ההתחלה.",
                f"blocked[{i}]: start {start_i} >= end {end_i}",
            )
        windows.append((day_i, start_i, end_i))
    return windows


def _clean_names_list(names: Any, *, code: str, where: str) -> list[str]:
    """רשימת שמות אחרי strip, בלי ריקים. מחרוזת בודדת = רשימה של אחד."""
    if isinstance(names, str):
        names = [names]
    if not isinstance(names, (list, tuple)):
        raise ApiError(
            400,
            "דירוג המרצים של כל קורס צריך להיות רשימת שמות.",
            f"ranked[{code}]{where}: expected a list, got {type(names).__name__}",
        )
    return [str(n).strip() for n in names if str(n).strip()]


def _clean_ranked(value: Any) -> dict[str, Any]:
    """‏{קוד: {סוג רכיב: [מרצה, ...]}} — דירוג המרצים, לכל סוג בנפרד.

    רשימה שטוחה ‏{קוד: [מרצה, ...]} — כך נשמר הדירוג לפני 2026-10-09 —
    עדיין מתקבלת כפי שהיא; ‏``scheduler.rankings_by_kind`` פורש אותה לכל סוג
    שהמרצים שבה מלמדים בו.
    """
    if value in (None, ""):
        return {}
    if not isinstance(value, dict):
        raise ApiError(
            400,
            "דירוג המרצים אינו בפורמט הנכון.",
            f"ranked: expected an object, got {type(value).__name__}",
        )
    out: dict[str, Any] = {}
    for raw_code, names in value.items():
        code = clean_code(raw_code, field="ranked")
        if names in (None, ""):
            continue
        if isinstance(names, dict):
            per_kind: dict[str, list[str]] = {}
            for raw_kind, kind_names in names.items():
                kind = str(raw_kind).strip()
                if not kind or kind_names in (None, ""):
                    continue
                cleaned = _clean_names_list(kind_names, code=code, where=f"[{kind}]")
                if cleaned:
                    per_kind[kind] = cleaned
            if per_kind:
                out[code] = per_kind
            continue
        cleaned = _clean_names_list(names, code=code, where="")
        if cleaned:
            out[code] = cleaned
    return out


def _clean_weights(value: Any) -> dict[str, float]:
    """משקולות הניקוד, ממוזגות מעל ברירת המחדל של המנוע."""
    weights = dict(scheduler_mod.DEFAULT_WEIGHTS)
    if value in (None, ""):
        return weights
    if not isinstance(value, dict):
        raise ApiError(
            400, "המשקולות אינן בפורמט הנכון.", f"weights: got {type(value).__name__}"
        )
    for key in weights:
        if key in value and value[key] is not None:
            try:
                weights[key] = float(value[key])
            except (TypeError, ValueError) as exc:
                raise ApiError(
                    400,
                    f"המשקל בשדה weights.{key} אינו מספר.",
                    f"weights.{key}: {value[key]!r}",
                ) from exc
    return weights


def _clean_attendance(value: Any) -> dict[str, dict[str, bool]]:
    """‏{קוד: {סוג רכיב: האם נדרשת נוכחות}} — מה שהמשתמש/ת סימנ/ה בפועל.

    מה ש**לא** נשלח פשוט חסר, ומשמעותו "נוכחות חובה" — ברירת המחדל הזהירה
    שמשאירה את ההתנהגות הקיימת בדיוק כפי שהייתה. ויתור על נוכחות הוא תמיד
    בחירה מפורשת, אף פעם לא תוצר לוואי.
    """
    if value in (None, ""):
        return {}
    if not isinstance(value, dict):
        raise ApiError(
            400,
            "הגדרות הנוכחות אינן בפורמט הנכון.",
            f"attendance: expected an object, got {type(value).__name__}",
        )
    out: dict[str, dict[str, bool]] = {}
    for raw_code, by_kind in value.items():
        code = clean_code(raw_code, field="attendance")
        if by_kind in (None, ""):
            continue
        if not isinstance(by_kind, dict):
            raise ApiError(
                400,
                "הגדרות הנוכחות של כל קורס צריכות להיות מילון של "
                "{סוג השיעור: כן/לא} — למשל {הרצאה: כן}.",
                f"attendance[{code}]: expected an object, got {type(by_kind).__name__}",
            )
        for raw_kind, flag in by_kind.items():
            kind = str(raw_kind).strip()
            if not kind:
                continue
            if isinstance(flag, (dict, list, tuple)):
                raise ApiError(
                    400,
                    f"הערך של {kind} בקורס {code} צריך להיות כן או לא.",
                    f"attendance[{code}][{kind}]: {type(flag).__name__}",
                )
            out.setdefault(code, {})[kind] = _as_bool(flag, True)
    return out


def _engine_supports(field_name: str) -> bool:
    """האם ל-``scheduler.Preferences`` יש את השדה הזה בגרסה שמותקנת בפועל."""
    try:
        return field_name in {f.name for f in dataclasses.fields(scheduler_mod.Preferences)}
    except TypeError:  # pragma: no cover - לא dataclass
        return False


def _make_preferences(**kwargs: Any) -> tuple[scheduler_mod.Preferences, list[str]]:
    """בונה ``Preferences`` ומעביר רק שדות שקיימים בו בפועל.

    ``scheduler.py`` הוא קובץ של סוכן אחר. אם ``attendance`` /
    ``allow_soft_conflicts`` עדיין לא נוספו שם, עדיף לבנות העדפות תקינות
    ולדווח ללקוח ש"התכונה אינה זמינה" מאשר להפיל את כל המסך ב-500.

    Returns:
        ``(prefs, unsupported)`` — ``unsupported`` הם השדות שהושמטו.
    """
    try:
        known = {f.name for f in dataclasses.fields(scheduler_mod.Preferences)}
    except TypeError:  # pragma: no cover - לא dataclass
        known = set(kwargs)
    unsupported = sorted(name for name in kwargs if name not in known)
    prefs = scheduler_mod.Preferences(
        **{name: val for name, val in kwargs.items() if name in known}
    )
    return prefs, unsupported


def _yedion_attendance_note(course: models.Course, kind: str) -> str:
    """הערת הידיעון שממנה משתמע שיש חובת נוכחות ברכיב הזה, אם יש כזו.

    ‏11069 כותב "חובת הנוכחות בקורס היא מרגע הרישום לקורס" — זה מקור אמיתי,
    ולכן הממשק צריך לדעת להגיד "כך כתוב בידיעון" ולא רק "ברירת מחדל".
    """
    for group in course.groups_of(kind):
        note = str(group.note or "").strip()
        if note and ATTENDANCE_NOTE_RE.search(note):
            return note
    return ""


def attendance_info(
    courses: list[models.Course], requested: dict[str, dict[str, bool]] | None = None
) -> dict[str, dict[str, dict[str, Any]]]:
    """‏{קוד: {סוג רכיב: מצב הנוכחות}} — ברירת המחדל, המקור שלה, והבחירה בפועל.

    לכל (קורס, סוג רכיב):
        ``default``   — תמיד ``True``. ויתור על נוכחות הוא בחירה, לא ברירת מחדל.
        ``from_yedion`` — האם הידיעון עצמו כותב שיש חובת נוכחות.
        ``note``      — הערת הידיעון עצמה, כדי שאפשר יהיה לצטט אותה.
        ``required``  — מה נשלח למנוע בפועל (הבחירה גוברת על ברירת המחדל).
        ``source``    — ``"user"`` / ``"yedion"`` / ``"default"``.
    """
    picked = requested or {}
    info: dict[str, dict[str, dict[str, Any]]] = {}
    for course in courses:
        for kind in course.kinds():
            note = _yedion_attendance_note(course, kind)
            from_yedion = bool(note)
            chosen = (picked.get(course.code) or {}).get(kind)
            required = True if chosen is None else bool(chosen)
            if chosen is not None:
                source = "user"
                text = (
                    "סומן ידנית כחובת נוכחות."
                    if required
                    else "סומן ידנית כרכיב ללא חובת נוכחות."
                )
            elif from_yedion:
                source = "yedion"
                text = f"הידיעון כותב שיש חובת נוכחות: {note}"
            else:
                source = "default"
                text = (
                    "ברירת מחדל: נוכחות חובה. אפשר לסמן אחרת אם ידוע שאין "
                    "חובת נוכחות ברכיב הזה."
                )
            info.setdefault(course.code, {})[kind] = {
                "kind": kind,
                "required": required,
                "default": True,
                "from_yedion": from_yedion,
                "note": note,
                "source": source,
                "text": text,
            }
    return info



# ===========================================================================
# 5. גישה למודולים הקיימים (קאש קל, בלי לוגיקה משלנו)
# ===========================================================================
def _config() -> dict[str, Any]:
    from flask import current_app

    return current_app.config["SLOTWISE"]


def _asset_version(name: str) -> str:
    """‏גיבוב קצר של תוכן קובץ סטטי, ל-``?v=`` שבתבנית.

    ‏**מה זה מתקן.** ‏``/static/app.js`` הוא כתובת קבועה בלי חתימה בשם,
    ‏והיא מוגשת עם ``max-age=86400``. ‏``index.html`` לעומת זאת הוא
    ‏``no-cache``, ו-``window.STRINGS`` מוטבע **בתוכו**. כלומר מבקר חוזר
    קיבל נוסח מהיום ו-JavaScript מאתמול, עד יממה שלמה.
    ‏ב-2026-09-20 זה הפיל את שורת הטריות לגמרי: ה-JS הישן ביקש
    ‏``app.header.builtAt``, המפתח נמחק באותו יום, ‏``T()`` מחזיר מחרוזת
    ריקה כשאין מפתח (מחוץ ל-‎?debug=1‎) — והכותרת יצאה **ריקה**, ליד נקודה
    אפורה. שוחזר בדפדפן אמיתי: ‏``missingStrings()`` החזיר בדיוק את שלושת
    המפתחות שנמחקו, ובלי שום שגיאת JavaScript.
    ‏ההערה שליד ``STATIC_CACHE_SECONDS`` תיארה את הסיכון הזה מראש; מה
    שהוסיף לו שיניים היה מחיקת מפתחות נוסח.

    ‏הגיבוב הופך את הכתובת לתלוית תוכן, ולכן פריסה חדשה **אינה יכולה**
    להיות מצומדת ל-JS ישן: הכתובת השתנתה, והדפדפן חייב למשוך. הקובץ עצמו
    עדיין ב-``/static/app.js`` — ‏``?v=`` בלבד — כדי שכל מה שמפנה לנתיב
    הזה (בדיקות, ‏DEPLOY.md, ‏curl) ימשיך לעבוד.

    ‏המטמון יושב ב-``app.extensions`` ולא במשתנה ברמת המודול, כמו
    ‏``_store()``: ‏HOSTING_NOTES.md §4 אוסר להוסיף גלובלים חדשים. הוא
    מתבטל לפי ``(mtime_ns, size)``, ולכן עריכה בזמן ששרת פיתוח רץ נקראת
    מחדש — אותה סיבה בדיוק שבגללה ``TEMPLATES_AUTO_RELOAD`` דלוק.
    """
    from flask import current_app

    folder = current_app.static_folder or ""
    if not folder:
        return "0"
    path = Path(folder) / name
    try:
        info = path.stat()
    except OSError:
        # קובץ חסר אינו מפיל את הדף. ‏404 על נכס הוא תקלה שרואים, ותווית
        # גרסה מומצאת רק הייתה מסתירה אותה.
        return "0"

    key = (info.st_mtime_ns, info.st_size)
    cache = current_app.extensions.setdefault("slotwise", {}).setdefault("asset_v", {})
    hit = cache.get(name)
    if hit is not None and hit[0] == key:
        return hit[1]
    try:
        digest = hashlib.sha1(path.read_bytes()).hexdigest()[:10]
    except OSError:  # pragma: no cover - נקרא בהצלחה שורה אחת קודם
        return "0"
    cache[name] = (key, digest)
    return digest


def _store() -> store_mod.Store:
    """מופע ``Store`` יחיד לכל אפליקציה. הקריאות עצמן חסרות מצב."""
    from flask import current_app

    cache = current_app.extensions.setdefault("slotwise", {})
    obj = cache.get("store")
    if obj is None:
        # ‏use_shipped: רק כאן. זו שכבת התצוגה, וכאן רוצים שמשתמש/ת
        # יראו קטלוג מלא גם בשכפול נקי. ‏refresh/reparse משאירים כבוי.
        #
        # ‏prefer_newer_catalog: גם הוא רק כאן, ומאותו סוג בדיוק — מדיניות
        # של מה שמוצג, לא של מה שנשמר. בלעדיו רשומה מקומית בת שבועיים
        # ממשיכה לדרוס קטלוג שנבנה אתמול, ואז ``git pull`` אינו מרענן
        # אפליקציה מקומית והכותרת מדווחת את התאריך הישן. ראו
        # ``Store._load_sections_db``.
        obj = store_mod.Store(
            str(_config()["db_root"]), use_shipped=True, prefer_newer_catalog=True
        )
        cache["store"] = obj
    return obj


def _store_for(semester: str) -> store_mod.Store:
    """‏Store שמסנן את הקטלוג שנשלח לסמסטר מבוקש.

    מופע לכל סמסטר, ולא שדה שמשתנה על מופע משותף: השרת מטפל בבקשות
    במקביל, ומצב משותף שמשתנה לפי בקשה הוא בדיוק סוג התקלה שאי אפשר
    לשחזר. המופעים זולים ומקוששים.
    """
    from flask import current_app

    key = str(semester or "")
    if not key:
        return _store()
    cache = current_app.extensions.setdefault("slotwise", {})
    stores = cache.setdefault("stores_by_semester", {})
    obj = stores.get(key)
    if obj is None:
        obj = store_mod.Store(
            str(_config()["db_root"]),
            use_shipped=True,
            semester=key,
            prefer_newer_catalog=True,
        )
        stores[key] = obj
    return obj


def _request_cache() -> dict[str, Any]:
    """מטמון קצר-טווח שחי **רק לאורך הבקשה הנוכחית**.

    כאן יושבים דברים שמותר לקרוא פעם אחת בבקשה אבל אסור לשמור בין בקשות —
    למשל פרטי הקורסים, שמשתנים ברגע שהרענון שומר אותם. מחוץ להקשר בקשה
    (בדיקה שקוראת לפונקציה ישירות) מוחזר מילון חדש, כלומר בלי מטמון בכלל.
    """
    try:
        from flask import g

        cache = getattr(g, "_slotwise_cache", None)
        if cache is None:
            cache = {}
            g._slotwise_cache = cache  # noqa: SLF001 - זה בדיוק ייעודו של g
        return cache
    except Exception:  # noqa: BLE001 - אין הקשר בקשה: פשוט בלי מטמון
        return {}


def _norm_program(value: Any) -> str:
    """שם מסלול לשם השוואה בלבד — בלי רווחים, גרשיים ומקפים."""
    return re.sub(r"[\s\"'׳״-]", "", str(value or ""))


def _curricula() -> dict[str, dict]:
    """כל תוכניות הלימודים שיש לנו, לפי שם מסלול מנורמל.

    ‏``curriculum_path`` (הנדסת תוכנה) ועוד קובץ לכל מחלקה תחת
    ``curricula_dir``. עד שהתיקייה הזאת נוצרה הייתה כאן תוכנית אחת בלבד,
    וכל מי שאינו הנדסת תוכנה קיבל/ה קטלוג במקום רשימת סמסטר.

    ‏**קובץ חסר או פגום פשוט אינו נכנס לרשימה.** מסלול בלי תוכנית עובד מול
    הקטלוג, וזו התנהגות תקינה — ‏SPEC_MULTIFACULTY §4 — ולא תקלה.

    ‏**קובץ שנושא ``intake`` אינו נכנס לכאן בכלל.** מסלול עם מועדי כניסה
    אינו "תוכנית אחת" ואין לו ערך יחיד שאפשר להחזיר; הוא חי ב-
    ``_curricula_by_intake()``. ההפרדה היא מה ששומר על הנתיב הקיים
    (מסלול ⇐ קובץ אחד) בדיוק כפי שהיה לכל שאר המחלקות.
    """
    return _curricula_split()[0]


def _curricula_by_intake() -> dict[str, dict[str, dict]]:
    """תוכניות לפי מסלול **ולפי מועד כניסה**: ``{מסלול: {intake: תוכנית}}``.

    ‏מתמטיקה שימושית היא המקרה הראשון: השנתון מדפיס לה שתי תוכניות, אחת
    למתקבלים בחורף ואחת למתקבלים באביב, בלי ולו סמסטר אחד משותף — ומספר
    הסמסטר עצמו מציין דבר אחר בכל אחת. לכן הן שני קבצים, כל אחד עם שדה
    ``intake``, ולא קובץ אחד עם שני ענפים.
    """
    return _curricula_split()[1]


def _curricula_split() -> tuple[dict[str, dict], dict[str, dict[str, dict]]]:
    """קורא את כל קובצי התוכנית פעם אחת ומפריד אותם לשתי המפות."""
    from flask import current_app

    cache = current_app.extensions.setdefault("slotwise", {})
    cfg = _config()
    paths = [Path(cfg["curriculum_path"])]
    folder = Path(cfg.get("curricula_dir") or "")
    if folder.is_dir():
        paths.extend(sorted(folder.glob("*.json")))

    def stamp_of(path: Path) -> int:
        try:
            return path.stat().st_mtime_ns
        except OSError:
            return 0

    # טבלת תיקוני השמות מוחלת בטעינה, ולכן גם שינוי בה מחייב טעינה מחדש.
    stamp = tuple(
        (str(p), stamp_of(p)) for p in [*paths, curriculum_mod.NAME_CORRECTIONS_PATH]
    )
    if cache.get("curricula_stamp") != stamp or "curricula" not in cache:
        loaded: dict[str, dict] = {}
        by_intake: dict[str, dict[str, dict]] = {}
        for path in paths:
            try:
                data = curriculum_mod.load_curriculum(path)
            except Exception as exc:  # noqa: BLE001 — חסר/פגום = "אין תוכנית"
                LOG.info("תוכנית לימודים שלא נטענה (%s): %s", path, exc)
                continue
            if not isinstance(data, dict) or not data:
                continue
            name = _norm_program(data.get("program") or data.get("program_en"))
            if not name:
                continue
            intake = str(data.get("intake") or "").strip()
            if intake:
                by_intake.setdefault(name, {}).setdefault(intake, data)
                continue
            # הקובץ הראשון ברשימה מנצח, כדי שתוכנית ברירת המחדל תישאר יציבה.
            if name not in loaded:
                loaded[name] = data
        cache["curricula"] = loaded
        cache["curricula_by_intake"] = by_intake
        cache["curricula_stamp"] = stamp
    return cache["curricula"], cache["curricula_by_intake"]


def _program_intakes(program: Any = None) -> list[dict]:
    """מועדי הכניסה של המסלול, מ-``programs.json``. ריק = מסלול רגיל.

    ‏הרשימה היא מקור האמת לשאלה "האם צריך לשאול על מועד כניסה", והיא
    באה מהמרשם ולא מהקבצים: מסלול שהוכרז כבעל מועדים אבל קובץ אחד שלו
    חסר צריך עדיין לשאול, ולא להתנהג כאילו יש לו תוכנית אחת.
    """
    wanted = _norm_program(program)
    if not wanted:
        return []
    # ‏``_program_choices`` שואל פעם אחת לכל מסלול, ו-``_curriculum`` שואל
    # שוב. בלי המטמון זו קריאת קובץ ופענוח ‏JSON לכל אחת מהן באותה בקשה.
    cache = _request_cache()
    table = cache.get("program_intakes")
    if table is None:
        table = {}
        try:
            from programs import load_programs

            listed = load_programs(str(PROJECT_ROOT / "data" / "programs.json"))
        except Exception:  # noqa: BLE001 — היעדר הקובץ אינו תקלה
            listed = []
        for entry in listed:
            out = []
            for item in entry.get("intakes") or []:
                if not isinstance(item, dict):
                    continue
                ident = str(item.get("id") or "").strip()
                if ident:
                    out.append({"id": ident, "label": str(item.get("label") or ident)})
            if out:
                table[_norm_program(entry.get("name"))] = out
        cache["program_intakes"] = table
    return list(table.get(wanted, []))


def _curriculum(program: Any = None, intake: Any = None) -> dict:
    """תוכנית הלימודים של המסלול המבוקש, או תוכנית ברירת המחדל בלעדיו.

    בלי ``program`` מוחזרת התוכנית שב-``curriculum_path`` — בדיוק כמו קודם,
    כדי שכל קריאה קיימת תמשיך להתנהג אותו דבר.

    ‏``intake`` נקרא **רק** למסלול שיש לו מועדי כניסה. שם הוא חובה: בלי
    מועד אין תוכנית אחת להחזיר, ו-``{}`` כאן הוא מה שגורם לממשק לבקש
    לבחור מועד במקום להציג רשימה של חצי מהמחלקה.
    """
    wanted = str(program or "").strip()
    if not wanted:
        return _default_curriculum()
    if wanted.casefold() == OTHER_PROGRAM:
        return {}
    norm = _norm_program(wanted)
    if _program_intakes(wanted):
        chosen = str(intake or "").strip()
        if not chosen:
            return {}
        return _curricula_by_intake().get(norm, {}).get(chosen, {})
    return _curricula().get(norm, {})


def _program_label(program: Any) -> str:
    """השם שמוצג לסטודנט/ית: כפי שתוכנית הלימודים עצמה קוראת למסלול.

    ‏``programs.json`` נושא את הכיתוב של אתר המכללה, וזה משמש **מזהה**:
    בחירות שמורות בדפדפן ופרמטר ``?program=`` נשענים עליו. אבל האתר לא
    תמיד קורא למסלול כפי שהשנתון קורא לו — מתמטיקה שימושית מופיעה שם
    "עם התמחות ב-AI ובאלגוריתמיקה", ובשנתון זו "מתמטיקה שימושית" אחת, שבה
    ‏AI הוא תחום בחירה. קובץ תוכנית שנושא ``program_label`` גובר; בלעדיו
    מוצג המזהה עצמו, כמו קודם.
    """
    norm = _norm_program(program)
    files = list(_curricula_by_intake().get(norm, {}).values())
    if norm in _curricula():
        files.insert(0, _curricula()[norm])
    for data in files:
        label = str(data.get("program_label") or "").strip()
        if label:
            return label
    return str(program or "").strip()


def _course_programs() -> dict[str, tuple[str, ...]]:
    """אינדקס הפוך: קוד קורס ⇐ שמות המסלולים שתוכנית הלימודים שלהם כוללת אותו.

    ‏חיפוש "פיזיקה 2" מחזיר חמישה קורסים כמעט זהים — ‏11026, ‏11210, ‏11212,
    ‏11232, ‏421209 — וכל אחד מהם שייך למסלול אחר. בלי האינדקס הזה הדרך
    היחידה לדעת איזה מהם שלך היא לפתוח את השנתון.

    ‏"כולל" פירושו בדיוק מה ש-``annotate_with_curriculum`` מחשיב "בתוכנית":
    סמסטרים ואשכולות בחירה (``iter_all_courses``). כך המסלול שמוצג ליד הקורס
    ותג "בתוכנית" לעולם אינם סותרים זה את זה.

    ‏המסלולים לפי מועד כניסה נספרים גם הם, פעם אחת: לשני הקבצים של מתמטיקה
    שימושית יש אותה תווית, והיא מופיעה פעם אחת. השמות הם ``_program_label``
    — מה שהסטודנט/ית רואים בשלב 1 — ממוינים, כדי שהסדר יהיה יציב.

    ‏נבנה פעם אחת לכל מצב של קובצי התוכנית (אותה חותמת כמו ב-
    ``_curricula_split``), ונשמר גם למשך הבקשה, כדי שעמוד עיון של ‏200 שורות
    לא יבדוק את חותמות הקבצים פעם לכל שורה.
    """
    per_request = _request_cache()
    table = per_request.get("course_programs")
    if table is not None:
        return table

    from flask import current_app

    cache = current_app.extensions.setdefault("slotwise", {})
    single, by_intake = _curricula_split()
    stamp = cache.get("curricula_stamp")
    if cache.get("course_programs_stamp") != stamp or "course_programs" not in cache:
        owners: dict[str, set[str]] = {}
        sources = list(single.values())
        for files in by_intake.values():
            sources.extend(files.values())
        for data in sources:
            label = _program_label(data.get("program") or data.get("program_en"))
            if not label:
                continue
            for _source, entry in curriculum_mod.iter_all_courses(data):
                code = curriculum_mod._norm_code(entry.get("code"))  # noqa: SLF001
                if code:
                    owners.setdefault(code, set()).add(label)
        cache["course_programs"] = {
            code: tuple(sorted(labels)) for code, labels in owners.items()
        }
        cache["course_programs_stamp"] = stamp
    table = cache["course_programs"]
    per_request["course_programs"] = table
    return table


def _restored_name(code: Any, name: Any) -> str:
    """שם הידיעון, או השם המלא שלו כשהידיעון קטע אותו.

    הידיעון חותך שמות ב-40 תווים ומקצר בנקודה או בגרש ("...בביו.",
    "...במערכות מודר"). כשתוכנית לימודים כלשהי מדפיסה לאותו קוד שם שמתחיל
    בדיוק במה שנשאר מהשם הקטוע וממשיך אחריו, זה השם המלא — בלי לנחש: שם
    שאינו המשך מילולי של הקטוע אינו נחשב.
    """
    text = str(name or "").strip()
    key = str(code or "").strip()
    # שם מאושר בטבלת התיקונים (``data/name_corrections.json``) גובר על הכול.
    fixed = curriculum_mod.load_name_corrections().get(key)
    if fixed:
        return fixed
    if not text or not key:
        return text
    stem = text.rstrip(".'׳ ")
    best = text
    for candidate in _names_in_curricula().get(key, ()):
        if len(candidate) > len(best) and candidate.startswith(stem) and candidate != stem:
            best = candidate
    return best


def _names_in_curricula() -> dict[str, set[str]]:
    """כל השמות שתוכניות הלימודים מדפיסות, לפי קוד — כולל אשכולות הבחירה."""
    cache = _request_cache()
    table = cache.get("names_in_curricula")
    if table is not None:
        return table
    table = {}
    sources: list[Any] = [_default_curriculum(), *_curricula().values()]
    for by_intake in _curricula_by_intake().values():
        sources.extend(by_intake.values())
    try:
        from shnaton import load_curricula

        sources.append(load_curricula(str(PROJECT_ROOT / "data" / "curricula.json")))
    except Exception:  # noqa: BLE001 — היעדר הקובץ אינו תקלה
        pass

    def walk(node: Any) -> None:
        if isinstance(node, dict):
            code, label = node.get("code"), node.get("name")
            if code and isinstance(label, str) and label.strip():
                table.setdefault(str(code).strip(), set()).add(label.strip())
            for value in node.values():
                walk(value)
        elif isinstance(node, list):
            for value in node:
                walk(value)

    for source in sources:
        walk(source)
    cache["names_in_curricula"] = table
    return table


def _default_curriculum() -> dict:
    """תוכנית הלימודים, בקאש עם בדיקת mtime (עריכה של הקובץ נקלטת מיד).

    ‏**קובץ חסר או פגום מחזיר ``{}``, לא חריגה.** התוכנית הפכה להעשרה
    אופציונלית (‏SPEC_MULTIFACULTY §4): סטודנט/ית שהמסלול שלהם אינו ב-rec.pdf
    חייבים לעבור לעיון בקטלוג ולהמשיך לעבוד, ולא לקבל ‏500 בכל נקודת קצה.
    """
    from flask import current_app

    cache = current_app.extensions.setdefault("slotwise", {})
    path = Path(_config()["curriculum_path"])
    try:
        stamp = path.stat().st_mtime_ns
    except OSError:
        stamp = 0
    # שינוי בטבלת תיקוני השמות משנה את השמות שנטענו — ולכן גם את המטמון.
    try:
        stamp = (stamp, curriculum_mod.NAME_CORRECTIONS_PATH.stat().st_mtime_ns)
    except OSError:
        stamp = (stamp, 0)
    if cache.get("curriculum_stamp") != stamp or "curriculum" not in cache:
        try:
            loaded = curriculum_mod.load_curriculum(path)
        except Exception as exc:  # noqa: BLE001 - חסר/פגום = "אין תוכנית", לא תקלה
            LOG.info("אין תוכנית לימודים טעונה (%s): %s", path, exc)
            loaded = {}
        cache["curriculum"] = loaded if isinstance(loaded, dict) else {}
        cache["curriculum_stamp"] = stamp
    return cache["curriculum"]


def _curriculum_notes(program: Any = None, intake: Any = None) -> list[str]:
    """‏``notes`` של קובץ התוכנית — מה שמותר להציג לסטודנט/ית.

    ‏**שדה נפרד מ-``warnings`` בכוונה.** ‏``warnings`` הוא יומן החילוץ:
    ‏"prereq ריק בכל שורות הסמסטרים", "‏cohort_year הוא null", "שמונה
    קורסים נשמרים עם code: null". זה תיעוד למי שקורא את הקובץ, והוא
    חסר משמעות — ולעיתים מטעה — על המסך. ‏``notes`` הוא מה שהשנתון עצמו
    אומר לסטודנט/ית, ורק הוא נשלח לממשק.

    מחזיר רשימה ריקה לכל תוכנית שאין לה ``notes``, וזה המצב של כל
    התוכניות חוץ ממתמטיקה שימושית — ולכן שום מסלול אחר אינו משתנה.
    """
    curr = _curriculum(program, intake)
    if not isinstance(curr, dict):
        return []
    return [str(note).strip() for note in (curr.get("notes") or []) if str(note).strip()]


def _profile() -> dict:
    """‏data/profile.json — התשובות האמיתיות של הסטודנט/ית. חסר = ``{}``.

    ‏במצב ‏"hosted" תמיד ``{}``, בלי לקרוא את הקובץ. הוא הבחירה של מי
    שמריץ/ה את השרת המקומי, ו-‏/api/bootstrap מחזיר אותו לכל מבקר/ת. עד
    ‏2026-11-09 רק ‏.dockerignore ו-‏.gitignore הרחיקו אותו מהאתר הציבורי.
    """
    from flask import current_app

    cache = current_app.extensions.setdefault("slotwise", {})
    if "profile" not in cache and _config().get("mode") == "hosted":
        cache["profile"] = {}
    if "profile" not in cache:
        path = Path(_config()["profile_path"])
        data: dict = {}
        try:
            with open(path, encoding="utf-8") as fh:  # utf-8 חובה — עברית
                loaded = json.load(fh)
            if isinstance(loaded, dict):
                data = loaded
        except (OSError, ValueError) as exc:
            LOG.warning("לא ניתן לקרוא את %s: %s", path, exc)
        cache["profile"] = data
    return cache["profile"]


# ===========================================================================
# 5א. נ"ז ותנאי קדם — בלי תלות בתוכנית הלימודים  (SPEC_MULTIFACULTY §3)
#
# ‏493 מתוך 571 קורסי הקטלוג (86%) אינם ב-curriculum.json. עד כאן הם דיווחו
# ‏0.0 נ"ז, בלי תנאי קדם ובלי קורסים צמודים — כלומר הכלי עבד רק לתוכנית אחת.
# הידיעון עצמו יודע את כל זה (‏S_CourseDetails, קריא בלי התחברות), ולכן סדר
# ההכרעה **בכל מקום** הוא אחד:
#
#     1. ‏curriculum.json — העשיר ביותר (אשכולות, קורסים צמודים, חליפיים)
#     2. פרטי הידיעון השמורים (``data/db/details.json``)
#     3. ‏``None`` — ולא ‏0.0. הממשק מציג "—".
#
# ‏**0.0 לעולם אינו "לא ידוע".** סכום נ"ז ששותק על 86% מהקטלוג גרוע מסכום
# שמודה שאינו יודע, ולכן ``credits_summary`` סופר גם את מה שלא ידוע ואומר זאת.
# ===========================================================================
#: שמות אפשריים לטעינת **כל** הפרטים בקריאה אחת. ``store.py`` שייך לסוכן
#: אחר; אם אחת מהשיטות קיימת נשתמש בה, ואם לא — נטען קוד-קוד עם תקרה.
_DETAILS_BULK_METHODS: tuple[str, ...] = ("all_details", "load_all_details", "details_map")


def _details_supported() -> bool:
    """האם ה-Store שבשימוש בכלל יודע לשמור פרטי קורס."""
    store = _store()
    return callable(getattr(store, "load_details", None)) or any(
        callable(getattr(store, name, None)) for name in _DETAILS_BULK_METHODS
    )


def _details_bulk() -> dict[str, dict] | None:
    """כל פרטי הקורסים בקריאה אחת — או ``None`` אם ה-Store אינו תומך בכך.

    נשמר במטמון לאורך הבקשה בלבד: אותה בקשה לא תקרא את הקובץ פעמיים, ובקשה
    הבאה תראה מיד מה שנשמר בינתיים.
    """
    cache = _request_cache()
    if "details_bulk" in cache:
        return cache["details_bulk"]
    store = _store()
    result: dict[str, dict] | None = None
    for name in _DETAILS_BULK_METHODS:
        loader = getattr(store, name, None)
        if not callable(loader):
            continue
        try:
            raw = loader()
        except Exception:  # noqa: BLE001 - מסד פגום לא מפיל בקשה
            LOG.exception("טעינת כל פרטי הקורסים נכשלה (%s)", name)
            raw = None
        if isinstance(raw, dict):
            result = {
                str(code): dict(info)
                for code, info in raw.items()
                if isinstance(info, dict)
            }
            break
    cache["details_bulk"] = result
    return result


def _course_details(code: str) -> dict | None:
    """פרטי הידיעון השמורים לקורס אחד. ``None`` כשאין, וגם כשאין תמיכה.

    לעולם לא זורק: פרטים הם העשרה, ואפליקציה שנופלת בגללם מפסידה יותר
    ממה שהיא מרוויחה.
    """
    key = str(code or "").strip()
    if not key:
        return None
    bulk = _details_bulk()
    if bulk is not None:
        return bulk.get(key)

    cache = _request_cache()
    memo: dict[str, dict | None] = cache.setdefault("details_one", {})
    if key in memo:
        return memo[key]
    if len(memo) >= MAX_DETAILS_LOOKUPS:
        # מעבר לתקרה לא משקרים: פשוט לא יודעים, וזה מה שיוחזר.
        return None
    store = _store()
    loader = getattr(store, "load_details", None)
    value: dict | None = None
    if callable(loader):
        try:
            raw = loader(key)
        except Exception:  # noqa: BLE001
            LOG.exception("טעינת פרטי הקורס %s נכשלה", key)
            raw = None
        if isinstance(raw, dict):
            value = raw
    memo[key] = value
    return value


def _details_age_hours(details: Any) -> float | None:
    """גיל הפרטים בשעות, לפי ``fetched_at``. ``None`` כשאי אפשר לדעת.

    החותמת יכולה לשבת ברמה העליונה או תחת ``meta`` — שתי הצורות מקובלות,
    כי מבנה ``details.json`` נקבע בקובץ של סוכן אחר.
    """
    if not isinstance(details, dict):
        return None
    stamp = details.get("fetched_at")
    if not stamp and isinstance(details.get("meta"), dict):
        stamp = details["meta"].get("fetched_at")
    return store_mod.age_hours_since(stamp) if stamp else None


def _details_max_age() -> float:
    """חלון הטריות של הפרטים, לפי ההגדרות. ברירת המחדל היא שבעה ימים."""
    try:
        value = float(_config().get("details_max_age_hours") or DETAILS_MAX_AGE_HOURS)
    except Exception:  # noqa: BLE001 - מחוץ להקשר בקשה, או ערך לא מספרי
        return DETAILS_MAX_AGE_HOURS
    return value if value > 0 else DETAILS_MAX_AGE_HOURS


def _details_stale(
    code: str,
    details: Any = None,
    *,
    max_age_hours: float | None = None,
) -> bool:
    """האם שווה למשוך מחדש את פרטי הקורס — חלון של שבעה ימים.

    ``store.details_stale`` הוא מקור האמת אם הוא קיים; אחרת מחשבים מהחותמת
    השמורה. חסר לגמרי = מיושן (כלומר: שווה להביא).
    """
    key = str(code or "").strip()
    if not key:
        return False
    if max_age_hours is None:
        max_age_hours = _details_max_age()
    store = _store()
    checker = getattr(store, "details_stale", None)
    if callable(checker):
        try:
            return bool(checker(key, max_age_hours))
        except TypeError:
            with contextlib.suppress(Exception):
                return bool(checker(key, max_age_hours=max_age_hours))
        except Exception:  # noqa: BLE001
            LOG.exception("בדיקת טריות הפרטים של %s נכשלה", key)
    if details is None:
        details = _course_details(key)
    if not isinstance(details, dict) or not details:
        return True
    age = _details_age_hours(details)
    if age is None:
        return True
    return age > float(max_age_hours)


def _stated_credits(value: Any) -> float | None:
    """נ"ז שמקור **הצהיר** עליהן במפורש — כולל אפס אמיתי.

    ‏11063 (אנגלית בסיסי) הוא באמת ‏0 נ"ז בתוכנית, ו-``parse_course_details``
    מחזיר ``None`` (ולא ‏0.0) כשהוא לא ידע. לכן במקורות מוצהרים ‏0.0 הוא
    **ידיעה**, ורק ``None``/ריק הוא בורות. ההבחנה הזו היא כל ההבדל בין
    להציג ‏0 לבין להציג מקף.
    """
    if value is None or isinstance(value, bool) or value == "":
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _known_credits(value: Any) -> float | None:
    """נ"ז מתוך **דף המערכת** — שם ‏0.0 פירושו "לא נמצא", כלומר לא ידוע.

    ‏``parser._extract_credits`` מחזיר ‏0.0 עם אזהרה כשהשורה חסרה בדף, ולכן
    אסור להציג ‏0.0 שהגיע משם כאילו מישהו אמר אותו.
    """
    number = _stated_credits(value)
    if number is None or number <= 0:
        return None
    return number


def credits_text(value: Any) -> str:
    """נ"ז לתצוגה: ‏5.0 → "5", ‏0.0 → "0", לא ידוע (``None``) → "—"."""
    number = _stated_credits(value)
    if number is None:
        return CREDITS_UNKNOWN_TEXT
    return f"{number:g}"


def _own_plan(program: Any, intake: Any = "") -> dict | None:
    """תוכנית המסלול שנבחר, לפרמטר ``own`` של ``resolve_credits``.

    ‏``None`` = הבקשה לא נקבה במסלול. ‏``{}`` = נבחר מסלול שאין לו תוכנית
    ("מסלול אחר"), ואז הנ"ז נלקחות מכל המסלולים.
    """
    return _curriculum(program, intake) if str(program or "").strip() else None


def _agreed_credits(code: str) -> float | None:
    """הנ"ז של קורס לפי **כל** תוכניות הלימודים, או ``None``.

    לקורס שאינו בתוכנית של הסטודנט/ית. לאף מסלול אין עדיפות:
    כשהתוכניות חלוקות (‏11121 — ‏2.5 בחשמל, ‏3.0 במתמטיקה) התשובה היא
    "לא ידוע" ולא ניחוש.
    """
    cache = _request_cache()
    table = cache.get("credits_in_curricula")
    if table is None:
        table = {}
        sources: list[Any] = [_default_curriculum(), *_curricula().values()]
        for by_intake in _curricula_by_intake().values():
            sources.extend(by_intake.values())
        for data in sources:
            for _source, entry in curriculum_mod.iter_all_courses(data):
                key = curriculum_mod._norm_code(entry.get("code"))  # noqa: SLF001
                value = _stated_credits(entry.get("credits"))
                if key and value is not None:
                    table.setdefault(key, set()).add(value)
        cache["credits_in_curricula"] = table
    values = table.get(code, ())
    return next(iter(values)) if len(values) == 1 else None


def resolve_credits(
    code: str,
    *,
    entry: dict | None = None,
    details: Any = None,
    course: Any = None,
    own: dict | None = None,
) -> tuple[float | None, str]:
    """נ"ז של קורס + **מאיפה** הן. זהו העוזר היחיד; אין העתקים.

    Args:
        code: קוד הקורס.
        entry: רשומת הקורס מהתוכנית שהקורא/ת כבר בחר/ה, אם יש.
        details: פרטי הידיעון השמורים אם כבר נטענו. ``None`` = לטעון.
        course: ``models.Course`` שנטען מהמסד. **אינו מקור נ"ז.** המספר
            שמופיע בדף המערכת נשלף משורת הערה חופשית ("טווח 72.01-96 נ\"ז",
            "‏10 נ\"ז, נוכחות חובה") ולכן הוא לא פעם טווח זכאות או תנאי
            רישום — לא נ"ז הקורס. הפרמטר נשמר כדי שהחתימה לא תישבר.
        own: תוכנית המסלול שנבחר (``_own_plan``). היא קודמת לכול: אותו
            קוד שווה לפעמים נ"ז שונות במסלולים שונים (‏11121). קורס
            שאינו בה נבדק בכל המסלולים יחד (``_agreed_credits``), בלי
            עדיפות לתוכנית ברירת המחדל. ‏``None`` = הבקשה בלי מסלול, ואז
            נבדקת תוכנית ברירת המחדל, כמו תמיד. הממשק תמיד שולח מסלול.

    Returns:
        ``(credits, source)`` כאשר ``source`` הוא ``"curriculum"`` /
        ``"yedion"`` / ``"unknown"``. ‏**לעולם לא מוחזר 0.0 כ"לא ידוע"**,
        וגם לא מספר שנקרע מתוך הערה חופשית בדף המערכת.
    """
    key = str(code or "").strip()
    if own and key:
        from_own = _stated_credits((curriculum_mod.find_course(own, key) or {}).get("credits"))
        if from_own is not None:
            return from_own, CREDITS_SOURCE_CURRICULUM
    if entry is None and own is None and key:
        entry = curriculum_mod.find_course(_curriculum(), key)
    if isinstance(entry, dict):
        # מקור מוצהר: ‏0.0 בתוכנית (אנגלית בסיסי) הוא אפס אמיתי, לא "לא ידוע".
        from_curriculum = _stated_credits(entry.get("credits"))
        if from_curriculum is not None:
            return from_curriculum, CREDITS_SOURCE_CURRICULUM

    agreed = _agreed_credits(key) if own is not None else None
    if agreed is not None:
        return agreed, CREDITS_SOURCE_CURRICULUM

    if details is None and key:
        details = _course_details(key)
    if isinstance(details, dict):
        from_yedion = _stated_credits(details.get("credits"))
        if from_yedion is not None:
            return from_yedion, CREDITS_SOURCE_YEDION

    # אין שלב שלישי. ‏SPEC_MULTIFACULTY §3 מגדיר שני מקורות בלבד — התוכנית
    # ואז פרטי הידיעון — ואז "לא ידוע". המספר שב-``course.credits`` מגיע
    # מהערה חופשית בדף המערכת, ולכן הוא עלול להיות טווח זכאות (96 במקום 5),
    # תנאי רישום, או ‏0.25 שנחתך ל-25. להציג אותו כ"ידוע" זה בדיוק הסך
    # המטעה שהמפרט בא לחסל, רק בתחפושת.
    return None, CREDITS_SOURCE_UNKNOWN


def _details_prereq_rows(details: Any) -> list[dict[str, Any]]:
    """טבלת תנאי הקדם מתוך הפרטים השמורים, מנורמלת ובסדר הידיעון.

    כל השדות שהפענוח מוציא נשמרים — כולל ``population`` (לגבי מי התנאי תקף)
    ו-``alternative_name`` (הקורס החליפי שמספיק לעבור במקומו). בלעדיהם השורה
    אומרת "יש תנאי" ולא *איזה*, וזה ההבדל בין מידע לרעש.
    """
    rows: list[dict[str, Any]] = []
    if not isinstance(details, dict):
        return rows
    for row in details.get("prerequisites") or []:
        if not isinstance(row, dict):
            text = str(row or "").strip()
            if text:
                rows.append(
                    {
                        "code": text,
                        "name": "",
                        "relation": "",
                        "alternative": None,
                        "alternative_name": "",
                        "population": "",
                    }
                )
            continue
        rows.append(
            {
                "code": str(row.get("code") or "").strip(),
                "name": str(row.get("name") or "").strip(),
                "relation": str(row.get("relation") or ""),
                "alternative": row.get("alternative"),
                "alternative_name": str(row.get("alternative_name") or ""),
                "population": str(row.get("population") or ""),
            }
        )
    return rows


def _details_prereq_codes(details: Any) -> list[str]:
    """מזהי תנאי הקדם מתוך טבלת הפרטים, בלי כפילויות ובסדר הידיעון.

    בטבלה האמיתית (``S_CourseDetails``) **אין עמודת קוד בכלל** — עמודת
    "נושא נקשר" נותנת שם. לכן השם הוא הנפילה־לאחור, אחרת כל הטבלה נזרקת
    ואנחנו מדווחים "אין מידע" על טבלה שפענחנו במלואה.
    """
    out: list[str] = []
    for row in _details_prereq_rows(details):
        ident = row["code"] or row["name"]
        if ident and ident not in out:
            out.append(ident)
    return out


def resolve_prerequisites(
    code: str,
    *,
    entry: dict | None = None,
    details: Any = None,
) -> tuple[list[str], str, list[dict[str, Any]]]:
    """תנאי הקדם + מאיפה + הטבלה המלאה (כשהיא קיימת בפרטי הידיעון).

    אותו סדר הכרעה כמו הנ"ז: התוכנית קודם (היא מכירה קורסים חליפיים), ואז
    הידיעון. ``([], "unknown", [])`` פירושו "אין לנו מידע", לא "אין תנאי קדם".
    """
    key = str(code or "").strip()
    if entry is None and key:
        entry = curriculum_mod.find_course(_curriculum(), key)
    if details is None and key:
        details = _course_details(key)
    # הטבלה נבנית פעם אחת ומוחזרת בכל ענף: היא תיאור, לא הכרעה. גם כשהתוכנית
    # היא זו שנותנת את הקודים, הטבלה של הידיעון היא מה שמסביר *למה*.
    rows = _details_prereq_rows(details)

    if isinstance(entry, dict):
        listed = [str(p).strip() for p in (entry.get("prereq") or []) if str(p or "").strip()]
        if listed:
            return listed, CREDITS_SOURCE_CURRICULUM, rows

    # התנאי הוא על **השורות**, לא על הקודים: טבלה שכולה שמות היא עדיין מידע.
    if rows:
        return _details_prereq_codes(details), CREDITS_SOURCE_YEDION, rows

    # רשומת תוכנית שקיימת ומצהירה במפורש על אפס תנאי קדם היא ידיעה, לא בורות.
    if isinstance(entry, dict) and "prereq" in entry:
        return [], CREDITS_SOURCE_CURRICULUM, rows
    return [], CREDITS_SOURCE_UNKNOWN, rows


def course_facts(
    code: str,
    *,
    course: Any = None,
    entry: dict | None = None,
    details: Any = None,
    stale: bool | None = None,
    own: dict | None = None,
) -> dict[str, Any]:
    """כל מה שידוע על קורס אחד **בלי תלות בתוכנית** — נקודת האמת היחידה.

    כל נקודת קצה שמציגה נ"ז, תנאי קדם או קורסים צמודים עוברת דרך כאן, כדי
    שהתשובה תהיה זהה בכל מקום — כולל ההודאה "לא ידוע".

    Args:
        code: קוד הקורס.
        course: ``models.Course`` שנטען, אם יש.
        entry: רשומת התוכנית, אם כבר נטענה.
        details: פרטי הידיעון, אם כבר נטענו.
        stale: האם הפרטים מיושנים, כשהקורא/ת כבר יודע/ת. ‏``None`` =
            "לא נבדק" — ובכוונה: בדיקת טריות קוד-קוד הייתה קוראת את קובץ
            הפרטים פעם לכל שורה בעמוד עיון, ולכן היא נעשית בבת אחת
            ב-``_details_needing_fetch`` ומועברת לכאן.
        own: תוכנית הלימודים של הסטודנט/ית, **לנ"ז בלבד** — ראו
            ``resolve_credits``.

    Returns:
        מילון עם ``credits`` (‏``float | None``), ``credits_source``,
        ``credits_text``, ``prereq``, ``prereq_source``, ``prereq_detail``,
        ``tied_with``, ``in_curriculum``, ``curriculum_semester``,
        ``cluster``, ``name``, ``hours``, ``weekly_hours``, ``language``,
        ``description``, ``details_available``, ``details_stale``.
    """
    key = str(code or "").strip()
    curr = _curriculum()
    given_entry = entry  # לנ"ז: רק רשומה שהקורא/ת בחר/ה, לא ברירת המחדל
    if entry is None and key:
        entry = curriculum_mod.find_course(curr, key)
    if details is None and key:
        details = _course_details(key)
    details_dict = details if isinstance(details, dict) else None

    credits, credits_source = resolve_credits(
        key, entry=given_entry, details=details_dict, course=course, own=own
    )
    prereq, prereq_source, prereq_rows = resolve_prerequisites(
        key, entry=entry, details=details_dict
    )

    source_label = curriculum_mod.find_course_source(curr, key) if key else None
    semester = cluster = None
    if source_label:
        if source_label.startswith("semester:"):
            semester = source_label.split(":", 1)[1]
        elif source_label.startswith("cluster:"):
            cluster = source_label.split(":", 1)[1]

    tied: list[str] = []
    if key:
        with contextlib.suppress(Exception):
            tied = [other for other in curriculum_mod.tied_group(curr, key) if other != key]

    name = ""
    for candidate in (
        (entry or {}).get("name") if isinstance(entry, dict) else "",
        (details_dict or {}).get("name") if details_dict else "",
        getattr(course, "name", ""),
    ):
        if str(candidate or "").strip():
            name = str(candidate).strip()
            break

    hours: dict[str, Any] = {}
    if isinstance(entry, dict) and any(k in entry for k in ("he", "te", "ma", "pr")):
        hours = {k: entry.get(k) for k in ("he", "te", "ma", "pr")}
    elif details_dict and isinstance(details_dict.get("hours"), dict):
        hours = dict(details_dict["hours"])

    return {
        "code": key,
        "name": name,
        "credits": credits,
        "credits_source": credits_source,
        "credits_text": credits_text(credits),
        "prereq": prereq,
        "prereq_source": prereq_source,
        "prereq_detail": prereq_rows,
        "tied_with": tied,
        "in_curriculum": isinstance(entry, dict) and bool(entry),
        "curriculum_semester": semester,
        "cluster": cluster,
        "hours": hours,
        "weekly_hours": (details_dict or {}).get("weekly_hours"),
        "language": str((details_dict or {}).get("language") or ""),
        "description": str((details_dict or {}).get("description") or ""),
        "details_available": bool(details_dict),
        "details_stale": stale,
    }


def credits_summary(values: Iterable[Any]) -> dict[str, Any]:
    """סיכום נ"ז שמודה במה שאינו ידוע.

    מחבר **רק** ערכים ידועים, וסופר בנפרד כמה קורסים אין להם נ"ז. סכום
    שמתעלם מזה בשקט הוא בדיוק מה ש-SPEC_MULTIFACULTY §3 אוסר.
    """
    total = 0.0
    known = 0
    unknown = 0
    for value in values:
        # הערכים כאן כבר עברו הכרעה: ``None`` = לא ידוע, ‏0.0 = אפס אמיתי.
        number = _stated_credits(value)
        if number is None:
            unknown += 1
        else:
            total += number
            known += 1
    rounded = round(total, 2)
    if unknown == 0:
        text = f"{rounded:g}"
    elif known == 0:
        text = CREDITS_UNKNOWN_TEXT
    else:
        text = f"{rounded:g} (ועוד {unknown} קורסים ללא נתוני נ\"ז)"
    return {
        "total": rounded,
        "known": known,
        "unknown": unknown,
        "complete": unknown == 0,
        "text": text,
    }


#: המזהה שהממשק שולח כשהסטודנט/ית בוחר/ת "תוכנית אחרת / לא ברשימה".
OTHER_PROGRAM = "other"


def _plan_url(value: Any) -> str:
    """‏``plan_url`` של מסלול, או ``""`` כשאין — או כשהוא אינו כתובת http(s)."""
    text = str(value or "").strip()
    return text if re.match(r"https?://", text, re.IGNORECASE) else ""


def _program_choices(
    curr: dict | None = None, program: Any = None, intake: Any = None
) -> list[dict]:
    """רשימת המסלולים לבחירה בשלב 1.

    המקור הוא ``data/programs.json`` — נמשך מהאתר הציבורי של המכללה
    (``src/programs.py``), ולכן זו הרשימה **המוסמכת והעדכנית**: 8 תוכניות
    תואר ראשון. אם הקובץ חסר, נופלים חזרה לשתי אפשרויות בלבד, כדי שהממשק
    ימשיך לעבוד גם בלי משיכה מהאתר.

    ``has_curriculum`` נכון רק לתוכנית שיש לה ``curriculum.json`` — כרגע
    הנדסת תוכנה בלבד, כי ``rec.pdf`` הוא הפרק שלה. לכל השאר הכלי עובד מול
    הקטלוג המלא, שממילא מכסה את כל המחלקות.

    ``intakes`` מגיע לכל מסלול שיש לו מועדי כניסה, ועם ``has_curriculum``
    שנגזר מהמועד שנבחר — ולכן הוא ``false`` כל עוד לא נבחר מועד. הממשק
    מחליף מסלול בלי לבקש ‏bootstrap מחדש, ולכן הרשימה חייבת לשאת גם את
    המועדים וגם את הסיבה, בדיוק כפי שהיא נושאת את ``curriculum_absence``.
    """
    mine = curriculum_program(curr)
    try:
        from programs import load_programs

        listed = load_programs(str(PROJECT_ROOT / "data" / "programs.json"))
    except Exception:  # noqa: BLE001 — היעדר הקובץ אינו תקלה
        listed = []

    out: list[dict] = []
    for entry in listed:
        name = str(entry.get("name") or "").strip()
        if not name:
            continue
        intakes = _program_intakes(name)
        if intakes:
            # מסלול עם מועדי כניסה: התשובה תלויה במועד שנבחר, ולכן היא
            # נגזרת מ-``intake`` ולא מעצם קיומו של קובץ.
            is_chosen = _norm_program(name) == _norm_program(program)
            picked = str(intake or "").strip() if is_chosen else ""
            has = bool(_curriculum_available(_curriculum(name, picked), name))
            absence = (
                CURRICULUM_ABSENCE_NONE
                if has
                else (
                    CURRICULUM_ABSENCE_INTAKE_REQUIRED
                    if not picked
                    else CURRICULUM_ABSENCE_MISSING
                )
            )
        else:
            # לפי המרשם, לא לפי תוכנית ברירת המחדל: לכל מחלקה שיש לה
            # קובץ תוכנית משלה מגיע "יש תוכנית", לא רק להנדסת תוכנה.
            has = _norm_program(name) in _curricula()
            # למה אין תוכנית, כשאין. הממשק מחליף מסלול בלי לבקש שוב
            # ‏/api/bootstrap, ולכן הסיבה חייבת להגיע כאן לכל מסלול.
            absence = (
                CURRICULUM_ABSENCE_NONE if has else _curriculum_absence(name, {})
            )
        choice = {
            "id": name,
            "label": _program_label(name),
            "has_curriculum": has,
            "curriculum_absence": absence,
            # ריק לכל מסלול רגיל, וזה מה שמסתיר את התיבה בממשק.
            "intakes": intakes,
            "url": entry.get("url", ""),
            "description": entry.get("description", ""),
            "tracks_text": entry.get("tracks_text", ""),
            # ‏בחירת ההתמחות והמסלול בשלב 1. ‏None = אין למסלול התמחויות,
            # והממשק אינו מציג את התיבות כלל.
            "specialization": _specialization_public(
                _curriculum(name) if not intakes else {}
            ),
        }
        # ‏קישור לתוכנית הלימודים באתר המכללה (SPEC_LINKS.md, פיצ'ר 1). המפתח
        # נשלח **רק** כשיש ערך: היעדרו הוא מה שמסתיר את הקישור בממשק, ולכן
        # אין קישור מת. מועדי הכניסה של מתמטיקה הם רשומה אחת ב-programs.json,
        # ולכן שניהם מקבלים את אותו ``plan_url`` בלי טיפול נפרד. רק http(s):
        # ערך אחר (‏javascript: וכדומה) אינו קישור שמותר להציג.
        plan_url = _plan_url(entry.get("plan_url"))
        if plan_url:
            choice["plan_url"] = plan_url
        out.append(choice)
    if mine and not any(p["id"] == mine for p in out):
        out.insert(0, {"id": mine, "label": mine, "has_curriculum": True,
                       "curriculum_absence": CURRICULUM_ABSENCE_NONE,
                       "intakes": [],
                       "specialization": _specialization_public(curr)})
    out.append(
        {
            "id": OTHER_PROGRAM,
            "label": strings_mod.get(
                "server.programs.other", "מסלול אחר"
            ),
            "has_curriculum": False,
            # ‏"לא ברשימה" אינו מסלול, ולכן אין לו סיבה להיעדר תוכנית —
            # הוא **הוא** הבחירה לעבוד מול הקטלוג.
            "curriculum_absence": CURRICULUM_ABSENCE_MISSING,
            "intakes": [],
            "specialization": None,
        }
    )
    return out


def curriculum_program(curr: dict | None = None) -> str:
    """שם התוכנית ש-``curriculum.json`` מתאר, למשל ``'הנדסת תוכנה'``."""
    data = _curriculum() if curr is None else curr
    if not isinstance(data, dict):
        return ""
    return str(data.get("program") or data.get("program_en") or "").strip()


def _program_matches_curriculum(program: Any, curr: dict | None = None) -> bool:
    """האם התוכנית שהסטודנט/ית ציין/ה היא זו שיש לנו קובץ תוכנית עבורה.

    ‏rec.pdf הוא פרק **הנדסת תוכנה** בשנתון בלבד — 15% מהקטלוג. עד עכשיו
    רשימת הקורסים של שלב 2 נבנתה ממנו לכל אחד/ת, כך שסטודנט/ית ממכונות
    שבחר/ה "שנה ג' סמסטר א'" קיבל/ה **קורסי תוכנה** כאילו הם המסלול שלו/ה.
    לכן: מציגים את התוכנית רק כשהיא באמת שלו/ה, ואחרת עוברים לקטלוג.

    ערך ריק = לא נשאלו / לא ידוע -> **כן** מתאים, כדי לא לשנות התנהגות
    קיימת של קריאות שאינן מציינות תוכנית.
    """
    wanted = str(program or "").strip()
    if not wanted:
        return True
    if wanted.casefold() == OTHER_PROGRAM:
        return False
    mine = curriculum_program(curr)
    if not mine:
        return False
    norm = lambda t: re.sub(r"[\s\"'׳״-]", "", str(t))
    return norm(wanted) == norm(mine)


def _curriculum_absence(
    program: Any = None, curr: dict | None = None, intake: Any = None
) -> str:
    """למה אין תוכנית לימודים למסלול הזה. ‏"" כשיש אחת.

    ‏``not_representable`` = המכללה מפרסמת תוכנית, אבל לא בצורה שאפשר
    להציג כרשימה אחת לסמסטר. ‏``no_curriculum`` = אין תוכנית ידועה.
    ההבחנה קיימת כדי שהממשק יוכל להסביר, במקום ליפול לקטלוג בשקט.
    """
    if _curriculum_available(curr, program):
        return CURRICULUM_ABSENCE_NONE
    # לפני "אין תוכנית": אולי יש, ורק לא נאמר לאיזה מועד כניסה. זו שאלה
    # פתוחה ולא היעדר, והנוסח שלה מבקש לבחור מועד במקום להציע את הקטלוג.
    if _program_intakes(program) and not str(intake or "").strip():
        return CURRICULUM_ABSENCE_INTAKE_REQUIRED
    norm = _norm_program(program)
    if norm:
        for name, reason in CURRICULUM_ABSENCE_BY_PROGRAM.items():
            if _norm_program(name) == norm:
                return reason
    return CURRICULUM_ABSENCE_MISSING


def _curriculum_available(curr: dict | None = None, program: Any = None) -> bool:
    """האם יש בכלל תוכנית לימודים טעונה שאפשר להישען עליה.

    תוכנית ריקה אינה תקלה: סטודנט/ית שהמסלול שלהם אינו ב-rec.pdf חייבים
    להמשיך לעבוד מול הקטלוג. ‏SPEC_MULTIFACULTY §4.
    """
    data = _curriculum(program) if curr is None else curr
    if not isinstance(data, dict) or not data:
        return False
    if not _program_matches_curriculum(program, data):
        return False
    if data.get("semesters") or data.get("elective_clusters"):
        try:
            return bool(next(curriculum_mod.iter_all_courses(data), None))
        except Exception:  # noqa: BLE001
            return False
    return False


# ===========================================================================
# 6. בניית הקורסים לשיבוץ — deepcopy, tied_with, נ"ז
# ===========================================================================
def _norm_year(value: Any) -> str:
    """מנרמל תווית שנה להשוואה: מסיר רווחים וגרשיים ('תשפ"ז' ≡ 'תשפז')."""
    return re.sub(r"[\s\"'׳״]", "", str(value or ""))


def _year_matches(requested: Any, meta: store_mod.CourseMeta | None) -> bool:
    """האם השנה שהתבקשה היא השנה ששמורה במסד (עברית או לועזית)."""
    want = _norm_year(requested)
    if not want or meta is None:
        return True
    known = {_norm_year(meta.year), _norm_year(meta.year_gregorian)}
    known.discard("")
    return (not known) or want in known


def _assert_known_codes(codes: Iterable[str]) -> None:
    """פוסל קוד שהמערכת לא מכירה בכלל — לא בתוכנית, לא בקטלוג, לא במסד.

    ההבחנה חשובה, ושתי המשמעויות שונות לגמרי:

    * ‏61759 מוכר (הוא בתוכנית ובקטלוג) אבל עדיין לא נסרק → זו **תשובה**:
      הוא חוזר ב-``not_offered`` עם ההסבר "יש להריץ רענון".
    * ‏99999 לא מוכר בשום מקום → זו **טעות**: קורס כזה לא קיים, ובניית מערכת
      שמתעלמת ממנו בשקט הייתה משקרת על מה שנכלל בה.

    Raises:
        ApiError: 404 עם רשימת הקודים הלא מוכרים.
    """
    wanted = [c for c in codes]
    if not wanted:
        return
    curr = _curriculum()
    store_codes = set(_store().codes())
    catalog: dict[str, dict] | None = None

    unknown: list[str] = []
    for code in wanted:
        if code in store_codes or curriculum_mod.find_course(curr, code) is not None:
            continue
        if catalog is None:
            catalog, _summary = _catalog_snapshot()
        if code in catalog:
            continue
        unknown.append(code)

    if unknown:
        raise ApiError(
            404,
            "קוד/ים שאינם מוכרים למערכת: "
            + ", ".join(unknown)
            + ". הקודים האלה אינם בתוכנית הלימודים, אינם בקטלוג החי ואין להם נתונים "
            "שמורים. אפשר לחפש את הקורס בתיבת החיפוש כדי לקבל את הקוד הנכון.",
            f"unknown course codes: {unknown}",
        )


def _build_courses(
    codes: Iterable[str],
    *,
    semester: str = "",
    year: str = "",
    program: str = "",
    intake: str = "",
) -> tuple[list[models.Course], list[dict[str, Any]], dict[str, store_mod.CourseMeta]]:
    """טוען קורסים מהמסד ומכין אותם למנוע.

    לכל קוד:
      1. ``Store.load_course`` — ואז **deepcopy מיד**. ה-Store מחזיר אובייקטים
         חיים; סינון קבוצות עליהם היה משנה את המסד בזיכרון לכל הבקשות הבאות.
      2. ``curriculum.tied_group`` → ``course.tied_with`` (המנוע אוכף חבילה).
      3. ``curriculum.find_course`` → נ"ז לפי התוכנית (בידיעון 11069 מופיע
         עם 0 נ"ז; התוכנית יודעת שזה 1).

    Returns:
        ``(courses, problems, metas)`` — ``problems`` הם קודים שאי אפשר לשבץ,
        כל אחד עם סיבה בעברית. הם לא שגיאה: הם מידע.
    """
    # הקטלוג שנשלח נושא את **כל** הסמסטרים, ולכן כאן — במקום היחיד שבונה
    # קורסים למנוע — בוחרים אחד. בלי זה קבוצות סמסטר ב', שאין להן מפגשים
    # ולכן אינן מתנגשות עם דבר, נכנסות למרחב החיפוש ומנפחות אותו.
    store = _store_for(semester)
    curr = _curriculum()
    # ‏השם שמוצג הוא השם שתוכנית הלימודים של הסטודנט/ית מדפיסה. הידיעון קוטע
    # שמות ב-40 תווים ומקצר אותם ("...בביו.", "...ו-GMP בביוטכ"), ובלי זה
    # שלב הקורסים (מהתוכנית) ושלב המרצים והמערכת (מהידיעון) קראו לאותו קורס
    # בשני שמות. גם הנ"ז נלקחות ממנה קודם (``resolve_credits``); הצמודים
    # נשארים כפי שהיו.
    own = _own_plan(program, intake)

    courses: list[models.Course] = []
    problems: list[dict[str, Any]] = []
    metas: dict[str, store_mod.CourseMeta] = {}

    for code in codes:
        entry = curriculum_mod.find_course(curr, code) or {}
        curr_name = str(entry.get("name") or "")

        loaded, meta = store.load_course(code)
        if meta is not None:
            metas[code] = meta

        if loaded is None:
            problems.append(
                {
                    "code": code,
                    "name": curr_name,
                    "reason": (
                        "הקטלוג הנוכחי אינו מכיל את הקבוצות של הקורס הזה. "
                        "ייתכן שהן יופיעו בבנייה הבאה שלו."
                    ),
                    "kind": "missing_data",
                    "needs_scrape": True,
                }
            )
            continue

        # ── deepcopy לפני שנוגעים במשהו. ה-Store מחזיר אובייקטים חיים. ──
        course = copy.deepcopy(loaded)
        own_name = str((curriculum_mod.find_course(own or {}, code) or {}).get("name") or "")
        course.name = own_name.strip() or _restored_name(code, course.name or curr_name)

        if not course.groups:
            problems.append(
                {
                    "code": code,
                    "name": course.name or curr_name,
                    "reason": "לא נמצאו קבוצות לקורס הזה — ייתכן שהוא אינו נפתח בסמסטר המבוקש.",
                    "kind": "no_groups",
                    "needs_scrape": False,
                }
            )
            continue

        stored_semester = str(getattr(meta, "semester", "") or "")
        if semester and stored_semester and stored_semester != semester:
            problems.append(
                {
                    "code": code,
                    "name": course.name or curr_name,
                    "reason": (
                        f"הנתונים שבקטלוג הם לסמסטר {stored_semester}, ולא לסמסטר {semester}."
                    ),
                    "kind": "semester_mismatch",
                    "needs_scrape": True,
                }
            )
            continue

        # ── מה שהמנוע צריך ולא נמצא בדף המערכת ──
        tied = [other for other in curriculum_mod.tied_group(curr, code) if other != code]
        course.tied_with = tied
        # נ"ז לפי סדר ההכרעה היחיד: המסלול שנבחר → כל המסלולים → פרטי הידיעון.
        # ‏``course.credits`` נשאר ``float`` — כך המודל מצהיר, וכך ``render``
        # ומודולים אחרים ממשיכים לעבוד. ההכרעה המלאה (כולל "לא ידוע" ואת
        # מקורה) נתלית לצד המודל בשדה נלווה, ונקראת ב-``_course_credits``.
        resolved_credits, credits_src = resolve_credits(code, course=course, own=own)
        if resolved_credits is not None:
            course.credits = float(resolved_credits)
        course.credits_resolved = resolved_credits  # type: ignore[attr-defined]
        course.credits_source = credits_src  # type: ignore[attr-defined]
        if not course.name and curr_name:
            course.name = curr_name

        courses.append(course)

    return courses, problems, metas


def pins_satisfied(
    selection: models.Selection, applied: dict[str, dict[str, str]]
) -> bool:
    """האם הבחירה בחרה בדיוק את הקבוצות האלה ‏{קוד: {סוג: קבוצה}}.

    הסטודנט/ית כבר לא נועצים (2026-10-09, docs/DESIGN.md → Lecturers). זו
    ההגדרה של "האם נשארת מערכת כשהקבוצה הזו נבחרת": מסננת על הבחירות ולא
    מחיקת קבוצות, כדי ש-linked_to ייאכף כרגיל. מאז 2026-10-20
    ‏``compute_viability`` עונה על אותה שאלה ב-``scheduler.has_selection_with``,
    בלי למנות את כל הבחירות; הפונקציה נשארת כהגדרה שמולה זה נבדק.
    """
    for code, by_kind in (applied or {}).items():
        for kind, group_id in by_kind.items():
            group = selection.group_for(code, kind)
            if group is None or group.group_id != group_id:
                return False
    return True


def _node_budget(courses: list[models.Course], prefs: scheduler_mod.Preferences) -> int:
    """מכסת הצמתים שהמנוע עצמו היה בוחר. נפילה חיננית אם הפרטים ישתנו."""
    try:
        return int(scheduler_mod._node_budget(courses, prefs))  # noqa: SLF001
    except Exception:  # noqa: BLE001
        return int(getattr(scheduler_mod, "DEFAULT_NODE_LIMIT", 200_000))


def _count_and_min_days(
    courses: list[models.Course],
    prefs: scheduler_mod.Preferences,
) -> tuple[int, int | None, bool, bool]:
    """כמה צירופים (עד ``FEASIBLE_COUNT_CAP``), ומה מינימום הימים.

    זה מה שמאפשר לממשק לומר את האמת — "4 ימים אינם אפשריים, המינימום הוא 5" —
    במקום להחזיר בשקט מערכת בת 5 ימים ולתת לחשוב שזה מה שביקשו.

    ‏מינימום הימים נמצא ב-branch-and-bound (``scheduler.min_days``) ולא
    במנייה; הספירה נעצרת במכסה. עד 2026-10-20 שניהם היו מנייה מלאה אחת,
    ובשנה א' זה לבדו לקח 16–21 שניות (docs/SOLVER_PERFORMANCE.md).

    Returns:
        ``(feasible_count, min_days, truncated, capped)``. ``min_days`` הוא
        ``None`` כשאין אף צירוף; ``capped`` — הספירה נעצרה במכסה, והמספר
        האמיתי גדול ממנה.
    """
    budget = _node_budget(courses, prefs)
    try:
        min_days = scheduler_mod.min_days(courses, prefs, limit=budget)
    except scheduler_mod.SearchExhausted:
        return 0, None, True, False
    if min_days is None:
        return 0, None, False, False
    count = 0
    try:
        for _selection in scheduler_mod.enumerate_selections(courses, prefs, limit=budget):
            count += 1
            if count > FEASIBLE_COUNT_CAP:
                return FEASIBLE_COUNT_CAP, min_days, False, True
    except scheduler_mod.SearchExhausted:
        return count, min_days, True, False
    return count, min_days, False, False


def _first_choice_groups(
    courses: list[models.Course],
    prefs: scheduler_mod.Preferences,
) -> dict[str, dict[str, set[str]]] | None:
    """‏``{קוד: {סוג: מזהי הקבוצות של המרצה הראשון בדירוג}}`` — ה-``fixed`` של N.

    נספרים רק סוגים שיש להם קבוצה בקורסים — בדיוק מה ש-``lecturer_total``
    סופר. ‏``None`` כשלמרצה הראשון אין אף קבוצה בסוג שדורג בו: אז אין מערכת
    שבה הוא מלמד. ‏``prefs.preferred_lecturers`` כבר עבר ``rankings_by_kind``.
    """
    fixed: dict[str, dict[str, set[str]]] = {}
    by_code = {c.code: c for c in courses}
    for code, by_kind in (prefs.preferred_lecturers or {}).items():
        course = by_code.get(code)
        if course is None or not isinstance(by_kind, dict):
            continue
        for kind, names in by_kind.items():
            groups = course.groups_of(kind)
            if not names or not groups:
                continue  # סוג שאין לו קבוצה אינו נספר, גם לא ב-lecturer_total
            first = scheduler_mod._norm_name(names[0])  # noqa: SLF001
            ids = {str(g.group_id) for g in groups if scheduler_mod._norm_name(g.lecturer) == first}  # noqa: SLF001
            if not ids:
                return None
            fixed.setdefault(code, {})[kind] = ids
    return fixed


def _forced_min_days(
    courses: list[models.Course],
    prefs: scheduler_mod.Preferences,
    fixed: dict[str, dict[str, set[str]]],
) -> int | None:
    """‏``min_days(fixed=)`` בתוך מגבלת הזמן. ``None`` = אין מערכת, או שלא נמדד."""
    if not fixed or scheduler_mod.time_budget_expired():
        return None
    try:
        return scheduler_mod.min_days(
            courses, prefs, limit=_node_budget(courses, prefs), fixed=fixed
        )
    except scheduler_mod.SearchExhausted:
        return None


def _first_choices_days(
    courses: list[models.Course],
    prefs: scheduler_mod.Preferences,
) -> int | None:
    """הימים המעטים ביותר של מערכת שבה **כל** סוג מדורג מלמד המרצה הראשון שלו.

    ‏זה ה-N של "הוספת יום" (2026-10-27): ביעד N, מערכות כאלה הן 0 ימים מעל
    היעד, ואין מערכת עם יותר סוגים בדירוג 1 — ולכן הראשונה בסדר היא אחת
    מהן, מכוח הסדר עצמו (``scheduler._sort_key``: ימים מעל היעד, ואז
    המרצים).

    ``None``: אין דירוג; למרצה הראשון אין קבוצה בסוג שדורג בו; אין מערכת
    כזו (דירוג ישן שנשאר בלי מערכת); או שהמכסה או מגבלת הזמן נגמרו.
    """
    fixed = _first_choice_groups(courses, prefs)
    return _forced_min_days(courses, prefs, fixed) if fixed else None


def _first_choices_reasons(
    courses: list[models.Course],
    prefs: scheduler_mod.Preferences,
    found: list,
    n_days: int | None,
    target_days: int,
) -> list[bool | None]:
    """לכל מערכת: האם "צריך יום לימוד נוסף" נכון **על המרצים שחסרים בה עצמם**.

    ‏N מבטיח את כל המרצים בדירוג 1 יחד. אבל מרצה שחסר יכול לפעמים להיכנס בלי
    יום נוסף, אם מוותרים על מרצה אחר בדירוג 1 (נמדד 2026-10-27, ~5% מהשורות):
    אז הסיבה אינה נאמרת. ‏``True`` כשכל מרצה שחסר, לבדו, צריך יותר ימים ממה
    שיש במערכת הזו — וכולם יחד צריכים N, כך ש"עוד n ימי לימוד" מדויק.
    ‏``False`` כשלא. ‏``None`` כשהשורה לא תוצג (אין N, אין החטאה, או ש-N אינו
    מעל ימי המערכת והיעד), או כשמגבלת הזמן נגמרה — ואז אין סיבה.

    חיפוש אחד לכל מרצה שחסר ולכל צירוף של חסרים, משותף לכל המערכות בבקשה.
    """
    out: list[bool | None] = [None] * len(found)
    if n_days is None:
        return out
    fixed_all = _first_choice_groups(courses, prefs) or {}
    cache: dict[frozenset, int | None] = {}

    def need(keys: frozenset) -> int | None:
        if keys not in cache:
            fixed = {}
            for code, kind in keys:
                ids = fixed_all.get(code, {}).get(kind)
                if ids is None:
                    cache[keys] = None
                    return None
                fixed.setdefault(code, {})[kind] = ids
            cache[keys] = _forced_min_days(courses, prefs, fixed)
        return cache[keys]

    for i, sched in enumerate(found):
        misses = scheduler_mod.lecturer_misses_of(sched)
        days = sched.days_count
        if not misses or not (n_days > days and n_days > target_days):
            continue
        keys = [(m["code"], m["kind"]) for m in misses]
        alone = [need(frozenset([k])) for k in keys]
        together = need(frozenset(keys))
        if any(d is None for d in alone) or together is None:
            continue  # לא נמדד (זמן) — בלי סיבה
        out[i] = all(d > days for d in alone) and together >= n_days
    return out


def _has_solution(
    courses: list[models.Course],
    prefs: scheduler_mod.Preferences,
    pins: dict[str, dict[str, str]] | None = None,
) -> tuple[bool, bool]:
    """האם קיים ולו צירוף אחד שמכבד את הנעיצות. עוצר בראשון שנמצא.

    ‏הקבוצה הנעוצה קבועה בסלוט שלה (``scheduler.has_selection_with``) — אותה
    תשובה כמו מנייה שמסננת עלים ב-``pins_satisfied``, בלי לעבור על כל העלים
    שאינם מכילים אותה.

    Returns:
        ``(has_solution, truncated)``.
    """
    budget = _node_budget(courses, prefs)
    try:
        return scheduler_mod.has_selection_with(courses, prefs, pins, limit=budget), False
    except scheduler_mod.SearchExhausted:
        # לא הוכח שאין — רק שלא הספקנו. לא נטען שזה מבוי סתום.
        return True, True


def _schedule_sort_key(sched: models.ScoredSchedule) -> tuple:
    """סדר הדירוג של המנוע עצמו. נפילה חיננית אם העוזר הפרטי ישתנה."""
    try:
        return tuple(scheduler_mod._sort_key(sched))  # noqa: SLF001
    except Exception:  # noqa: BLE001
        return (-float(sched.score), int(sched.days_count), int(sched.gap_minutes))


def _top_schedules(
    courses: list[models.Course],
    prefs: scheduler_mod.Preferences,
    top_n: int,
) -> list[models.ScoredSchedule]:
    """‏``top_n`` המערכות הטובות ביותר — בדיוק ``scheduler.solve``.

    Raises:
        scheduler.Infeasible: אין אף מערכת.
    """
    return scheduler_mod.solve(courses, prefs, top_n=top_n)


def _dead_end_reason(group: models.Group, prefs: scheduler_mod.Preferences) -> str:
    """למה הקבוצה הזו מובילה למבוי סתום — קונקרטי כשאפשר."""
    try:
        problems = scheduler_mod._unary_violations(group, prefs)  # noqa: SLF001
    except Exception:  # noqa: BLE001
        problems = []
    if problems:
        return f"הקבוצה נחסמת על ידי המגבלות שהוגדרו — {problems[0][1]}"
    return DEAD_END_REASON


def compute_viability(
    codes: Iterable[str],
    prefs: scheduler_mod.Preferences,
    *,
    semester: str = "",
    year: str = "",
) -> tuple[dict[str, dict[str, dict[str, dict[str, Any]]]], bool, bool]:
    """‏**ההתנהגות החשובה ביותר באפליקציה.**

    לכל קבוצה של כל קורס נבחר: לפתור מחדש כשהקבוצה הזו נבחרת בכוח, ולרשום
    אם נשאר פתרון. ‏~27 פתרונות × ~1ms ≈ 40ms.

    בלי זה, אפשר ללחוץ על אפשרות שמשאירה את הסמסטר בלי פתרון ולגלות את זה
    רק אחר כך — וזה בדיוק הכישלון שהאפליקציה הזו נועדה למנוע.

    Returns:
        ``(viability, truncated, skipped)`` — המפתחות: ``[code][kind][group_id]``,
        והערך ``{"ok": True}`` או ``{"ok": False, "reason": "<עברית>"}``.
    """
    base, _problems, _metas = _build_courses(codes, semester=semester, year=year)
    if not base:
        return {}, False, False

    total_groups = sum(len(c.groups) for c in base)
    if total_groups > MAX_VIABILITY_GROUPS:
        LOG.warning("דילוג על חישוב viability: %d קבוצות (מעל %d)", total_groups, MAX_VIABILITY_GROUPS)
        return {}, False, True

    viability: dict[str, dict[str, dict[str, dict[str, Any]]]] = {}
    truncated = False

    for course in base:
        for group in course.groups:
            # ‏``base`` אינו משתנה יותר (הנעיצה היא מסננת), ולכן אין צורך
            # לטעון עותק חדש מהמסד לכל קבוצה.
            trial_pins = {course.code: {group.kind: group.group_id}}

            alive, hit_limit = _has_solution(base, prefs, trial_pins)
            truncated = truncated or hit_limit
            entry: dict[str, Any] = (
                {"ok": True} if alive else {"ok": False, "reason": _dead_end_reason(group, prefs)}
            )
            viability.setdefault(course.code, {}).setdefault(group.kind, {})[group.group_id] = entry

    return viability, truncated, False


# ===========================================================================
# 6א. שליפה על-פי-דרישה — ידיעון בלי התחברות (GROUND_TRUTH §9)
#
# הידיעון עונה על ``S_LOOK_FOR_NOSE`` בלי שום הזדהות, ולכן קורס שאין לו
# נתונים אינו חייב להישאר "אין נתונים במסד" עד הרענון הבא — אפשר להביא אותו
# עכשיו. השליפה עצמה שייכת ל-``yedion_http.YedionHTTP``, הפענוח ל-``parser``
# והשמירה ל-``store``; כאן רק מחברים ביניהם ומתרגמים תקלות לעברית.
#
# נימוס: שום דבר לא מווסת אותנו יותר, ולכן אנחנו מווסתים את עצמנו —
# ``MAX_ONDEMAND_FETCHES`` לבקשה, ``FETCH_DELAY_S`` בין בקשות, ומביאים רק את
# מה שחסר או מיושן.
# ===========================================================================
def _network_allowed() -> bool:
    """האם מותר לפנות לרשת מתוך בקשת HTTP.

    ההגדרה ``allow_network`` גוברת בשני הכיוונים. ברירת המחדל האוטומטית היא
    **לא לפנות לרשת בתוך הרצת בדיקות**: חבילת הבדיקות רצה מול ``data/db``
    האמיתי, ושליפה אמיתית באמצע בדיקה הייתה כותבת לתוכו קורס שאיש לא ביקש —
    ומשנה את המסד שהבדיקות עצמן מתארות.
    """
    flag = _config().get("allow_network")
    if flag is not None:
        return bool(flag)
    return "pytest" not in sys.modules


def _yedion_module():
    """‏``src/yedion_http.py`` — בייבוא עצל. ``None`` אם הוא לא זמין.

    עצל בכוונה: המודול נכתב בקובץ נפרד, והאפליקציה חייבת לעלות (ולהגיש את כל
    שאר נקודות הקצה) גם אם הוא חסר או שבור.
    """
    try:
        return importlib.import_module("yedion_http")
    except Exception as exc:  # noqa: BLE001
        LOG.warning("yedion_http אינו זמין: %s: %s", type(exc).__name__, exc)
        return None


class _Pacer:
    """שומר מרווח מזערי בין בקשות רשת עוקבות.

    מודד את הזמן שכבר עבר מאז הבקשה הקודמת, ולכן אם השולף כבר השהה בעצמו —
    לא מוסיפים השהיה שנייה מיותרת.
    """

    def __init__(self, min_gap: float = FETCH_DELAY_S) -> None:
        self.min_gap = max(0.0, float(min_gap))
        self._last: float | None = None

    def wait(self) -> None:
        now = time.monotonic()
        if self._last is not None and self.min_gap > 0:
            remaining = self.min_gap - (now - self._last)
            if remaining > 0:
                time.sleep(remaining)
        self._last = time.monotonic()


def _course_meta(**values: Any) -> store_mod.CourseMeta:
    """בונה ``store.CourseMeta`` ומעביר רק שדות שהוא באמת מכריז עליהם.

    ``store.py`` שייך לסוכן אחר; שדה שיתווסף או ייעלם שם לא צריך להפיל שליפה.
    """
    try:
        known = {f.name for f in dataclasses.fields(store_mod.CourseMeta)}
    except TypeError:  # pragma: no cover - לא dataclass
        known = set(values)
    return store_mod.CourseMeta(**{k: v for k, v in values.items() if k in known})


def _course_url(fetcher: Any, code: str) -> str:
    """הכתובת שממנה נשלף הקורס — למטא-דאטה בלבד. ריק אם אי אפשר לדעת."""
    for owner in (fetcher, _yedion_module()):
        helper = getattr(owner, "course_url", None)
        if callable(helper):
            try:
                return str(helper(code))
            except Exception:  # noqa: BLE001
                continue
    return ""


def _construct(factory: Callable, attempts: list[dict[str, Any]]) -> Any:
    """מנסה לבנות אובייקט עם כמה צורות של ארגומנטים, מהמפורטת לפשוטה.

    החתימה של ``YedionHTTP`` (ושל שולף מוזרק בבדיקה) נקבעת בקובץ אחר, ולכן
    עדיף לנסות ולוותר בהדרגה מאשר להניח חתימה אחת ולהיכשל ב-500.
    """
    last: Exception | None = None
    for kwargs in attempts:
        try:
            return factory(**kwargs)
        except TypeError as exc:
            last = exc
            continue
    if last is not None:
        raise last
    return factory()


def _make_fetcher(
    *, year_gregorian: str = "", log: Callable[[str], None] | None = None,
    delay_s: float = FETCH_DELAY_S,
) -> tuple[Any, str, bool]:
    """מחזיר ``(שולף, שגיאה בעברית, האם הוזרק)``. השגיאה והשולף לעולם לא יחד.

    נקודת ההזרקה ``course_fetcher`` (בהגדרות המפעל) גוברת — כך אפשר לבדוק את
    כל הזרימה בלי רשת. אחרת נבנה ``yedion_http.YedionHTTP``: בלי דפדפן, בלי
    התחברות, ובלי שום נגיעה בפרטי הזדהות — אין כאלה במסלול הזה בכלל.
    """
    from flask import current_app

    raw_dir = str(_config().get("raw_dir") or "")
    injected = current_app.config.get("COURSE_FETCHER")
    if injected is not None:
        if hasattr(injected, "fetch_course"):
            return injected, "", True
        if callable(injected):
            try:
                obj = _construct(
                    injected,
                    [
                        {
                            "year": year_gregorian,
                            "delay_s": delay_s,
                            "timeout_s": FETCH_TIMEOUT_S,
                            "raw_dir": raw_dir,
                            "log": log,
                        },
                        {"year": year_gregorian, "log": log},
                        {"log": log},
                        {},
                    ],
                )
            except Exception as exc:  # noqa: BLE001
                LOG.exception("בניית השולף המוזרק נכשלה")
                return None, f"לא ניתן להפעיל את שולף הנתונים ({type(exc).__name__}).", True
            if hasattr(obj, "fetch_course"):
                return obj, "", True
        return None, "שולף הנתונים שהוגדר אינו תומך בשליפת קורס.", True

    module = _yedion_module()
    cls = getattr(module, "YedionHTTP", None) if module is not None else None
    if cls is None:
        return None, (
            "שליפה ישירה מהידיעון אינה זמינה (הרכיב yedion_http חסר). "
            "הנתונים מוגשים מהקטלוג כפי שנבנה."
        ), False
    try:
        obj = _construct(
            cls,
            [
                {
                    "year": year_gregorian,
                    "delay_s": delay_s,
                    "timeout_s": FETCH_TIMEOUT_S,
                    "raw_dir": raw_dir,
                    "log": log,
                },
                {"year": year_gregorian, "delay_s": delay_s, "log": log},
                {"year": year_gregorian, "log": log},
                {},
            ],
        )
    except Exception as exc:  # noqa: BLE001
        LOG.exception("בניית YedionHTTP נכשלה")
        return None, f"לא ניתן להפעיל את שולף הידיעון ({type(exc).__name__}).", False
    return obj, "", False


def _open_fetcher_session(fetcher: Any, year_he: str) -> str:
    """פותח סשן מול הידיעון. מחזיר שגיאה בעברית, או מחרוזת ריקה.

    ‏GROUND_TRUTH §9: ה-GET לחימום חייב לקדום את ה-POST של החלפת השנה, אחרת
    השנה חוזרת בשקט לשנה הקודמת. האכיפה עצמה היא בתוך ``open_session``; כאן
    רק מתרגמים כישלון לעברית — כולל את מקרה השנה השגויה, שהוא בדיוק הכשל
    שהבדיקה הזו נועדה לתפוס.
    """
    opener = getattr(fetcher, "open_session", None)
    if not callable(opener):
        return ""
    try:
        opener()
    except Exception as exc:  # noqa: BLE001
        LOG.exception("open_session נכשל")
        name = type(exc).__name__
        if "Year" in name:
            return (
                f"הידיעון החזיר שנת לימודים שאינה {year_he or 'המבוקשת'}. "
                "השליפה נעצרה כדי שלא ייכנסו נתונים של שנה אחרת."
            )
        return f"לא ניתן להתחבר לידיעון ({name}). כדאי לבדוק את חיבור האינטרנט ולנסות שוב."
    return ""


def _page_year_mismatch(html: str, year_he: str) -> str:
    """בודק שהדף עצמו מצהיר על השנה המבוקשת. מחזיר הסבר, או מחרוזת ריקה.

    זו הבדיקה שתופסת את הכשל של "חימום שנשכח": ‏200 תקין, נתונים מלאים, שנה
    שגויה, אפס שגיאות. עדיף לוותר על הקורס מאשר לשמור נתון של שנה אחרת.
    """
    if not year_he:
        return ""
    try:
        found = parser_mod.extract_page_year(html)
    except Exception:  # noqa: BLE001 - אין תווית, אין סתירה
        return ""
    if not found or _norm_year(found) == _norm_year(year_he):
        return ""
    return (
        f"הדף שהתקבל מהידיעון הוא לשנת {found} ולא לשנת {year_he}. "
        "הנתונים לא נשמרו כדי שלא תיכנס שנה שגויה."
    )


def fetch_courses_into_store(
    codes: Iterable[str],
    *,
    semester: str,
    year_he: str,
    year_gregorian: str,
    emit: Callable[[str], None] | None = None,
    cap: int = MAX_ONDEMAND_FETCHES,
    delay_s: float = FETCH_DELAY_S,
    fetcher: Any = None,
) -> dict[str, Any]:
    """שולף קורסים מהידיעון, מפענח, ושומר. **לעולם לא זורק על כישלון של קורס.**

    זו המנוע המשותף לשני המסלולים: השליפה על-פי-דרישה של ``/api/courses``
    והרענון של ``/api/scrape/start``. שניהם צריכים בדיוק את אותו דבר — שולף
    אחד, נימוס אחד, ותרגום תקלות אחיד לעברית.

    Returns:
        מילון דוח: ``fetched`` / ``failed`` / ``skipped`` / ``changes`` /
        ``log`` / ``error``. קורס אחד שנכשל לא מפיל את השאר, ולא את הבקשה.
    """
    lines: list[str] = []

    def say(text: str) -> None:
        lines.append(str(text))
        if emit is not None:
            try:
                emit(str(text))
            except Exception:  # noqa: BLE001 - יומן לא מפיל שליפה
                LOG.exception("כתיבה ליומן נכשלה")

    wanted = [str(c) for c in codes]
    report: dict[str, Any] = {
        "requested": list(wanted),
        "fetched": [],
        "failed": [],
        "skipped": [],
        "changes": {},
        "not_offered": [],
        "log": lines,
        "error": "",
        "cap": int(cap),
        "delay_s": float(delay_s),
    }
    if not wanted:
        return report

    head, tail = wanted[: max(0, int(cap))], wanted[max(0, int(cap)) :]
    for code in tail:
        report["skipped"].append(
            {
                "code": code,
                "reason": (
                    f"בבקשה אחת נשלפים עד {cap} קורסים כדי לא להעמיס על שרת המכללה. "
                    f"הקורס {code} יישלף בפעם הבאה."
                ),
            }
        )
    if not head:
        return report

    owned = fetcher is None
    injected = False
    if owned:
        fetcher, error, injected = _make_fetcher(
            year_gregorian=year_gregorian, log=say, delay_s=delay_s
        )
        if fetcher is None:
            report["error"] = error
            for code in head:
                report["failed"].append({"code": code, "reason": error})
            say(error)
            return report
        error = _open_fetcher_session(fetcher, year_he)
        if error:
            report["error"] = error
            for code in head:
                report["failed"].append({"code": code, "reason": error})
            say(error)
            return report

    store = _store()
    curr = _curriculum()
    # שולף מוזרק (בדיקה/הרחבה) לא נוגע ברשת, ולכן אין את מי לכבד בהשהיה.
    # שולף שהתקבל מבחוץ — הקורא/ת קבע/ה את הקצב ואנחנו מכבדים את הקביעה.
    pacer = _Pacer(0.0 if injected else delay_s)

    for code in head:
        entry = curriculum_mod.find_course(curr, code) or {}
        fallback_name = str(entry.get("name") or "")
        fallback_credits = entry.get("credits")

        pacer.wait()
        say(f"מביא קורס {code} מהידיעון…")
        try:
            html = fetcher.fetch_course(code)
        except Exception as exc:  # noqa: BLE001 - קורס אחד לא מפיל את השאר
            # תקלת רשת/קורס חסר היא מצב צפוי, לא קריסה: שורת אזהרה בצד השרת
            # והסבר בעברית ללקוח — בלי traceback שנשפך למסך.
            LOG.warning("שליפת %s נכשלה: %s: %s", code, type(exc).__name__, exc)
            name = type(exc).__name__
            reason = (
                f"הידיעון החזיר שנה שגויה עבור {code}."
                if "Year" in name
                else f"לא ניתן היה לשלוף את הקורס {code} מהידיעון ({name})."
            )
            report["failed"].append({"code": code, "reason": reason})
            say(f"שגיאה בקורס {code}: {reason}")
            continue

        mismatch = _page_year_mismatch(html, year_he)
        if mismatch:
            report["failed"].append({"code": code, "reason": mismatch})
            say(f"שגיאה בקורס {code}: {mismatch}")
            continue

        try:
            parsed = parser_mod.parse_course_page(
                html, code, fallback_name=fallback_name, semester=semester or None
            )
        except Exception as exc:  # noqa: BLE001
            LOG.exception("פענוח %s נכשל", code)
            reason = f"לא ניתן היה לפענח את דף הקורס {code} ({type(exc).__name__})."
            report["failed"].append({"code": code, "reason": reason})
            say(f"שגיאה בקורס {code}: {reason}")
            continue

        course = parsed.course
        warnings = [str(w) for w in (parsed.warnings or [])]
        if course is None:
            # GROUND_TRUTH §6: דף תקין בלי קבוצות הוא תשובה ("לא נפתח"), לא תקלה.
            reason = (
                f"הידיעון לא מציג קבוצות לקורס {code} בסמסטר "
                f"{semester or '?'} בשנת {year_he or '?'} — ייתכן שהוא אינו נפתח."
            )
            report["not_offered"].append({"code": code, "reason": reason})
            report["failed"].append({"code": code, "reason": reason})
            say(reason)
            continue

        if not getattr(course, "credits", 0) and fallback_credits:
            course.credits = float(fallback_credits)

        group_count = len(course.groups or [])
        stamp = _now_iso()
        meta = _course_meta(
            fetched_at=stamp,
            attempted_at=stamp,
            last_attempt_at=stamp,
            year=year_he,
            year_gregorian=year_gregorian,
            semester=semester,
            source_url=_course_url(fetcher, code),
            content_sha1=store_mod.content_sha1(html),
            group_count=group_count,
            warnings=warnings,
            ok=True,
        )
        try:
            changes = store.save_course(course, meta) or []
        except Exception as exc:  # noqa: BLE001
            LOG.exception("שמירת %s נכשלה", code)
            reason = f"לא ניתן היה לשמור את הקורס {code} ({type(exc).__name__})."
            report["failed"].append({"code": code, "reason": reason})
            say(f"שגיאה בקורס {code}: {reason}")
            continue

        report["fetched"].append(code)
        report["changes"][code] = [str(c) for c in changes]
        if group_count == 0:
            report["not_offered"].append(
                {
                    "code": code,
                    "reason": (
                        f"הידיעון לא מציג אף קבוצה לקורס {code} בסמסטר "
                        f"{semester or '?'} — ייתכן שהוא אינו נפתח."
                    ),
                }
            )
        say(f"נשמר {code}: {group_count} קבוצות, {len(changes)} שינויים.")

    return report


def fetch_catalog_into_store(
    *,
    year_he: str,
    year_gregorian: str,
    emit: Callable[[str], None] | None = None,
    fetcher: Any = None,
) -> dict[str, Any]:
    """מביא את הקטלוג המלא בבקשה **אחת** ושומר אותו.

    ‏GROUND_TRUTH §9: ``S_LOOK_FOR_NOSE_AB`` מחזיר את כל הקטלוג בבת אחת. אין
    לולאה על האלפבית — זו הייתה 22 בקשות במקום אחת.
    """

    def say(text: str) -> None:
        if emit is not None:
            try:
                emit(str(text))
            except Exception:  # noqa: BLE001
                LOG.exception("כתיבה ליומן נכשלה")

    report: dict[str, Any] = {"ok": False, "count": 0, "error": "", "warnings": []}
    if fetcher is None:
        fetcher, error, _injected = _make_fetcher(year_gregorian=year_gregorian, log=say)
        if fetcher is None:
            report["error"] = error
            say(error)
            return report
        error = _open_fetcher_session(fetcher, year_he)
        if error:
            report["error"] = error
            say(error)
            return report

    grabber = getattr(fetcher, "fetch_catalog", None)
    if not callable(grabber):
        report["error"] = "שליפת הקטלוג אינה נתמכת בשולף הנוכחי."
        say(report["error"])
        return report

    say("מביא את קטלוג הקורסים המלא…")
    try:
        html = grabber()
        catalog, warnings = discovery_mod.parse_catalog(html)
    except Exception as exc:  # noqa: BLE001
        LOG.exception("שליפת הקטלוג נכשלה")
        report["error"] = f"לא ניתן היה להביא את הקטלוג ({type(exc).__name__})."
        say(report["error"])
        return report

    if not catalog:
        report["error"] = "הקטלוג שהתקבל ריק — הנתונים הקיימים נשמרו כמו שהם."
        say(report["error"])
        return report

    try:
        _store().save_catalog(catalog, year_he, year_gregorian)
    except Exception as exc:  # noqa: BLE001
        LOG.exception("שמירת הקטלוג נכשלה")
        report["error"] = f"לא ניתן היה לשמור את הקטלוג ({type(exc).__name__})."
        say(report["error"])
        return report

    report.update({"ok": True, "count": len(catalog), "warnings": [str(w) for w in warnings]})
    say(f"קטלוג: נשמרו {len(catalog)} קורסים.")
    return report


def _details_to_dict(parsed: Any) -> dict[str, Any]:
    """‏``parser.CourseDetails`` → ‏dict, בלי להניח שהוא NamedTuple דווקא."""
    if isinstance(parsed, dict):
        return dict(parsed)
    as_dict = getattr(parsed, "_asdict", None)
    if callable(as_dict):
        with contextlib.suppress(Exception):
            return dict(as_dict())
    if dataclasses.is_dataclass(parsed) and not isinstance(parsed, type):
        with contextlib.suppress(Exception):
            return dataclasses.asdict(parsed)
    fields = (
        "code", "name", "credits", "hours", "weekly_hours",
        "language", "description", "prerequisites", "warnings",
    )
    return {name: getattr(parsed, name) for name in fields if hasattr(parsed, name)}


def _details_payload_is_empty(payload: Any) -> bool:
    """האם הפענוח לא למד **כלום** — דף שגיאה, או קוד שהידיעון אינו מגיש.

    ‏GROUND_TRUTH §6: הידיעון עונה ‏200 גם לקוד שאין לו, עם דף בלי תוכן, וגם
    דף שגיאת ‏ASP.NET חוזר כ-200. ``parse_course_details`` מפענח אותם בלי
    לזרוק (וזה נכון), אבל שמירת התוצאה כהצלחה עם חותמת טרייה מקפיאה את
    הקורס לשבעה ימים: ``details_stale`` מחזיר ‏False, ``has_details`` מחזיר
    ‏True, ואין ניסיון חוזר גם אחרי שהידיעון התאושש.

    ‏0.0 נ"ז או שם ריק כשלעצמם אינם "ריק" — רק היעדר *כל* השדות.
    """
    if not isinstance(payload, dict):
        return True
    for key in ("name", "language", "description"):
        if str(payload.get(key) or "").strip():
            return False
    for key in ("credits", "weekly_hours"):
        if payload.get(key) is not None:
            return False
    if payload.get("hours"):
        return False
    if payload.get("prerequisites"):
        return False
    return True


def _fetch_details_page(fetcher: Any, code: str) -> str:
    """מביא את עמוד ``S_CourseDetails`` — עם סלחנות לחתימות שונות.

    ‏``yedion_http`` נכתב בקובץ של סוכן אחר; חתימה שהתרחבה או הצטמצמה לא
    צריכה להפיל שליפה שכל כולה העשרה.
    """
    grabber = getattr(fetcher, "fetch_details", None)
    if not callable(grabber):
        raise AttributeError("fetch_details")
    for args, kwargs in (
        ((code,), {}),
        ((code,), {"group_id": "0"}),
        ((code,), {"group_id": "0", "kind_code": "1"}),
    ):
        try:
            return str(grabber(*args, **kwargs))
        except TypeError:
            continue
    return str(grabber(code))


def fetch_details_into_store(
    codes: Iterable[str],
    *,
    year_he: str = "",
    year_gregorian: str = "",
    emit: Callable[[str], None] | None = None,
    cap: int = MAX_ONDEMAND_DETAIL_FETCHES,
    delay_s: float = FETCH_DELAY_S,
    fetcher: Any = None,
) -> dict[str, Any]:
    """מביא **פרטי קורס** (‏S_CourseDetails) ושומר אותם. לעולם לא זורק.

    זה מה שהופך את הכלי לרב-מחלקתי: נ"ז, פירוט שעות ותנאי קדם לקורס שאינו
    ב-``curriculum.json`` בכלל. הדף פתוח לקריאה בלי התחברות בדיוק כמו דף
    המערכת (‏GROUND_TRUTH §9).

    נימוס: רק לקורסים שנמסרו (כלומר: שנבחרו בפועל), תקרה לבקשה, השהיה בין
    בקשות, וחלון טריות של שבעה ימים — פרטים כמעט אינם משתנים.

    Returns:
        ``{"supported", "requested", "fetched", "failed", "skipped", "log",
        "error", "cap", "delay_s", "max_age_hours"}``.
    """
    lines: list[str] = []

    def say(text: str) -> None:
        lines.append(str(text))
        if emit is not None:
            try:
                emit(str(text))
            except Exception:  # noqa: BLE001
                LOG.exception("כתיבה ליומן נכשלה")

    wanted = [str(c).strip() for c in codes if str(c or "").strip()]
    report: dict[str, Any] = {
        "supported": True,
        "requested": list(wanted),
        "fetched": [],
        "failed": [],
        "skipped": [],
        "log": lines,
        "error": "",
        "cap": int(cap),
        "delay_s": float(delay_s),
        "max_age_hours": DETAILS_MAX_AGE_HOURS,
    }
    if not wanted:
        return report

    store = _store()
    parse = getattr(parser_mod, "parse_course_details", None)
    saver = getattr(store, "save_details", None)
    if not callable(parse) or not callable(saver):
        report["supported"] = False
        report["error"] = (
            "פענוח או שמירה של פרטי קורס אינם זמינים בגרסה הזו — "
            "הנתונים המוצגים הם מה שכבר שמור."
        )
        report["skipped"] = [{"code": c, "reason": report["error"]} for c in wanted]
        return report

    head, tail = wanted[: max(0, int(cap))], wanted[max(0, int(cap)) :]
    for code in tail:
        report["skipped"].append(
            {
                "code": code,
                "reason": (
                    f"בבקשה אחת נשלפים פרטים של עד {cap} קורסים. "
                    f"הפרטים של {code} יושלמו בפעם הבאה."
                ),
            }
        )
    if not head:
        return report

    owned = fetcher is None
    injected = False
    if owned:
        fetcher, error, injected = _make_fetcher(
            year_gregorian=year_gregorian, log=say, delay_s=delay_s
        )
        if fetcher is None:
            report["error"] = error
            report["skipped"] += [{"code": c, "reason": error} for c in head]
            say(error)
            return report
        error = _open_fetcher_session(fetcher, year_he)
        if error:
            report["error"] = error
            report["skipped"] += [{"code": c, "reason": error} for c in head]
            say(error)
            return report

    if not callable(getattr(fetcher, "fetch_details", None)):
        report["supported"] = False
        report["error"] = (
            "שליפת פרטי קורס אינה נתמכת בשולף הנוכחי — הנתונים המוצגים הם "
            "מה שכבר שמור."
        )
        report["skipped"] += [{"code": c, "reason": report["error"]} for c in head]
        return report

    pacer = _Pacer(0.0 if injected else delay_s)
    for code in head:
        pacer.wait()
        say(f"מביא את פרטי הקורס {code} מהידיעון…")
        try:
            html = _fetch_details_page(fetcher, code)
        except Exception as exc:  # noqa: BLE001 - קורס אחד לא מפיל את השאר
            LOG.warning("שליפת פרטי %s נכשלה: %s: %s", code, type(exc).__name__, exc)
            reason = f"לא ניתן היה לשלוף את פרטי הקורס {code} ({type(exc).__name__})."
            report["failed"].append({"code": code, "reason": reason})
            say(reason)
            continue

        try:
            parsed = parse(html, code)
        except Exception as exc:  # noqa: BLE001
            LOG.exception("פענוח פרטי %s נכשל", code)
            reason = f"לא ניתן היה לפענח את דף הפרטים של {code} ({type(exc).__name__})."
            report["failed"].append({"code": code, "reason": reason})
            say(reason)
            continue

        payload = _details_to_dict(parsed)
        if _details_payload_is_empty(payload):
            # לא שומרים. רשומה ריקה עם חותמת טרייה היא שקר שמחזיק שבוע:
            # היא משתיקה כל ניסיון חוזר ומדווחת ``has_details: true`` על
            # רשומה שאין בה דבר. ``mark_details_failed`` משאיר את מה שהיה
            # שמור, רושם את הסיבה, והרשומה נשארת מיושנת — כלומר תיבדק שוב.
            reason = (
                f"דף הפרטים של {code} חזר ריק (ייתכן שהידיעון אינו מגיש את "
                f"הקוד הזה, או שהוגשה שגיאה). לא נשמר — ייבדק שוב בפעם הבאה."
            )
            marker = getattr(store, "mark_details_failed", None)
            if callable(marker):
                try:
                    marker(code, "דף הפרטים חזר ריק")
                except Exception:  # noqa: BLE001 - סימון כישלון לא מפיל שליפה
                    LOG.exception("סימון כישלון פרטים ל-%s נכשל", code)
            report["failed"].append({"code": code, "reason": reason})
            say(reason)
            continue

        stamp = _now_iso()
        payload.setdefault("code", code)
        # החותמת נשמרת במטא של הרשומה (הארגומנט השלישי) ולא בתוך הפרטים —
        # ``load_details`` מחזיר בדיוק את מה שנשמר, ואסור ללכלך אותו.
        try:
            saver(code, payload, stamp)
        except TypeError:
            try:
                saver(code, payload, fetched_at=stamp)
            except Exception as exc:  # noqa: BLE001
                LOG.exception("שמירת פרטי %s נכשלה", code)
                reason = f"לא ניתן היה לשמור את פרטי הקורס {code} ({type(exc).__name__})."
                report["failed"].append({"code": code, "reason": reason})
                say(reason)
                continue
        except Exception as exc:  # noqa: BLE001
            LOG.exception("שמירת פרטי %s נכשלה", code)
            reason = f"לא ניתן היה לשמור את פרטי הקורס {code} ({type(exc).__name__})."
            report["failed"].append({"code": code, "reason": reason})
            say(reason)
            continue

        report["fetched"].append(code)
        got = credits_text(payload.get("credits"))
        say(f"נשמרו פרטי {code}: {got} נ\"ז.")

    return report


def _details_needing_fetch(
    codes: Iterable[str],
    *,
    max_age_hours: float | None = None,
) -> list[str]:
    """אילו מהקודים חסרים פרטים או שהפרטים שלהם ישנים מ-7 ימים.

    זה הגלגל שמונע הכפלת בקשות: בדרך המהירה (הפרטים טריים) הרשימה ריקה,
    ואז אפילו לא נבנה שולף ולא נפתח סשן.
    """
    if not _details_supported():
        return []
    wanted: list[str] = []
    for raw in codes:
        code = str(raw or "").strip()
        if code and code not in wanted:
            wanted.append(code)
    if not wanted:
        return []
    window = _details_max_age() if max_age_hours is None else float(max_age_hours)

    # ‏``stale_details_codes`` קורא את הקובץ פעם אחת לכל הרשימה במקום פעם לכל
    # קוד — עדיף בהרבה כשנבחרו עשרים קורסים.
    bulk = getattr(_store(), "stale_details_codes", None)
    if callable(bulk):
        try:
            return [str(c) for c in bulk(wanted, window)]
        except Exception:  # noqa: BLE001 - נופלים בחזרה לבדיקה קוד-קוד
            LOG.exception("בדיקת טריות הפרטים בבת אחת נכשלה")
    return [code for code in wanted if _details_stale(code, max_age_hours=window)]


def _details_fetch_supported() -> bool:
    """האם בכלל יש מי שיודע לשלוף פרטים — **בלי לבנות שולף ובלי רשת**.

    זו הבדיקה שמונעת את הנזק הגדול: בלי לוודא מראש, כל בקשה ל-``/api/courses``
    הייתה פותחת סשן מול הידיעון רק כדי לגלות ששליפת פרטים לא ממומשת — כלומר
    מוסיפה שניות למסלול המהיר ובקשה מיותרת לשרת המכללה, בכל פעם מחדש.
    """
    if not callable(getattr(parser_mod, "parse_course_details", None)):
        return False
    if not callable(getattr(_store(), "save_details", None)):
        return False
    from flask import current_app

    injected = current_app.config.get("COURSE_FETCHER")
    if injected is not None:
        if hasattr(injected, "fetch_course"):          # מופע מוכן
            return callable(getattr(injected, "fetch_details", None))
        return True                                    # מפעל — נדע רק אחרי הבנייה
    module = _yedion_module()
    cls = getattr(module, "YedionHTTP", None) if module is not None else None
    return callable(getattr(cls, "fetch_details", None))


def _stale_or_missing(
    codes: Iterable[str],
    problems: list[dict[str, Any]],
    metas: dict[str, store_mod.CourseMeta],
    *,
    year: str,
    max_age_hours: float,
) -> list[str]:
    """אילו מהקודים שווה להביא עכשיו: חסרים, מיושנים, או משנה/סמסטר אחרים.

    זהו גם כלל הנימוס מ-GROUND_TRUTH §9 — מביאים רק מה שבאמת חסר או ישן,
    ולא מרעננים בכל לחיצה את מה שכבר טרי.
    """
    blocked = {
        p["code"]
        for p in problems
        if p.get("kind") in {"missing_data", "semester_mismatch", "no_groups"}
    }
    out: list[str] = []
    for code in codes:
        meta = metas.get(code)
        if code in blocked or meta is None:
            out.append(code)
            continue
        if meta.is_stale(max_age_hours) or not _year_matches(year, meta):
            out.append(code)
    return out



# ===========================================================================
# 7. כותב יחיד ל-data/db, וחותמת זמן
#
# ‏עד לאריזה לאירוח ישבה כאן כל מכונת הגרידה החיה: ``_scrape_state``,
# ‏``_scrape_log``, ``_scrape_thread``, ומעטפת ה-stdout שקלטה את הפלט של
# ‏``refresh.main`` / ``reparse.main`` ליומן שבזיכרון. כולם הוסרו יחד עם
# ‏``POST /api/scrape/start``, ``GET /api/scrape/status`` ו-``POST /api/reparse``.
#
# ‏למה: אלה משתנים גלובליים ברמת המודול, כלומר אחד לכל *תהליך* — ותהליך
# ‏מאורח משרת את כולם בבת אחת. גרידה אחת הייתה מדווחת על עצמה לכל
# ‏הסטודנטים; ``/api/scrape/start`` היה ממסר פתוח, בלי הזדהות ובלי מגבלת
# ‏קצב, אל השרת של המכללה; והריצה עצמה קרתה **בתוך** תהליך ה-web ולא
# ‏בתת-תהליך. ‏HOSTING_NOTES.md §1 שורות 2–4, ו-§4 כלל 5 ("אין משתנים
# ‏גלובליים חדשים ב-api.py — הם פר-תהליך, ותהליך מאורח משרת את כולם").
#
# ‏בניית הקטלוג היא עכשיו עבודת cron נפרדת (``build_catalog.py`` /
# ‏``refresh.py``), והממשק מציג **מתי הקטלוג נבנה** דרך
# ‏``GET /api/catalog/meta`` במקום יומן חי. ‏HOSTING_NOTES.md §3 ו-§4 כלל 2.
#
# ‏מה שנשאר כאן הוא מה ש**אינו** שייך לגרידה ועדיין משרת את השליפה
# ‏על-פי-דרישה (סעיף 6א).
# ===========================================================================
#: כותב אחד בלבד ל-``data/db``. ``Store._atomic_write_text`` מקנה לקובץ הזמני
#: שם לפי **מזהה התהליך** בלבד, ולכן שני כותבים באותו תהליך מתנגשים על אותו
#: ``<path>.<pid>.tmp`` ונופלים ב-WinError 32. הנעילה נלקחת בבקשה שמתחילה את
#: הכתיבה ומשוחררת בסופה.
_db_write_lock = threading.Lock()


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


# ===========================================================================
# 8. עזרי תצוגה
# ===========================================================================
def _semester_label(semester: str, info: dict) -> str:
    """'שנה ג׳ · סמסטר א׳ (חורף)' — התווית שהממשק מציג בשלב 1.

    ‏**בלי שנה התווית נפתחת במספר הסמסטר**: 'סמסטר 4 · סמסטר א׳ (חורף)'.
    תוכנית שנבחרת לפי מועד כניסה אינה שומרת שנת לימודים — למתקבל/ת באביב
    אין סמסטר א' בשנה א', כך שללוח שנה×סמסטר יש משבצת ריקה ומספר השנה הוא
    ניחוש. מה שידוע הוא מספר הסמסטר, והוא מה שהתווית אומרת.
    """
    year = info.get("year")
    term = str(info.get("term") or "")
    year_text = YEAR_LABELS.get(int(year), f"שנה {year}") if isinstance(year, int) else ""
    term_text = TERM_LABELS.get(term, f"סמסטר {term}" if term else "")
    lead = year_text or f"סמסטר {semester}"
    parts = [p for p in (lead, term_text) if p]
    return " · ".join(parts) or f"סמסטר {semester}"


def _gregorian_for(year_he: Any) -> str:
    """'תשפ"ז' → '2027'. לא ידוע → מחרוזת ריקה."""
    return HEBREW_YEAR_TO_GREGORIAN.get(str(year_he or "").strip(), "")


def _hebrew_year_for(gregorian: Any) -> str:
    """'2027' → 'תשפ"ז'. לא ידוע → מחרוזת ריקה.

    מחושב מהמפה שכבר קיימת כאן ולא דרך ``scraper`` — הוא מייבא את Playwright
    בזמן טעינה, ובמסלול הזה אין דפדפן בכלל.
    """
    want = str(gregorian or "").strip()
    for label, greg in HEBREW_YEAR_TO_GREGORIAN.items():
        if greg == want:
            return label
    return ""


def _year_pair(value: Any, fallback: Any = "") -> tuple[str, str]:
    """מקבל שנה בכל אחת משתי הצורות ומחזיר ``(תווית עברית, שנה לועזית)``.

    הלקוח שולח לפעמים ``"2027"`` ולפעמים ``'תשפ"ז'`` — שתיהן לגיטימיות.
    בלי הנרמול הזה, ``year="2027"`` נקרא כתווית עברית לא מוכרת, ``year_gregorian``
    יוצא ריק, **החלפת השנה כלל לא מתבצעת**, והידיעון מחזיר בשקט את השנה
    הקודמת. זה בדיוק הכשל של GROUND_TRUTH §9, רק שהפעם מקורו כאן ולא ברשת.
    """
    raw = str(value or "").strip() or str(fallback or "").strip()
    if not raw:
        return "", ""
    if raw.isdigit() and len(raw) == 4:            # לועזית -> עברית
        return _hebrew_year_for(raw) or "", raw
    return raw, _gregorian_for(raw) or ""          # עברית -> לועזית


def _meta_to_json(meta: store_mod.CourseMeta | None, max_age_hours: float) -> dict[str, Any]:
    """טריות של קורס אחד, בשפה שהממשק יכול להציג ישירות."""
    if meta is None:
        return {
            "known": False,
            "origin": "",
            "fetched_at": "",
            "age_hours": None,
            "age_text": "אין נתונים",
            "freshness_text": "אין נתונים",
            "stale": True,
            "ok": False,
            "semester": "",
            "year": "",
            "group_count": 0,
            "warnings": [],
            "last_error": "",
        }
    age = meta.age_hours()
    return {
        "known": True,
        # ‏"shipped" = הגיע עם הקוד; "db" = נשלף על המכשיר הזה. הלקוח
        # חייב את ההבחנה: רק לשני האחרונים יש חותמת שליפה של המשתמש/ת,
        # ולקטלוג שנשלח יש רק תאריך **בנייה**.
        "origin": _origin_of(meta),
        "fetched_at": meta.fetched_at,
        "age_hours": age,
        "age_text": store_mod.format_hebrew_age(age),
        "freshness_text": meta.freshness_text(),
        "stale": meta.is_stale(max_age_hours),
        "ok": bool(meta.ok),
        "semester": meta.semester,
        "year": meta.year,
        "year_gregorian": meta.year_gregorian,
        "group_count": int(meta.group_count),
        "warnings": list(meta.warnings),
        "last_error": meta.last_error,
    }


def _db_snapshot() -> dict[str, Any]:
    """מצב המסד: מה יש, כמה טרי, ומה דורש רענון."""
    store = _store()
    max_age = float(_config()["max_age_hours"])
    codes = store.codes()
    metas = store.all_meta()
    freshness = store.freshness(max_age_hours=max_age)
    return {
        "codes": codes,
        "count": len(codes),
        "tracked": store.tracked(),
        "stale": list(freshness.get("stale") or []),
        "failed": list(freshness.get("failed") or []),
        # ------------------------------------------------------------------
        # ‏טריות על **כל המסד**. ‏``any_stale``, ‏``age_text`` ו-``newest``
        # אינם נקראים עוד בכותרת, וזו לא הזנחה אלא תיקון של באג.
        #
        # ‏``Store.freshness`` מחשב על כל 572 הרשומות: ‏``age_text`` הוא הגיל
        # של ה**ישנה ביותר** מביניהן, ו-``any_stale`` נכון כשולו אחת מהן
        # מיושנת — ‏566 מתוך 572, כלומר תמיד. הכותרת הציגה את שניהם, ולכן
        # אמרה "הנתונים עודכנו לפני 11 ימים" ליד נקודה כתומה קבועה, בזמן
        # שששת הקורסים שנבחרו נשלפו באותו בוקר. הרשומה הישנה ביותר במסד
        # אינה תשובה לשאלה "כמה עדכני מה שאני רואה".
        #
        # ‏``selectedFreshness()`` ב-``app.js`` מחשב את אותו הדבר מעל
        # ``courses`` שלמטה, מוגבל לקורסים שנבחרו. **אין לחבר את הכותרת
        # חזרה לשדות האלה** — זה מחזיר את הבאג במלואו.
        #
        # הם נשארים כי הם תיאור נכון של המסד, ו-``/api/bootstrap`` הוא
        # ממשק ציבורי. שימו לב שכרגע **אף אחד אינו קורא אותם**: ‏refresh.py
        # מחשב גיל משלו מ-``fetched_at`` ואינו נוגע ב-API, וה-CLI קורא
        # ל-Store ישירות. מחיקתם היא החלטה נפרדת.
        # ------------------------------------------------------------------
        "any_stale": bool(freshness.get("stale")),
        "age_hours": freshness.get("age_hours"),
        "age_text": store_mod.format_hebrew_age(freshness.get("age_hours")),
        "text": freshness.get("text", ""),
        "newest": freshness.get("newest", ""),
        "oldest": freshness.get("oldest", ""),
        "max_age_hours": max_age,
        # מאיפה הנתונים. ‏"shipped" = הכול הגיע עם התוכנה ואיש לא שלף
        # כאן דבר; אז הכותרת מדברת על **תאריך בניית הקטלוג**, שהוא
        # היחיד שידוע. ‏built_at ריק כשאין קטלוג שנשלח.
        #
        # ‏מאז מיזוג "החדש מנצח" (ראו ``Store._load_sections_db``) כל קוד
        # שהקטלוג נושא מקבל ``fetched_at = built_at``, ולכן אחרי
        # ‏``git pull`` ‏``oldest``/``text`` שלמעלה נגזרים מהקטלוג. מה
        # שנשאר מחוץ לזה הוא קוד שהקטלוג **אינו** נושא — קורס שנשלף ידנית,
        # או קורס שהוסר מהקטלוג — ואז ``origin`` הוא "mixed" ו-``oldest``
        # הוא באמת חותמת מקומית ישנה. זה נכון, והכותרת יודעת מה לעשות עם
        # זה: ``selectedFreshness()`` שואלת רק על הקורסים שנבחרו.
        #
        # ‏מקור האמת לטריות הוא ``catalog.meta.json``, ושתי התוויות
        # שהממשק מציג — ‏"הקטלוג נבנה" מכאן, ו-``/api/catalog/meta`` —
        # קוראות אותו, ולכן אינן יכולות לסתור זו את זו.
        "origin": _db_origin(metas),
        "catalog_built_at": _shipped_built_at(),
        "courses": {code: _meta_to_json(metas.get(code), max_age) for code in codes},
    }


def _shipped_built_at() -> str:
    try:
        import shipped_catalog  # type: ignore
    except Exception:  # noqa: BLE001
        return ""
    return shipped_catalog.built_at()


def _shipped_catalog_path() -> str:
    """היכן ‏shipped_catalog מחפש. ‏מוחזר ב-/healthz כי נתיב שגוי הוא
    בדיוק התקלה שהבדיקה הזאת נועדה לתפוס, ובלי זה היא אומרת "ריק" בלי לומר
    "ריק *איפה*"."""
    try:
        import shipped_catalog  # type: ignore
    except Exception:  # noqa: BLE001
        return ""
    return str(getattr(shipped_catalog, "CATALOG_PATH", ""))


def _shipped_meta() -> dict[str, Any]:
    """‏data/catalog/catalog.meta.json כמות שהוא, או ``{}``.

    ‏זה המקור ל-``/api/catalog/meta``: הקובץ שהצינור הלילי כותב, ולא
    ספירה שנגזרת מהמסד. ההבדל חשוב כשהשניים אינם מסכימים — למשל כשמישהו
    שלף קורס בודד למסד המקומי — ואז מה שהכותרת צריכה לומר הוא מתי נבנה
    **הקטלוג**, לא כמה שורות יש במסד.
    """
    try:
        import shipped_catalog  # type: ignore
    except Exception:  # noqa: BLE001
        return {}
    try:
        return shipped_catalog.meta() or {}
    except Exception:  # noqa: BLE001
        LOG.exception("קריאת catalog.meta.json נכשלה")
        return {}


def _db_origin(metas: dict) -> str:
    """‏"shipped" אם אף רשומה לא נשלפה על המכשיר הזה, אחרת "mixed"/"db"."""
    kinds = {_origin_of(m) for m in metas.values()} or {"db"}
    if kinds == {"shipped"}:
        return "shipped"
    return "mixed" if "shipped" in kinds else "db"


def _catalog_snapshot() -> tuple[dict[str, dict], dict[str, Any]]:
    """הקטלוג החי + סיכום קצר עליו."""
    store = _store()
    catalog, meta = store.load_catalog()
    age = store_mod.age_hours_since(meta.get("fetched_at")) if meta else None
    summary = {
        "count": len(catalog),
        "year": meta.get("year", ""),
        "year_gregorian": meta.get("year_gregorian", ""),
        "fetched_at": meta.get("fetched_at", ""),
        "age_hours": age,
        "age_text": store_mod.format_hebrew_age(age),
        "empty": not catalog,
    }
    return catalog, summary


def _timed_by_term() -> dict[str, dict[str, int]]:
    """לכל סמסטר: כמה קבוצות יש בו, וכמה מהן עם מפגש קבוע.

    ‏``timed == 0`` כש-``groups > 0`` פירושו שהידיעון כבר פתח את הסמסטר אבל
    עוד לא פרסם ימים ושעות — הממשק אומר את זה במקום להציג מערכות ריקות.
    נספר מאותו ‏Store שהמנוע בונה ממנו (``_store_for``), ולכן הבנייה הלילית
    שמביאה מועדים משנה את התשובה בלי שום שינוי כאן. קבוצה שהידיעון שייך
    לסמסטר אחר אינה נספרת: רשומה מקומית ישנה אינה הופכת סמסטר ב' ל"מתוזמן".
    """
    out: dict[str, dict[str, int]] = {}
    for term in TERM_LABELS:
        groups = timed = 0
        for course in _store_for(term).load_all().values():
            for group in course.groups:
                if (group.semester or term) != term:
                    continue
                groups += 1
                if group.meetings:
                    timed += 1
        out[term] = {"groups": groups, "timed": timed}
    return out


# ===========================================================================
# 9. ה-Blueprint
# ===========================================================================
bp = Blueprint("api", __name__, url_prefix="/api")


# ---------------------------------------------------------------- bootstrap
@bp.get("/bootstrap")
@_endpoint
def bootstrap():
    """כל מה שהממשק צריך בפתיחה: ברירות מחדל, סמסטרים, טריות, קטלוג, גרידה.

    ‏``curriculum_available`` (וגם ``curriculum.available``) אומר מיד, בצביעה
    הראשונה, אם יש בכלל תוכנית לימודים טעונה. בלעדיו הממשק היה מציג רשימת
    קורסים ריקה לסטודנט/ית שהמסלול שלהם אינו ב-rec.pdf, ורק אחר כך מגלה
    שצריך לעבור לעיון בקטלוג — הבהוב שגם מבלבל וגם נראה כמו תקלה.
    ‏SPEC_MULTIFACULTY §4.
    """
    curr = _curriculum()
    profile = _profile()
    student = profile.get("student") or {}
    prefs = profile.get("preferences") or {}
    # מועד הכניסה של הסטודנט/ית, למסלול שיש לו מועדים. הוא חלק מהזהות
    # בדיוק כמו שנה וסמסטר, ולכן הוא נקרא מהפרופיל ולא מפרמטר.
    my_program = str(student.get("program") or "")
    my_intake = str(student.get("intake") or "")
    has_curriculum = _curriculum_available(curr)

    def semester_rows(source: dict) -> list[dict]:
        rows = []
        for key in sorted((source.get("semesters") or {}).keys(), key=lambda k: (len(k), k)):
            try:
                info = curriculum_mod.semester_info(source, key)
            except curriculum_mod.UnknownSemesterError:  # pragma: no cover
                continue
            courses = curriculum_mod.semester_courses(source, key)
            rows.append(
                {
                    "semester": key,
                    "year": info.get("year"),
                    "term": info.get("term", ""),
                    "year_label": YEAR_LABELS.get(info.get("year"), ""),
                    "term_label": TERM_LABELS.get(str(info.get("term") or ""), ""),
                    "label": _semester_label(key, info),
                    "total": info.get("total") or {},
                    "plus": info.get("plus", ""),
                    "course_count": len(courses),
                    # השנה והסמסטר אינם כתובים באף פרק שנתון — הם נגזרים
                    # ממספר הסמסטר. הדגל הזה קיים כדי שלא נציג נגזרת כעובדה.
                    "year_term_inferred": bool(info.get("year_term_inferred")),
                }
            )
        return rows

    semesters = semester_rows(curr)
    # מיפוי שנה+סמסטר -> מספר סמסטר נעשה בדפדפן לפני כל משיכה, ולכן הוא
    # חייב להכיר את כל המסלולים מראש. מתמטיקה שימושית, למשל, היא תוכנית
    # תלת-שנתית בת שישה סמסטרים, ולוח של שמונה היה שגוי עבורה.
    semesters_by_program = {
        str(data.get("program") or ""): semester_rows(data)
        for data in _curricula().values()
        if data.get("program")
    }
    # מסלול עם מועדי כניסה אינו נכנס למפה שלמעלה: אין לו לוח סמסטרים אחד.
    # ‏הממשק מחליף מועד בלי לבקש ‏bootstrap מחדש, ולכן **שני** הלוחות
    # נשלחים כאן ומי שנבחר נקרא בדפדפן.
    semesters_by_program_intake = {
        str(next(iter(plans.values())).get("program") or ""): {
            intake_id: semester_rows(data) for intake_id, data in plans.items()
        }
        for plans in _curricula_by_intake().values()
        if plans
    }

    selected = [
        str(item.get("code"))
        for item in (profile.get("selected_courses") or [])
        if item.get("code")
    ]

    year_he = str(student.get("academic_year") or "")
    catalog, catalog_summary = _catalog_snapshot()

    defaults = {
        "year_of_study": student.get("year_of_study"),
        "year_label": student.get("year_label", ""),
        "term": student.get("term", ""),
        "term_label": student.get("term_label", ""),
        "semester": str(
            student.get("semester_number") or student.get("curriculum_semester") or ""
        ),
        # שני אלה הם הזהות של מי שלומד/ת בתוכנית שנבחרת לפי מועד כניסה:
        # מועד + מספר סמסטר, בלי שנה ובלי סמסטר קלנדרי. הסמסטר הקלנדרי
        # נגזר מהם ואינו נשמר, כדי שלא יוכל לסתור אותם.
        "intake": my_intake,
        "semester_number": str(student.get("semester_number") or ""),
        "academic_year": year_he,
        "academic_year_gregorian": _gregorian_for(year_he) or str(
            student.get("academic_year_gregorian") or ""
        ),
        "codes": selected,
        "target_days": prefs.get("target_days", scheduler_mod.Preferences().target_days),
        "earliest": prefs.get("earliest"),
        "latest": prefs.get("latest"),
        "forbid_friday": bool(prefs.get("forbid_friday", False)),
        "weights": dict(prefs.get("weights") or scheduler_mod.DEFAULT_WEIGHTS),
        "top_n": DEFAULT_TOP_N,
        "allow_soft_conflicts": bool(prefs.get("allow_soft_conflicts", False)),
        "attendance": dict(prefs.get("attendance") or {}),
        "fetch_missing": True,
    }

    return _ok(
        {
            "profile": {
                "student": student,
                "preferences": prefs,
                "selected_courses": profile.get("selected_courses") or [],
                "total_credits": profile.get("total_credits"),
            },
            "defaults": defaults,
            "semesters": semesters,
            "semesters_by_program": semesters_by_program,
            "semesters_by_program_intake": semesters_by_program_intake,
            "terms": [
                {"term": key, "label": label, "in_curriculum": key in {"א", "ב"}}
                for key, label in TERM_LABELS.items()
            ],
            # ‏{סמסטר: {groups, timed}}. ‏timed=0 עם groups>0 = המועדים עוד לא
            # פורסמו, והממשק מסביר את זה בחלון ובמצב הריק של התוצאות.
            "timed_by_term": _timed_by_term(),
            "years": [{"year": y, "label": label} for y, label in sorted(YEAR_LABELS.items())],
            "summer_note": (
                "בתוכנית הלימודים אין סמסטר קיץ — אפשר לבחור קורסים מהקטלוג החי, "
                "אבל אין רשימת קורסים מומלצת לסמסטר הזה."
            ),
            # שני השדות האלה נמצאים גם ברמה העליונה בכוונה: הממשק בודק אותם
            # לפני שהוא מצייר את שלב 2, ולא צריך לחפור בשביל זה.
            "curriculum_available": has_curriculum,
            "curriculum_absence": _curriculum_absence(my_program, curr, my_intake),
            # מה התוכנית הטעונה מכסה, ומה אפשר לבחור. יש לנו קובץ תוכנית
            # אחד בלבד (הנדסת תוכנה); כל השאר עובדים מול הקטלוג, שהוא ממילא
            # מלא ומכסה את כל המחלקות.
            "curriculum_program": curriculum_program(curr),
            "programs": _program_choices(curr, my_program, my_intake),
            "program": str(curr.get("program", "") or ""),
            "curriculum": {
                "available": has_curriculum,
                "program": curr.get("program", ""),
                "program_en": curr.get("program_en", ""),
                "catalog": curr.get("catalog", ""),
                "degree_credits_required": curr.get("degree_credits_required"),
                "hour_legend": curr.get("hour_legend") or {},
                "course_count": len(curriculum_mod.all_course_codes(curr)) if has_curriculum else 0,
                "semester_count": len(curr.get("semesters") or {}),
                "note": "" if has_curriculum else CURRICULUM_MISSING_NOTE,
            },
            # ‏"local" או ‏"hosted" — איזה משפט תחתית הממשק מציג. ‏wsgi.py קובע
            # אותו בקוד ולא מהסביבה; כל ערך אחר נקרא כ-local.
            "mode": "hosted" if _config().get("mode") == "hosted" else "local",
            "db": _db_snapshot(),
            "catalog": catalog_summary,
            "day_names": {str(k): v for k, v in models.DAY_NAMES_HE.items()},
            "day_letters": {str(k): v for k, v in models.DAY_LETTERS_HE.items()},
            "kind_order": list(models.KIND_ORDER),
            "limits": {
                "max_codes": MAX_CODES,
                "max_top_n": MAX_TOP_N,
                "max_ondemand_fetches": MAX_ONDEMAND_FETCHES,
                "max_ondemand_detail_fetches": MAX_ONDEMAND_DETAIL_FETCHES,
                "fetch_delay_s": FETCH_DELAY_S,
                "browse_limit_default": DEFAULT_BROWSE_LIMIT,
                "browse_limit_max": MAX_BROWSE_LIMIT,
                "details_max_age_hours": DETAILS_MAX_AGE_HOURS,
            },
            "features": {
                # קורס בלי נתונים כבר לא חייב להישאר כזה — הוא נשלף בלחיצה.
                "fetch_on_demand": _network_allowed(),
                "fetch_missing_default": True,
                # חפיפה מכוונת: תלוי במנוע השיבוץ שמותקן בפועל.
                "soft_conflicts": _engine_supports("allow_soft_conflicts"),
                "attendance": _engine_supports("attendance"),
                # ‏GROUND_TRUTH §9: הרענון הרגיל אינו דורש התחברות.
                "refresh_needs_login": False,
                "refresh_mode": "http",
                # תוכנית הלימודים היא העשרה, לא תנאי: בלעדיה עוברים לעיון
                # בקטלוג (‏/api/catalog/browse) והכול ממשיך לעבוד.
                "curriculum_optional": True,
                "catalog_browse": True,
                "course_details": _details_supported(),
            },
        }
    )


# ------------------------------------------------ specialization and route
def _specialization_public(curr: dict | None) -> dict | None:
    """בלוק ``specialization`` של התוכנית, כפי שהממשק צריך אותו בשלב 1.

    רק מה שמצייר את התיבות: האפשרויות, הסמסטר שממנו בוחרים, שורת המועד
    האחרון, המסלולים ותנאיהם, וההתמחות המשנית. הציטוטים נשארים בקובץ.
    """
    spec = (curr or {}).get("specialization")
    if not isinstance(spec, dict) or not spec.get("options"):
        return None
    deadline = spec.get("deadline") or {}
    secondary = spec.get("secondary") or None
    return {
        "options": [str(o) for o in spec["options"]],
        "choose_from_semester": int(spec.get("choose_from_semester") or 0),
        "deadline": str(deadline.get("text") or "") if isinstance(deadline, dict) else "",
        "routes": [
            {
                "id": str(group.get("id") or ""),
                "applies_to": {
                    "specialization": [
                        str(x) for x in (group.get("applies_to") or {}).get("specialization", [])
                    ]
                },
                "from_semester": int(group.get("from_semester") or 0),
                "options": [str(o.get("route") or "") for o in group.get("options") or []],
            }
            for group in spec.get("routes") or []
        ],
        "secondary": (
            {
                "from_semester": int(secondary.get("from_semester") or 0),
                "when_route": [str(x) for x in secondary.get("when_route") or []],
            }
            if isinstance(secondary, dict)
            else None
        ),
    }


def _track_tokens(track: Any) -> list[str]:
    """‏``"תכן הנדסי מחקרי / תכן הנדסי בתעשייה"`` — שורה אחת של שני מסלולים."""
    return [t.strip() for t in str(track or "").split(" / ") if t.strip()]


def _track_choice(
    curr: dict, sem: str, specialization: str, route: str
) -> tuple[str, str, set[str], set[str], list[dict]]:
    """מה שנבחר בשלב 1 ותקף לסמסטר ``sem``, ומה שהוא מוסיף לרשימה.

    Returns:
        ‏``(התמחות, מסלול, כל ההתמחויות, כל המסלולים, שורות מסלול לסמסטר)``.
        בחירה שאינה אחת האפשרויות, או שלפני הסמסטר שממנו בוחרים, נחשבת
        "לא נבחר" — בדיוק כמו היום.
    """
    spec = curr.get("specialization") or {}
    if not isinstance(spec, dict):
        return "", "", set(), set(), []
    number = int(sem) if str(sem).isdigit() else 0
    options = {str(o) for o in spec.get("options") or []}
    start = int(spec.get("choose_from_semester") or 0)
    chosen_spec = specialization if specialization in options and number >= start > 0 else ""

    chosen_route = ""
    route_names: set[str] = set()
    rows: list[dict] = []
    for group in spec.get("routes") or []:
        names = [str(o.get("route") or "") for o in group.get("options") or []]
        route_names.update(names)
        wanted = (group.get("applies_to") or {}).get("specialization") or []
        applies = number >= int(group.get("from_semester") or 0) > 0 and (
            not wanted or chosen_spec in wanted
        )
        if not applies:
            continue
        if route in names:
            chosen_route = route
        for option in group.get("options") or []:
            name = str(option.get("route") or "")
            if chosen_route and name != chosen_route:
                continue
            for course in option.get("courses") or []:
                # רק קורס שהקובץ אומר באיזה סמסטר הוא — אין ניחוש.
                if int(course.get("semester") or 0) != number:
                    continue
                rows.append(
                    {
                        "code": str(course.get("code") or ""),
                        "credits": course.get("credits"),
                        "he": 0,
                        "te": 0,
                        "ma": 0,
                        "pr": 0,
                        "prereq": [],
                        "track": name,
                        "note": "",
                    }
                )
    return chosen_spec, chosen_route, options, route_names, rows


def _apply_track_choice(
    curr: dict, sem: str, entries: list[dict], specialization: str, route: str
) -> list[tuple[dict, bool]]:
    """שורות הסמסטר אחרי ההתמחות והמסלול שנבחרו: ``[(שורה, של הבחירה?)]``.

    שורה של התמחות או מסלול **אחרים** יורדת. שורה של הבחירה נשארת ומסומנת,
    ושורה שהממד שלה עוד לא נבחר נשארת כפי שהיא היום: מוצגת ולא מומלצת.
    """
    chosen_spec, chosen_route, spec_names, route_names, extra = _track_choice(
        curr, sem, specialization, route
    )
    present = {str(e.get("code") or "") for e in entries}
    out: list[tuple[dict, bool]] = []
    for entry in list(entries) + [r for r in extra if r["code"] not in present]:
        tokens = _track_tokens(entry.get("track"))
        if not tokens:
            out.append((entry, False))
            continue
        if all(t in spec_names for t in tokens):
            chosen = chosen_spec
        elif all(t in route_names for t in tokens):
            chosen = chosen_route
        else:
            chosen = ""
        if not chosen:
            out.append((entry, False))
        elif chosen in tokens:
            out.append((entry, True))
        # אחרת: של התמחות או מסלול אחרים — לא מומלץ, ולכן לא ברשימה.
    return out


# ------------------------------------------------------- semester courses
@bp.get("/semester/<sem>/courses")
@_endpoint
def semester_courses(sem: str):
    """קורסי הסמסטר מתוך ``curriculum.json``, עם 'מוצע השנה' ו'יש נתונים'.

    ‏**חוסר בתוכנית אינו שגיאה.** סמסטר שהתוכנית לא מספקת לו קורסים —
    בין אם אין תוכנית טעונה בכלל ובין אם היא ריקה לסמסטר הזה — מחזיר ‏200
    עם רשימה ריקה, ``curriculum_available: false`` והערה בעברית. הממשק
    נשען בדיוק על הדגל הזה כדי לעבור לעיון בקטלוג (‏/api/catalog/browse),
    ולכן ‏4xx כאן היה הופך "אין לי תוכנית" ל"הכלי לא עובד".
    ‏SPEC_MULTIFACULTY §4.

    קוד סמסטר שאינו קיים בתוכנית *טעונה* נשאר ‏404 — זו טעות בבקשה, לא
    היעדר תוכנית.
    """
    # התוכנית של המסלול שנבחר, לא תוכנית ברירת המחדל: בלי זה סטודנט/ית מכל
    # מחלקה אחרת היה/תה מקבל/ת כאן קורסי הנדסת תוכנה כאילו הם המסלול שלו/ה.
    program = request.args.get("program", "")
    # מועד הכניסה נקרא רק למסלול שיש לו מועדים. בלעדיו אין תוכנית אחת
    # להחזיר, והתשובה היא "צריך לבחור מועד" ולא "אין תוכנית".
    intake = request.args.get("intake", "")
    # ההתמחות והמסלול משלב 1. בלעדיהם התשובה זהה לזו שלפניהם.
    specialization = str(request.args.get("specialization", "") or "").strip()
    route = str(request.args.get("route", "") or "").strip()
    curr = _curriculum(program, intake)
    has_curriculum = _curriculum_available(curr, program)
    info: dict[str, Any] = {}
    entries: list[dict[str, Any]] = []
    if has_curriculum:
        try:
            entries = curriculum_mod.semester_courses(curr, sem)
            info = curriculum_mod.semester_info(curr, sem)
        except curriculum_mod.UnknownSemesterError as exc:
            raise ApiError(
                404, str(exc).split("(")[0].strip(), f"unknown semester {sem!r}"
            ) from exc

    catalog, catalog_summary = _catalog_snapshot()
    offered = discovery_mod.offered_codes(catalog)
    store = _store()
    have_data = set(store.codes())

    # ‏"מחליף את …" בכרטיס: מטבלת ההחלפות הרשמית של התוכנית, כשיש כזאת.
    # ‏``name`` שם הוא "<חדש> מחליף <ישן>", ולכן השם הישן הוא מה שאחרי "מחליף".
    replaces: dict[str, list[tuple[str, str]]] = {}
    for rep in curr.get("replacement_courses") or []:
        old_name = str(rep.get("name") or "").partition(" מחליף ")[2].strip()
        replaces.setdefault(str(rep.get("new") or ""), []).append(
            (str(rep.get("old") or ""), old_name)
        )

    chosen_rows: set[int] = set()
    if specialization or route:
        picked = _apply_track_choice(curr, str(sem), entries, specialization, route)
        entries = [entry for entry, _ in picked]
        chosen_rows = {id(entry) for entry, mine in picked if mine}

    courses: list[dict[str, Any]] = []
    credit_values: list[Any] = []
    for entry in entries:
        raw_code = entry.get("code")
        code = str(raw_code).strip() if raw_code else ""
        facts = course_facts(code, entry=entry) if code else None
        credits = facts["credits"] if facts else _known_credits(entry.get("credits"))
        credit_values.append(credits)

        name = entry.get("name", "")
        if not name and code:
            # ‏שורת מסלול מהבלוק ``specialization``: יש לה קוד, לא שם.
            name = _restored_name(code, "") or str((catalog.get(code) or {}).get("name", ""))
        item: dict[str, Any] = {
            "code": code or None,
            "name": name,
            # ‏None ולא ‏0.0 — הממשק מצייר "—" ולא מספר שאיש לא אמר.
            "credits": credits,
            "credits_source": facts["credits_source"] if facts else CREDITS_SOURCE_UNKNOWN,
            "credits_text": credits_text(credits),
            "he": entry.get("he", 0),
            "te": entry.get("te", 0),
            "ma": entry.get("ma", 0),
            "pr": entry.get("pr", 0),
            "prereq": [str(p) for p in (entry.get("prereq") or [])],
            "prereq_source": facts["prereq_source"] if facts else CREDITS_SOURCE_UNKNOWN,
            "tied_with": [],
            "note": entry.get("note", ""),
            "cond": entry.get("cond", ""),
            "group": entry.get("group", ""),
            # ‏חלופות הדדיות בתוכנית. שתי השורות האלה קיימות כדי שהממשק יידע
            # אילו קורסים *אסור* לסמן אוטומטית: קורס השמה נקבע לפי ציון
            # פסיכומטרי/יע"ל, ומסלול הפיזיקה נקבע לפי פטור. סימון כולם יחד
            # היה מרכיב מערכת שאיש לא אמור ללמוד.
            # ‏אזהרה: אין להסיק חלופיות מ-``group`` או מ-``cond``. ‏11069
            # (אנגלית טכנית) הוא ``group: "english"`` עם ``cond``, והוא קורס
            # חובה גמור — כלל שנשען עליהם היה מבטל אותו בטעות.
            "placement": bool(entry.get("placement", False)),
            "physics_track": str(entry.get("physics_track") or ""),
            # מסלול התמחות. מחלקות אחדות מפצלות חלק מהסמסטרים לפי מסלול,
            # והכלי אינו יודע באיזה מסלול הסטודנט/ית — באזרחית הוא בכלל
            # נקבע לפי ציונים. ריק = קורס ליבה משותף לכולם.
            "track": str(entry.get("track") or ""),
            # ‏True = הקורס שייך להתמחות או למסלול שנבחרו בשלב 1, ולכן הוא
            # מומלץ כמו קורס ליבה. בלי בחירה — תמיד False.
            "track_chosen": id(entry) in chosen_rows,
            "replaces": [
                {"code": old, "name": old_name}
                for old, old_name in replaces.get(code, [])
                if old
            ],
            "curriculum_semester": str(sem),
            "in_curriculum": True,
            "selectable": bool(code),
            "offered": False,
            "has_data": False,
        }

        if code:
            item["prereq"] = list(facts["prereq"]) if facts else item["prereq"]
            item["tied_with"] = list(facts["tied_with"]) if facts else []
            item["offered"] = code in offered
            item["has_data"] = code in have_data
            item["catalog_name"] = str((catalog.get(code) or {}).get("name", ""))
            if item["tied_with"] and not item["note"]:
                item["note"] = (
                    "קורס צמוד — חובה לקחת אותו יחד עם "
                    + ", ".join(item["tied_with"])
                    + " באותו סמסטר."
                )
            if not item["offered"]:
                item["unselectable_reason"] = ""  # מוצע/לא-מוצע אינו חוסם בחירה
        else:
            item["unselectable_reason"] = (
                "אין לקורס הזה קוד קבוע בתוכנית (קורס כללי / ספורט) — "
                "יש לבחור אותו ישירות בידיעון."
            )

        courses.append(item)

    chosen_spec, chosen_route = _track_choice(curr, str(sem), specialization, route)[:2]
    slot_choice = {"specialization": chosen_spec, "route": chosen_route}

    summary = credits_summary(credit_values)
    if not has_curriculum:
        note = CURRICULUM_MISSING_NOTE
    elif not courses:
        note = CURRICULUM_EMPTY_SEMESTER_NOTE
    else:
        note = ""

    return _ok(
        {
            "semester": str(sem),
            "info": {
                "year": info.get("year"),
                "term": info.get("term", ""),
                "label": _semester_label(str(sem), info) if info else f"סמסטר {sem}",
                "total": info.get("total") or {},
                "plus": info.get("plus", ""),
                # השנה והסמסטר אינם כתובים באף פרק שנתון — הם נגזרים ממספר
                # הסמסטר, וזה מה שהדגל אומר. אין להציג נגזרת כעובדה.
                "year_term_inferred": bool(info.get("year_term_inferred")),
                # האם הנ"ז שחילצנו שווה לסה"כ שהשנתון עצמו מדפיס. ‏False
                # אינו "תקלה" אלא "אל תסמכו על הרשימה הזאת בלי לבדוק" —
                # ולפעמים המסמך עצמו הוא שאינו מסתדר.
                "reconciles": info.get("reconciles"),
                "semester_note": str(info.get("note") or ""),
                "printed_total_credits": info.get("printed_total_credits"),
            },
            # ‏משבצות בחירה / כללי / ספורט לסמסטר הזה (``semester_slots``).
            "semester_notes": _semester_notes(curr, str(sem), slot_choice),
            # אזהרות ברמת התוכנית כולה, מקובץ התוכנית של המחלקה.
            "program_warnings": [str(w) for w in (curr.get("warnings") or [])],
            "cohort_year": str(curr.get("cohort_year") or ""),
            "courses": courses,
            "credits_total": summary["total"],
            "credits_summary": summary,
            "credits_unknown": summary["unknown"],
            "count": len(courses),
            # הדגל שהממשק נשען עליו כדי לעבור לעיון בקטלוג. ריק = אין על מה
            # להישען כאן, ולא "משהו נשבר".
            "curriculum_available": bool(courses),
            "curriculum_loaded": has_curriculum,
            "curriculum_absence": _curriculum_absence(program, curr, intake),
            "program": str(curr.get("program", "") or ""),
            "intake": str(curr.get("intake", "") or ""),
            "note": note,
            "fallback": {
                "endpoint": "/api/catalog/browse",
                "catalog_count": catalog_summary.get("count", 0),
            },
        }
    )


# --------------------------------------------------------- catalog search
def _catalog_tag(in_curriculum: bool, semester: Any, cluster: Any) -> str:
    """התווית הקצרה שמופיעה ליד תוצאת חיפוש/עיון."""
    if in_curriculum and semester:
        return f"[בתוכנית-סמסטר {semester}]"
    if in_curriculum and cluster:
        return f"[אשכול בחירה: {cluster}]"
    if in_curriculum:
        return "[בתוכנית]"
    return "[מחוץ לתוכנית]"


def _catalog_entry_json(
    code: str,
    name: str,
    *,
    info: dict[str, Any] | None = None,
    have_data: set[str] | None = None,
    offered: set[str] | None = None,
    details: Any = None,
    own: dict | None = None,
) -> dict[str, Any]:
    """שורת קטלוג אחת, זהה בחיפוש ובעיון — כולל נ"ז כנות ומקורן."""
    info = info or {}
    facts = course_facts(code, details=details, own=own)
    in_curriculum = bool(info.get("in_curriculum", facts["in_curriculum"]))
    if "in_curriculum" in info:
        # ‏השורה סומנה מול התוכנית של הסטודנט/ית. הסמסטר והאשכול באים
        # ממנה בלבד: ``course_facts`` קורא את תוכנית ברירת המחדל, ולכן
        # קורס שאינו בתוכנית של תעשייה וניהול היה מקבל ממנו "סמסטר 3" של
        # הנדסת תוכנה.
        semester = info.get("curriculum_semester")
        cluster = info.get("cluster")
    else:
        semester = facts["curriculum_semester"]
        cluster = facts["cluster"]
    return {
        "code": code,
        "name": _restored_name(code, name) or facts["name"],
        "in_curriculum": in_curriculum,
        "curriculum_semester": semester,
        "cluster": cluster,
        # ‏None כשלא ידוע. אף פעם לא 0.0.
        "credits": facts["credits"],
        "credits_source": facts["credits_source"],
        "credits_text": facts["credits_text"],
        "tied_with": list(info.get("tied_with") or facts["tied_with"]),
        "prereq": list(info.get("prereq") or facts["prereq"]),
        "prereq_source": facts["prereq_source"],
        "language": facts["language"],
        "has_details": facts["details_available"],
        "has_data": code in (have_data or set()),
        "offered": (code in offered) if offered is not None else None,
        "tag": _catalog_tag(in_curriculum, semester, cluster),
        # ‏המסלולים שתוכנית הלימודים שלהם כוללת את הקורס, בשמות של שלב 1.
        # ריק = אף תוכנית שיש לנו אינה כוללת אותו.
        "programs": list(_course_programs().get(code, ())),
    }


def _plan_args() -> tuple[str, str]:
    """‏``program`` ו-``intake`` מהבקשה — אותם פרמטרים ש-``/api/semester`` מקבל."""
    return (
        str(request.args.get("program", "") or "").strip(),
        str(request.args.get("intake", "") or "").strip(),
    )


def _plan_codes(curr: dict | None) -> set[str]:
    """כל הקודים שהתוכנית מחשיבה "בתוכנית" — בדיוק כמו ``annotate_with_curriculum``."""
    if not curr:
        return set()
    codes = {
        curriculum_mod._norm_code(entry.get("code"))  # noqa: SLF001
        for _source, entry in curriculum_mod.iter_all_courses(curr)
    }
    codes.discard("")
    return codes


#: ‏הספרה הראשונה, ומה שלפניה — ‏``/^\D*?\d+/`` של ``baseCourseName`` ב-app.js.
#: ‏``\d`` של JS הוא 0–9 בלבד, ולכן ‏[0-9] ולא ‏``\d`` של פייתון.
_BASE_NUMBERED = re.compile(r"[^0-9]*?[0-9]+")
_BASE_DEPT_TAG = re.compile(r"[A-Z]{1,3}")
_BASE_STAGE = re.compile(r"[א-ט]'")


def base_course_name(name: Any) -> str:
    """השם הבסיסי של קורס — עותק מדויק של ``baseCourseName`` ב-app.js.

    ‏"פיזיקה 2ב", "פיזיקה 2 IE", "פיזיקה 2 מכ'" ו"פיזיקה 2 אז'" הם כולם
    ‏"פיזיקה 2": עם מספר — עד סוף המספר הראשון. בלי מספר — בלי מילים אחרונות
    שהן תג מחלקה (‏"ל'", ‏"IE"); ‏"א'"..."ט'" אינם תג אלא חלק מהשם.

    ‏**שני העותקים חייבים להישאר זהים**: הממשק אומר "בתוכנית שלך: …" בחיפוש
    לפי הכלל ב-JS, ו-``/api/solve`` מציע החלפה לפי הכלל הזה.
    ‏``tests/test_base_course_name_parity.py`` מריץ את שניהם על אותם שמות.
    """
    s = str(name) if name is not None else ""
    s = re.sub(r"[׳’‘]", "'", s)
    s = re.sub(r"[״“”]", '"', s)
    s = re.sub(r"\s+", " ", s).strip()
    numbered = _BASE_NUMBERED.match(s)
    if numbered:
        return numbered.group(0).strip()
    words = s.split(" ")
    while len(words) > 1:
        last = words[-1]
        tag = bool(_BASE_DEPT_TAG.fullmatch(last)) or (
            last.endswith("'") and not _BASE_STAGE.fullmatch(last)
        )
        if not tag:
            break
        words.pop()
    return " ".join(words)


#: ‏"הנדסת ביוטכנולוגיה" ⇐ "ביוטכנולוגיה" — ‏``OWNER_SHORT_PREFIX`` ב-app.js.
_OWNER_SHORT_PREFIX = re.compile(r"^הנדסת\s+")

#: ‏"אין מערכת": כמה הצעות לכל היותר. הקופסה היא שורת כותרת ועד שלוש שורות.
MAX_INFEASIBLE_ADVICE = 3


def _plan_swaps(
    built: list, program: str, intake: str
) -> tuple[list[dict[str, Any]], set[str]]:
    """קורסים שנבחרו מחוץ לתוכנית, כשבתוכנית יש קורס באותו שם בסיסי.

    המקרה (2026-11-09): סטודנט/ית מתעשייה וניהול בחרו ‏11026 ‏פיזיקה 2ב — של
    ביוטכנולוגיה — במקום ‏11210 ‏פיזיקה 2 IE שלהם. ההרצאה היחידה של ‏11026
    חופפת להרצאה היחידה של ‏51132, ולכן לא נמצאה מערכת; ההסבר נקב בזוג
    המתנגש, אבל לא אמר שהקורס בכלל אינו שלהם.

    ‏"בתוכנית" הוא ``_plan_codes`` (כמו תג "בתוכנית" בחיפוש), והבעלים הם
    ‏``_course_programs`` — כך ההחלפה אינה סותרת את מה שהחיפוש הראה. בלי
    מסלול, או במסלול "אחר", אין מול מה להשוות.

    מחזירה (החלפות, קודי התוכנית).
    """
    if not program or program.casefold() == OTHER_PROGRAM:
        return [], set()
    curr = _curriculum(program, intake)
    plan = _plan_codes(curr)
    if not plan:
        return [], plan

    twins: dict[str, list[dict[str, Any]]] = {}
    seen: set[str] = set()
    for _source, entry in curriculum_mod.iter_all_courses(curr):
        code = curriculum_mod._norm_code(entry.get("code"))  # noqa: SLF001
        name = str(entry.get("name") or "").strip()
        if not code or not name or code in seen:
            continue
        seen.add(code)
        twins.setdefault(base_course_name(name), []).append(
            {"code": code, "name": name, "credits": entry.get("credits")}
        )

    selected = {c.code for c in built}
    mine = _program_label(program)
    swaps: list[dict[str, Any]] = []
    for course in built:
        if course.code in plan:
            continue
        base = base_course_name(course.name)
        options = [t for t in twins.get(base, ()) if t["code"] not in selected]
        if not base or not options:
            continue
        target = options[0]
        owners = [
            _OWNER_SHORT_PREFIX.sub("", label)
            for label in _course_programs().get(course.code, ())
            if label != mine
        ]
        params = {
            "code": course.code,
            "name": course.name,
            "toName": target["name"],
            "to": target["code"],
        }
        text = (
            strings_mod.fmt("server.infeasible.swap", owners=", ".join(owners), **params)
            if owners
            else strings_mod.fmt("server.infeasible.swapNoOwner", **params)
        )
        swaps.append(
            {
                "from": course.code,
                "from_name": course.name,
                "from_credits": course.credits,
                "from_programs": owners,
                "to": target["code"],
                "to_name": target["name"],
                "to_credits": target["credits"],
                "text": text,
            }
        )
    return swaps, plan


def _infeasible_advice(
    built: list, prefs: Any, program: str, intake: str
) -> tuple[list[str], list[dict[str, Any]]]:
    """ההצעות של "אין מערכת": לכל היותר שלוש, המעשית ביותר ראשונה.

    הסדר:
        1. החלפה לקורס מהתוכנית (``_plan_swaps``) — קודם לכול: זו טעות בבחירה,
           לא אילוץ שצריך לוותר עליו.
        2. הרחבת חלון השעות, חלון חסום, יום שישי — כמו ב-``relax_advice``.
        3. ויתור על קורס. **לא** על קורס מהתוכנית שכל מה שחוסם אותו הוא קורס
           מחוץ לתוכנית שיש לו תחליף: ההחלפה פותרת את זה בלי לוותר על כלום.
           ויתור על הקורס שמחוץ לתוכנית נשאר, כאפשרות משנית.
        4. חפיפה מכוונת — אחרונה: הסטודנט/ית בחרו שלא לאפשר חפיפות.

    ‏מחזירה (נוסחים, החלפות). ‏``kind`` של כל הצעה נכתב ליומן בלבד.
    """
    advice = scheduler_mod.relax_advice(built, prefs)
    swaps, plan = _plan_swaps(built, program, intake)
    swappable = {s["from"] for s in swaps}

    def solved_by_swap(tip: dict[str, Any]) -> bool:
        blockers = set(tip.get("blocked_with") or ())
        return bool(
            swappable
            and tip["kind"] in ("drop", "drop_tied")
            and set(tip.get("codes") or ()) <= plan
            and not tip.get("wiped")
            and blockers
            and blockers <= swappable
        )

    drops = ("drop", "drop_tied", "only_drop")
    ordered = (
        [{"kind": "swap", "text": s["text"]} for s in swaps]
        + [t for t in advice if t["kind"] not in drops and t["kind"] != "overlap"]
        + [t for t in advice if t["kind"] in drops and not solved_by_swap(t)]
        + [t for t in advice if t["kind"] == "overlap"]
    )[:MAX_INFEASIBLE_ADVICE]
    LOG.info(
        "/api/solve: no schedule — advice %s, swaps %s, held back %s",
        [t["kind"] for t in ordered],
        [f"{s['from']}->{s['to']}" for s in swaps],
        [t["codes"] for t in advice if solved_by_swap(t)],
    )
    return [t["text"] for t in ordered], swaps


@bp.get("/catalog/search")
@_endpoint
def catalog_search():
    """חיפוש בקטלוג החי — כך מוסיפים קורס חוזר או קורס מחוץ לתוכנית.

    ‏``program`` ו-``intake`` הם המסלול של הסטודנט/ית. "בתוכנית" נקבע מול
    התוכנית **שלו/ה**: בלעדיהם כל חיפוש סומן מול תוכנית ברירת המחדל (הנדסת
    תוכנה), וסטודנט/ית מתעשייה וניהול ראו את ‏11210 — הפיזיקה שלהם — כ"מחוץ
    לתוכנית". בלי ``program`` ההתנהגות הקודמת נשמרת בדיוק, כולל הסדר.

    ‏עם ``program``, קורסים מהתוכנית עולים לראש — אחרי התאמה מדויקת לקוד,
    שתמיד ראשונה — וזה קורה **לפני** החיתוך ל-``limit``: אחרת קורס מהתוכנית
    שדורג במקום ה-26 היה נחתך בדיוק כשהוא התשובה.
    """
    query = str(request.args.get("q", "") or "").strip()
    limit = _as_int(request.args.get("limit"), field="limit", default=20, low=1, high=200)
    program, intake = _plan_args()

    store = _store()
    curr = _curriculum(program, intake)
    if program:
        mine = _plan_codes(curr)
        exact = query.replace(" ", "")
        # ‏מיון יציב: בתוך כל קבוצה נשמר הדירוג של ``search_catalog``.
        hits = sorted(
            store.search_catalog(query, limit=0),
            key=lambda hit: (hit[0] != exact, hit[0] not in mine),
        )[:limit]
    else:
        hits = store.search_catalog(query, limit=limit)
    if not hits:
        return _ok({"query": query, "limit": limit, "results": [], "count": 0})

    have_data = set(store.codes())
    raw = {code: {"name": name} for code, name in hits}
    annotated = discovery_mod.annotate_with_curriculum(raw, curr)

    results = [
        _catalog_entry_json(
            code, name, info=annotated.get(code) or {}, have_data=have_data,
            own=curr if program else None,
        )
        for code, name in hits  # סדר הדירוג של search_catalog נשמר
    ]

    return _ok({"query": query, "limit": limit, "results": results, "count": len(results)})


# --------------------------------------------------------- catalog browse
def _norm_browse(text: Any) -> str:
    """נרמול להשוואה: רווח קשיח, גרש/גרשיים עבריים ומרכאות מסולסלות.

    בלי זה חיפוש ``מתמטיקה ב'`` לא היה מוצא קורס שנכתב בידיעון עם ``ב׳`` —
    בדיוק כמו ב-``store.search_catalog``.
    """
    value = str(text or "").replace(" ", " ")
    for src, dst in (("׳", "'"), ("״", '"'), ("’", "'"), ("‘", "'"), ("“", '"'), ("”", '"')):
        value = value.replace(src, dst)
    return re.sub(r"\s+", " ", value).strip().lower()


def _browse_sort_key(code: str) -> tuple[int, int, str]:
    """מיון לפי קוד: מספרי כשאפשר, אחרת אלפביתי — תמיד יציב."""
    text = str(code or "")
    if text.isdigit():
        return (0, int(text), text)
    return (1, 0, text)


@bp.get("/catalog/browse")
@_endpoint
def catalog_browse():
    """עיון בקטלוג המלא — הדרך של מי שהתוכנית שלהם אינה ב-rec.pdf.

    ‏SPEC_MULTIFACULTY §4: ‏86% מהקטלוג אינם ב-``curriculum.json``, ולכן שלב
    ‏2 חייב מקור שני. שלושה אופנים, כולם אופציונליים ומצטברים:

    * ``prefix`` — קידומת קוד (‏"110" → 11001, 11002 …). כך סטודנטים חושבים:
      טווח קודים הוא בפועל שם המחלקה.
    * ``q`` — תת-מחרוזת בשם (עברית) או בקוד.
    * ``limit`` + ``offset`` — דפדוף, עם תקרה קשיחה של ‏200 שורות לבקשה.

    בלי שני הראשונים מוחזר ראש הקטלוג לפי קוד — עיון הוא בדיוק המצב שבו
    עוד אין מה להקליד.
    """
    prefix = str(request.args.get("prefix", "") or "").strip()
    if prefix and not prefix.isdigit():
        raise ApiError(
            400,
            "קידומת קוד חייבת להיות ספרות בלבד (למשל 110 או 617).",
            f"bad prefix {prefix!r}",
        )
    if len(prefix) > 7:
        raise ApiError(
            400, "קידומת קוד ארוכה מדי — קוד קורס הוא עד 7 ספרות.", f"long prefix {prefix!r}"
        )

    query = str(request.args.get("q", "") or "").strip()
    limit = _as_int(
        request.args.get("limit"),
        field="limit",
        default=DEFAULT_BROWSE_LIMIT,
        low=1,
        high=MAX_BROWSE_LIMIT,
    )
    offset = _as_int(request.args.get("offset"), field="offset", default=0, low=0, high=100000)

    catalog, catalog_summary = _catalog_snapshot()
    store = _store()
    # ‏"בתוכנית" מול המסלול של הסטודנט/ית, כמו ב-``/api/catalog/search``.
    # הסדר כאן נשאר לפי קוד: זה עיון בטווח קודים, ודפדוף לפי ``offset``
    # נשען על סדר קבוע.
    curr = _curriculum(*_plan_args())
    own = _own_plan(*_plan_args())
    needle = _norm_browse(query)
    needle_nospace = needle.replace(" ", "")

    matched: list[tuple[str, str]] = []
    for raw_code, raw_info in catalog.items():
        code = str(raw_code).strip()
        if not code:
            continue
        name = str(raw_info.get("name", "")) if isinstance(raw_info, dict) else str(raw_info or "")
        if prefix and not code.startswith(prefix):
            continue
        if needle:
            code_n = _norm_browse(code)
            if needle not in _norm_browse(name) and not code_n.startswith(needle_nospace):
                continue
        matched.append((code, name))

    matched.sort(key=lambda pair: _browse_sort_key(pair[0]))
    total = len(matched)
    page = matched[offset : offset + limit]

    have_data = set(store.codes())
    offered = discovery_mod.offered_codes(catalog)
    annotated = discovery_mod.annotate_with_curriculum(
        {code: {"name": name} for code, name in page}, curr
    )
    results = [
        _catalog_entry_json(
            code,
            name,
            info=annotated.get(code) or {},
            have_data=have_data,
            offered=offered,
            own=own,
        )
        for code, name in page
    ]

    if not catalog:
        note = (
            "הקטלוג אינו טעון, ולכן רשימת הקורסים המלאה אינה זמינה כרגע."
        )
    elif not results:
        note = "לא נמצאו קורסים שמתאימים לחיפוש הזה בקטלוג."
    elif not _curriculum_available(curr):
        note = CURRICULUM_MISSING_NOTE
    else:
        note = ""

    return _ok(
        {
            "prefix": prefix,
            "query": query,
            "limit": limit,
            "offset": offset,
            "results": results,
            "count": len(results),
            "total": total,
            "has_more": offset + len(results) < total,
            "next_offset": (offset + len(results)) if offset + len(results) < total else None,
            "curriculum_available": _curriculum_available(curr),
            "note": note,
            "catalog": catalog_summary,
        }
    )


# ---------------------------------------------------------------- courses
def _ondemand_fetch(
    codes: list[str],
    problems: list[dict[str, Any]],
    metas: dict[str, store_mod.CourseMeta],
    *,
    semester: str,
    year: str,
    year_gregorian: str,
    enabled: bool,
    max_age_hours: float,
) -> dict[str, Any]:
    """מביא עכשיו את מה שחסר או מיושן — או מסביר בעברית למה לא.

    זו התשובה לשאלה "למה יש קורסים שכתוב עליהם שאין נתונים במסד?": מאז
    ‏GROUND_TRUTH §9 השליפה אינה דורשת התחברות, ולכן "אין נתונים" הפסיק להיות
    גזר דין. כל מה שכאן הוא **שמירות**: מכסה, השהיה, כותב יחיד, ובלי רשת
    כשאסור. כישלון של קורס אחד אף פעם לא מפיל את הבקשה.

    בנוסף למערכת עצמה נשלפים כאן גם **פרטי הקורס** (נ"ז, שעות, תנאי קדם)
    כשהם חסרים או ישנים משבעה ימים — ורק לקורסים שנבחרו בפועל, אף פעם לא
    לכל הקטלוג. בדרך המקובלת (פרטים טריים) לא נשלחת אף בקשה נוספת, ולכן
    המסלול המהיר נשאר מהיר. ‏SPEC_MULTIFACULTY §3+§5.
    """
    report: dict[str, Any] = {
        "enabled": bool(enabled),
        "requested": [],
        "fetched": [],
        "failed": [],
        "skipped": [],
        "changes": {},
        "not_offered": [],
        "log": [],
        "error": "",
        "cap": MAX_ONDEMAND_FETCHES,
        "delay_s": FETCH_DELAY_S,
        "details": {
            "enabled": bool(enabled),
            "supported": _details_fetch_supported(),
            "requested": [],
            "fetched": [],
            "failed": [],
            "skipped": [],
            "log": [],
            "error": "",
            "cap": MAX_ONDEMAND_DETAIL_FETCHES,
            "delay_s": FETCH_DELAY_S,
            "max_age_hours": DETAILS_MAX_AGE_HOURS,
        },
    }
    wanted = _stale_or_missing(
        codes, problems, metas, year=year, max_age_hours=max_age_hours
    )
    # פרטים נשלפים רק לקורסים שנבחרו, ורק כשהם באמת ישנים (7 ימים) — וגם
    # רק אם יש בכלל מי שיודע לשלוף אותם, אחרת פותחים סשן לחינם בכל בקשה.
    details_wanted = (
        _details_needing_fetch(codes) if report["details"]["supported"] else []
    )
    report["requested"] = wanted
    report["details"]["requested"] = details_wanted
    if not wanted and not details_wanted:
        return report

    def skip_all(reason: str) -> dict[str, Any]:
        report["skipped"] = [{"code": code, "reason": reason} for code in wanted]
        report["details"]["skipped"] = [
            {"code": code, "reason": reason} for code in details_wanted
        ]
        return report

    if not enabled:
        return skip_all(
            "שליפה מהידיעון לא התבקשה בבקשה הזו (fetch_missing=false). "
            "הנתונים שמוצגים הם מה ששמור במסד."
        )
    if not _network_allowed():
        return skip_all(
            "הנתונים מוגשים מהקטלוג כפי שנבנה, בלי פנייה לידיעון."
        )
    # כותב יחיד ל-data/db — ראו ‏_db_write_lock.
    if not _db_write_lock.acquire(blocking=False):
        return skip_all(
            "פעולה אחרת כותבת כרגע לנתונים. אפשר לנסות שוב בעוד רגע."
        )
    try:
        result: dict[str, Any] = {}
        if wanted:
            result = fetch_courses_into_store(
                wanted,
                semester=semester,
                year_he=year,
                year_gregorian=year_gregorian,
                cap=MAX_ONDEMAND_FETCHES,
                delay_s=FETCH_DELAY_S,
            )
        details_result: dict[str, Any] = {}
        if details_wanted:
            details_result = fetch_details_into_store(
                details_wanted,
                year_he=year,
                year_gregorian=year_gregorian,
                cap=MAX_ONDEMAND_DETAIL_FETCHES,
                delay_s=FETCH_DELAY_S,
            )
    finally:
        _db_write_lock.release()

    for key in ("fetched", "failed", "skipped", "changes", "not_offered", "log", "error"):
        report[key] = result.get(key, report[key])
    for key in ("supported", "fetched", "failed", "skipped", "log", "error"):
        if key in details_result:
            report["details"][key] = details_result[key]
    if details_result.get("fetched"):
        # הפרטים שנשמרו זה עתה חייבים להיקרא מחדש באותה בקשה, אחרת התשובה
        # תציג "—" עבור נ"ז שכבר יושבות במסד.
        _request_cache().pop("details_bulk", None)
        _request_cache().pop("details_one", None)
    return report


@bp.post("/courses")
@_endpoint
def courses():
    """נתוני הקבוצות המלאים לקורסים שנבחרו, כולל טריות וקורסים שאינם נפתחים.

    ``fetch_missing`` (ברירת מחדל ``true``): קוד שאין לו נתונים שמורים, או
    שהנתונים שלו מיושנים, נשלף מהידיעון עכשיו — בלי התחברות — נשמר, ומוחזר
    באותה תשובה. לכל קורס מוחזר ``source``: ``"db"`` / ``"fetched"`` /
    ``"unavailable"``, ולכישלון תמיד יש סיבה בעברית.
    """
    body = _read_body(required=True)
    codes = _clean_codes(body.get("codes"), field="codes")
    _assert_known_codes(codes)
    profile_student = _profile().get("student") or {}
    semester = str(body.get("semester") or profile_student.get("term") or "")
    year, year_gregorian = _year_pair(
        body.get("year"), profile_student.get("academic_year")
    )
    if body.get("year_gregorian"):
        year_gregorian = str(body["year_gregorian"]).strip()
    fetch_missing = _as_bool(body.get("fetch_missing"), True)
    max_age = float(_config()["max_age_hours"])
    # המסלול קובע את השם המוצג (``_build_courses``) ואת הנ"ז; בלעדיו — שם
    # הידיעון, ונ"ז לפי תוכנית ברירת המחדל.
    program = str(body.get("program") or "").strip()
    intake = str(body.get("intake") or "").strip()
    own = _own_plan(program, intake)

    built, problems, metas = _build_courses(
        codes, semester=semester, year=year, program=program, intake=intake
    )

    fetch_report = _ondemand_fetch(
        codes,
        problems,
        metas,
        semester=semester,
        year=year,
        year_gregorian=year_gregorian,
        enabled=fetch_missing,
        max_age_hours=max_age,
    )
    if fetch_report["fetched"]:
        # נטענים מחדש מהמסד כדי שכל הקורסים ייבנו בדיוק באותו מסלול אחד.
        built, problems, metas = _build_courses(
        codes, semester=semester, year=year, program=program, intake=intake
    )

    fetched_ok = set(fetch_report["fetched"])
    # שתי מפות ולא אחת. ``failed`` הוא כישלון של הקוד הזה ("הידיעון לא מציג
    # קבוצות"), ולכן הוא **מסביר** את הבעיה ועדיף על הנוסח הכללי של
    # ``_build_courses``. ``skipped`` אינו הסבר בכלל: כשאין רשת
    # (``allow_network=False`` — המצב המאורח) ``skip_all`` תולה את אותו
    # משפט אחד על כל קוד שהתבקש, וכשהוא נכתב לתוך ``reason`` הוא **מחק** את
    # הסיבה האמיתית. כך קורס שפשוט לא נפתח בסמסטר הזה הוצג כאילו הבעיה היא
    # שלא פנינו לידיעון — ועם כפתור "ניסיון חוזר" שאין מאחוריו רשת.
    failed_reasons: dict[str, str] = {}
    for item in fetch_report["failed"]:
        failed_reasons.setdefault(str(item.get("code")), str(item.get("reason") or ""))
    skipped_reasons: dict[str, str] = {}
    for item in fetch_report["skipped"]:
        skipped_reasons.setdefault(str(item.get("code")), str(item.get("reason") or ""))

    sources: dict[str, str] = {}
    for problem in problems:
        code = str(problem.get("code"))
        problem["source"] = "fetched" if code in fetched_ok else "unavailable"
        sources[code] = problem["source"]
        # ``fetch_reason`` נשאר לשקיפות בשני המקרים; ``reason`` מוחלף רק
        # כשבאמת ניסינו והקורס נכשל.
        failure = failed_reasons.get(code)
        context = failure or skipped_reasons.get(code)
        if context:
            problem["fetch_reason"] = context
        if failure:
            problem["reason"] = failure

    payload: list[dict[str, Any]] = []
    credit_values: list[Any] = []
    # קריאה אחת לכל הרשימה, לא אחת לכל קורס — אחרי השליפה, כדי שמה שנשלף
    # עכשיו כבר ייחשב טרי.
    stale_details = set(_details_needing_fetch(codes))
    for course in built:
        meta = metas.get(course.code)
        # שלושה מקורות: נשלף עכשיו / נשלף כאן בעבר / הגיע עם הקוד.
        # אחרי ``meta``, לא לפניו — אחרת נקרא כאן ה-meta של הקורס הקודם.
        sources[course.code] = (
            "fetched" if course.code in fetched_ok else _origin_of(meta)
        )
        warnings: list[str] = []
        if not _year_matches(year, meta):
            warnings.append(
                strings_mod.fmt(
                    "server.course.yearMismatch",
                    stored=meta.year or "?",
                    wanted=year,
                )
            )
        meta_json = _meta_to_json(meta, max_age)
        if meta_json["stale"]:
            warnings.append(
                strings_mod.fmt(
                    "server.course.staleWarning", age=meta_json["age_text"]
                )
            )
        facts = course_facts(
            course.code, course=course, stale=course.code in stale_details, own=own
        )
        credit_values.append(facts["credits"])
        if facts["credits"] is None:
            warnings.append(
                "נקודות הזכות של הקורס אינן ידועות — הוא אינו בתוכנית הלימודים "
                "ופרטיו טרם נשלפו מהידיעון."
            )
        payload.append(
            course_to_json(
                course,
                {
                    "offered": True,
                    # שלושה מקורות, לא שניים: "fetched" — נשלף עכשיו;
                    # "db" — המשתמש/ת שלפו קודם; "shipped" — הגיע עם הקוד.
                    # ההבחנה אינה קוסמטית: רק ל-"db" ול-"fetched" יש
                    # חותמת שליפה אמיתית, ועליה נשען כל נוסח הטריות.
                    "source": sources.get(course.code, _origin_of(meta)),
                    "freshness": meta_json,
                    "warnings": warnings,
                    # נ"ז ותנאי קדם לפי סדר ההכרעה היחיד — עם המקור, כדי
                    # שהממשק יוכל לומר את האמת ולא לנחש.
                    "credits": facts["credits"],
                    "credits_source": facts["credits_source"],
                    "credits_text": facts["credits_text"],
                    "prereq": facts["prereq"],
                    "prereq_source": facts["prereq_source"],
                    "prereq_detail": facts["prereq_detail"],
                    "in_curriculum": facts["in_curriculum"],
                    "cluster": facts["cluster"],
                    "hours": facts["hours"],
                    "weekly_hours": facts["weekly_hours"],
                    "language": facts["language"],
                    "has_details": facts["details_available"],
                    "details_stale": facts["details_stale"],
                    "curriculum_semester": (
                        curriculum_mod.find_course_source(_curriculum(), course.code) or ""
                    ).replace("semester:", ""),
                },
            )
        )

    # קורסים שלא נבנו (אין נתונים שמורים, אין קבוצות, סמסטר אחר) חייבים
    # להיספר גם הם: 251100 ו-41942 שוות ‏3 נ"ז כל אחת בתוכנית, ובלי השורה
    # הזו בחירה בשתיהן הייתה מחזירה ‏"0" עם ``complete: true`` — בדיוק הסך
    # השקט ש-SPEC_MULTIFACULTY §3 אוסר, רק הפוך: אפס במקום מקף.
    for problem in problems:
        credit_values.append(
            course_facts(str(problem.get("code") or ""), own=own)["credits"]
        )

    summary = credits_summary(credit_values)
    return _ok(
        {
            "semester": semester,
            "year": year,
            "codes": codes,
            "courses": payload,
            "not_offered": problems,
            # סכום של הידוע בלבד; ``credits_summary`` אומר כמה לא ידוע.
            "credits_total": summary["total"],
            "credits_summary": summary,
            "credits_unknown": summary["unknown"],
            "credits_complete": summary["complete"],
            "credits_text": summary["text"],
            "curriculum_available": _curriculum_available(),
            "count": len(payload),
            "sources": sources,
            "fetch": fetch_report,
            "fetch_missing": fetch_missing,
            # ברירות הנוכחות, כדי שהממשק יוכל להציג "כך כתוב בידיעון".
            "attendance": attendance_info(built),
        }
    )


# ------------------------------------------------ electives (lists and rules)
#: סוגי החוקים שאפשר לספור מול הבחירה הנוכחית, ומה סופרים בהם. ‏``text``
#: אינו ברשימה: הוא מוצג כלשונו, בלי מספר.
_COUNTABLE_RULES = {
    "min_courses": "courses",
    "min_total_courses": "courses",
    "exact_courses": "courses",
    "mutually_exclusive": "courses",
    "only_one_counts": "courses",
    "min_credits": "credits",
    "max_credits": "credits",
}


def _rule_applies(rule: dict, choice: dict[str, str]) -> bool:
    """‏``applies_to`` ריק = כל הסטודנטים. אחרת כל ממד חייב להתאים לבחירה."""
    for key, wanted in (rule.get("applies_to") or {}).items():
        if not wanted:
            continue
        if choice.get(key, "") not in [str(w) for w in wanted]:
            return False
    return True


def _elective_chapter(program: str) -> dict:
    """הרשומה של התוכנית ב-``data/curricula.json`` (רשימות הבחירה)."""
    try:
        from shnaton import load_curricula

        all_programs = load_curricula(str(PROJECT_ROOT / "data" / "curricula.json"))
    except Exception:  # noqa: BLE001 - היעדר הקובץ אינו תקלה
        return {}

    def norm(text: Any) -> str:
        return re.sub(r"[\s\"'׳״-]", "", str(text or ""))

    chapter = all_programs.get(program)
    if chapter is None:
        for name, entry in all_programs.items():
            if norm(name) == norm(program):
                return entry or {}
    return chapter or {}


def _rule_rows(
    rule: dict, lists: dict[str, dict], curr: dict, choice: dict[str, str]
) -> dict[str, Any]:
    """‏{קוד: נ"ז} — השורות שהחוק סופר, כמו המונה ב-tests/test_program_rules.py.

    ‏``where`` מסנן לפי שדה ברשימה (תחום חומרה/תוכנה בחשמל);
    ‏``cluster_rows_from`` מוסיף שורות 251xxx לפי עמודת האשכול שלהן;
    ‏``include_track_mandatory`` מוסיף את קורסי החובה של ההתמחות שנבחרה
    מכל סמסטרי התוכנית ("חובה+בחירה+העשרה" במכונות).
    """
    rows: dict[str, Any] = {}
    where = rule.get("where") or {}
    names = [str(n) for n in rule.get("lists") or []]
    for name in names:
        for course in (lists.get(name) or {}).get("courses") or []:
            if all(course.get(k) == v for k, v in where.items()):
                rows[str(course.get("code"))] = course.get("credits")
    source = rule.get("cluster_rows_from")
    if source:
        for course in (lists.get(source) or {}).get("courses") or []:
            if course.get("cluster") in names:
                rows[str(course.get("code"))] = course.get("credits")
    for code in rule.get("codes") or []:
        rows.setdefault(str(code), None)
    if rule.get("include_track_mandatory") and choice.get("specialization"):
        for sem in (curr.get("semesters") or {}).values():
            entries = sem.get("courses", []) if isinstance(sem, dict) else sem or []
            for entry in entries:
                if entry.get("code") and choice["specialization"] in _track_tokens(entry.get("track")):
                    rows[str(entry["code"])] = entry.get("credits")
    return rows


def _pill(rule: dict) -> dict | None:
    """המספר של חוק שחל על רשימה אחת בדיוק, כגלולה על תיבת האשכול."""
    kind = rule.get("type")
    if kind in ("min_courses", "min_total_courses", "min_credits"):
        return {"type": kind, "n": rule.get("min"), "approximate": bool(rule.get("approximate"))}
    if kind == "exact_courses":
        return {"type": kind, "n": rule.get("count"), "approximate": False}
    if kind == "max_credits":
        return {"type": kind, "n": rule.get("max"), "approximate": False}
    return None


@bp.get("/program/electives")
@_endpoint
def program_electives():
    """דרישות הבחירה של התוכנית: החוקים ורשימות הבחירה, לפי ההתמחות.

    ‏**שני מקורות, ולכל אחד תפקיד.** החוקים (``elective_rules``) יושבים בקובץ
    התוכנית של המחלקה, כל אחד עם מקורו בשנתון. הרשימות שהם מצביעים עליהן
    (``elective_lists``) יושבות ב-``data/curricula.json``, ו-``specializations``
    שם אומר אילו מהן שייכות לכל התמחות. השדות הישנים ``clusters``/``tracks``
    אינם נקראים יותר.

    ‏``specialization``, ``route`` ו-``secondary`` הם הבחירה משלב 1. חוק
    שממד שלו לא נבחר אינו חל, ולכן אינו מוצג. בתוכנית שיש לה רשימות לפי
    התמחות ועוד לא נבחרה אחת, ``needs_specialization`` אומר זאת.

    ‏**אין כאן מצב "הושלם".** האפליקציה אינה יודעת מה נלמד בסמסטרים
    קודמים; ‏``rows`` מאפשר לממשק לספור את הבחירה הנוכחית בלבד.

    מתמטיקה שימושית: ל-``curricula.json`` אין רשימות שלה (עשר שורות לא
    זוהו), ולכן ארבעת התחומים שהוקלדו לקובץ התוכנית מוצגים כתיבות, בלי
    גלולות — אף חוק אינו סופר אותם.
    """
    program = str(request.args.get("program", "")).strip()
    if not program:
        raise ApiError(400, "חסר שם תוכנית.", "program is required")
    intake = str(request.args.get("intake", "")).strip()
    choice = {
        "specialization": str(request.args.get("specialization", "") or "").strip(),
        "route": str(request.args.get("route", "") or "").strip(),
        "secondary_specialization": str(request.args.get("secondary", "") or "").strip(),
    }

    curr = _curriculum(program, intake)
    if not isinstance(curr, dict) or not curr:
        return {
            "ok": True,
            "program": program,
            "available": False,
            "reason": (
                "יש לבחור מועד כניסה כדי לראות את קורסי הבחירה."
                if _program_intakes(program) and not intake
                else "אין תוכנית לימודים לתוכנית הזאת."
            ),
        }

    chapter = _elective_chapter(str(curr.get("program") or program))
    lists: dict[str, dict] = chapter.get("elective_lists") or {}
    by_spec: dict[str, list[str]] = chapter.get("specializations") or {}
    spec_block = curr.get("specialization") or {}
    options = (
        [str(o) for o in spec_block.get("options") or []] if isinstance(spec_block, dict) else []
    )
    for key in ("specialization", "secondary_specialization"):
        if choice[key] not in options:
            choice[key] = ""

    # ‏הרשימות שמוצגות כתיבות: של ההתמחות (והמשנית), או כולן בתוכנית בלי
    # ‏התמחויות. בלי בחירה בתוכנית עם התמחויות — אין רשימה לנחש.
    if by_spec:
        keys: list[str] = []
        for spec in (choice["specialization"], choice["secondary_specialization"]):
            for key in by_spec.get(spec, []) if spec else []:
                if key not in keys:
                    keys.append(key)
    else:
        keys = list(lists.keys())

    rules_in = (curr.get("elective_rules") or {}).get("rules") or []
    applicable = [r for r in rules_in if _rule_applies(r, choice)]

    # ‏"קורס שנספר להתמחות אינו נספר שוב" (חשמל): השורות של חוקי ההתמחות
    # ‏הראשית והמשנית שחלים יורדות מחוקי מקצועות הבחירה הנוספים.
    spec_codes: set[str] = set()
    for rule in applicable:
        scope = rule.get("applies_to") or {}
        if (scope.get("specialization") or scope.get("secondary_specialization")) and rule.get(
            "type"
        ) in ("min_credits", "min_courses"):
            spec_codes.update(_rule_rows(rule, lists, curr, choice))

    rules_out: list[dict] = []
    pills: dict[str, list[dict]] = {}
    rule_clusters: list[tuple[str, dict, dict]] = []
    for rule in applicable:
        kind = str(rule.get("type") or "")
        unit = _COUNTABLE_RULES.get(kind, "")
        rows = _rule_rows(rule, lists, curr, choice) if unit else {}
        if rule.get("not_counted_again"):
            rows = {c: v for c, v in rows.items() if c not in spec_codes}
        source = rule.get("source") or {}
        rules_out.append(
            {
                "id": str(rule.get("id") or ""),
                "type": kind,
                "text": str(rule.get("text") or ""),
                "countable": bool(unit),
                "unit": unit,
                "rows": rows,
                "count_one_of": [[str(c) for c in g] for g in rule.get("count_one_of") or []],
                # ‏הרשימות שהחוק מדבר עליהן, והאם הוא על חלק מרשימה (``where``):
                # ‏חוק הרכב ("מתוכם לפחות 3 מתחום החומרה") מוצג תחת הרשימה שלו.
                "lists": [str(n) for n in rule.get("lists") or []],
                "partial": bool(rule.get("where")),
                "codes": [str(c) for c in rule.get("codes") or []],
                # ‏חוק מילולי מוצג רק כשהנתונים אומרים זאת (DESIGN.md, "Which
                # rules are shown"): מההרכב וההגבלות, לא סכומי התואר.
                "show": bool(rule.get("show")),
                # ‏שורה אחת על כרטיס של קורס מסוים (‏51170: "לאחוזון 80…").
                "course_notes": {
                    str(c): str(n) for c, n in (rule.get("course_notes") or {}).items()
                },
                "notes": [str(n) for n in rule.get("notes") or []],
                "source": {
                    "pdf": str(source.get("pdf") or ""),
                    "page": source.get("page"),
                    "quote": str(source.get("quote") or ""),
                },
            }
        )
        names = rule.get("lists") or []
        pill = _pill(rule)
        if pill and rule.get("count_one_of"):
            pill["count_one_of"] = [[str(c) for c in g] for g in rule["count_one_of"]]
        if pill and len(names) == 1 and not rule.get("where") and not rule.get("codes"):
            pills.setdefault(str(names[0]), []).append(pill)
        # ‏קבוצה שקיימת רק בחוק (רשימת הבחירה המחייבת בתעשייה): ‏``cluster_title``
        # ‏הופך את רשימת ה-``codes`` שלו לתיבה משלה, עם הגלולה של החוק.
        if pill and rule.get("cluster_title") and rule.get("codes"):
            rule_clusters.append((str(rule["cluster_title"]), rule, pill))

    # ‏עם התמחות משנית אותה כותרת ("קורסי ליבה בהתמחות") מופיעה פעמיים;
    # ‏המפתח המלא נושא גם את שם ההתמחות.
    both = bool(choice["specialization"] and choice["secondary_specialization"])
    clusters: list[dict] = []
    for key in keys:
        entry = lists.get(key) or {}
        clusters.append(
            {
                "key": key,
                "title": key if both else str(entry.get("title") or key),
                "pills": pills.get(key, []),
                "courses": [
                    {
                        "code": str(c.get("code") or ""),
                        "name": str(c.get("name") or ""),
                        "credits": c.get("credits"),
                    }
                    for c in entry.get("courses") or []
                ],
            }
        )
    if not lists and isinstance(curr.get("elective_clusters"), dict):
        for name, courses in curr["elective_clusters"].items():
            clusters.append(
                {
                    "key": str(name),
                    "title": str(name),
                    "pills": [],
                    "courses": [
                        {
                            "code": str(c.get("code") or ""),
                            "name": str(c.get("name") or ""),
                            "credits": c.get("credits"),
                            "note": str(c.get("note") or ""),
                        }
                        for c in courses or []
                    ],
                }
            )

    if rule_clusters:
        known: dict[str, dict] = {}
        for entry in lists.values():
            for c in entry.get("courses") or []:
                known.setdefault(str(c.get("code") or ""), c)
        catalog, _summary = _catalog_snapshot()
        for title, rule, pill in rule_clusters:
            courses = []
            for code in [str(c) for c in rule["codes"]]:
                row = known.get(code) or {}
                name = str(row.get("name") or "") or _restored_name(
                    code, str((catalog.get(code) or {}).get("name", ""))
                )
                courses.append({"code": code, "name": name, "credits": row.get("credits")})
            clusters.append({"key": title, "title": title, "pills": [pill], "courses": courses})

    needs_spec = bool(by_spec) and not choice["specialization"]
    year = curr.get("cohort_year") or chapter.get("year")
    return {
        "ok": True,
        "program": str(curr.get("program") or program),
        "available": bool(rules_out or clusters or needs_spec),
        "needs_specialization": needs_spec,
        "intake": intake,
        "year": year,
        "year_text": year or "שנה לא צוינה במסמך",
        "rules": rules_out,
        "clusters": clusters,
        # ‏מה שהשנתון עצמו אומר על רשימת הבחירה; לא ``warnings``.
        "notes": _curriculum_notes(program, intake),
    }


def _semester_notes(curr: dict, sem: str, choice: dict[str, str]) -> dict[str, list]:
    """‏``semester_slots`` לסמסטר ``sem``: מה התוכנית משבצת בו, ומה "בכל סמסטר".

    ‏``placed`` — משבצות שהתוכנית שמה בסמסטר הזה (פתק זהב אחד בממשק).
    ‏``anywhere`` — סוגים שהתוכנית אומרת עליהם "בכל סמסטר", עם הציטוט, רק
    כשאינם משובצים כאן. ‏``not_stated``/``not_placed`` אינם נאמרים כלל.
    """
    number = int(sem) if str(sem).isdigit() else 0
    placed: list[dict] = []
    anywhere: list[dict] = []
    if not number:
        return {"placed": placed, "anywhere": anywhere}
    for slot in curr.get("semester_slots") or []:
        if not _rule_applies(slot, choice):
            continue
        kind = str(slot.get("kind") or "")
        if number in (slot.get("semesters") or []):
            placed.append(
                {
                    "kind": kind,
                    "label": str(slot.get("label") or ""),
                    "note": str(slot.get("note") or ""),
                }
            )
        elif slot.get("any_semester"):
            source = slot.get("source") or {}
            anywhere.append({"kind": kind, "quote": str(source.get("quote") or "")})
    here = {p["kind"] for p in placed}
    return {"placed": placed, "anywhere": [a for a in anywhere if a["kind"] not in here]}


# ------------------------------------------------------------------ solve
@bp.post("/solve")
@_endpoint
def solve():
    """‏``/api/solve`` כולו, בתוך מגבלת זמן אחת (``SOLVE_DEADLINE_S``).

    ‏המגבלה משותפת לכל השלבים — ספירה, מערכות, viability, ויתורים — ולכן
    הבקשה כולה נגמרת לפני ה-timeout של gunicorn, ולא כל שלב לחוד.
    """
    with scheduler_mod.time_budget(SOLVE_DEADLINE_S):
        return _solve_request()


def _solve_request():
    """הלב: פותר, סופר, ומחשב viability לכל קבוצה של כל קורס נבחר.

    ‏``attendance`` (‏{קוד: {סוג רכיב: האם נדרשת נוכחות}}) ו-
    ``allow_soft_conflicts`` מאפשרים חפיפה מכוונת: בבראודה הרצאה רבות אינן
    מחייבות נוכחות, ובמיוחד בקורס חוזר — ואז שווה לפעמים להירשם לשתי קבוצות
    שמתנגשות, ללכת לאחת, ולסיים את השבוע מוקדם יותר. חסר = "נוכחות חובה",
    כלומר בלי לשלוח כלום ההתנהגות זהה לחלוטין לקודמת.

    ‏**חישוב ה-viability משתמש באותן העדפות בדיוק**, ולכן קבוצה שאפשרית רק
    בזכות חפיפה מכוונת מסומנת כאפשרית כשהחפיפות מאושרות — ורק אז.
    """
    body = _read_body(required=True)
    codes = _clean_codes(body.get("codes"), field="codes")
    # קוד שאינו קיים בשום מקום נפסל כאן, לפני הכול: מערכת שנבנתה בלי קורס
    # שביקשו — בלי לומר מילה — היא בדיוק סוג השקט שהאפליקציה נועדה למנוע.
    _assert_known_codes(codes)
    profile_student = _profile().get("student") or {}
    semester = str(body.get("semester") or profile_student.get("term") or "")
    year = str(body.get("year") or profile_student.get("academic_year") or "")

    target_days = _as_int(body.get("target_days"), field="target_days", default=4, low=1, high=6)
    top_n = _as_int(body.get("top_n"), field="top_n", default=DEFAULT_TOP_N, low=1, high=MAX_TOP_N)
    earliest = _as_minutes(body.get("earliest"), field="earliest", default=0)
    latest = _as_minutes(body.get("latest"), field="latest", default=MINUTES_IN_DAY)
    if earliest >= latest:
        raise ApiError(
            400,
            "השעה המאוחרת ביותר חייבת להיות אחרי השעה המוקדמת ביותר.",
            f"earliest={earliest} >= latest={latest}",
        )

    attendance_request = _clean_attendance(body.get("attendance"))
    # ברירת מחדל True: הסימון של חובת הנוכחות הוא הפקד היחיד שקובע.
    allow_soft_conflicts = _as_bool(body.get("allow_soft_conflicts"), True)
    prefs, unsupported_prefs = _make_preferences(
        target_days=target_days,
        preferred_lecturers=_clean_ranked(body.get("ranked")),
        blocked_windows=_clean_blocked(body.get("blocked")),
        earliest=earliest,
        latest=latest,
        weights=_clean_weights(body.get("weights")),
        forbid_friday=_as_bool(body.get("forbid_friday"), False),
        attendance=attendance_request,
        allow_soft_conflicts=allow_soft_conflicts,
    )
    attendance_supported = not unsupported_prefs
    attendance_note = ""
    if unsupported_prefs:
        # לא משתיקים: אם המנוע עוד לא מכיר את החפיפות המכוונות, עדיף לומר את
        # זה מפורשות מאשר להחזיר מערכת שנראית כאילו ההגדרה נלקחה בחשבון.
        LOG.warning("scheduler.Preferences אינו תומך ב: %s", ", ".join(unsupported_prefs))
        attendance_note = (
            "מנוע השיבוץ בגרסה הזו עדיין אינו תומך בחפיפות מכוונות, ולכן כל "
            "התנגשות בזמן נחשבה חוסמת."
        )
        allow_soft_conflicts = False

    # ── 1. הקורסים: deepcopy, tied_with, נ"ז ──
    program = str(body.get("program") or "").strip()
    intake = str(body.get("intake") or "").strip()
    built, problems, _metas = _build_courses(
        codes,
        semester=semester,
        year=year,
        program=program,
        intake=intake,
    )
    # רק נ"ז ידועות נסכמות, וכמה לא ידועות נאמר במפורש (SPEC_MULTIFACULTY §3).
    # נספרים **כל** הקודים שנבחרו, גם אלה שאין להם נתונים שמורים: אחרת בחירה
    # שכולה קורסים בלי מערכת שמורה חוזרת כ-"0" עם ``complete: true``, כלומר
    # אפס שמתחזה לתשובה שלמה. הסכום אינו תלוי בנעיצות, ולכן הוא נחשב כאן —
    # לפני היציאה המוקדמת, שאחרת הייתה מחזירה אפס קשיח.
    own = _own_plan(program, intake)
    solve_credits = credits_summary(
        [course_facts(c.code, course=c, own=own)["credits"] for c in built]
        + [course_facts(str(p.get("code") or ""), own=own)["credits"] for p in problems]
    )
    base_common: dict[str, Any] = {
        "codes": codes,
        "semester": semester,
        "year": year,
        "target_days": target_days,
        "not_offered": problems,
        "schedules": [],
        "viability": {},
        "feasible_count": 0,
        "min_days": None,
        # ‏N של "הוספת יום" (שלב 5א למטה).
        "first_choices_days": None,
        "target_reachable": False,
        "reasons": [],
        "suggestions": [],
        # ‏"אין מערכת" עם קורס מחוץ לתוכנית שיש לו תאום בתוכנית: לכל אחד —
        # ‏from/to, השמות, הנ"ז והנוסח. הממשק מצייר מהן כפתור "להחליף".
        "swaps": [],
        "credits_total": solve_credits["total"],
        "credits_summary": solve_credits,
        "credits_unknown": solve_credits["unknown"],
        "credits_complete": solve_credits["complete"],
        "credits_text": solve_credits["text"],
        "curriculum_available": _curriculum_available(),
        "elapsed_ms": 0,
        "allow_soft_conflicts": bool(allow_soft_conflicts),
        "attendance_supported": bool(attendance_supported),
        "attendance_note": attendance_note,
        # לכל (קורס, סוג רכיב): ברירת המחדל, האם היא מגיעה מהערת הידיעון,
        # ומה נבחר בפועל.
        "attendance": attendance_info(built, attendance_request),
    }

    if not built:
        base_common["reasons"] = [
            p["reason"] for p in problems
        ] or ["לא נבחר אף קורס עם נתונים שמורים."]
        base_common["suggestions"] = [
            "לקורסים שנבחרו אין נתוני קבוצות בקטלוג הנוכחי."
        ]
        base_common["target_message"] = ""
        return _ok(base_common)

    started = time.perf_counter()

    # ── 2. הדירוג לכל סוג רכיב בנפרד (2026-10-09). רשימה שטוחה שנשמרה לפני
    #      כן נפרשת לפי מי שמלמד בכל סוג — כאן, כשהקורסים כבר ידועים. אין
    #      נעיצות: ``pinned`` מבקשה ישנה פשוט אינו נקרא. ──
    prefs.preferred_lecturers = scheduler_mod.rankings_by_kind(
        built, prefs.preferred_lecturers
    )

    # ── 3. חבילת קורסים צמודים — נבדק *לפני* הספירה, אחרת התשובה סותרת את
    #      עצמה ("יש 12 צירופים" לצד "אין אף מערכת"). זו תשובה, לא תקלה.
    try:
        scheduler_mod._validate_tied(built)  # noqa: SLF001
    except AttributeError:  # pragma: no cover - העוזר הפרטי נעלם; ייתפס ב-solve
        pass
    except scheduler_mod.TiedCoursesError as exc:
        base_common.update(
            {
                "reasons": [str(exc)],
                "suggestions": [
                    "יש לסמן את כל הקורסים בחבילה הצמודה, או להוריד את כולם יחד: "
                    + ", ".join([exc.course_code, *exc.partners]),
                ],
                "tied_block": [exc.course_code, *exc.partners],
                "tied_missing": list(exc.missing),
                "target_message": "",
                "elapsed_ms": int((time.perf_counter() - started) * 1000),
            }
        )
        return _ok(base_common)

    # ── 4. כמה צירופים (עד המכסה), ומינימום הימים ──
    feasible_count, min_days, counts_truncated, count_capped = _count_and_min_days(
        built, prefs
    )
    target_reachable = bool(min_days is not None and min_days <= target_days)

    base_common.update(
        {
            "feasible_count": feasible_count,
            "feasible_count_capped": count_capped,
            "min_days": min_days,
            "target_reachable": target_reachable,
            "counts_truncated": counts_truncated,
        }
    )
    if min_days is None:
        base_common["target_message"] = ""
    elif target_reachable:
        base_common["target_message"] = f"אפשר לסגור את השבוע ב-{min_days} ימים."
    else:
        base_common["target_message"] = (
            f"{target_days} ימים אינם אפשריים עם הקורסים האלה — המינימום הוא {min_days}"
        )

    # ── 5. המערכות עצמן — **לפני** ה-viability והוויתורים, כי זה מה שמחכים
    #      לו: אם מגבלת הזמן נגמרת, עדיף שתיגמר על השלבים שאחריהן. ──
    found: list = []
    # ספירה שנקטעה לא הוכיחה ש"אין" — מנסים בכל זאת, ומקבלים את הטוב שנמצא.
    if feasible_count > 0 or counts_truncated:
        try:
            found = _top_schedules(built, prefs, top_n)
        except scheduler_mod.TiedCoursesError as exc:  # pragma: no cover - נתפס כבר בשלב 3
            base_common.update(
                {
                    "reasons": [str(exc)],
                    "suggestions": [
                        "יש לסמן את כל הקורסים בחבילה הצמודה, או להוריד את כולם יחד."
                    ],
                    "tied_block": [exc.course_code, *exc.partners],
                    "tied_missing": list(exc.missing),
                    "feasible_count": 0,
                    "min_days": None,
                    "target_reachable": False,
                    "target_message": "",
                    "schedules": [],
                    "elapsed_ms": int((time.perf_counter() - started) * 1000),
                }
            )
            return _ok(base_common)
        except scheduler_mod.Infeasible as exc:
            if not (getattr(exc, "truncated", False) or counts_truncated):  # pragma: no cover
                # נתפס כבר בשלב 4: ספירה שלמה שמצאה צירופים, ו-solve שלא מצא.
                base_common["reasons"] = list(exc.reasons)
                base_common["suggestions"], base_common["swaps"] = _infeasible_advice(
                    built, prefs, program, intake
                )
                base_common["feasible_count"] = 0
                base_common["elapsed_ms"] = int((time.perf_counter() - started) * 1000)
                return _ok(base_common)
            # החיפוש נקטע לפני שנמצאה מערכת — ראו שלבים 8–9 למטה.
    if found and counts_truncated:
        # הספירה נקטעה לפני שמצאה את מה ש-solve מצא אחריה.
        base_common["feasible_count"] = max(feasible_count, len(found))

    # ── 5א. "הוספת יום": כמה ימים צריך כדי שכל מרצה בדירוג 1 ייכנס, ולכל
    #       מערכת — האם "צריך יום לימוד נוסף" נכון על המרצים שחסרים בה. פעם
    #       אחת לבקשה, בתוך אותה מגבלת זמן; ‏null כשאין, או כשהזמן נגמר. ──
    base_common["first_choices_days"] = _first_choices_days(built, prefs) if found else None
    reasons_day = _first_choices_reasons(
        built, prefs, found, base_common["first_choices_days"], target_days
    )

    # ── 6. viability — לכל קבוצה, האם היא משאירה פתרון ──
    #      **אותן ``prefs`` בדיוק** שהפתרון עצמו רץ איתן. אחרת קבוצה שאפשרית
    #      רק בזכות חפיפה מכוונת הייתה מסומנת כמבוי סתום ולהפך — כלומר
    #      הממשק היה חוסם בדיוק את האפשרות שהתכונה הזו נועדה לפתוח.
    viability, via_truncated, via_skipped = compute_viability(
        [c.code for c in built], prefs, semester=semester, year=year
    )
    base_common["viability"] = viability
    base_common["viability_truncated"] = via_truncated
    base_common["viability_skipped"] = via_skipped

    # ── 7. יעד ימים שאינו אפשרי: לא רק לקרוא לקיר בשמו. איזה ויתור על קורס
    #      יפתח את היעד — נמדד, עם המחיר בנקודות זכות, ומסודר מהזול לנזק. ──
    if min_days is not None and not target_reachable:
        # ‏"בתוכנית" מול התוכנית **שלו/ה**, כמו ``_plan_swaps``: בלי מסלול, או
        # ‏במסלול "אחר", אין מול מה להשוות — והסדר זהה לקודם.
        plan = (
            _plan_codes(_curriculum(program, intake))
            if program and program.casefold() != OTHER_PROGRAM
            else set()
        )
        base_common["day_relaxations"] = _day_relaxations_json(
            built, prefs, target_days, base_min=min_days, plan=plan
        )

    # ── 8. מגבלת הזמן. מה שנמצא עד כה מוחזר כפי שהוא, עם דגל; הדף אומר
    #      זאת במשפט אחד (app.banners.solveTimeout). לעולם לא 500. ──
    timed_out = scheduler_mod.time_budget_expired()
    base_common["timed_out"] = timed_out
    if timed_out:
        LOG.warning(
            "‏/api/solve נעצר במגבלת הזמן (%.0f ש') — %d קורסים, %d מערכות הוחזרו",
            SOLVE_DEADLINE_S, len(built), len(found),
        )

    # ── 9. אין פתרון ──
    if not found:
        if timed_out:
            # לא הוכח שאין — רק שלא הספקנו. אבחון "למה אין" היה טענה שקרית.
            base_common["elapsed_ms"] = int((time.perf_counter() - started) * 1000)
            return _ok(base_common)
        # אין פתרון — זו תשובה, לא שגיאה. 200 עם הסבר ועם צעדים מעשיים.
        diag = built
        try:
            reasons = scheduler_mod.diagnose_infeasibility(diag, prefs)
        except Exception as exc:  # noqa: BLE001
            LOG.exception("diagnose_infeasibility נכשל")
            reasons = [f"לא ניתן לאבחן את הסיבה ({type(exc).__name__})."]
        try:
            suggestions, swaps = _infeasible_advice(diag, prefs, program, intake)
        except Exception as exc:  # noqa: BLE001
            LOG.exception("_infeasible_advice נכשל")
            suggestions, swaps = [], []
        base_common["reasons"] = reasons
        base_common["suggestions"] = suggestions
        base_common["swaps"] = swaps
        # ויתורים **נמדדים**: לכל אילוץ שהוגדר בפועל, כמה מערכות ייפתחו אם
        # נרפה אותו, ומה זה גובה. הפותר רץ במילישניות, ולכן אין שום סיבה
        # להציע ויתור בלי לבדוק אם הוא בכלל עוזר.
        base_common["relaxations"] = _relaxations_json(diag, prefs)
        base_common["elapsed_ms"] = int((time.perf_counter() - started) * 1000)
        return _ok(base_common)

    base_common["schedules"] = [schedule_to_json(s, built, prefs) for s in found]
    # ‏"· צריך יום לימוד נוסף" רק כשזה נכון על המרצים שחסרים במערכת הזו (5א).
    for sched_json, reason in zip(base_common["schedules"], reasons_day):
        sched_json["first_choices_reason_day"] = reason
    base_common["top_n"] = top_n
    if not target_reachable and min_days is not None:
        base_common["suggestions"] = [
            f"אפשר להעלות את יעד הימים ל-{min_days} — זו העדפה רכה בלבד, "
            f"והיא רק משפיעה על הניקוד."
        ]
    base_common["elapsed_ms"] = int((time.perf_counter() - started) * 1000)
    return _ok(base_common)


# ------------------------------------------------------------ catalog meta
@bp.get("/catalog/meta")
@_endpoint
def catalog_meta():
    """מתי נבנה הקטלוג וכמה קורסים יש בו — במקום יומן הגרידה החי.

    ‏זו נקודת הקצה שהחליפה את ``/api/scrape/status``, וההבדל אינו טכני בלבד:
    ‏סטודנט/ית מאורח/ת אינם מריצים גרידה משלהם ואין להם יומן לצפות בו. השאלה
    ‏שהממשק צריך לענות עליה היא **"מתי נבנה הקטלוג"**, לא "איך הולך הרענון
    ‏שלך". ‏HOSTING_NOTES.md §4 כלל 2.

    ``built_at`` הוא ‏ISO-8601 ב-UTC, או ``""`` כשאין קטלוג כלל.
    ``source``: ``"shipped"`` = תאריך הבנייה של הקטלוג שנשלח עם הקוד;
    ``"db"`` = חותמת השליפה של קטלוג מקומי; ``""`` = אין קטלוג.
    """
    meta = _shipped_meta()
    _catalog, summary = _catalog_snapshot()

    built_at = str(meta.get("built_at") or "") or str(summary.get("fetched_at") or "")
    age = store_mod.age_hours_since(built_at) if built_at else None
    counts = meta.get("counts") if isinstance(meta.get("counts"), dict) else {}
    course_count = int(counts.get("courses") or 0) or int(summary.get("count") or 0)

    payload: dict[str, Any] = {
        "built_at": built_at,
        "age_hours": age,
        "age_text": store_mod.format_hebrew_age(age),
        "course_count": course_count,
        "year": meta.get("year") or summary.get("year", ""),
        "year_gregorian": meta.get("year_gregorian") or summary.get("year_gregorian", ""),
        "source": "shipped" if meta.get("built_at") else ("db" if built_at else ""),
        "empty": course_count == 0,
    }

    # ‏סיכום שערי האיכות של הבנייה שייצרה את הקטלוג. ‏הצינור הלילי כותב
    # אותו (‏build_catalog.build_meta), ו-scripts/verify_catalog.py מצליב
    # אותו. נחשף כאן כדי שאפשר יהיה לשאול מכונה שרצה **האם הקטלוג שהיא
    # מגישה עבר את השערים** — בלי גישה ליומן של ריצת ה-cron שנמחק.
    # ‏נשלחים רק הדגלים והמונים, לא רשימת השערים המלאה: היא ארוכה, היא
    # בעברית, והממשק אינו מציג אותה.
    validation = meta.get("validation")
    if isinstance(validation, dict):
        payload["validation"] = {
            "passed": validation.get("passed") is True,
            "gate_count": int(validation.get("gate_count") or 0),
            "failure_count": len(validation.get("failures") or []),
        }

    return _ok(payload)


# ----------------------------------------------------------------- syllabus
#: סדר הסמסטרים בשורת העובדות. מה שאינו כאן (לא צפוי) בא אחריהם, באלפבית.
_SYLLABUS_TERM_ORDER = ("א", "ב", "קיץ")


def _syllabus_year() -> tuple[str, str]:
    """‏``("2027", 'תשפ"ז')`` — שנת הקטלוג שהשרת מגיש, לועזית ועברית.

    ‏אותו מקור כמו ``/api/catalog/meta``: ‏``catalog.meta.json`` של הקטלוג
    שנשלח, ואם אין בו שנה — המטא של הקטלוג במסד. **לא קבוע בקוד**: כשהבנייה
    הלילית עוברת לשנה הבאה, כתובות הסילבוס עוברות איתה (GROUND_TRUTH §10).
    """
    meta = _shipped_meta()
    year = str(meta.get("year_gregorian") or "").strip()
    label = str(meta.get("year") or "").strip()
    if not year:
        try:
            stored = _store().load_catalog()[1] or {}
        except Exception:  # noqa: BLE001 - אין שנה = דף בלי קישורי PDF, לא 500
            LOG.exception("קריאת שנת הקטלוג נכשלה")
            stored = {}
        year = str(stored.get("year_gregorian") or "").strip()
        label = str(stored.get("year") or "").strip()
    if not syllabus_mod.valid_year(year):
        return "", ""
    return year, (label or _hebrew_year(year))


def _hebrew_year(year: str) -> str:
    """‏``"2026"`` → ``'תשפ"ו'``, דרך ``yedion_http.hebrew_year_label`` (פונקציה
    טהורה, בלי רשת). ‏``""`` כשהמודול אינו זמין."""
    module = _yedion_module()
    try:
        return str(module.hebrew_year_label(year)) if module is not None else ""
    except Exception:  # noqa: BLE001
        return ""


def _syllabus_credits(code: str) -> float | None:
    """הנ"ז של הקורס, כמו בכרטיסי הקורסים (``resolve_credits``) — ``None`` כשלא ידוע.

    הדף אינו שייך למסלול אחד, ולכן הרשומה נחפשת בתוכניות של **כל** המסלולים
    (ושני מועדי הכניסה של מתמטיקה) לפני שנופלים לפרטי הידיעון השמורים.
    הכול קריאה מהדיסק בלבד.
    """
    entry = None
    try:
        from programs import load_programs

        listed = load_programs(str(PROJECT_ROOT / "data" / "programs.json"))
    except Exception:  # noqa: BLE001 — היעדר הקובץ אינו תקלה
        listed = []
    for program in listed:
        name = program.get("name")
        intakes = [i.get("id") for i in program.get("intakes") or [] if isinstance(i, dict)]
        for intake in intakes or [None]:
            found = curriculum_mod.find_course(_curriculum(name, intake), code)
            if isinstance(found, dict) and _stated_credits(found.get("credits")) is not None:
                entry = found
                break
        if entry is not None:
            break
    credits, _source = resolve_credits(code, entry=entry)
    return credits


def _syllabus_facts(code: str, course: Any) -> list[str]:
    """שורת העובדות: נ"ז (רק כשידוע), סוגי השיעורים, הסמסטרים. בלי טבלת קבוצות."""
    def say(key: str, **kw: Any) -> str:
        return strings_mod.fmt(f"server.syllabus.{key}", **kw)

    facts: list[str] = []
    credits = _syllabus_credits(code)
    if credits is not None:
        facts.append(say("credits", n=f"{credits:g}"))
    groups = list(getattr(course, "groups", None) or [])
    kinds = {str(g.kind) for g in groups if getattr(g, "kind", "")}
    if kinds:
        rank = {k: i for i, k in enumerate(models.KIND_ORDER)}
        facts.append(", ".join(sorted(kinds, key=lambda k: (rank.get(k, len(rank)), k))))
    terms = {str(g.semester) for g in groups if getattr(g, "semester", "")}
    if terms:
        order = {t: i for i, t in enumerate(_SYLLABUS_TERM_ORDER)}
        listed = ", ".join(sorted(terms, key=lambda t: (order.get(t, len(order)), t)))
        facts.append(say("semesters", list=listed))
    return facts


def _syllabus_render(status: int, **page: Any):
    """הדף הקטן — עברית, ‏RTL, ‏theme.js — לכל מה שאינו הפניה.

    כל שדה של התבנית מקבל ברירת מחדל ריקה: סביבת ה-Jinja של האפליקציה
    מחמירה (שדה חסר הוא שגיאה), ודפי 400/404 אינם ממלאים את כולם.
    """
    fields = dict.fromkeys(
        ("title", "heading", "subheading", "notice", "notice_detail", "tone",
         "facts_label", "yedion_url", "yedion_text", "try_url", "try_text",
         "last_url", "last_text", "back_text"),
        "",
    )
    fields["facts"] = []
    fields.update(page)
    html = render_template("syllabus.html", home_url=(request.script_root or "") + "/", **fields)
    return html, status, {"Content-Type": "text/html; charset=utf-8"}


@bp.get("/syllabus/<code>")
def syllabus(code: str):
    """הסילבוס של הקורס: הפניה ל-PDF, או דף קורס קטן כשהוא עוד לא הועלה.

    ‏docs/SPEC_LINKS.md, Feature 2. **אין כאן שום בקשה יוצאת**: השרת המתארח
    אסור לו לפנות לבראודה בזמן בקשה. מה שידוע על הקבצים נבדק בבנייה הלילית
    (``scripts/check_syllabi.py``) ונקרא מ-``data/catalog/syllabi.json``.

    * ‏400 — קוד שאינו 4–7 ספרות. הדף אינו מצטט את הבקשה.
    * ‏404 — קוד שאינו בקטלוג (אותו מאגר שהחיפוש בקטלוג קורא).
    * ‏302 → ה-PDF של השנה, כשהוא ``exists`` — **וגם כשעוד לא נבדק**:
      קוד שלא נבדק לעולם אינו מציג "אין סילבוס" (החלטת המשתמשת, 2026-11-16).
    * ‏200 — דף הקורס, כשהבדיקה האחרונה מצאה 404 (``missing``).

    כל תשובה נושאת את ``Cache-Control: no-store`` של ``/api``, כדי שדפדפן לא
    יזכור הפניה ישנה אחרי שהמצב השתנה.
    """
    def say(key: str, **kw: Any) -> str:
        return strings_mod.fmt(f"server.syllabus.{key}", **kw)

    if not syllabus_mod.valid_code(code):
        return _syllabus_render(
            400, title=say("invalidTitle"), heading=say("invalidHeading"),
            notice=say("invalidBody"), tone="banner--error", back_text=say("backToApp"),
        )

    year, year_label = _syllabus_year()
    try:
        course, _meta = _store().load_course(code)
    except Exception:  # noqa: BLE001 - מאגר פגום = "לא בקטלוג", לא 500
        LOG.exception("טעינת הקורס לדף הסילבוס נכשלה")
        course = None
    if course is None:
        return _syllabus_render(
            404, title=say("notFoundTitle"), heading=say("notFoundHeading"),
            notice=say("notFoundBody", code=code, year=year_label or year),
            tone="banner--warn", yedion_url=syllabus_mod.course_page_url(code),
            yedion_text=say("yedionLink"), back_text=say("backToApp"),
        )

    known = (syllabus_mod.status(year, code) if year
             else syllabus_mod.Status(syllabus_mod.UNCHECKED, ""))
    if year and known.status in (syllabus_mod.EXISTS, syllabus_mod.UNCHECKED):
        return redirect(syllabus_mod.pdf_url(year, code), code=302)

    name = str(getattr(course, "name", "") or "").strip() or code
    last = syllabus_mod.previous_year(year)
    last_url = ""
    if last and syllabus_mod.status(last, code).status == syllabus_mod.EXISTS:
        last_url = syllabus_mod.pdf_url(last, code)
    checked = ""
    if known.checked:
        try:
            y, m, d = known.checked.split("-")
            checked = say("checkedOn", date=f"{int(d):02d}.{int(m):02d}.{y}")
        except ValueError:
            checked = ""
    return _syllabus_render(
        200,
        title=say("pageTitle", name=name, code=code),
        heading=name,
        subheading=say("codeYear", code=code, year=year_label or year),
        notice=say("missingNotice") if year else say("noYearNotice"),
        notice_detail=checked,
        tone="banner--warn",
        facts=_syllabus_facts(code, course),
        facts_label=say("factsLabel"),
        yedion_url=syllabus_mod.course_page_url(code),
        yedion_text=say("yedionLink"),
        try_url=syllabus_mod.pdf_url(year, code) if year else "",
        try_text=say("tryAnyway"),
        last_url=last_url,
        last_text=say("lastYear", year=_hebrew_year(last) or last) if last_url else "",
        back_text=say("backToApp"),
    )


# ===========================================================================
# 10. המפעל (application factory)
# ===========================================================================
def create_app(
    config: dict[str, Any] | None = None,
    *,
    db_root: str | Path | None = None,
    serve_ui: bool = True,
) -> Flask:
    """בונה את אפליקציית Flask.

    Args:
        config: דריסות לנתיבים ולהגדרות. מפתחות מוכרים: ``db_root``,
            ``curriculum_path``, ``profile_path``, ``raw_dir``,
            ``browser_profile_dir``, ``max_age_hours``, ``allow_network``
            (‏``None`` = אוטומטי: אין רשת בתוך בדיקות), ``course_fetcher``
            (הזרקה לבדיקות — כדי שלא תיפתח פנייה אמיתית לידיעון).
        db_root: קיצור דרך ל-``config["db_root"]``, כדי שאפשר יהיה להריץ
            את האפליקציה מול עותק זמני של המסד בלי לגעת באמיתי.
        serve_ui: האם להגיש גם את ``templates/index.html`` ואת ``static/``.
            ``False`` = ‏API בלבד.

    Returns:
        ``Flask`` מוכן. ההרצה עצמה (וה-host 127.0.0.1) היא באחריות ``webapp.py``.
    """
    data = PROJECT_ROOT / "data"
    settings: dict[str, Any] = {
        "db_root": env_path("SLOTWISE_DB_ROOT", data / "db"),
        "curriculum_path": env_path("SLOTWISE_CURRICULUM_PATH", data / "curriculum.json"),
        # תוכנית לימודים אחת לכל מחלקה. ‏curriculum_path נשאר תוכנית
        # ברירת המחדל (הנדסת תוכנה) כדי לא לשנות התנהגות קיימת.
        "curricula_dir": env_path("SLOTWISE_CURRICULA_DIR", data / "curricula"),
        # ‏לא מהסביבה: ‏DEPLOY.md אינו מתעד משתנה כזה, והתמונה המתארחת
        # אינה נושאת פרופיל אישי בכלל.
        "profile_path": str(data / "profile.json"),
        "raw_dir": env_path("SLOTWISE_RAW_DIR", data / "raw"),
        "browser_profile_dir": str(data / ".browser_profile"),
        "max_age_hours": env_float(
            "SLOTWISE_MAX_AGE_HOURS", store_mod.DEFAULT_MAX_AGE_HOURS
        ),
        # פרטי קורס (נ"ז, שעות, תנאי קדם) מקבלים חלון טריות משלהם — שבעה
        # ימים, לא יממה. הם כמעט אינם משתנים, והכפלת הבקשות בשבילם היא
        # חוסר נימוס כלפי שרת המכללה. ‏SPEC_MULTIFACULTY §2.
        "details_max_age_hours": env_float(
            "SLOTWISE_DETAILS_MAX_AGE_HOURS", DETAILS_MAX_AGE_HOURS
        ),
        # ‏None = אוטומטי: פנייה לידיעון מותרת, אבל לא בתוך הרצת בדיקות.
        "allow_network": None,
        # ‏"local" (‏webapp.py) או ‏"hosted" (‏wsgi.py). נחשף ב-‏/api/bootstrap
        # ומכריע את נוסח התחתית בלבד. לא נגזר מ-``allow_network``: גם עותק
        # מקומי יכול לכבות את הרשת, והבדיקות עושות זאת כל הזמן.
        "mode": "local",
        # ‏מגן הקצב לכל IP — ‏rate_limit.py. ארבעה ‏SLOTWISE_RATE_LIMIT_*,
        # וערך פגום זורק כבר כאן. פעיל במצב ‏"hosted" בלבד: מקומית יש
        # סטודנט/ית אחד/ת, והבדיקות שולחות מאות חישובים מ-127.0.0.1.
        **rate_limit_mod.settings_from_env(),
    }
    overrides = dict(config or {})
    course_fetcher = overrides.pop("course_fetcher", None)
    settings.update({k: v for k, v in overrides.items() if k in settings})
    if db_root is not None:
        settings["db_root"] = str(db_root)

    # התבניות והנכסים יושבים ליד המודול הזה (src/web/), לא בשורש הפרויקט.
    # כשהנתיב הצביע על שורש הפרויקט, Flask לא מצא את index.html והגיש דף חלופי
    # זעיר במקום הממשק האמיתי — השרת "עבד" אבל הראה עמוד ריק.
    # The UI lives next to this module, not at the project root.
    web_dir = Path(__file__).resolve().parent
    templates_dir = web_dir / "templates"
    static_dir = web_dir / "static"

    app = Flask(
        __name__,
        template_folder=str(templates_dir),
        static_folder=str(static_dir),
        static_url_path="/static",
    )
    # ‏StrictUndefined: ‏{{ S.ui.missing }} יזרוק במקום לרנדר מחרוזת ריקה.
    # בלי זה מפתח שגוי בתבנית יוצא ככפתור ריק — שנראה כמו עיצוב, לא כמו
    # באג, וזה בדיוק המצב שאפשר לשלוח בלי לשים לב.
    from jinja2 import StrictUndefined

    app.jinja_env.undefined = StrictUndefined

    # ‏‎{{ asset_v('app.js') }}‎ בתבנית. ראו ‏_asset_version: בלי זה דף
    # חדש יכול להיות מצומד ל-JavaScript ישן מהמטמון למשך יממה.
    app.jinja_env.globals["asset_v"] = _asset_version

    # ‏התבנית נקראת מחדש כשהקובץ משתנה, גם בלי ‎--debug‎.
    #
    # ‏auto_reload של Jinja נגזר כברירת מחדל מ-‎app.debug‎, כלומר שרת רגיל
    # מהדר את ‎index.html‎ פעם אחת וחי איתה עד שהוא נסגר. זה נראה בדיוק כמו
    # שינוי שלא בוצע: ‎style.css‎ הוא קובץ סטטי ונקרא מהדיסק בכל בקשה, ולכן
    # שינויי CSS כן מגיעים למסך — בעוד שינויי תבנית לא. ‏Ctrl+F5 אינו עוזר,
    # כי הדפדפן אמנם מבקש את הדף מחדש והשרת מחזיר את אותו עותק מזיכרון.
    #
    # ‏ב-2026-09-08 שרת שהופעל ב-2026-09-05 הגיש כותרת ישנה שלושה ימים,
    # כולל כפתור שנמחק מהמאגר לפני כן. אותו סוג תקלה בדיוק כמו ‎_CACHE‎ של
    # ‎strings.py‎ — ראו DEFERRED.md — ושם הוא כבר נסגר בבדיקת mtime. כאן
    # ‏Jinja עושה את אותה בדיקה בעצמו ברגע שהדגל דלוק.
    #
    # ‏המחיר הוא ‎stat()‎ אחד לכל רינדור של תבנית. זו אפליקציה מקומית לחמישה
    # משתמשים לכל היותר, והמחיר הזה זניח מול יום עבודה שהולך על "שיניתי
    # ולא קרה כלום".
    app.config["TEMPLATES_AUTO_RELOAD"] = True
    app.jinja_env.auto_reload = True

    app.config["SLOTWISE"] = settings
    app.config["COURSE_FETCHER"] = course_fetcher
    app.config["JSON_SORT_KEYS"] = False

    # עברית קריאה ב-JSON (ולא עב...). לא חובה, אבל עוזר בדיבוג.
    try:
        app.json.ensure_ascii = False  # type: ignore[attr-defined]
        app.json.sort_keys = False  # type: ignore[attr-defined]
    except Exception:  # noqa: BLE001 - גרסת Flask ישנה יותר
        pass

    app.register_blueprint(bp)

    # ---- מגן קצב: תקרה לזמן ה-CPU שכתובת אחת מקבלת, רק באירוח ----------
    # ‏ראו את תיעוד ‏rate_limit.py ואת ‏DEPLOY.md, "Rate limiting". נשמר על
    # ‏app.extensions ולא כמשתנה גלובלי של המודול (‏HOSTING_NOTES §4.5); עם
    # ‏preload_app כל worker מקבל עותק ריק משלו.
    limiter = (
        rate_limit_mod.RateLimiter.from_settings(settings)
        if settings["mode"] == "hosted"
        else None
    )
    app.extensions["slotwise_rate_limit"] = limiter

    if limiter is not None:
        from flask import g

        @app.before_request
        def _rate_limit_check():
            if not request.path.startswith("/api/") or not limiter.active():
                return None
            key = limiter.key_for(request.remote_addr)
            if key is None:  # רשת פטורה (הקמפוס)
                return None
            retry = limiter.check(key)
            if retry is None:
                g.rate_limit = (key, limiter.cpu_clock())
                return None
            if limiter.should_log(key):
                # ‏בלי הכתובת: היא מזהה את מי ששלח/ה, ונשארת בזיכרון של
                # ‏המגן בלבד. עדיין שורה אחת בדקה לכל כתובת, בכל worker.
                LOG.warning("rate limit: a client was throttled on %s %s (retry in %ds)",
                            request.method, request.path, retry)
            response = jsonify({
                "ok": False,
                "error": _http_message_he(429),
                "detail": "rate limited: per-IP CPU budget exhausted on this worker",
                "reason": "rate_limited",
                "retry_after": retry,
            })
            response.status_code = 429
            response.headers["Retry-After"] = str(retry)
            return response

        @app.teardown_request
        def _rate_limit_charge(_exc):
            # ‏teardown ולא after_request: הוא רץ גם כשבקשה נפלה בחריגה.
            pending = g.pop("rate_limit", None)
            if pending is not None:
                key, started = pending
                limiter.charge(key, limiter.cpu_clock() - started)

    # ---- רשת ביטחון ברמת האפליקציה: אף פעם לא דף HTML של traceback ----
    @app.errorhandler(HTTPException)
    def _handle_http_exception(exc: HTTPException):  # pragma: no cover - נבדק דרך המסלולים
        if request.path.startswith("/api"):
            return _fail(
                exc.code or 500,
                _http_message_he(exc.code or 500),
                f"{type(exc).__name__}: {exc.description}",
            )
        return exc

    @app.errorhandler(Exception)
    def _handle_unexpected(exc: Exception):
        LOG.exception("שגיאה לא צפויה ב-%s %s", request.method, request.path)
        return _fail(
            500,
            "אירעה תקלה בלתי צפויה בשרת. הנתונים לא נפגעו.",
            f"{type(exc).__name__}: {exc}",
        )

    @app.after_request
    def _cache_control(response):
        """מה מותר לשמור במטמון, ולכמה זמן.

        ‏עד לפריסה מאחורי ‏Cloudflare היה כאן ``no-store`` גורף על כל
        ‏``/api``. זה היה נכון לאפליקציה מקומית שבה המסד משתנה תוך כדי, והוא
        מבזבז לגמרי מטמון קצה שמשרת מאות סטודנטים את אותו קטלוג בדיוק.

        ‏ברירת המחדל נשארה ``no-store``. רק מה שברשימת ההיתר נפתח.
        """
        endpoint = request.endpoint or ""

        if endpoint == "static":
            response.headers["Cache-Control"] = (
                f"public, max-age={STATIC_CACHE_SECONDS}"
            )
            return response

        if request.path.startswith("/api"):
            cacheable = (
                request.method == "GET"
                and endpoint in CACHEABLE_GET_ENDPOINTS
                and response.status_code == 200
            )
            response.headers["Cache-Control"] = (
                f"public, max-age={PUBLIC_CACHE_SECONDS}" if cacheable else "no-store"
            )
            return response

        # ‏הדף עצמו: תמיד לאמת מחדש. שמות הנכסים אינם נושאים גיבוב, ולכן דף
        # ‏ישן מהמטמון היה מצביע על אותן כתובות בדיוק — אבל לפחות הוא עצמו
        # לא יהיה ישן, וזה מה שקובע מתי משתמש רואה שינוי בתבנית.
        if endpoint == "index":
            response.headers["Cache-Control"] = "no-cache"
        elif endpoint == "healthz":
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.get("/healthz")
    def healthz():
        """בדיקת בריאות (‏Cloud Run מתעלם מ-HEALTHCHECK, אז שם בודקים ידנית אחרי פריסה): ‏200 רק אם באמת יש מה להגיש.

        ‏**לא "השרת עונה" אלא "השרת עונה עם קטלוג".** התקלה שהבדיקה הזאת
        קיימת בשבילה היא ‏SLOTWISE_CATALOG_DIR שגוי או ‏volume שלא עלה: השרת
        עולה בשמחה, כל בקשה מחזירה ‏200, וכל רשימת קורסים ריקה. בדיקה שבודקת
        רק שהפורט פתוח הייתה מכריזה על פריסה כזאת כתקינה.

        ‏רשום מחוץ ל-``serve_ui`` כדי שיעבוד גם בפריסת ‏API בלבד.
        """
        try:
            meta = _shipped_meta()
            counts = meta.get("counts") if isinstance(meta.get("counts"), dict) else {}
            count = int(counts.get("courses") or 0)
            if not count:
                _catalog, summary = _catalog_snapshot()
                count = int(summary.get("count") or 0)
            built_at = str(meta.get("built_at") or "")
        except Exception as exc:  # noqa: BLE001 - בדיקת בריאות לא מפילה את עצמה
            LOG.exception("בדיקת הבריאות נכשלה")
            return jsonify({"ok": False, "course_count": 0,
                            "error": f"{type(exc).__name__}: {exc}"}), 503

        healthy = count > 0
        return jsonify({
            "ok": healthy,
            "course_count": count,
            "built_at": built_at,
            "catalog": str(_shipped_catalog_path()),
        }), (200 if healthy else 503)

    if serve_ui:
        _strings_stamp: dict[str, float] = {}

        @app.get("/")
        def index():
            """הדף היחיד, מוגש דרך Jinja.

            עד כאן הוא הוגש כקובץ סטטי, מחשש ש-JavaScript מוטבע עם ``{ }``
            יתנגש ב-Jinja. הקובץ מצהיר שאין בו קוד מוטבע ואין בו אף רצף
            ``{{`` / ``{%`` / ``{#``, ולכן החשש אינו רלוונטי — ו-Jinja הוא
            מה שמאפשר לטקסט הקבוע להגיע מ-``strings.json`` כבר בשרת,
            בלי הבהוב של כותרות ריקות.

            **אם מוסיפים אי־פעם סקריפט מוטבע לעמוד — יש לעטוף אותו
            ב-``{% raw %}``**, אחרת Jinja ינסה לפרש אותו.
            """
            # ‏טוענים מחדש אם קובץ הנוסח השתנה מאז. ``strings.py`` מחזיק
            # מטמון לכל חיי התהליך, ובשרת פיתוח שרץ שעות זה אומר שעריכת
            # נוסח — או הוספת strings.json מלכתחילה — לא מגיעה למסך, והדף
            # יוצא עם טקסט ריק בלי שום רמז לסיבה.
            stamp = strings_mod.mtime()
            S = strings_mod.load(refresh=stamp != _strings_stamp.get("mtime"))
            _strings_stamp["mtime"] = stamp
            if (templates_dir / "index.html").is_file():
                return render_template("index.html", S=S)
            ui = S.get("ui", {}).get("fallbackPage", {})
            body = str(ui.get("body", "")).replace(
                "{api}", "<code>/api</code>"
            ).replace("{file}", "<code>templates/index.html</code>")
            return (
                "<!doctype html><html dir=\"rtl\" lang=\"he\"><meta charset=\"utf-8\">"
                f"<title>{ui.get('title', '')}</title>"
                "<link rel=\"icon\" href=\"/static/brand/favicon.ico\" sizes=\"any\">"
                "<link rel=\"icon\" href=\"/static/brand/favicon.svg\" type=\"image/svg+xml\">"
                "<link rel=\"apple-touch-icon\" href=\"/static/brand/apple-touch-icon.png\">"
                "<body style=\"font-family:system-ui;padding:2rem\">"
                f"<h1>{ui.get('heading', '')}</h1>"
                f"<p>{body}</p>"
                "</body></html>",
                200,
                {"Content-Type": "text/html; charset=utf-8"},
            )

    return app


# ===========================================================================
# 11. בדיקת עשן: python src/web/api.py
# ===========================================================================
def _smoke_test() -> int:  # pragma: no cover - כלי דיבוג ידני
    """מריץ את כל נקודות הקצה מול המסד האמיתי, בלי רשת ובלי דפדפן.

    ‏``allow_network=False`` הוא מה שהופך את ההבטחה הזו לאמת: מאז שהשליפה
    על-פי-דרישה מביאה גם *פרטי* קורס, כלי דיבוג ידני היה יכול לפנות לידיעון
    עשרות פעמים רק כדי להדפיס וי.
    """
    app = create_app({"allow_network": False})
    client = app.test_client()
    checks: list[tuple[str, bool, str]] = []

    def check(label: str, condition: bool, note: str = "") -> None:
        checks.append((label, bool(condition), note))
        mark = "✓" if condition else "✗"
        print(f"  {mark} {label}{(' — ' + note) if note else ''}")

    print("בדיקת עשן ל-src/web/api.py")
    print("=" * 74)

    res = client.get("/api/bootstrap")
    data = res.get_json()
    check("bootstrap", res.status_code == 200 and data.get("ok"), f"{len(data.get('semesters', []))} סמסטרים")

    res = client.get("/api/semester/5/courses")
    data = res.get_json()
    tied = [c for c in data.get("courses", []) if c.get("tied_with")]
    check("semester/5/courses", res.status_code == 200 and len(tied) >= 3, f"{len(tied)} קורסים צמודים")

    res = client.get("/api/catalog/search?q=617&limit=5")
    data = res.get_json()
    check("catalog/search", res.status_code == 200 and data.get("count", 0) > 0, f"{data.get('count')} תוצאות")

    res = client.get("/api/catalog/browse?prefix=110&limit=5")
    data = res.get_json()
    zeros = [c for c in data.get("results", []) if c.get("credits") == 0.0]
    check(
        "catalog/browse",
        res.status_code == 200 and data.get("count", 0) > 0 and not zeros,
        f"{data.get('count')}/{data.get('total')} תוצאות, בלי אף 0.0 מזויף",
    )

    codes = ["11069", "61753", "61756", "61757", "61832", "62027"]
    res = client.post("/api/courses", json={"codes": codes, "semester": "א"})
    data = res.get_json()
    groups = sum(c["group_count"] for c in data.get("courses", []))
    check("courses", res.status_code == 200 and groups == 27, f"{groups} קבוצות")

    res = client.post("/api/solve", json={"codes": codes, "semester": "א", "target_days": 4})
    data = res.get_json()
    check(
        "solve",
        res.status_code == 200 and data.get("feasible_count") == 16 and data.get("min_days") == 5,
        f"{data.get('feasible_count')} צירופים, מינימום {data.get('min_days')} ימים, {data.get('elapsed_ms')}ms",
    )
    check("target_reachable=False עבור 4 ימים", data.get("target_reachable") is False, data.get("target_message", ""))
    dead = ((data.get("viability") or {}).get("61753") or {}).get("הרצאה", {}).get("271070330", {})
    check("viability מסמן מבוי סתום", dead.get("ok") is False, dead.get("reason", ""))

    res = client.post("/api/solve", data=b"{not json", content_type="application/json")
    data = res.get_json()
    check("JSON פגום -> 400 בעברית", res.status_code == 400 and data.get("ok") is False, data.get("error", ""))

    print("=" * 74)
    failed = [label for label, okay, _ in checks if not okay]
    print(f"עברו {len(checks) - len(failed)}/{len(checks)}")
    return 1 if failed else 0


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(_smoke_test())
