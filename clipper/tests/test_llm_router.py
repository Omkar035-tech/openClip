import os
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

from clipper.llm.providers import BaseLLMProvider, ProviderError, sanitize_secret_text
from clipper.llm.router import LLMRouter


class FakeClock:
    def __init__(self, start: float = 1000.0):
        self.t = start

    def now(self) -> float:
        return self.t

    def advance(self, sec: float) -> None:
        self.t += sec

    def sleep(self, sec: float) -> None:
        self.t += sec


class MockProvider(BaseLLMProvider):
    def __init__(self, name: str, api_key: str, behavior):
        super().__init__(api_key)
        self.name = name
        self.suggested_defaults = [f"{name}-default", f"{name}-backup"]
        self.behavior = behavior
        self.calls = []

    def list_models(self):
        return [
            {"id": f"{self.name}-default", "label": f"{self.name}-default", "supports_json": True, "context_len": 8000, "is_free": False},
            {"id": f"{self.name}-small", "label": f"{self.name}-small", "supports_json": True, "context_len": 100, "is_free": True},
        ]

    def _raw_generate(self, *, prompt, system, model, max_tokens, temperature, use_json_mode):
        self.calls.append({"model": model, "prompt": prompt, "max_tokens": max_tokens})
        fn = self.behavior[self.name]
        return fn(model=model, prompt=prompt, call_idx=len(self.calls))


