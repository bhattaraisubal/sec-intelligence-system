"""
Daily question limits, per visitor and across everyone.

Counts live in Postgres so they survive restarts and are shared by all server processes.
Visitors are identified by IP address, stored only as a keyed hash and deleted after the day ends.
"""

import hashlib
import hmac
import ipaddress
import os
import threading
from datetime import date

from db import get_db_connection

TABLE = "query_usage"
_EVERYONE = "*"  # the row that counts all visitors together
_ready: set[str] = set()
_ready_lock = threading.Lock()


def visitor_id(ip: str) -> str:
    """Pseudonymous ID for an IP. IPv6 is grouped by /64, since one device can use many addresses in it."""
    try:
        addr = ipaddress.ip_address(ip)
        if addr.version == 6:
            ip = str(addr.ipv4_mapped or ipaddress.ip_network(f"{addr}/64", strict=False))
    except ValueError:
        pass
    return hmac.new(os.getenv("PG_PASSWORD", "").encode(), ip.encode(), hashlib.sha256).hexdigest()


def _ensure_table(conn):
    with _ready_lock:
        if TABLE in _ready:
            return
        with conn, conn.cursor() as cur:
            cur.execute(f"CREATE TABLE IF NOT EXISTS {TABLE} (day DATE, visitor TEXT, "
                        "count INT NOT NULL, PRIMARY KEY (day, visitor))")
        _ready.add(TABLE)


def _take(cur, day: date, visitor: str, limit: int) -> bool:
    """Add one to a count unless it is at its limit. A single statement, so parallel requests can't overshoot."""
    if limit <= 0:
        return False
    cur.execute(f"INSERT INTO {TABLE} AS t VALUES (%s, %s, 1) ON CONFLICT (day, visitor) "
                "DO UPDATE SET count = t.count + 1 WHERE t.count < %s RETURNING count", (day, visitor, limit))
    return cur.fetchone() is not None


def consume(ip: str, visitor_limit: int, global_limit: int, day: date | None = None) -> str | None:
    """Use up one question. Returns None if allowed, else which limit was hit: "ip" or "global"."""
    day = day or date.today()
    with get_db_connection() as conn:
        _ensure_table(conn)
        with conn, conn.cursor() as cur:
            cur.execute(f"DELETE FROM {TABLE} WHERE day < %s", (day,))
            if not _take(cur, day, visitor_id(ip), visitor_limit):
                return "ip"
            if not _take(cur, day, _EVERYONE, global_limit):
                conn.rollback()  # don't charge the visitor for a question that wasn't answered
                return "global"
    return None


def remaining(ip: str, visitor_limit: int, global_limit: int, day: date | None = None) -> int:
    """Questions this visitor can still ask today."""
    day, visitor = day or date.today(), visitor_id(ip)
    with get_db_connection() as conn:
        _ensure_table(conn)
        with conn, conn.cursor() as cur:
            cur.execute(f"SELECT visitor, count FROM {TABLE} WHERE day = %s AND visitor IN (%s, %s)",
                        (day, visitor, _EVERYONE))
            used = dict(cur.fetchall())
    return max(0, min(visitor_limit - used.get(visitor, 0), global_limit - used.get(_EVERYONE, 0)))
