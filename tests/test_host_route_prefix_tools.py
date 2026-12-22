from __future__ import annotations

import importlib.util
import io
import os
import sys
import types
import unittest
from pathlib import Path
from unittest import mock

from scripts import run_live_smoke_tests as live_smoke


ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "run_qwen21_host_qualification.py"
SPEC = importlib.util.spec_from_file_location("qwen21_host_qualification_routes", SCRIPT)
assert SPEC and SPEC.loader
qualification = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = qualification
SPEC.loader.exec_module(qualification)

HOST = "http://127.0.0.1:8188"


class _Response(io.BytesIO):
    status = 200


class LiveSmokeRouteDefaultTests(unittest.TestCase):
    def _parse(self, argv: list[str], env_value: str | None):
        with mock.patch.dict(os.environ):
            os.environ.pop("ROOKIEUI_LIVE_ROUTE_MODE", None)
            if env_value is not None:
                os.environ["ROOKIEUI_LIVE_ROUTE_MODE"] = env_value
            return live_smoke._build_parser().parse_args(argv)

    def test_default_route_mode_is_hosted_api(self) -> None:
        for env_value in (None, "", "   "):
            with self.subTest(env=env_value):
                args = self._parse([], env_value)
                self.assertEqual(args.route_mode, "hosted-api")
                base_url = live_smoke._normalize_base_url(args.base_url, route_mode=args.route_mode)
                self.assertTrue(base_url.endswith("/api"), base_url)

    def test_direct_stays_an_explicit_choice(self) -> None:
        self.assertEqual(self._parse(["--route-mode", "direct"], None).route_mode, "direct")
        self.assertEqual(self._parse([], "direct").route_mode, "direct")


class QualificationRoutePrefixTests(unittest.TestCase):
    def _requested_urls(self, call) -> list[str]:
        seen: list[str] = []

        def fake_urlopen(request, timeout=None):
            seen.append(request.full_url)
            return _Response(b"{}")

        with mock.patch.object(qualification.urllib.request, "urlopen", fake_urlopen):
            call(types.SimpleNamespace(base_url=HOST, request_timeout_seconds=1))
        return seen

    def test_every_get_but_the_page_goes_through_api(self) -> None:
        cases = {
            "/": HOST + "/",
            "/system_stats": HOST + "/api/system_stats",
            "/queue": HOST + "/api/queue",
            "/object_info/KSampler": HOST + "/api/object_info/KSampler",
            "/view?filename=a.png&type=output": HOST + "/api/view?filename=a.png&type=output",
        }
        for route, expected in cases.items():
            with self.subTest(route=route):
                urls = self._requested_urls(lambda config: qualification._get_bytes(config, route))
                self.assertEqual(urls, [expected])

    def test_post_goes_through_api(self) -> None:
        route = "/rookieui/generate/txt2img"
        urls = self._requested_urls(lambda config: qualification._post_json(config, route, {}))
        self.assertEqual(urls, [HOST + "/api" + route])

    def test_no_other_request_site_exists(self) -> None:
        self.assertEqual(SCRIPT.read_text(encoding="utf-8").count("urlopen("), 2)


if __name__ == "__main__":
    unittest.main()
