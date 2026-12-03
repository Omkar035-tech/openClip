import json
import re
import time
from typing import Any, Dict, List, Optional, Sequence

import httpx

_KEY_PATTERNS = [
    re.compile(r"(AIza[0-9A-Za-z\-_]{20,})"),
    re.compile(r"(gsk_[0-9A-Za-z\-_]{16,})"),
    re.compile(r"(sk-or-v1-[0-9A-Za-z\-_]{16,})"),
    re.compile(r"(sk-[0-9A-Za-z\-_]{20,})"),
]


def sanitize_secret_text(text: Any, extra_secrets: Sequence[str] = ()) -> str:
    """Redacts API keys and bearer tokens from error messages, logs, and tracebacks."""
    s = str(text or "")
    for sec in extra_secrets:
        if sec and len(sec) >= 6:
            s = s.replace(sec, f"***{sec[-4:]}")
    for pat in _KEY_PATTERNS:
        s = pat.sub(lambda m: f"***{m.group(1)[-4:]}", s)
    s = re.sub(r"(Bearer\s+)[A-Za-z0-9\-_\.]+", r"\1***", s, flags=re.IGNORECASE)
    s = re.sub(r"([?&]key=)[^&\s]+", r"\1***", s, flags=re.IGNORECASE)
    return s


class ProviderError(Exception):
    """Normalized provider exception with HTTP status and classification flags."""

    def __init__(
        self,
        message: str,
        *,
        provider: str = "",
        model: str = "",
        status_code: Optional[int] = None,
        retry_after: Optional[float] = None,
        is_auth_error: bool = False,
        is_rate_limit: bool = False,
        is_bad_model: bool = False,
        is_bad_json: bool = False,
        is_timeout: bool = False,
        is_oversized: bool = False,
    ):
        super().__init__(sanitize_secret_text(message))
        self.provider = provider
        self.model = model
        self.status_code = status_code
        self.retry_after = retry_after
        self.is_auth_error = is_auth_error
        self.is_rate_limit = is_rate_limit
        self.is_bad_model = is_bad_model
        self.is_bad_json = is_bad_json
        self.is_timeout = is_timeout
        self.is_oversized = is_oversized


def extract_and_parse_json(
    raw_text: str,
    expected_keys: Optional[Sequence[str]] = None,
) -> Any:
    """
    Strips markdown code fences, extracts the first balanced {...} or [...] block,
    parses JSON, and optionally validates required top-level keys on dicts.
    """
    if not raw_text or not str(raw_text).strip():
        raise ValueError("Empty response text")

    text = str(raw_text).strip()
    if "```" in text:
        fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", text, flags=re.IGNORECASE)
        if fence_match:
            text = fence_match.group(1).strip()

    # Fast path
    parsed = None
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError:
        # Extract first balanced {...} or [...]
        start_idx = None
        open_ch = None
        close_ch = None
        for idx, ch in enumerate(text):
            if ch in "{[":
                start_idx = idx
                open_ch = ch
                close_ch = "}" if ch == "{" else "]"
                break
        if start_idx is None:
            raise ValueError("No JSON object or array found in response")

        depth = 0
        in_str = False
        escaped = False
        end_idx = None
        for idx in range(start_idx, len(text)):
            ch = text[idx]
            if in_str:
                if escaped:
                    escaped = False
                elif ch == "\\":
                    escaped = True
                elif ch == '"':
                    in_str = False
            else:
                if ch == '"':
                    in_str = True
                elif ch == open_ch:
                    depth += 1
                elif ch == close_ch:
                    depth -= 1
                    if depth == 0:
                        end_idx = idx + 1
                        break
        if end_idx is None:
            raise ValueError("Unbalanced JSON brackets in response")
        parsed = json.loads(text[start_idx:end_idx])

    if not isinstance(parsed, (dict, list)):
        raise ValueError("Parsed JSON must be an object or array")

    if expected_keys:
        if not isinstance(parsed, dict):
            raise ValueError("Expected JSON object with required keys")
        missing = [k for k in expected_keys if k not in parsed]
        if missing:
            raise ValueError(f"JSON missing required keys: {missing}")

    return parsed


