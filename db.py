"""Postgres connections for the web server."""

import os
import threading
import time
from contextlib import contextmanager

import psycopg2
from psycopg2 import pool

MAX_CONNECTIONS = 10
CHECK_AFTER_SECONDS = 30  # connections idle for longer are checked before they are reused

_pool = None
_pool_lock = threading.Lock()
_slots = threading.BoundedSemaphore(MAX_CONNECTIONS)  # wait for a connection, where the pool alone would raise
_last_used: dict[int, float] = {}


def _get_pool():
    global _pool
    with _pool_lock:
        if _pool is None:
            _pool = pool.ThreadedConnectionPool(
                0, MAX_CONNECTIONS, host=os.getenv("PG_HOST", "localhost"), port=os.getenv("PG_PORT", "5432"),
                user=os.getenv("PG_USER"), password=os.getenv("PG_PASSWORD"), dbname=os.getenv("PG_DATABASE"),
                connect_timeout=20)
            _pool.minconn = MAX_CONNECTIONS  # keep returned connections open; psycopg2 closes any above minconn
        return _pool


def _is_alive(conn) -> bool:
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT 1")
        conn.rollback()
        return True
    except psycopg2.Error:
        return False


@contextmanager
def get_db_connection():
    """Borrow a connection. A database that sleeps when idle (Neon) drops open ones, so stale ones are replaced."""
    with _slots:
        p = _get_pool()
        conn = p.getconn()
        while time.monotonic() - _last_used.get(id(conn), time.monotonic()) > CHECK_AFTER_SECONDS and not _is_alive(conn):
            _last_used.pop(id(conn), None)
            p.putconn(conn, close=True)
            conn = p.getconn()
        try:
            yield conn
        finally:
            _last_used[id(conn)] = time.monotonic()
            p.putconn(conn)
