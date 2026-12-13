"""ההסבר על חובת נוכחות וחפיפות בשלב המרצים (F04, ‏2026-12-13).

הנוסח הקודם אמר שחפיפה מותרת "רק אם זה מקצר את השבוע או מאפשר מרצה שדירגת".
זה לא מה שהמנוע עושה: ‏``scheduler._sort_key`` מסדר קודם לפי ימים מעל היעד,
אחר כך לפי דירוג המרצים, ורק אז לפי מספר החפיפות — ולכן מערכת עם חפיפה יכולה
להופיע גם בלי שחסכה יום. קודקס הראה דוגמה כזו בחלופות.

הבדיקות כאן נועלות את הנוסח החדש מול המחרוזות ואת שלושת הכללים שהוא מתאר מול
המנוע עצמו — כך ששינוי במנוע שסותר את ההסבר ייכשל כאן, ולא רק בעין.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))

import scheduler  # noqa: E402
from models import Group, Meeting  # noqa: E402

STRINGS = json.loads((ROOT / "src" / "strings.json").read_text(encoding="utf-8"))
BODY = STRINGS["ui"]["lecturers"]["attendanceWhatBody"]
NO_OVERLAP = STRINGS["ui"]["overlaps"]["none"]


def _group(code: str, kind: str = "הרצאה") -> Group:
    return Group(
        course_code=code,
        group_id=f"{code}1",
        kind=kind,
        lecturer="",
        meetings=[Meeting(day=1, start=510, end=600)],
    )


# ==========================================================================
# 1. הנוסח
# ==========================================================================
def test_the_old_absolute_condition_is_gone():
    assert "רק אם" not in BODY
    assert "מקצר את השבוע" not in BODY


def test_the_text_names_the_real_way_to_prevent_overlaps():
    """הכפתור שהטקסט מפנה אליו הוא הכפתור שקיים — אותה מחרוזת בדיוק."""
    assert NO_OVERLAP in BODY


def test_the_text_says_overlaps_are_shown_and_ranked():
    assert "מוצגת מעל המערכת" in BODY
    assert "עדיפויות" in BODY


# ==========================================================================
# 2. הכללים שהנוסח מתאר — מול המנוע
# ==========================================================================
def test_two_required_classes_never_overlap():
    a, b = _group("10001"), _group("10002")
    prefs = scheduler.Preferences(allow_soft_conflicts=True)
    assert scheduler.conflict_is_hard(a, b, prefs)


def test_one_class_without_attendance_may_overlap():
    a, b = _group("10001"), _group("10002")
    prefs = scheduler.Preferences(
        allow_soft_conflicts=True, attendance={"10002": {"הרצאה": False}}
    )
    assert not scheduler.conflict_is_hard(a, b, prefs)


def test_no_overlap_answer_forbids_every_overlap():
    """‏״לא, בלי חפיפה״ שולח ``allow_soft_conflicts: false``."""
    a, b = _group("10001"), _group("10002")
    prefs = scheduler.Preferences(
        allow_soft_conflicts=False, attendance={"10002": {"הרצאה": False}}
    )
    assert scheduler.conflict_is_hard(a, b, prefs)


def _ranked(days_over: int, lecturer_key: tuple, overlaps: int):
    """רק מה שקובע את שלוש הרמות הראשונות של ``_sort_key``; השאר שווה."""
    selection = SimpleNamespace(span_minutes=lambda: 0, picks=[])
    return SimpleNamespace(
        days_over_target=days_over, lecturer_key=lecturer_key, soft_conflicts=overlaps,
        score=0.0, days_count=3, gap_minutes=0, selection=selection,
    )


def test_overlaps_rank_after_days_and_lecturers(monkeypatch):
    """הסדר שהנוסח מתאר: יעד הימים והמרצים קודמים למספר החפיפות — ולכן מערכת
    עם חפיפה יכולה לעמוד לפני מערכת בלי חפיפה."""
    monkeypatch.setattr(scheduler, "_stable_key", lambda selection: ())
    on_target_with_overlap = _ranked(0, (), 1)
    over_target_clean = _ranked(1, (), 0)
    assert scheduler._sort_key(on_target_with_overlap) < scheduler._sort_key(over_target_clean)
    ranked_with_overlap = _ranked(0, (0,), 1)
    unranked_clean = _ranked(0, (1,), 0)
    assert scheduler._sort_key(ranked_with_overlap) < scheduler._sort_key(unranked_clean)
    # ‏ובשוויון בשתי הרמות האלה — פחות חפיפות קודם.
    assert scheduler._sort_key(_ranked(0, (), 0)) < scheduler._sort_key(_ranked(0, (), 1))