def _parse_retry_after(headers: Any) -> Optional[float]:
    if not headers:
        return None
    val = headers.get("Retry-After") or headers.get("retry-after")
    if not val:
        return None
    try:
        return max(0.0, float(val))
    except ValueError:
        return None


def _classify_http_status(status_code: Optional[int], msg: str) -> Dict[str, bool]:
    low = msg.lower()
    is_auth = status_code in (401, 403) or "api key not valid" in low or "invalid api key" in low or "unauthorized" in low
    is_rl = status_code == 429 or "resource_exhausted" in low or "rate limit" in low
    is_oversized = status_code == 413 or "context_length_exceeded" in low or "too large" in low
    is_bad_model = (status_code in (400, 404) and not is_auth and not is_oversized) or "not_found" in low or "model_not_found" in low
    is_timeout = "timeout" in low or "timed out" in low or status_code == 504
    return {
        "is_auth_error": is_auth,
        "is_rate_limit": is_rl,
        "is_oversized": is_oversized,
        "is_bad_model": is_bad_model,
        "is_timeout": is_timeout,
    }


class BaseLLMProvider:
    name: str = "base"
    suggested_defaults: List[str] = []

    def __init__(self, api_key: str):
        self.api_key = (api_key or "").strip()

    def list_models(self) -> List[Dict[str, Any]]:
        raise NotImplementedError

    def _raw_generate(
        self,
        *,
        prompt: str,
        system: str,
        model: str,
        max_tokens: int,
        temperature: float,
        use_json_mode: bool,
    ) -> Dict[str, Any]:
        """Returns {'raw_text': str, 'usage': dict}."""
        raise NotImplementedError

    def _supports_json_mode(self, model: str) -> bool:
        return True

    def generate_json(
        self,
        prompt: str,
        system: str = "You are a helpful assistant. Respond with valid JSON only.",
        model: Optional[str] = None,
        max_tokens: int = 4096,
        temperature: float = 0.3,
        expected_keys: Optional[Sequence[str]] = None,
    ) -> Dict[str, Any]:
        chosen_model = model or (self.suggested_defaults[0] if self.suggested_defaults else "")
        if not chosen_model:
            raise ProviderError("No model specified", provider=self.name, is_bad_model=True)

        use_json = self._supports_json_mode(chosen_model)
        eff_prompt = prompt if use_json else f"{prompt}\n\nIMPORTANT: Return ONLY valid JSON. Do not include markdown or extra text."

        t0 = time.perf_counter()
        raw_res = self._raw_generate(
            prompt=eff_prompt,
            system=system,
            model=chosen_model,
            max_tokens=max_tokens,
            temperature=temperature,
            use_json_mode=use_json,
        )
        raw_text = raw_res.get("raw_text", "")
        usage = dict(raw_res.get("usage") or {})

        try:
            parsed = extract_and_parse_json(raw_text, expected_keys=expected_keys)
        except Exception as parse_err:
            # Retry ONCE with a repair prompt before counting as a failure
            repair_prompt = (
                "Your previous output was not valid JSON "
                f"({parse_err}). Return valid JSON only with no markdown or prose.\n\n"
                f"Previous output:\n{raw_text[:2000]}"
            )
            raw_res2 = self._raw_generate(
                prompt=repair_prompt,
                system="Return valid JSON only.",
                model=chosen_model,
                max_tokens=max_tokens,
                temperature=0.1,
                use_json_mode=use_json,
            )
            raw_text2 = raw_res2.get("raw_text", "")
            u2 = raw_res2.get("usage") or {}
            for k in ("prompt_tokens", "completion_tokens", "total_tokens"):
                if k in u2 or k in usage:
                    usage[k] = int(usage.get(k, 0) or 0) + int(u2.get(k, 0) or 0)
            try:
                parsed = extract_and_parse_json(raw_text2, expected_keys=expected_keys)
                raw_text = raw_text2
            except Exception as err2:
                raise ProviderError(
                    f"Invalid JSON after repair retry: {err2}",
                    provider=self.name,
                    model=chosen_model,
                    is_bad_json=True,
                )

        latency_ms = round((time.perf_counter() - t0) * 1000.0, 1)
        return {
            "data": parsed,
            "usage": usage,
            "latency_ms": latency_ms,
            "raw_text": raw_text,
            "model": chosen_model,
            "provider": self.name,
        }

    def probe(self, model: Optional[str] = None) -> Dict[str, Any]:
        return self.generate_json(
            prompt='Return {"ok": true, "n": 3}',
            system="Respond with valid JSON only.",
            model=model,
            max_tokens=256,
            temperature=0.0,
            expected_keys=("ok",),
        )


