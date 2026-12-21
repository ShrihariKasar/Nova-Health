"""Download headers (remaining work Task 1, 11 Dec 2026): a file name never breaks the Content-Disposition header."""
import re
from urllib.parse import quote


def content_disposition(filename: str, inline: bool = False) -> str:
    """'attachment; filename="…"' (or inline) with a plain-ASCII name; a name with other characters also gets the
    RFC 6266 filename*=UTF-8'' form. Quotes, back slashes and line breaks never reach the header."""
    name = re.sub(r'[\x00-\x1f\x7f"\\]', '', str(filename or '')).strip()
    plain = re.sub(r'[^A-Za-z0-9._ -]', '_', name).strip() or 'download'
    head = f'{"inline" if inline else "attachment"}; filename="{plain}"'
    if name and name != plain:
        head += f"; filename*=UTF-8''{quote(name, safe='')}"
    return head
