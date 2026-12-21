"""Close periods worked out from the calendar (D1, 12 Dec 2026).

A month is 'YYYY-MM'. The financial year runs April-March: '2026-09' is in 'FY2026-27', quarter 'FY27-Q2'
(the same as the screen's fiscalOf). Anything malformed raises ValueError; the service turns that into a 400.
"""
import calendar
import re
from datetime import date

from .controller_statements import last_month

_MONTH = re.compile(r'(\d{4})-(\d{2})')
_QUARTER = re.compile(r'FY(\d{2})-Q([1-4])')
_YEAR = re.compile(r'FY(\d{4})-(\d{2})')


def last_finished_month(today: date | None = None) -> str:
    """The month the close starts on: the one before today."""
    return last_month(today)


def valid_period(p) -> str:
    m = _MONTH.fullmatch(str(p or '').strip())
    if not m or not 1 <= int(m.group(2)) <= 12:
        raise ValueError(f"'{p}' is not a month (use YYYY-MM).")
    return m.group(0)


def valid_quarter(q) -> str:
    m = _QUARTER.fullmatch(str(q or '').strip())
    if not m:
        raise ValueError(f"'{q}' is not a quarter (use FYyy-Qn, e.g. FY27-Q2).")
    return m.group(0)


def valid_fy(fy) -> str:
    m = _YEAR.fullmatch(str(fy or '').strip())
    if not m or (int(m.group(1)) + 1) % 100 != int(m.group(2)):
        raise ValueError(f"'{fy}' is not a financial year (use FYyyyy-yy, e.g. FY2026-27).")
    return m.group(0)


def fiscal_of(period: str) -> tuple[str, str]:
    """'2026-09' -> ('FY2026-27', 'FY27-Q2')."""
    y, m = (int(x) for x in valid_period(period).split('-'))
    start = y if m >= 4 else y - 1
    quarter = (m - 4) % 12 // 3 + 1
    return f"FY{start}-{(start + 1) % 100:02d}", f"FY{(start + 1) % 100:02d}-Q{quarter}"


def quarter_months(q: str) -> list[str]:
    """'FY27-Q2' -> ['2026-07', '2026-08', '2026-09']."""
    yy, n = _QUARTER.fullmatch(valid_quarter(q)).groups()
    start = 2000 + int(yy) - 1   # the April the financial year starts in
    out = []
    for i in range(3):
        k = 3 + (int(n) - 1) * 3 + i   # months after January of the start year (April = 3)
        out.append(f"{start + k // 12}-{k % 12 + 1:02d}")
    return out


def month_label(period: str) -> str:
    """'2026-09' -> 'September 2026'."""
    y, m = valid_period(period).split('-')
    return f"{calendar.month_name[int(m)]} {y}"


def quarter_label(q: str) -> str:
    """'FY27-Q2' -> 'Q2 FY 2026-27 (Jul–Sep)'."""
    months = quarter_months(q)
    fy, _ = fiscal_of(months[0])
    first, last = (calendar.month_abbr[int(p[5:])] for p in (months[0], months[-1]))
    return f"{q[-2:]} FY {fy[2:]} ({first}–{last})"


def close_date(period: str, day: int, with_year: bool = False) -> str:
    """A day in the month after `period`, when its close work happens: ('2026-09', 10) -> '10 Oct'."""
    y, m = (int(x) for x in valid_period(period).split('-'))
    y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    text = f"{day:02d} {calendar.month_abbr[m]}"
    return f"{text} {y}" if with_year else text