class GeminiProvider(BaseLLMProvider):
    name = "gemini"
    suggested_defaults = ["gemini-3.5-flash-lite", "gemini-3.5-flash"]

    _EXCLUDED_SUBSTRINGS = ("image", "embedding", "tts", "audio", "nano-banana", "imagen", "veo", "aqa")

    def _client(self):
        from google import genai
        return genai.Client(api_key=self.api_key)

    def list_models(self) -> List[Dict[str, Any]]:
        if not self.api_key:
            return []
        try:
            client = self._client()
            out: List[Dict[str, Any]] = []
            for m in client.models.list():
                mid = (getattr(m, "name", "") or "").replace("models/", "")
                if not mid or "gemini" not in mid.lower():
                    continue
                low = mid.lower()
                if any(ex in low for ex in self._EXCLUDED_SUBSTRINGS):
                    continue
                methods = getattr(m, "supported_actions", None) or getattr(m, "supported_generation_methods", None) or []
                if methods and "generateContent" not in methods:
                    continue
                ctx = getattr(m, "input_token_limit", None)
                disp = getattr(m, "display_name", None) or mid
                out.append({
                    "id": mid,
                    "label": disp,
                    "supports_json": True,
                    "context_len": int(ctx) if ctx else None,
                    "is_free": False,
                })
            return out
        except Exception as e:
            raise self._wrap_error(e, model="")

    def _wrap_error(self, e: Exception, model: str) -> ProviderError:
        if isinstance(e, ProviderError):
            return e
        msg = sanitize_secret_text(e, [self.api_key])
        status = getattr(e, "code", None) or getattr(e, "status_code", None)
        if status is None:
            m = re.search(r"\b(400|401|403|404|413|429|500|502|503|504)\b", msg)
            if m:
                status = int(m.group(1))
        flags = _classify_http_status(status, msg)
        return ProviderError(msg, provider=self.name, model=model, status_code=status, **flags)

    def _raw_generate(
        self,
        *,
        prompt: str,
        system: str,
        model: str,
        max_tokens: int,
        temperature: float,
        use_json_mode: bool,
    ) -> Dict[str, Any]:
        from google.genai import types
        try:
            client = self._client()
            cfg = types.GenerateContentConfig(
                response_mime_type="application/json" if use_json_mode else "text/plain",
                temperature=temperature,
                max_output_tokens=max(256, int(max_tokens)),
                system_instruction=system or None,
            )
            res = client.models.generate_content(model=model, contents=prompt, config=cfg)
            raw_text = (getattr(res, "text", None) or "").strip()
            um = getattr(res, "usage_metadata", None)
            usage = {
                "prompt_tokens": int(getattr(um, "prompt_token_count", 0) or 0),
                "completion_tokens": int(getattr(um, "candidates_token_count", 0) or 0),
                "total_tokens": int(getattr(um, "total_token_count", 0) or 0),
            }
            return {"raw_text": raw_text, "usage": usage}
        except Exception as e:
            raise self._wrap_error(e, model=model)


