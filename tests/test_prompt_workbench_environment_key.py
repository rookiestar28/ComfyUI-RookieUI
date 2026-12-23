"""The OpenAI key can come from ROOKIEUI_OPENAI_API_KEY, which is never saved, returned or logged."""

from __future__ import annotations

import json
import logging
import os
import stat
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from rookieui.services import prompt_workbench, prompt_workbench_state, state_persistence
from rookieui.services.prompt_workbench_assist import PromptWorkbenchAssistProviderError
from rookieui.services.prompt_workbench_translation import PromptWorkbenchTranslateProviderError

VARIABLE = "ROOKIEUI_OPENAI_API_KEY"
FROM_VARIABLE = "fixture-variable-key"  # pragma: allowlist secret
SAVED = "fixture-saved-key"  # pragma: allowlist secret
SEND = "rookieui.services.prompt_workbench_openai._open_provider_response"
TRANSLATE = {"text": "synthetic unknown phrase", "to_lang": "zh-TW"}
ASSIST = {"image_description": "synthetic"}


class _Answer:
    def __init__(self) -> None:
        self._body = json.dumps({"choices": [{"message": {"content": "answer"}}]}).encode("utf-8")
        self.headers = mock.Mock()
        self.headers.get_content_charset.return_value = "utf-8"

    def read(self, amount: int = -1) -> bytes:
        return self._body if amount < 0 else self._body[:amount]

    def __enter__(self) -> "_Answer":
        return self

    def __exit__(self, exc_type, exc, traceback) -> bool:
        return False


def _config(api_key: str = "") -> dict[str, object]:
    def surface() -> dict[str, object]:
        provider = {"model": "gpt-4.1-mini", **({"api_key": api_key} if api_key else {})}
        return {"default_provider": "openai", "providers": {"openai": provider}}

    return {"translation": surface(), "ai_assist": surface()}


