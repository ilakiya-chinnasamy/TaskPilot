import os
from unittest.mock import patch

import dj_database_url
from rest_framework import status
from rest_framework.test import APITestCase


class HealthCheckTests(APITestCase):
    def test_health_endpoint_returns_ok_without_auth(self):
        response = self.client.get("/api/health/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data, {"status": "ok"})

    def test_postgres_database_url_parsing(self):
        with patch.dict(
            os.environ,
            {"DATABASE_URL": "postgres://tp_user:tp_pass@db.internal:5432/taskpilot"},
        ):
            parsed = dj_database_url.parse(os.environ["DATABASE_URL"])
            self.assertEqual(parsed["ENGINE"], "django.db.backends.postgresql")
            self.assertEqual(parsed["NAME"], "taskpilot")
            self.assertEqual(parsed["HOST"], "db.internal")
