from rest_framework.test import APITestCase

from .models import User


class AuthTests(APITestCase):
    def test_register_then_login(self):
        data = {
            "username": "asha",
            "email": "asha@example.com",
            "password": "Str0ng-pass-123",
        }
        response = self.client.post("/api/auth/register/", data)
        self.assertEqual(response.status_code, 201)

        login_data = {
            "username": "asha",
            "password": "Str0ng-pass-123",
        }
        response = self.client.post("/api/auth/login/", login_data)
        self.assertEqual(response.status_code, 200)
        self.assertIn("access", response.data)
        self.assertIn("refresh", response.data)

    def test_login_by_email(self):
        User.objects.create_user("asha", "asha@example.com", "Str0ng-pass-123")
        response = self.client.post(
            "/api/auth/login/",
            {"username": "asha@example.com", "password": "Str0ng-pass-123"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertIn("access", response.data)
        self.assertEqual(response.data["user"]["username"], "asha")

    def test_profile_update_and_change_password(self):
        user = User.objects.create_user("asha", "asha@example.com", "Str0ng-pass-123")
        self.client.force_authenticate(user)

        me_res = self.client.patch(
            "/api/auth/me/",
            {"first_name": "Asha", "last_name": "Rao", "job_title": "ML Engineer"},
        )
        self.assertEqual(me_res.status_code, 200)
        self.assertEqual(me_res.data["first_name"], "Asha")
        self.assertEqual(me_res.data["job_title"], "ML Engineer")

        bad_pw = self.client.post(
            "/api/auth/change-password/",
            {"old_password": "wrong", "new_password": "N3w-strong-password"},
        )
        self.assertEqual(bad_pw.status_code, 400)
        self.assertIn("detail", bad_pw.data)
        self.assertIn("errors", bad_pw.data)

        ok_pw = self.client.post(
            "/api/auth/change-password/",
            {
                "old_password": "Str0ng-pass-123",
                "new_password": "N3w-strong-password",
                "confirm_password": "N3w-strong-password",
            },
        )
        self.assertEqual(ok_pw.status_code, 200)

        self.client.force_authenticate(user=None)
        login_res = self.client.post(
            "/api/auth/login/",
            {"username": "asha", "password": "N3w-strong-password"},
        )
        self.assertEqual(login_res.status_code, 200)

    def test_refresh_rotation_and_logout_blacklist(self):
        User.objects.create_user("asha", "asha@example.com", "Str0ng-pass-123")
        login_res = self.client.post(
            "/api/auth/login/",
            {"username": "asha", "password": "Str0ng-pass-123"},
        )
        refresh = login_res.data["refresh"]
        access = login_res.data["access"]

        refresh_res = self.client.post("/api/auth/refresh/", {"refresh": refresh})
        self.assertEqual(refresh_res.status_code, 200)
        new_refresh = refresh_res.data["refresh"]
        self.assertNotEqual(new_refresh, refresh)

        # Old refresh token should now be blacklisted
        old_retry = self.client.post("/api/auth/refresh/", {"refresh": refresh})
        self.assertEqual(old_retry.status_code, 401)

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
        logout_res = self.client.post("/api/auth/logout/", {"refresh": new_refresh})
        self.assertEqual(logout_res.status_code, 205)

        after_logout = self.client.post("/api/auth/refresh/", {"refresh": new_refresh})
        self.assertEqual(after_logout.status_code, 401)
