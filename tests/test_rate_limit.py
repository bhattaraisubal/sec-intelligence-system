"""Rate limit tests. They use a throwaway table and are skipped if Postgres isn't reachable."""

import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from unittest import mock

from dotenv import load_dotenv

load_dotenv()

import rate_limit

DAY = date(2030, 1, 1)


class RateLimitTest(unittest.TestCase):
    def setUp(self):
        patcher = mock.patch.object(rate_limit, "TABLE", "query_usage_test")
        patcher.start()
        self.addCleanup(patcher.stop)
        try:
            self._drop()
        except Exception as e:
            self.skipTest(f"Postgres unavailable: {type(e).__name__}")
        self.addCleanup(self._drop)

    def _drop(self):
        with rate_limit.get_db_connection() as conn, conn, conn.cursor() as cur:
            cur.execute("DROP TABLE IF EXISTS query_usage_test")
        rate_limit._ready.discard("query_usage_test")

    def test_visitor_gets_exactly_five(self):
        self.assertEqual(rate_limit.remaining("1.1.1.1", 5, 60, DAY), 5)
        self.assertEqual([rate_limit.consume("1.1.1.1", 5, 60, DAY) for _ in range(6)], [None] * 5 + ["ip"])
        self.assertEqual(rate_limit.remaining("1.1.1.1", 5, 60, DAY), 0)
        self.assertIsNone(rate_limit.consume("2.2.2.2", 5, 60, DAY))

    def test_parallel_requests_cannot_overshoot(self):
        with ThreadPoolExecutor(8) as pool:
            results = list(pool.map(lambda _: rate_limit.consume("1.1.1.1", 5, 60, DAY), range(20)))
        self.assertEqual(results.count(None), 5)

    def test_global_limit_does_not_charge_the_visitor(self):
        rate_limit.consume("1.1.1.1", 5, 1, DAY)
        self.assertEqual(rate_limit.consume("2.2.2.2", 5, 1, DAY), "global")
        self.assertEqual(rate_limit.remaining("2.2.2.2", 5, 60, DAY), 5)

    def test_resets_next_day(self):
        for _ in range(5):
            rate_limit.consume("1.1.1.1", 5, 60, DAY)
        self.assertIsNone(rate_limit.consume("1.1.1.1", 5, 60, DAY + timedelta(days=1)))

    def test_ids_hide_the_ip_and_group_ipv6(self):
        self.assertNotIn("1.1.1.1", rate_limit.visitor_id("1.1.1.1"))
        self.assertEqual(rate_limit.visitor_id("2001:db8::1"), rate_limit.visitor_id("2001:db8::2"))
        self.assertNotEqual(rate_limit.visitor_id("2001:db8::1"), rate_limit.visitor_id("2001:db8:0:1::1"))


if __name__ == "__main__":
    unittest.main()
