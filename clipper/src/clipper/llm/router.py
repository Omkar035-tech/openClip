import json
import os
import random
import statistics
import threading
import time
from collections import deque
from pathlib import Path
from typing import Any, Callable, Deque, Dict, List, Optional, Sequence

from .providers import (
    BaseLLMProvider,
    GeminiProvider,
    GroqProvider,
    OpenRouterProvider,
    ProviderError,
    sanitize_secret_text,
)

PROVIDER_ENV_VARS = {
    "gemini": "GEMINI_API_KEY",
    "groq": "GROQ_API_KEY",
    "openrouter": "OPENROUTER_API_KEY",
}

PROVIDER_CLASSES = {
    "gemini": GeminiProvider,
    "groq": GroqProvider,
    "openrouter": OpenRouterProvider,
}

DEFAULT_COOLDOWN_STEPS = [60, 300, 900, 1800]
MODEL_CACHE_TTL_SEC = 1800.0


def _default_env_path() -> Path:
    return Path(__file__).resolve().parent.parent.parent.parent / ".env"


def _default_health_path() -> Path:
    return Path(__file__).resolve().parent.parent.parent.parent / "cache" / "llm_health.json"


def _load_env_lines(env_path: Path) -> List[str]:
    if not env_path.exists():
        return []
    with open(env_path, "r", encoding="utf-8") as f:
        return f.read().splitlines()


def save_provider_key(provider: str, api_key: str, env_path: Optional[Path] = None) -> str:
    """Saves an API key to .env and os.environ without touching config.yaml. Returns masked suffix."""
    p = provider.lower().strip()
    if p not in PROVIDER_ENV_VARS:
        raise ValueError(f"Unknown provider: {provider}")
    clean_key = (api_key or "").strip()
    if not clean_key:
        raise ValueError("API key cannot be empty")

    env_var = PROVIDER_ENV_VARS[p]
    target = env_path or _default_env_path()
    target.parent.mkdir(parents=True, exist_ok=True)
    lines = _load_env_lines(target)
    updated = False
    new_lines: List[str] = []
    for line in lines:
        stripped = line.strip()
        if stripped.startswith(f"{env_var}=") or stripped.startswith(f"export {env_var}="):
            new_lines.append(f"{env_var}={clean_key}")
            updated = True
        else:
            new_lines.append(line)
    if not updated:
        new_lines.append(f"{env_var}={clean_key}")

    with open(target, "w", encoding="utf-8") as f:
        f.write("\n".join(new_lines) + "\n")
    os.environ[env_var] = clean_key
    return f"••••{clean_key[-4:]}" if len(clean_key) >= 4 else "••••"


def remove_provider_key(provider: str, env_path: Optional[Path] = None) -> None:
    p = provider.lower().strip()
    if p not in PROVIDER_ENV_VARS:
        raise ValueError(f"Unknown provider: {provider}")
    env_var = PROVIDER_ENV_VARS[p]
    os.environ.pop(env_var, None)
    target = env_path or _default_env_path()
    if not target.exists():
        return
    lines = _load_env_lines(target)
    new_lines = [
        line for line in lines
        if not line.strip().startswith(f"{env_var}=") and not line.strip().startswith(f"export {env_var}=")
    ]
    with open(target, "w", encoding="utf-8") as f:
        f.write("\n".join(new_lines) + ("\n" if new_lines else ""))


def get_provider_key(provider: str, env_path: Optional[Path] = None) -> str:
    p = provider.lower().strip()
    env_var = PROVIDER_ENV_VARS.get(p, "")
    if not env_var:
        return ""
    val = os.getenv(env_var, "").strip()
    if val:
        return val
    target = env_path or _default_env_path()
    if target.exists():
        try:
            from dotenv import dotenv_values
            file_val = (dotenv_values(target).get(env_var) or "").strip()
            if file_val:
                os.environ[env_var] = file_val
                return file_val
        except Exception:
            pass
    return ""


def get_masked_key(provider: str) -> Optional[str]:
    key = get_provider_key(provider)
    if not key:
        return None
    return f"••••{key[-4:]}" if len(key) >= 4 else "••••"