class TestLLMRouter(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.env_path = Path(self.tmp.name) / ".env"
        self.health_path = Path(self.tmp.name) / "llm_health.json"
        self.orig_env = {k: os.environ.get(k) for k in ("GEMINI_API_KEY", "GROQ_API_KEY", "OPENROUTER_API_KEY")}
        os.environ["GEMINI_API_KEY"] = "AIzaTESTSECRETKEY1234567890ABCD"
        os.environ["GROQ_API_KEY"] = "gsk_TESTSECRETKEY1234567890WXYZ"
        os.environ["OPENROUTER_API_KEY"] = "sk-or-v1-TESTSECRETKEY1234567890EFGH"

    def tearDown(self):
        for k, v in self.orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        self.tmp.cleanup()

    def _make_router(self, behavior, clock=None):
        clk = clock or FakeClock()
        instances = {}

        def factory(p, key):
            if p not in instances:
                instances[p] = MockProvider(p, key, behavior)
            return instances[p]

        cfg = {
            "llm": {
                "enabled": True,
                "priority": ["gemini", "groq", "openrouter"],
                "cold_after_failures": 3,
                "cold_after_429": 2,
                "cooldown_steps_sec": [60, 300, 900, 1800],
            }
        }
        router = LLMRouter(cfg, health_path=self.health_path, env_path=self.env_path, provider_factory=factory, time_fn=clk.now, sleep_fn=clk.sleep)
        return router, clk, instances

    def test_failover_order_and_local_fallback(self):
        def fail_503(**kw):
            raise ProviderError("503 unavailable", status_code=503)

        def ok_groq(**kw):
            return {"raw_text": '{"selected_clips": []}', "usage": {"total_tokens": 10}}

        router, _, _ = self._make_router({"gemini": fail_503, "groq": ok_groq, "openrouter": fail_503})
        res = router.route_generate_json("hi", expected_keys=("selected_clips",))
        self.assertIsNotNone(res)
        self.assertEqual(res["provider"], "groq")

        # When all fail, returns None so caller falls back to local engine
        router2, _, _ = self._make_router({"gemini": fail_503, "groq": fail_503, "openrouter": fail_503})
        self.assertIsNone(router2.route_generate_json("hi"))

    def test_cold_entry_half_open_and_recovery(self):
        state = {"gem_fail": True}

        def gem_fn(**kw):
            if state["gem_fail"]:
                raise ProviderError("503 down", status_code=503)
            return {"raw_text": '{"ok": true}', "usage": {"total_tokens": 5}}

        def groq_fn(**kw):
            return {"raw_text": '{"ok": true}', "usage": {"total_tokens": 5}}

        clk = FakeClock(1000.0)
        router, _, _ = self._make_router({"gemini": gem_fn, "groq": groq_fn, "openrouter": groq_fn}, clock=clk)
        router.select_models("gemini", ["gemini-default"])

        # 3 consecutive failures -> COLD
        for _ in range(3):
            res = router.route_generate_json("test", expected_keys=("ok",))
            self.assertEqual(res["provider"], "groq")
        self.assertEqual(router.get_provider_health("gemini")["state"], "COLD")

        # While COLD, gemini is skipped
        clk.advance(30.0)
        self.assertEqual(router.get_provider_health("gemini")["state"], "COLD")

        # After 60s cooldown -> HALF-OPEN, probe succeeds -> HEALTHY
        clk.advance(35.0)
        self.assertEqual(router.get_provider_health("gemini")["state"], "HALF-OPEN")
        state["gem_fail"] = False
        res = router.route_generate_json("test", expected_keys=("ok",))
        self.assertEqual(res["provider"], "gemini")
        self.assertEqual(router.get_provider_health("gemini")["state"], "HEALTHY")

    def test_429_respects_retry_after(self):
        def rl_fn(**kw):
            raise ProviderError("429 rate limited", status_code=429, retry_after=120.0, is_rate_limit=True)

        def ok_fn(**kw):
            return {"raw_text": '{"ok": true}', "usage": {}}

        clk = FakeClock(2000.0)
        router, _, _ = self._make_router({"gemini": rl_fn, "groq": ok_fn, "openrouter": ok_fn}, clock=clk)
        router.select_models("gemini", ["gemini-default"])
        router.route_generate_json("test")
        router.route_generate_json("test")
        gh = router.get_provider_health("gemini")
        self.assertEqual(gh["state"], "COLD")
        self.assertGreaterEqual(gh["cold_remaining_sec"], 115)

    def test_401_marks_disabled(self):
        def auth_fn(**kw):
            raise ProviderError("401 unauthorized", status_code=401, is_auth_error=True)

        def ok_fn(**kw):
            return {"raw_text": '{"ok": true}', "usage": {}}

        router, _, _ = self._make_router({"gemini": auth_fn, "groq": ok_fn, "openrouter": ok_fn})
        router.route_generate_json("test")
        gh = router.get_provider_health("gemini")
        self.assertEqual(gh["state"], "DISABLED")
        self.assertEqual(gh["last_error"], "invalid key")

    def test_bad_model_404_only_colds_model(self):
        def gem_fn(model, **kw):
            if model == "gemini-default":
                raise ProviderError("404 model not found", status_code=404, is_bad_model=True)
            return {"raw_text": '{"ok": true}', "usage": {}}

        router, _, _ = self._make_router({"gemini": gem_fn, "groq": gem_fn, "openrouter": gem_fn})
        res = router.route_generate_json("test", expected_keys=("ok",))
        self.assertEqual(res["provider"], "gemini")
        self.assertEqual(res["model"], "gemini-backup")
        gh = router.get_provider_health("gemini")
        self.assertEqual(gh["state"], "HEALTHY")
        self.assertEqual(gh["models"]["gemini-default"]["state"], "COLD")

    def test_json_repair_retry(self):
        def gem_fn(call_idx, **kw):
            if call_idx == 1:
                return {"raw_text": "Sure! Here is the json: {bad json", "usage": {"total_tokens": 10}}
            return {"raw_text": '```json\n{"ok": true, "n": 3}\n```', "usage": {"total_tokens": 12}}

        router, _, instances = self._make_router({"gemini": gem_fn, "groq": gem_fn, "openrouter": gem_fn})
        res = router.route_generate_json("test", expected_keys=("ok",))
        self.assertEqual(res["data"]["n"], 3)
        self.assertEqual(len(instances["gemini"].calls), 2)

    def test_oversized_prompt_skipped_without_tripping_breaker(self):
        def ok_fn(**kw):
            return {"raw_text": '{"ok": true}', "usage": {}}

        router, _, instances = self._make_router({"gemini": ok_fn, "groq": ok_fn, "openrouter": ok_fn})
        router.list_models("gemini", refresh=True)
        router.select_models("gemini", ["gemini-small"])  # context_len=100
        res = router.route_generate_json("x" * 1200, max_tokens=256)
        self.assertEqual(res["provider"], "groq")
        self.assertEqual(len(instances["gemini"].calls), 0)
        self.assertEqual(router.get_provider_health("gemini")["state"], "HEALTHY")

    def test_key_redaction(self):
        secret = "AIzaTESTSECRETKEY1234567890ABCD"
        redacted = sanitize_secret_text(f"Error with key={secret} and Bearer gsk_TESTSECRETKEY1234567890WXYZ")
        self.assertNotIn(secret, redacted)
        self.assertNotIn("gsk_TESTSECRETKEY", redacted)

        def err_fn(**kw):
            raise ProviderError(f"Failed for {secret}", status_code=500)

        router, _, _ = self._make_router({"gemini": err_fn, "groq": err_fn, "openrouter": err_fn})
        router.route_generate_json("hi")
        status_json = str(router.get_all_providers_status())
        self.assertNotIn(secret, status_json)
        self.assertIn("••••ABCD", status_json)


if __name__ == "__main__":
    unittest.main(verbosity=2)
