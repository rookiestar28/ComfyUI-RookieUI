import json
from pathlib import Path
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[2]


def read_json(path: str) -> dict[str, object]:
    return json.loads((ROOT / path).read_text(encoding="utf-8"))


def version_tuple(version: str) -> tuple[int, ...]:
    return tuple(int(part) for part in version.split(".")[:3])


class DependencyAdvisoryPolicyTests(unittest.TestCase):
    def assert_locked_ws_is_patched(self, lockfile: dict[str, object], root: Path) -> None:
        # No subTest here: it would record a failure instead of raising it to the caller.
        keys = [
            key
            for key in lockfile["packages"]
            if key == "node_modules/ws" or key.endswith("/node_modules/ws")
        ]
        if not keys:
            self.assertFalse((root / "node_modules/ws").exists(), "ws is installed but not locked")
        for key in keys:
            locked = lockfile["packages"][key]["version"]
            self.assertGreaterEqual(version_tuple(locked), (8, 23, 0), key)
            installed = json.loads((root / key / "package.json").read_text(encoding="utf-8"))
            self.assertEqual(installed["version"], locked, key)

    def test_every_locked_ws_is_patched_and_installed_as_locked(self):
        # ws left the tree with jsdom 29; an absent package is safe, an unpatched copy at any depth is not.
        self.assertNotIn("overrides", read_json("package.json"))
        self.assert_locked_ws_is_patched(read_json("package-lock.json"), ROOT)

    def test_ws_check_rejects_an_old_or_unlocked_copy_and_accepts_absence(self):
        old_nested = {"packages": {"node_modules/jsdom/node_modules/ws": {"version": "8.21.0"}}}
        without_ws = {"packages": {"node_modules/jsdom": {"version": "29.0.0"}}}
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            with self.assertRaisesRegex(AssertionError, "jsdom/node_modules/ws"):
                self.assert_locked_ws_is_patched(old_nested, root)
            self.assert_locked_ws_is_patched(without_ws, root)
            (root / "node_modules/ws").mkdir(parents=True)
            with self.assertRaisesRegex(AssertionError, "not locked"):
                self.assert_locked_ws_is_patched(without_ws, root)
            # Both versions pass the floor, so only the comparison with the lock can reject this one.
            (root / "node_modules/ws/package.json").write_text('{"version": "8.24.0"}', encoding="utf-8")
            locked_ws = {"packages": {"node_modules/ws": {"version": "8.23.0"}}}
            with self.assertRaisesRegex(AssertionError, r"(?s)8\.24\.0.*8\.23\.0.*node_modules/ws"):
                self.assert_locked_ws_is_patched(locked_ws, root)

    def test_audit_script_uses_complete_graph_and_high_threshold(self):
        package_json = read_json("package.json")

        self.assertEqual(
            package_json["scripts"].get("audit:ci"),
            "npm audit --audit-level=high",
        )

    def test_explicit_full_gates_run_advisory_gate_before_frontend_tests(self):
        execution_paths = ("scripts/run_full_tests_windows.ps1", "scripts/pre_push_checks.sh")
        for path in execution_paths:
            with self.subTest(path=path):
                text = (ROOT / path).read_text(encoding="utf-8")
                audit_index = text.index("npm run audit:ci")
                frontend_test_index = text.index("npm run test:types")
                self.assertLess(audit_index, frontend_test_index)

        ci_text = (ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")
        linux_text = (ROOT / "scripts/run_full_tests_linux.sh").read_text(
            encoding="utf-8"
        )
        self.assertIn("bash scripts/run_full_tests_linux.sh", ci_text)
        self.assertIn("bash scripts/pre_push_checks.sh --full-gate", linux_text)

        bash_text = (ROOT / "scripts/pre_push_checks.sh").read_text(encoding="utf-8")
        scope_text = (ROOT / "scripts/pre_push_scope.py").read_text(encoding="utf-8")
        self.assertIn('if [ "$AUDIT_REQUIRED" = "audit" ]', bash_text)
        self.assertIn("full_gate_decision", scope_text)
        self.assertIn("GateDecision(\"comprehensive\", True", scope_text)

    def test_hook_audit_trigger_is_limited_to_root_node_dependency_metadata(self):
        scope_text = (ROOT / "scripts/pre_push_scope.py").read_text(encoding="utf-8")

        self.assertIn(
            '{"package.json", "package-lock.json", "npm-shrinkwrap.json"}',
            scope_text,
        )
        self.assertNotIn("requirements.txt\", \"package.json", scope_text)

    def test_audit_commands_forbid_policy_bypasses(self):
        forbidden = (
            "--omit",
            "--only=prod",
            "--production",
            "--force",
            "--audit=false",
            "--no-audit",
            "--audit-level=critical",
            "continue-on-error",
            "|| true",
            "; true",
        )
        paths = (
            "package.json",
            "scripts/run_full_tests_windows.ps1",
            "scripts/pre_push_checks.sh",
        )
        audit_lines = []
        for path in paths:
            text = (ROOT / path).read_text(encoding="utf-8")
            audit_lines.extend(line.lower() for line in text.splitlines() if "audit" in line)

        policy_text = "\n".join(audit_lines)
        for token in forbidden:
            with self.subTest(token=token):
                self.assertNotIn(token, policy_text)


if __name__ == "__main__":
    unittest.main()
