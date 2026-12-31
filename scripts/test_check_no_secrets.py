import base64
import json
import unittest

from check_no_secrets import scan_text


def fake_jwt(role: str) -> str:
    def segment(payload: dict) -> str:
        raw = json.dumps(payload).encode()
        return base64.urlsafe_b64encode(raw).decode().rstrip("=")

    return f"{segment({'alg': 'HS256'})}.{segment({'role': role})}.{'x' * 20}"


class ScanTextTest(unittest.TestCase):
    def test_public_env_allowlist_passes(self) -> None:
        text = "SUPABASE_URL=https://example.supabase.co\nVITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_example\n"
        self.assertEqual(scan_text(".env", text), [])

    def test_non_public_env_variable_is_rejected_by_name_only(self) -> None:
        findings = scan_text(".env", "SUPABASE_SERVICE_ROLE_KEY=do-not-print-me\n")
        self.assertEqual(len(findings), 1)
        self.assertIn("SUPABASE_SERVICE_ROLE_KEY", findings[0])
        self.assertNotIn("do-not-print-me", findings[0])

    def test_high_confidence_secret_patterns_are_rejected(self) -> None:
        samples = [
            "key = 'sb_" + "secret_" + "a" * 24 + "'",
            "token = 'ghp_" + "b" * 30 + "'",
            "-----BEGIN " + "PRIVATE KEY-----",
        ]
        for sample in samples:
            with self.subTest(sample=sample[:18]):
                self.assertTrue(scan_text("src/config.ts", sample))

    def test_service_role_jwt_is_rejected_but_anon_is_not(self) -> None:
        self.assertTrue(scan_text("src/config.ts", fake_jwt("service_role")))
        self.assertEqual(scan_text("src/config.ts", fake_jwt("anon")), [])


if __name__ == "__main__":
    unittest.main()