def estimate_tokens(text: str) -> int:
    return max(1, len(text or "") // 4)


class LLMRouter:
    """
    Manages multi-provider LLM routing, live model discovery, health tracking,
    circuit-breaking (COLD/HALF-OPEN/DISABLED), client-side rate limiting, and persistence.
    """

    def __init__(
        self,
        config: Optional[Dict[str, Any]] = None,
        *,
        health_path: Optional[Path] = None,
        env_path: Optional[Path] = None,
        provider_factory: Optional[Callable[[str, str], BaseLLMProvider]] = None,
        time_fn: Callable[[], float] = time.time,
        sleep_fn: Callable[[float], None] = time.sleep,
    ):
        self._lock = threading.RLock()
        self.config = config or {}
        self.health_path = health_path or _default_health_path()
        self.env_path = env_path or _default_env_path()
        self._provider_factory = provider_factory
        self._now = time_fn
        self._sleep = sleep_fn

        self._model_cache: Dict[str, Dict[str, Any]] = {}
        self._selected_models: Dict[str, List[str]] = {}
        self._priority: List[str] = ["gemini", "groq", "openrouter"]
        self._rate_windows: Dict[str, Dict[str, Deque[Any]]] = {
            p: {"reqs": deque(), "tokens": deque()} for p in PROVIDER_CLASSES
        }
        self._health: Dict[str, Dict[str, Any]] = {
            p: self._new_health_entry(p) for p in PROVIDER_CLASSES
        }
        self.apply_config(self.config)
        self._load_persisted_health()

    def _new_health_entry(self, provider: str) -> Dict[str, Any]:
        has_key = bool(get_provider_key(provider))
        return {
            "state": "HEALTHY" if has_key else "DISABLED",
            "last_success_time": None,
            "last_error": None if has_key else "no key configured",
            "consecutive_failures": 0,
            "consecutive_429": 0,
            "recent_calls": deque(maxlen=20),  # {"ok": bool, "latency_ms": float}
            "last_rate_limit_time": None,
            "cold_until": None,
            "cooldown_step": 0,
            "half_open_in_flight": False,
            "models": {},  # model_id -> {"state", "cold_until", "consecutive_failures", "last_error"}
        }

    def apply_config(self, config: Dict[str, Any]) -> None:
        with self._lock:
            self.config = config or {}
            llm_cfg = self.config.get("llm") or {}
            prio = llm_cfg.get("priority") or ["gemini", "groq", "openrouter"]
            self._priority = [p for p in prio if p in PROVIDER_CLASSES]
            for p in PROVIDER_CLASSES:
                if p not in self._priority:
                    self._priority.append(p)
            prov_cfg = llm_cfg.get("providers") or {}
            for p in PROVIDER_CLASSES:
                pc = prov_cfg.get(p) or {}
                m = pc.get("model")
                models_list = pc.get("models")
                if isinstance(models_list, list) and models_list:
                    self._selected_models[p] = [str(x) for x in models_list if x]
                elif m:
                    self._selected_models[p] = [str(m)]

    def _load_persisted_health(self) -> None:
        if not self.health_path.exists():
            return
        try:
            with open(self.health_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            for p, saved in (data.get("providers") or {}).items():
                if p not in self._health:
                    continue
                h = self._health[p]
                if not get_provider_key(p, self.env_path):
                    h["state"] = "DISABLED"
                    h["last_error"] = "no key configured"
                    continue
                if saved.get("state") in ("HEALTHY", "DEGRADED", "COLD", "DISABLED"):
                    h["state"] = saved["state"]
                h["cold_until"] = saved.get("cold_until")
                h["cooldown_step"] = int(saved.get("cooldown_step", 0) or 0)
                h["last_success_time"] = saved.get("last_success_time")
                h["last_error"] = sanitize_secret_text(saved.get("last_error")) if saved.get("last_error") else None
                h["last_rate_limit_time"] = saved.get("last_rate_limit_time")
                h["models"] = saved.get("models") or {}
                if h["state"] == "DISABLED" and h["last_error"] == "no key configured":
                    h["state"] = "HEALTHY"
                    h["last_error"] = None
            if isinstance(data.get("selected_models"), dict):
                for p, ml in data["selected_models"].items():
                    if p in PROVIDER_CLASSES and isinstance(ml, list) and ml and p not in self._selected_models:
                        self._selected_models[p] = ml
            if isinstance(data.get("priority"), list):
                valid_prio = [p for p in data["priority"] if p in PROVIDER_CLASSES]
                if valid_prio:
                    self._priority = valid_prio
        except Exception:
            pass

    def _persist_health(self) -> None:
        try:
            self.health_path.parent.mkdir(parents=True, exist_ok=True)
            payload = {
                "priority": self._priority,
                "selected_models": self._selected_models,
                "providers": {
                    p: {
                        "state": h["state"],
                        "cold_until": h["cold_until"],
                        "cooldown_step": h["cooldown_step"],
                        "last_success_time": h["last_success_time"],
                        "last_error": sanitize_secret_text(h["last_error"]) if h["last_error"] else None,
                        "last_rate_limit_time": h["last_rate_limit_time"],
                        "models": h["models"],
                    }
                    for p, h in self._health.items()
                },
            }
            with open(self.health_path, "w", encoding="utf-8") as f:
                json.dump(payload, f, indent=2)
        except Exception:
            pass

    def _get_provider(self, provider: str) -> BaseLLMProvider:
        key = get_provider_key(provider)
        if self._provider_factory is not None:
            return self._provider_factory(provider, key)
        cls = PROVIDER_CLASSES[provider]
        return cls(key)

    def _cooldown_steps(self) -> List[int]:
        llm_cfg = self.config.get("llm") or {}
        steps = llm_cfg.get("cooldown_steps_sec") or DEFAULT_COOLDOWN_STEPS
        return [int(x) for x in steps] or DEFAULT_COOLDOWN_STEPS

    def _cold_thresholds(self) -> tuple[int, int]:
        llm_cfg = self.config.get("llm") or {}
        return (
            int(llm_cfg.get("cold_after_failures", 3)),
            int(llm_cfg.get("cold_after_429", 2)),
        )

    def _effective_state(self, provider: str) -> str:
        h = self._health[provider]
        if not get_provider_key(provider, self.env_path):
            h["state"] = "DISABLED"
            h["last_error"] = "no key configured"
            return "DISABLED"
        if h["state"] == "DISABLED":
            if h.get("last_error") == "no key configured":
                h["state"] = "HEALTHY"
                h["last_error"] = None
            else:
                return "DISABLED"
        if h["state"] == "COLD":
            now = self._now()
            if h["cold_until"] is not None and now >= h["cold_until"]:
                return "HALF-OPEN"
            return "COLD"
        return h["state"]

    def _check_rate_limit(self, provider: str, est_tokens: int) -> None:
        llm_cfg = self.config.get("llm") or {}
        pcfg = (llm_cfg.get("providers") or {}).get(provider) or {}
        rpm = pcfg.get("rpm")
        tpm = pcfg.get("tpm")
        now = self._now()
        win = self._rate_windows[provider]
        while win["reqs"] and now - win["reqs"][0] > 60.0:
            win["reqs"].popleft()
        while win["tokens"] and now - win["tokens"][0][0] > 60.0:
            win["tokens"].popleft()

        if rpm and len(win["reqs"]) >= int(rpm):
            wait = max(0.05, 60.0 - (now - win["reqs"][0]))
            self._sleep(min(wait, 5.0))
        if tpm:
            used_tok = sum(t for _, t in win["tokens"])
            if used_tok + est_tokens > int(tpm):
                raise ProviderError(
                    f"Client-side TPM limit ({tpm}) would be exceeded",
                    provider=provider,
                    status_code=429,
                    is_rate_limit=True,
                )
        win["reqs"].append(self._now())
        win["tokens"].append((self._now(), est_tokens))

    def _record_success(self, provider: str, model: str, latency_ms: float) -> None:
        with self._lock:
            h = self._health[provider]
            h["state"] = "HEALTHY"
            h["last_success_time"] = self._now()
            h["last_error"] = None
            h["consecutive_failures"] = 0
            h["consecutive_429"] = 0
            h["cold_until"] = None
            h["cooldown_step"] = 0
            h["half_open_in_flight"] = False
            h["recent_calls"].append({"ok": True, "latency_ms": float(latency_ms)})
            if model:
                h["models"][model] = {
                    "state": "HEALTHY",
                    "cold_until": None,
                    "consecutive_failures": 0,
                    "last_error": None,
                }
            self._persist_health()

    def _record_failure(self, provider: str, model: str, err: ProviderError) -> None:
        with self._lock:
            h = self._health[provider]
            now = self._now()
            sanitized = sanitize_secret_text(err, [get_provider_key(provider)])
            h["last_error"] = sanitized
            h["half_open_in_flight"] = False
            h["recent_calls"].append({"ok": False, "latency_ms": 0.0})

            if err.is_auth_error or err.status_code in (401, 403):
                h["state"] = "DISABLED"
                h["last_error"] = "invalid key"
                h["cold_until"] = None
                self._persist_health()
                return

            if err.is_bad_model or err.status_code in (400, 404):
                if model:
                    mh = h["models"].get(model) or {"consecutive_failures": 0}
                    mh["state"] = "COLD"
                    mh["consecutive_failures"] = int(mh.get("consecutive_failures", 0)) + 1
                    mh["cold_until"] = now + 300.0
                    mh["last_error"] = sanitized
                    h["models"][model] = mh
                self._persist_health()
                return

            steps = self._cooldown_steps()
            cold_after_fail, cold_after_429 = self._cold_thresholds()

            if err.is_rate_limit or err.status_code == 429:
                h["consecutive_429"] += 1
                h["consecutive_failures"] += 1
                h["last_rate_limit_time"] = now
                if h["state"] == "COLD" or h["consecutive_429"] >= cold_after_429:
                    step_idx = min(h["cooldown_step"], len(steps) - 1)
                    dur = err.retry_after if (err.retry_after and err.retry_after > 0) else steps[step_idx]
                    h["state"] = "COLD"
                    h["cold_until"] = now + float(dur)
                    h["cooldown_step"] = min(h["cooldown_step"] + 1, len(steps) - 1)
                else:
                    h["state"] = "DEGRADED"
                self._persist_health()
                return

            # 5xx / timeout / bad JSON
            h["consecutive_failures"] += 1
            if h["state"] == "COLD" or h["consecutive_failures"] >= cold_after_fail:
                step_idx = min(h["cooldown_step"], len(steps) - 1)
                h["state"] = "COLD"
                h["cold_until"] = now + float(steps[step_idx])
                h["cooldown_step"] = min(h["cooldown_step"] + 1, len(steps) - 1)
            else:
                h["state"] = "DEGRADED"
            self._persist_health()

    def list_models(self, provider: str, refresh: bool = False) -> List[Dict[str, Any]]:
        p = provider.lower().strip()
        if p not in PROVIDER_CLASSES:
            raise ValueError(f"Unknown provider: {provider}")
        now = self._now()
        cached = self._model_cache.get(p)
        if not refresh and cached and (now - cached["ts"] < MODEL_CACHE_TTL_SEC):
            return cached["models"]

        prov = self._get_provider(p)
        if not get_provider_key(p):
            return [
                {"id": m, "label": m, "supports_json": True, "context_len": None, "is_free": False}
                for m in prov.suggested_defaults
            ]
        try:
            models = prov.list_models()
            if models:
                self._model_cache[p] = {"ts": now, "models": models}
                return models
        except ProviderError as e:
            self._record_failure(p, "", e)
        except Exception as e:
            self._record_failure(p, "", ProviderError(str(e), provider=p))

        return [
            {"id": m, "label": m, "supports_json": True, "context_len": None, "is_free": False}
            for m in prov.suggested_defaults
        ]

    def _models_for_provider(self, provider: str) -> List[str]:
        sel = self._selected_models.get(provider)
        if sel:
            return list(sel)
        prov = self._get_provider(provider)
        cached = self._model_cache.get(provider)
        if provider == "openrouter" and cached and cached.get("models"):
            free_json = [m["id"] for m in cached["models"] if m.get("is_free") and m.get("supports_json")]
            if free_json:
                return free_json[:2]
            free_any = [m["id"] for m in cached["models"] if m.get("is_free")]
            if free_any:
                return free_any[:2]
        return list(prov.suggested_defaults)

    def _model_is_cold(self, provider: str, model: str) -> bool:
        mh = self._health[provider]["models"].get(model)
        if not mh:
            return False
        if mh.get("state") == "COLD":
            cu = mh.get("cold_until")
            if cu and self._now() < cu:
                return True
        return False

    def _model_context_len(self, provider: str, model: str) -> Optional[int]:
        cached = self._model_cache.get(provider)
        if not cached:
            return None
        for m in cached.get("models", []):
            if m.get("id") == model:
                return m.get("context_len")
        return None

    def set_key_and_validate(self, provider: str, api_key: str) -> Dict[str, Any]:
        p = provider.lower().strip()
        masked = save_provider_key(p, api_key, env_path=self.env_path)
        with self._lock:
            self._health[p] = self._new_health_entry(p)
            self._model_cache.pop(p, None)
        models = self.list_models(p, refresh=True)
        chosen = self._models_for_provider(p)
        probe_model = chosen[0] if chosen else (models[0]["id"] if models else None)
        probe_res = self.test_provider(p, model=probe_model, force=True)
        return {
            "provider": p,
            "key_masked": masked,
            "probe": probe_res,
            "models": models,
            "health": self.get_provider_health(p),
        }

    def remove_key(self, provider: str) -> Dict[str, Any]:
        p = provider.lower().strip()
        remove_provider_key(p, env_path=self.env_path)
        with self._lock:
            self._health[p] = self._new_health_entry(p)
            self._model_cache.pop(p, None)
            self._persist_health()
        return {"provider": p, "configured": False, "health": self.get_provider_health(p)}

    def select_models(self, provider: str, models: List[str]) -> Dict[str, Any]:
        p = provider.lower().strip()
        if p not in PROVIDER_CLASSES:
            raise ValueError(f"Unknown provider: {provider}")
        clean = [str(m).strip() for m in models if str(m).strip()]
        with self._lock:
            self._selected_models[p] = clean
            self._persist_health()
        return {"provider": p, "selected_models": clean}

    def set_priority(self, priority: List[str]) -> List[str]:
        clean = [p.lower().strip() for p in priority if p.lower().strip() in PROVIDER_CLASSES]
        for p in PROVIDER_CLASSES:
            if p not in clean:
                clean.append(p)
        with self._lock:
            self._priority = clean
            self._persist_health()
        return list(self._priority)

    def reset_provider(self, provider: str) -> Dict[str, Any]:
        p = provider.lower().strip()
        if p not in PROVIDER_CLASSES:
            raise ValueError(f"Unknown provider: {provider}")
        with self._lock:
            has_key = bool(get_provider_key(p))
            self._health[p]["state"] = "HEALTHY" if has_key else "DISABLED"
            self._health[p]["cold_until"] = None
            self._health[p]["cooldown_step"] = 0
            self._health[p]["consecutive_failures"] = 0
            self._health[p]["consecutive_429"] = 0
            self._health[p]["half_open_in_flight"] = False
            self._health[p]["last_error"] = None if has_key else "no key configured"
            self._health[p]["models"] = {}
            self._persist_health()
        return self.get_provider_health(p)

    def _call_with_retries(
        self,
        provider: str,
        model: str,
        prompt: str,
        system: str,
        max_tokens: int,
        temperature: float,
        expected_keys: Optional[Sequence[str]],
        max_retries: int = 2,
    ) -> Dict[str, Any]:
        prov = self._get_provider(provider)
        est_tok = estimate_tokens(prompt) + estimate_tokens(system)
        ctx_len = self._model_context_len(provider, model)
        if ctx_len and (est_tok + max_tokens > ctx_len):
            raise ProviderError(
                f"Prompt (~{est_tok} tok) exceeds model context_len ({ctx_len})",
                provider=provider,
                model=model,
                status_code=413,
                is_oversized=True,
            )

        self._check_rate_limit(provider, est_tok)
        last_err: Optional[ProviderError] = None
        for attempt in range(max_retries + 1):
            try:
                res = prov.generate_json(
                    prompt=prompt,
                    system=system,
                    model=model,
                    max_tokens=max_tokens,
                    temperature=temperature,
                    expected_keys=expected_keys,
                )
                self._record_success(provider, model, res["latency_ms"])
                print(f"[LLM] provider={provider} model={model} outcome=OK latency={res['latency_ms']}ms")
                return res
            except ProviderError as e:
                last_err = e
                if e.is_auth_error or e.is_bad_model or e.is_oversized:
                    print(f"[LLM] provider={provider} model={model} outcome=FAIL reason={e}")
                    raise e
                if attempt < max_retries:
                    delay = (e.retry_after if (e.is_rate_limit and e.retry_after) else (1.5 * (2 ** attempt) + random.uniform(0.0, 0.5)))
                    # Don't sleep excessively in-line if Retry-After is huge; fail over instead
                    if delay > 10.0:
                        print(f"[LLM] provider={provider} model={model} outcome=FAIL reason=retry_after_{delay:.0f}s")
                        raise e
                    self._sleep(delay)
            except Exception as e:
                last_err = ProviderError(sanitize_secret_text(e, [get_provider_key(provider)]), provider=provider, model=model)
                if attempt < max_retries:
                    self._sleep(1.5 * (2 ** attempt))

        assert last_err is not None
        print(f"[LLM] provider={provider} model={model} outcome=FAIL reason={last_err}")
        raise last_err

    def route_generate_json(
        self,
        prompt: str,
        system: str = "You are a helpful assistant. Respond with valid JSON only.",
        max_tokens: int = 4096,
        temperature: float = 0.3,
        expected_keys: Optional[Sequence[str]] = None,
    ) -> Optional[Dict[str, Any]]:
        """
        Routes a selection JSON request across active providers in priority order,
        respecting COLD/HALF-OPEN circuit breakers and model fallbacks.
        Returns None if all providers are unavailable/exhausted (caller falls back to local engine).
        """
        for p in list(self._priority):
            eff_state = self._effective_state(p)
            if eff_state in ("DISABLED", "COLD"):
                print(f"[LLM] provider={p} outcome=SKIP reason={eff_state}")
                continue
            if eff_state == "HALF-OPEN":
                with self._lock:
                    if self._health[p]["half_open_in_flight"]:
                        continue
                    self._health[p]["half_open_in_flight"] = True

            models = self._models_for_provider(p)
            for m in models:
                if self._model_is_cold(p, m):
                    continue
                try:
                    return self._call_with_retries(
                        p, m, prompt, system, max_tokens, temperature, expected_keys
                    )
                except ProviderError as e:
                    if e.is_oversized:
                        # Skip this model/provider for oversized prompt without tripping circuit breaker
                        break
                    self._record_failure(p, m, e)
                    if e.is_auth_error or self._effective_state(p) == "COLD":
                        break
                    # On bad model, continue to next fallback model within same provider
                    continue
        return None

    def test_provider(
        self,
        provider: str,
        *,
        model: Optional[str] = None,
        prompt: Optional[str] = None,
        force: bool = False,
    ) -> Dict[str, Any]:
        p = provider.lower().strip()
        if p not in PROVIDER_CLASSES:
            raise ValueError(f"Unknown provider: {provider}")
        if not get_provider_key(p):
            return {
                "provider": p,
                "model": model,
                "status": "invalid_key",
                "ok": False,
                "latency_ms": 0.0,
                "usage": {},
                "raw_text": "",
                "error": "No API key configured",
                "forced": force,
            }

        eff = self._effective_state(p)
        if eff == "COLD" and not force:
            return {
                "provider": p,
                "model": model,
                "status": "cold",
                "ok": False,
                "latency_ms": 0.0,
                "usage": {},
                "raw_text": "",
                "error": "Provider is in COLD cooldown (enable force to bypass)",
                "forced": False,
            }

        chosen_model = model or (self._models_for_provider(p)[0] if self._models_for_provider(p) else None)
        is_default_probe = not (prompt and prompt.strip())
        test_prompt = prompt.strip() if not is_default_probe else 'Return {"ok": true, "n": 3}'
        expected = ("ok",) if is_default_probe else None
        max_tok = 256 if is_default_probe else 1024

        try:
            res = self._call_with_retries(
                p,
                chosen_model or "",
                test_prompt,
                "Respond with valid JSON only.",
                max_tok,
                0.0,
                expected,
                max_retries=0,
            )
            return {
                "provider": p,
                "model": res["model"],
                "status": "OK",
                "ok": True,
                "latency_ms": res["latency_ms"],
                "usage": res["usage"],
                "raw_text": (res["raw_text"] or "")[:500],
                "error": None,
                "forced": force and eff == "COLD",
            }
        except ProviderError as e:
            self._record_failure(p, chosen_model or "", e)
            status_label = "error"
            if e.is_auth_error:
                status_label = "invalid key"
            elif e.is_rate_limit:
                status_label = "rate limited"
            elif e.is_bad_model:
                status_label = "model unavailable"
            elif e.is_timeout:
                status_label = "timeout"
            elif e.is_bad_json:
                status_label = "bad JSON"
            return {
                "provider": p,
                "model": chosen_model,
                "status": status_label,
                "ok": False,
                "latency_ms": 0.0,
                "usage": {},
                "raw_text": "",
                "error": sanitize_secret_text(e, [get_provider_key(p)]),
                "forced": force and eff == "COLD",
            }

    def get_provider_health(self, provider: str) -> Dict[str, Any]:
        p = provider.lower().strip()
        h = self._health[p]
        eff_state = self._effective_state(p)
        calls = list(h["recent_calls"])
        success_rate = (sum(1 for c in calls if c["ok"]) / len(calls)) if calls else None
        latencies = [c["latency_ms"] for c in calls if c["ok"] and c["latency_ms"] > 0]
        p50 = round(statistics.median(latencies), 1) if latencies else None
        now = self._now()
        cold_rem = max(0, int(round(h["cold_until"] - now))) if (eff_state == "COLD" and h["cold_until"]) else 0
        return {
            "provider": p,
            "configured": bool(get_provider_key(p)),
            "key_masked": get_masked_key(p),
            "state": eff_state,
            "selected_models": self._models_for_provider(p),
            "last_success_time": h["last_success_time"],
            "last_error": sanitize_secret_text(h["last_error"]) if h["last_error"] else None,
            "consecutive_failures": h["consecutive_failures"],
            "rolling_success_rate": round(success_rate, 3) if success_rate is not None else None,
            "p50_latency_ms": p50,
            "last_rate_limit_time": h["last_rate_limit_time"],
            "cold_until": h["cold_until"],
            "cold_remaining_sec": cold_rem,
            "models": h["models"],
        }

    def get_all_providers_status(self) -> Dict[str, Any]:
        return {
            "priority": list(self._priority),
            "providers": {p: self.get_provider_health(p) for p in self._priority},
        }


_ROUTER_INSTANCE: Optional[LLMRouter] = None
_ROUTER_LOCK = threading.Lock()


def get_llm_router(config: Optional[Dict[str, Any]] = None) -> LLMRouter:
    global _ROUTER_INSTANCE
    with _ROUTER_LOCK:
        if _ROUTER_INSTANCE is None:
            _ROUTER_INSTANCE = LLMRouter(config=config)
        elif config is not None:
            _ROUTER_INSTANCE.apply_config(config)
        return _ROUTER_INSTANCE
