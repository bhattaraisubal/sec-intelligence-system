"""Connection tests. Skipped if Postgres isn't reachable."""

import unittest
from unittest import mock

from dotenv import load_dotenv

load_dotenv()

import db


class StaleConnectionTest(unittest.TestCase):
    def test_connection_dropped_while_idle_is_replaced(self):
        try:
            with db.get_db_connection() as conn:
                dropped = conn.info.backend_pid
        except Exception as e:
            self.skipTest(f"Postgres unavailable: {type(e).__name__}")
        with db.get_db_connection() as conn:
            self.assertEqual(conn.info.backend_pid, dropped, "the connection should be kept open and reused")
        # Drop it from the server's side, as a sleeping database does.
        killer = db._get_pool()._connect("killer")
        with killer.cursor() as cur:
            cur.execute("SELECT pg_terminate_backend(%s)", (dropped,))
        db._get_pool().putconn(killer, "killer", close=True)
        with mock.patch.object(db, "CHECK_AFTER_SECONDS", -1):
            with db.get_db_connection() as conn, conn.cursor() as cur:
                cur.execute("SELECT 1")
                self.assertNotEqual(conn.info.backend_pid, dropped)


if __name__ == "__main__":
    unittest.main()