class GroqProvider(BaseLLMProvider):
    name = "groq"
    suggested_defaults = ["openai/gpt-oss-20b", "openai/gpt-oss-120b"]

    _EXCLUDED_SUBSTRINGS = ("prompt-guard", "safeguard", "whisper", "orpheus", "tts")

    def _client(self):
        from groq import Groq
        return Groq(api_key=self.api_key, timeout=60.0)

    def list_models(self) -> List[Dict[str, Any]]:
        if not self.api_key:
            return []
        try:
            client = self._client()
            resp = client.models.list()
            out: List[Dict[str, Any]] = []
            for m in getattr(resp, "data", []) or []:
                mid = getattr(m, "id", "") or ""
                if not mid:
                    continue
                low = mid.lower()
                if any(ex in low for ex in self._EXCLUDED_SUBSTRINGS):
                    continue
                if getattr(m, "active", True) is False:
                    continue
                ctx = getattr(m, "context_window", None)
                out.append({
                    "id": mid,
                    "label": mid,
                    "supports_json": True,
                    "context_len": int(ctx) if ctx else None,
                    "is_free": False,
                })
            return out
        except Exception as e:
            raise self._wrap_error(e, model="")

    def _wrap_error(self, e: Exception, model: str) -> ProviderError:
        if isinstance(e, ProviderError):
            return e
        msg = sanitize_secret_text(e, [self.api_key])
        status = getattr(e, "status_code", None)
        resp = getattr(e, "response", None)
        retry_after = _parse_retry_after(getattr(resp, "headers", None))
        if status is None and resp is not None:
            status = getattr(resp, "status_code", None)
        if status is None:
            m = re.search(r"\b(400|401|403|404|413|429|500|502|503|504)\b", msg)
            if m:
                status = int(m.group(1))
        flags = _classify_http_status(status, msg)
        return ProviderError(msg, provider=self.name, model=model, status_code=status, retry_after=retry_after, **flags)

    def _raw_generate(
        self,
        *,
        prompt: str,
        system: str,
        model: str,
        max_tokens: int,
        temperature: float,
        use_json_mode: bool,
    ) -> Dict[str, Any]:
        client = self._client()
        kwargs: Dict[str, Any] = {
            "model": model,
            "messages": [
                {"role": "system", "content": system or "You are a helpful assistant."},
                {"role": "user", "content": prompt},
            ],
            "temperature": temperature,
            "max_tokens": max(256, int(max_tokens)),
            "stream": False,
        }
        if "gpt-oss" in model.lower():
            kwargs["reasoning_effort"] = "low" if max_tokens <= 512 else "medium"
        if use_json_mode:
            kwargs["response_format"] = {"type": "json_object"}

        try:
            comp = client.chat.completions.create(**kwargs)
        except Exception as e:
            err = self._wrap_error(e, model=model)
            # If response_format is unsupported by this model, fall back to prompt-instructed JSON
            if use_json_mode and err.status_code == 400 and "response_format" in str(err).lower():
                kwargs.pop("response_format", None)
                kwargs["messages"][1]["content"] = f"{prompt}\n\nReturn ONLY valid JSON."
                try:
                    comp = client.chat.completions.create(**kwargs)
                except Exception as e2:
                    raise self._wrap_error(e2, model=model)
            else:
                raise err

        raw_text = ""
        if comp and getattr(comp, "choices", None):
            raw_text = (comp.choices[0].message.content or "").strip()
        u = getattr(comp, "usage", None)
        usage = {
            "prompt_tokens": int(getattr(u, "prompt_tokens", 0) or 0),
            "completion_tokens": int(getattr(u, "completion_tokens", 0) or 0),
            "total_tokens": int(getattr(u, "total_tokens", 0) or 0),
        }
        return {"raw_text": raw_text, "usage": usage}