class PromptWorkbenchEnvironmentKeyTests(unittest.TestCase):
    def setUp(self) -> None:
        runtime = tempfile.TemporaryDirectory()
        self.addCleanup(runtime.cleanup)
        self.runtime = Path(runtime.name)
        environment = mock.patch.dict(os.environ, {"ROOKIEUI_PROMPT_WORKBENCH_RUNTIME_ROOT": runtime.name})
        environment.start()
        self.addCleanup(environment.stop)
        # A developer's own variables must not reach these tests; patch.dict restores them.
        os.environ.pop(VARIABLE, None)
        os.environ.pop("OPENAI_API_KEY", None)

    def _availability(self, surface: str) -> dict[str, str]:
        catalog = prompt_workbench.build_prompt_workbench_provider_catalog_payload()
        providers = catalog["surfaces"][surface]["providers"]
        return next(entry for entry in providers if entry["provider_id"] == "openai")["availability"]

    def _bearers(self) -> list[str]:
        """Run one request on each surface and return what each sent."""
        with mock.patch(SEND, side_effect=lambda *args, **kwargs: _Answer()) as sent:
            prompt_workbench.execute_prompt_workbench_translate(TRANSLATE)
            prompt_workbench.execute_prompt_workbench_ai_assist(ASSIST)
        return [call.args[0].get_header("Authorization") for call in sent.call_args_list]

    def _state_text(self) -> str:
        return prompt_workbench_state._prompt_workbench_state_path().read_text(encoding="utf-8")

    def test_the_variable_serves_both_surfaces_without_a_saved_key(self) -> None:
        os.environ[VARIABLE] = FROM_VARIABLE
        prompt_workbench_state.update_prompt_workbench_config(_config())
        ready = {
            "status": "ready",
            "detail": f"Provider is configured for execution. The API key comes from {VARIABLE}.",
        }
        self.assertEqual([self._availability(name) for name in ("translation", "ai_assist")], [ready, ready])
        self.assertEqual(self._bearers(), [f"Bearer {FROM_VARIABLE}"] * 2)

    def test_the_variable_wins_over_a_saved_key_and_is_never_stored(self) -> None:
        prompt_workbench_state.update_prompt_workbench_config(_config(SAVED))
        os.environ[VARIABLE] = f"  {FROM_VARIABLE}\n"
        self.assertEqual(self._bearers(), [f"Bearer {FROM_VARIABLE}"] * 2)
        self.assertIn(SAVED, self._state_text())
        self.assertNotIn(FROM_VARIABLE, self._state_text())

    def test_a_blank_variable_leaves_the_saved_key_in_use(self) -> None:
        prompt_workbench_state.update_prompt_workbench_config(_config(SAVED))
        os.environ[VARIABLE] = "   "
        self.assertEqual(self._bearers(), [f"Bearer {SAVED}"] * 2)
        self.assertEqual(self._availability("translation")["detail"], "Provider is configured for execution.")

    def test_the_general_openai_variable_is_not_read(self) -> None:
        os.environ["OPENAI_API_KEY"] = "fixture-general-key"  # pragma: allowlist secret
        prompt_workbench_state.update_prompt_workbench_config(_config())
        self.assertEqual(
            self._availability("translation"),
            {"status": "configuration_required", "detail": "Missing required provider fields: api_key."},
        )

    def test_a_control_character_is_refused_and_not_repeated(self) -> None:
        cases = (
            (VARIABLE, "fixture\nbroken", "", f"{VARIABLE} contains a control character."),
            ("saved", "", "fixture\rbroken", "The saved OpenAI API key contains a control character."),
        )
        for label, variable, saved, text in cases:
            with self.subTest(source=label), mock.patch.dict(os.environ, {VARIABLE: variable}):
                prompt_workbench_state.update_prompt_workbench_config(_config(saved))
                self.assertEqual(
                    self._availability("ai_assist"), {"status": "configuration_required", "detail": text}
                )
                with mock.patch(SEND) as sent:
                    with self.assertRaises(ValueError) as translated:
                        prompt_workbench.execute_prompt_workbench_translate(TRANSLATE)
                    with self.assertRaises(PromptWorkbenchAssistProviderError) as assisted:
                        prompt_workbench.execute_prompt_workbench_ai_assist(ASSIST)
                sent.assert_not_called()
                self.assertEqual([str(translated.exception), str(assisted.exception)], [text, text])

    def test_the_state_file_is_opened_for_its_owner_only(self) -> None:
        target = self.runtime / "owner" / "state.json"
        with mock.patch.object(state_persistence.os, "open", wraps=os.open) as opened:
            state_persistence.atomic_write_json(target, {"value": 1})
        self.assertEqual([call.args[2] for call in opened.call_args_list], [0o600])
        self.assertEqual(json.loads(target.read_text(encoding="utf-8")), {"value": 1})

    @unittest.skipUnless(os.name == "posix", "Windows keeps the permissions of the folder")
    def test_the_saved_file_has_no_permission_for_others(self) -> None:
        prompt_workbench_state.update_prompt_workbench_config(_config(SAVED))
        path = prompt_workbench_state._prompt_workbench_state_path()
        self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)

    def test_a_key_from_the_variable_reaches_no_file_reply_error_or_log(self) -> None:
        os.environ[VARIABLE] = FROM_VARIABLE
        records: list[str] = []

        class Collect(logging.Handler):
            def emit(self, record: logging.LogRecord) -> None:
                # The formatted record holds the traceback and every chained cause.
                records.append(logging.Formatter().format(record))

        root, handler = logging.getLogger(), Collect()
        self.addCleanup(root.setLevel, root.level)
        self.addCleanup(root.removeHandler, handler)
        root.addHandler(handler)
        root.setLevel(logging.DEBUG)

        replies: list[object] = [prompt_workbench.apply_prompt_workbench_config_update(_config())]
        self.assertEqual(self._bearers(), [f"Bearer {FROM_VARIABLE}"] * 2)
        # What http.client says when a header value is bad carries the value itself.
        with mock.patch(SEND, side_effect=ValueError(f"Invalid header value b'Bearer {FROM_VARIABLE}'")):
            for run, payload in (
                (prompt_workbench.execute_prompt_workbench_translate, TRANSLATE),
                (prompt_workbench.execute_prompt_workbench_ai_assist, ASSIST),
            ):
                errors = (PromptWorkbenchTranslateProviderError, PromptWorkbenchAssistProviderError)
                with self.assertRaises(errors) as failed:
                    run(payload)
                replies.append(str(failed.exception))
        replies.append(prompt_workbench.apply_prompt_workbench_config_update(replies[0]["config"]))
        exported = prompt_workbench.build_prompt_workbench_export_payload()
        replies += [
            exported,
            prompt_workbench.apply_prompt_workbench_import(exported["export"]),
            prompt_workbench.build_prompt_workbench_provider_catalog_payload(),
        ]

        self.assertNotIn(FROM_VARIABLE, json.dumps(replies))
        files = [path for path in self.runtime.rglob("*") if path.is_file()]
        self.assertTrue(files)
        for path in files:
            self.assertNotIn(FROM_VARIABLE.encode("utf-8"), path.read_bytes(), path.name)
        self.assertNotIn(FROM_VARIABLE, "\n".join(records))


if __name__ == "__main__":
    unittest.main()