class OpenRouterProvider(BaseLLMProvider):
    name = "openrouter"
    suggested_defaults = [
        "meta-llama/llama-3.3-70b-instruct:free",
        "google/gemma-3-27b-it:free",
    ]
    BASE_URL = "https://openrouter.ai/api/v1"

    def __init__(self, api_key: str):
        super().__init__(api_key)
        self._json_support_map: Dict[str, bool] = {}

    def _headers(self) -> Dict[str, str]:
        return {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
            "HTTP-Referer": "https://github.com/openClip",
            "X-Title": "openClip Studio",
        }

    def _supports_json_mode(self, model: str) -> bool:
        return self._json_support_map.get(model, False)

    def list_models(self) -> List[Dict[str, Any]]:
        if not self.api_key:
            return []
        try:
            with httpx.Client(timeout=15.0) as client:
                resp = client.get(f"{self.BASE_URL}/models", headers=self._headers())
            if resp.status_code >= 400:
                raise ProviderError(
                    sanitize_secret_text(resp.text[:300], [self.api_key]),
                    provider=self.name,
                    status_code=resp.status_code,
                    **_classify_http_status(resp.status_code, resp.text),
                )
            data = resp.json().get("data", []) or []
            out: List[Dict[str, Any]] = []
            for m in data:
                mid = m.get("id") or ""
                if not mid:
                    continue
                arch = m.get("architecture") or {}
                out_mods = arch.get("output_modalities") or []
                modality = str(arch.get("modality") or "")
                if out_mods:
                    if "text" not in out_mods:
                        continue
                elif modality and "->text" not in modality:
                    continue

                pricing = m.get("pricing") or {}
                try:
                    p_in = float(pricing.get("prompt", 1) or 0)
                    p_out = float(pricing.get("completion", 1) or 0)
                    is_free = (p_in == 0.0 and p_out == 0.0)
                except (TypeError, ValueError):
                    is_free = False

                sup_params = m.get("supported_parameters") or []
                supports_json = ("response_format" in sup_params) or ("structured_outputs" in sup_params)
                self._json_support_map[mid] = supports_json

                out.append({
                    "id": mid,
                    "label": m.get("name") or mid,
                    "supports_json": supports_json,
                    "context_len": int(m["context_length"]) if m.get("context_length") else None,
                    "is_free": is_free,
                })
            return out
        except ProviderError:
            raise
        except Exception as e:
            msg = sanitize_secret_text(e, [self.api_key])
            raise ProviderError(msg, provider=self.name, **_classify_http_status(None, msg))

    def _raw_generate(
        self,
        *,
        prompt: str,
        system: str,
        model: str,
        max_tokens: int,
        temperature: float,
        use_json_mode: bool,
    ) -> Dict[str, Any]:
        payload: Dict[str, Any] = {
            "model": model,
            "messages": [
                {"role": "system", "content": system or "You are a helpful assistant."},
                {"role": "user", "content": prompt},
            ],
            "temperature": temperature,
            "max_tokens": max(256, int(max_tokens)),
            "stream": False,
        }
        if use_json_mode:
            payload["response_format"] = {"type": "json_object"}

        try:
            with httpx.Client(timeout=60.0) as client:
                resp = client.post(f"{self.BASE_URL}/chat/completions", headers=self._headers(), json=payload)
        except httpx.TimeoutException as e:
            raise ProviderError(f"OpenRouter timeout: {e}", provider=self.name, model=model, is_timeout=True)
        except Exception as e:
            msg = sanitize_secret_text(e, [self.api_key])
            raise ProviderError(msg, provider=self.name, model=model, **_classify_http_status(None, msg))

        if resp.status_code >= 400:
            err_msg = sanitize_secret_text(resp.text[:300], [self.api_key])
            raise ProviderError(
                err_msg,
                provider=self.name,
                model=model,
                status_code=resp.status_code,
                retry_after=_parse_retry_after(resp.headers),
                **_classify_http_status(resp.status_code, err_msg),
            )

        body = resp.json()
        choices = body.get("choices") or []
        raw_text = ""
        if choices:
            raw_text = (choices[0].get("message", {}).get("content") or "").strip()
        u = body.get("usage") or {}
        usage = {
            "prompt_tokens": int(u.get("prompt_tokens", 0) or 0),
            "completion_tokens": int(u.get("completion_tokens", 0) or 0),
            "total_tokens": int(u.get("total_tokens", 0) or 0),
        }
        return {"raw_text": raw_text, "usage": usage}
