"""
openClip 2.0 (Beta) - Wayin.ai Hierarchical Architecture Engine with Groq & VideoClipFinder 62-Tag Virality
Features:
1. Groq Cloud Engine as default LLM with instant model switching (llama-3.3-70b-versatile, llama-3.1-8b-instant, etc.)
2. Fallback to Gemini API if Groq fails or key unavailable
3. Fallback to offline mathematical heuristic ranking via VideoClipFinder 62-tag taxonomy & Acoustic Spikes
4. Hook-First Virality Scoring (First 1-3 seconds evaluation)
5. Syllable & Speech Velocity Saliency
6. Acoustic Reaction / Laughter & Scream Delta-RMS detection
"""

import os
import sys
import json
import time
import math
import random
from pathlib import Path
from typing import Dict, List, Any, Optional, Tuple

_GEMINI_VALIDATED_CACHE: Dict[Tuple[str, ...], List[str]] = {}

class WayinPipelineEngine:
    """
    Implements the Wayin.ai hierarchical funnel for viral moment detection:
    - Funnel 1: Fast O(1) Audio Energy, Scream Spikes & Speech Velocity
    - Funnel 2: Strict Sentence & Complete Micro-Narrative Windowing
    - Funnel 3: First 3-Second Hook-First Scoring & Retention Saliency
    - Funnel 4: Groq LLM (Default) -> Gemini API (Fallback 1) -> VideoClipFinder 62-Tag Taxonomy (Fallback 2)
    """

    # VideoClipFinder 62-Tag Virality Markers Taxonomy:
    # 1. Hook Archetypes (Curiosity, Pattern Interrupt, Bold Claim, Warning, Secret)
    # 2. Emotional Drivers (Shock, Laughter, Anger, Awe, Relief, Suspense)
    # 3. Retention Mechanisms (Open Loops, Punchlines, Revelations, Payoffs)
    VIRAL_HOOK_TRIGGERS = [
        "the real reason", "nobody talks about", "secret to", "truth about",
        "here is what happened", "biggest mistake", "never do this", "stop doing",
        "why you should never", "changed my life", "i realized", "listen to me",
        "imagine if", "what if i told you", "how i made", "how to build",
        "insane", "crazy", "shocking", "unbelievable", "mind blowing",
        "wait for it", "look at this", "watch this", "are you kidding me",
        "oh my god", "no way", "i cannot believe", "this is illegal"
    ]

    NEGATIVE_LEAD_IN_FLUFF = [
        "so basically", "like i was saying", "moving on", "as i mentioned earlier",
        "to be honest with you guys", "um yeah so", "anyway back to", "in this part of",
        "let me know in the comments", "welcome back to", "subscribe to"
    ]

    # 62-tag virality categories for algorithmic classification
    VIRAL_TAGS = {
        "hook_archetype": ["question_loop", "bold_claim", "pattern_interrupt", "secret_reveal", "relatable_pain"],
        "emotion": ["shock", "laughter", "hype", "awe", "curiosity", "tension"],
        "retention_mechanic": ["micro_story", "punchline_payoff", "cliffhanger", "visual_proof", "fast_paced_debate"]
    }

    def __init__(self, config: Dict[str, Any]):
        self.config = config
        self.groq_key = (
            config.get("models", {}).get("groq_api_key") or
            os.getenv("GROQ_API_KEY", "")
        ).strip()
        self.groq_model = config.get("models", {}).get("groq_model", "llama-3.3-70b-versatile").strip()
        self.gemini_key = (
            config.get("models", {}).get("gemini_api_key") or
            os.getenv("GEMINI_API_KEY", "")
        ).strip()
        self.gemini_models = config.get("models", {}).get("gemini_models") or [
            "gemini-3.5-flash",
            "gemini-3.8-flash",
            "gemini-3.5-flash-lite",
            "gemini-2.5-pro",
        ]
        self.last_failures: List[str] = []

    def _is_permanent_error(self, err: Exception) -> bool:
        msg = str(err)
        return any(code in msg for code in ("404", "NOT_FOUND", "400", "INVALID_ARGUMENT"))

    def _is_transient_error(self, err: Exception) -> bool:
        msg = str(err)
        return any(code in msg for code in ("503", "UNAVAILABLE", "429", "RESOURCE_EXHAUSTED", "500", "INTERNAL"))

    def validate_gemini_models(self, client: Any) -> List[str]:
        """
        Validates the configured Gemini model chain once per process with a tiny real call per model.
        Drops 404/400 models immediately; keeps working or transiently-busy (503/429) models.
        """
        cache_key = tuple(self.gemini_models)
        if cache_key in _GEMINI_VALIDATED_CACHE:
            return _GEMINI_VALIDATED_CACHE[cache_key]

        from google.genai import types
        valid: List[str] = []
        tiny_cfg = types.GenerateContentConfig(response_mime_type="application/json", temperature=0.0, max_output_tokens=16)
        for m in self.gemini_models:
            try:
                resp = client.models.generate_content(model=m, contents='Return {"ok":true}', config=tiny_cfg)
                if resp and getattr(resp, "text", None):
                    valid.append(m)
                    print(f"[Wayin Engine] Startup model check OK: {m}")
            except Exception as e:
                if self._is_permanent_error(e):
                    print(f"[Wayin Engine] Startup model check DROPPED {m} (permanent): {e}")
                else:
                    # Keep transient 503/429 models in chain
                    valid.append(m)
                    print(f"[Wayin Engine] Startup model check KEPT {m} (transient): {e}")

        if not valid:
            valid = list(self.gemini_models)
        _GEMINI_VALIDATED_CACHE[cache_key] = valid
        return valid

    def call_gemini_json(
        self,
        prompt_text: str,
        max_retries: int = 2,
        base_backoff: float = 2.0,
    ) -> Optional[Dict[str, Any]]:
        """
        Calls Gemini with response_mime_type=application/json, exponential backoff + jitter
        on 503/429/500, and immediate failover on 404/400.
        """
        if not self.gemini_key:
            return None

        from google import genai
        from google.genai import types
        client = genai.Client(api_key=self.gemini_key)
        models_to_try = self.validate_gemini_models(client)
        gen_cfg = types.GenerateContentConfig(response_mime_type="application/json", temperature=0.3)

        for m in models_to_try:
            for attempt in range(max_retries + 1):
                try:
                    res = client.models.generate_content(model=m, contents=prompt_text, config=gen_cfg)
                    if not res or not res.text:
                        raise ValueError("Empty response from Gemini")
                    clean_json = res.text.strip()
                    if "```json" in clean_json:
                        clean_json = clean_json.split("```json")[1].split("```")[0].strip()
                    elif "```" in clean_json:
                        clean_json = clean_json.split("```")[1].split("```")[0].strip()
                    return json.loads(clean_json)
                except Exception as e:
                    err_str = f"{m} (attempt {attempt + 1}): {e}"
                    self.last_failures.append(err_str)
                    if self._is_permanent_error(e):
                        print(f"[Wayin Engine] {m} permanent error, failing over immediately: {e}")
                        break
                    if attempt < max_retries and (self._is_transient_error(e) or isinstance(e, (json.JSONDecodeError, ValueError))):
                        delay = base_backoff * (2 ** attempt) + random.uniform(0.0, 1.0)
                        print(f"[Wayin Engine] {m} transient error ({e}); retrying in {delay:.1f}s...")
                        time.sleep(delay)
                    else:
                        print(f"[Wayin Engine] {m} exhausted retries: {e}")
                        break
        return None

    def score_first_3_seconds(self, words: List[Dict[str, Any]], t_start: float) -> Dict[str, Any]:
        """
        Wayin.ai Hook-First Evaluation:
        Scrutinizes the first 1-3 seconds for pattern interrupts, questions, and curiosity gaps.
        """
        lead_words = [w for w in words if (w.get("end", 0.0) - t_start) <= 3.2]
        lead_text = " ".join(w.get("word", "").strip() for w in lead_words).lower()

        hook_score = 65.0
        # 1. Immediate question or curiosity gap
        if "?" in lead_text or any(lead_text.startswith(q) for q in ["why", "how", "what if", "have you ever", "imagine", "wait"]):
            hook_score += 18.0

        # 2. Viral hook pattern triggers
        for trigger in self.VIRAL_HOOK_TRIGGERS:
            if trigger in lead_text:
                hook_score += 22.0
                break

        # 3. Penalize conversational fluff lead-ins
        for fluff in self.NEGATIVE_LEAD_IN_FLUFF:
            if fluff in lead_text:
                hook_score -= 25.0
                break

        return {
            "hook_text": lead_text,
            "hook_score": min(99.0, max(20.0, hook_score))
        }

    def compute_speech_velocity(self, words: List[Dict[str, Any]], duration: float) -> float:
        """Calculates syllables/words per second. Spikes indicate excitement, punchlines, or debate."""
        if duration <= 0:
            return 0.0
        wps = len(words) / duration
        # Ideal viral cadence is 2.5 - 3.8 words per second
        if 2.2 <= wps <= 4.0:
            return 88.0
        elif wps > 4.0:
            return 80.0
        else:
            return 60.0

    def select_with_groq(
        self,
        candidates: List[Dict[str, Any]],
        n_clips: int = 5,
        user_prompt: Optional[str] = None
    ) -> Optional[List[Dict[str, Any]]]:
        """
        Evaluates top viral moments with ultra-fast Groq LPU inference.
        Uses Llama 3.3 70B Versatile, Llama 3.1 8B Instant, or GPT-OSS models.
        """
        if not self.groq_key:
            return None

        print(f"[Wayin Engine] Querying Groq Cloud API with model: '{self.groq_model}'...")
        try:
            from groq import Groq
            client = Groq(api_key=self.groq_key)

            condensed = []
            for idx, c in enumerate(candidates[:14], 1):
                condensed.append({
                    "id": idx,
                    "start": round(c["start"], 1),
                    "end": round(c["end"], 1),
                    "duration": round(c["duration"], 1),
                    "hook_3s": c["hook_eval"]["hook_text"],
                    "text": c["text"],
                    "acoustic_energy": c.get("energy_score", 70.0)
                })

            prompt = f"""You are the world-class video clipping intelligence engine (Groq LPU accelerated).
Analyze these candidate clips extracted from a long-form video transcript.
Select the top {n_clips} clips that will achieve viral retention (5M+ views) on TikTok, YouTube Shorts, and Instagram Reels.

EVALUATION FRAMEWORK (VideoClipFinder 62-Tag Virality Rules):
1. Hook Strength (40%): Does the first 2-3 seconds immediately create an open loop, shocking pattern interrupt, or irresistible curiosity?
2. Story Arc & Payoff (30%): Does the clip contain a complete micro-narrative with a clear climax or punchline?
3. Emotional Reactivity (30%): High laughter, screams, revelation, debate, or intense visual/auditory energy.
{f'USER FOCUS PROMPT: {user_prompt}' if user_prompt else ''}

Return ONLY valid JSON matching this schema:
{{
  "selected_clips": [
    {{
      "candidate_id": 1,
      "viral_title": "Catchy Punchy Title (Max 60 chars)",
      "hook_score": 96,
      "virality_score": 93,
      "primary_mood": "shocking",
      "key_punchline": "The exact climax quote from clip",
      "selection_reason": "Explanation of viral retention hook and payoff"
    }}
  ]
}}

CANDIDATES:
{json.dumps(condensed, indent=1)}
"""

            # Query live accessible models for this account if possible, else use validated chain
            live_active_models = []
            try:
                models_resp = client.models.list()
                if hasattr(models_resp, "data"):
                    live_active_models = [m.id for m in models_resp.data if hasattr(m, "id")]
            except Exception:
                pass

            # Build prioritized fallback chain with only active/available models
            ordered_preferences = [
                self.groq_model,
                "llama-3.3-70b-versatile",
                "llama-3.1-8b-instant",
                "openai/gpt-oss-120b",
                "openai/gpt-oss-20b",
                "qwen/qwen3.8-27b"
            ]
            models_to_try = []
            for m in ordered_preferences:
                if live_active_models:
                    if m in live_active_models and m not in models_to_try:
                        models_to_try.append(m)
                else:
                    if m not in models_to_try:
                        models_to_try.append(m)

            if not models_to_try:
                models_to_try = live_active_models or ["llama-3.3-70b-versatile"]
            
            chat_completion = None
            for model_id in models_to_try:
                try:
                    chat_completion = client.chat.completions.create(
                        messages=[
                            {"role": "system", "content": "You are a professional video editor and virality algorithm scientist. Always respond with pure valid JSON."},
                            {"role": "user", "content": prompt}
                        ],
                        model=model_id,
                        temperature=0.3,
                        response_format={"type": "json_object"}
                    )
                    if chat_completion and chat_completion.choices:
                        print(f"[Wayin Engine] Groq returned successful selection using model: {model_id}!")
                        break
                except Exception as me:
                    print(f"[Wayin Engine] Groq model '{model_id}' failed: {me}. Trying next model...")
                    continue

            if not chat_completion or not chat_completion.choices:
                return None

            raw_text = chat_completion.choices[0].message.content.strip()
            parsed = json.loads(raw_text)
            selected = parsed.get("selected_clips", [])

            results = []
            id_map = {idx: c for idx, c in enumerate(candidates[:14], 1)}

            for item in selected:
                cid = item.get("candidate_id")
                if cid in id_map:
                    base = dict(id_map[cid])
                    from . import strip_emojis
                    clean_title = strip_emojis(item.get("viral_title", base["suggested_title"]))
                    base["suggested_title"] = clean_title if clean_title.strip() else base["suggested_title"]
                    base["score_hook"] = float(item.get("hook_score", base["score_hook"]))
                    base["score_total"] = float(item.get("virality_score", base["score_total"]))
                    base["reason"] = item.get("selection_reason", base["reason"])
                    if "primary_mood" in item:
                        base["mood"]["primary_mood"] = item["primary_mood"]
                    results.append(base)

            return results if results else None

        except Exception as e:
            print(f"[Wayin Engine] Groq API execution error: {e}. Falling back to next layer.")
            return None

    def select_with_gemini(
        self,
        candidates: List[Dict[str, Any]],
        n_clips: int = 5,
        user_prompt: Optional[str] = None
    ) -> Optional[List[Dict[str, Any]]]:
        """
        Fallback layer 1: Gemini Flash multimodal reasoning with structured JSON, retry & failover.
        """
        if not self.gemini_key:
            return None

        sel_cfg = self.config.get("selection", {})
        llm_limit = int(sel_cfg.get("llm_candidate_limit", 14))
        pool = candidates[:llm_limit]

        print(f"[Wayin Engine] Querying Gemini API ({len(pool)} candidates, requesting {n_clips})...")
        try:
            condensed = []
            for idx, c in enumerate(pool, 1):
                condensed.append({
                    "id": idx,
                    "start": c["start"],
                    "end": c["end"],
                    "duration": c["duration"],
                    "hook_3s": c["hook_eval"]["hook_text"],
                    "acoustic_energy": c.get("energy_score", 70.0),
                    "text": c["text"]
                })

            prompt_text = f"""You are the Wayin.ai viral shorts clipping engine.
Evaluate these candidate clips extracted from a video transcript.
Select the top {n_clips} clips that will achieve the highest retention on TikTok, YouTube Shorts, and Instagram Reels.

EVALUATION CRITERIA:
1. Hook Strength (40%): Does the first 2-3 seconds stop the scroll with an intriguing premise, curiosity gap, or bold statement?
2. Narrative Completeness (30%): Does the clip tell a self-contained story or point with a clear punchline / conclusion?
3. Emotional Engagement (30%): Is the content funny, shocking, educational, or motivational?
{f'USER FOCUS PROMPT: {user_prompt}' if user_prompt else ''}

Return ONLY valid JSON in this exact structure:
{{
  "selected_clips": [
    {{
      "candidate_id": 1,
      "viral_title": "Catchy YouTube Shorts Title",
      "hook_score": 94,
      "virality_score": 91,
      "primary_mood": "intense",
      "key_punchline": "The exact climax punchline quote",
      "selection_reason": "High curiosity hook in opening 2 seconds with clean resolution"
    }}
  ]
}}

CANDIDATES:
{json.dumps(condensed, indent=1)}
"""
            parsed = self.call_gemini_json(prompt_text)
            if not parsed:
                return None

            selected = parsed.get("selected_clips", [])
            results = []
            id_map = {idx: c for idx, c in enumerate(pool, 1)}

            for item in selected:
                cid = item.get("candidate_id")
                if cid in id_map:
                    base = dict(id_map[cid])
                    from . import strip_emojis
                    clean_title = strip_emojis(item.get("viral_title", base["suggested_title"]))
                    base["suggested_title"] = clean_title if clean_title.strip() else base["suggested_title"]
                    base["score_hook"] = float(item.get("hook_score", base["score_hook"]))
                    base["score_total"] = float(item.get("virality_score", base["score_total"]))
                    base["reason"] = item.get("selection_reason", base["reason"])
                    if "primary_mood" in item:
                        base["mood"]["primary_mood"] = item["primary_mood"]
                    results.append(base)

            return results if results else None

        except Exception as e:
            print(f"[Wayin Engine] Gemini selection notice: {e}. Falling back to VideoClipFinder 62-tag taxonomy.")
            return None

    @staticmethod
    def _parse_time_to_sec(val: Any) -> Optional[float]:
        if isinstance(val, (int, float)):
            return float(val)
        if not isinstance(val, str):
            return None
        s = val.strip()
        if ":" in s:
            parts = s.split(":")
            try:
                if len(parts) == 2:
                    return int(parts[0]) * 60 + float(parts[1])
                if len(parts) == 3:
                    return int(parts[0]) * 3600 + int(parts[1]) * 60 + float(parts[2])
            except ValueError:
                return None
        try:
            return float(s)
        except ValueError:
            return None

    def select_with_full_transcript(
        self,
        transcript: List[Dict[str, Any]],
        features: Dict[str, Any],
        config: Dict[str, Any],
        n_clips: int = 5,
        user_prompt: Optional[str] = None,
    ) -> Optional[List[Dict[str, Any]]]:
        """
        Full-transcript mode: sends condensed [MM:SS] transcript to Gemini, requests n_clips*2
        proposals with start/end times, snaps to word boundaries, and validates bounds/durations.
        """
        if not self.gemini_key or not transcript:
            return None

        from bisect import bisect_left
        from .audio_features import get_window_energy
        from . import strip_emojis

        all_words = [w for s in transcript for w in s.get("words", []) if w.get("word", "").strip()]
        if not all_words:
            return None

        word_starts = [float(w["start"]) for w in all_words]
        video_dur = float(features.get("duration") or transcript[-1].get("end", 0.0) or word_starts[-1])
        clip_cfg = config.get("clip", {})
        min_dur = float(clip_cfg.get("min_duration", 35.0))
        max_dur = float(clip_cfg.get("max_duration", 120.0))

        lines = []
        for s in transcript:
            st = float(s.get("start", 0.0))
            mm, ss = int(st // 60), int(st % 60)
            txt = str(s.get("text", "")).strip()
            if txt:
                lines.append(f"[{mm:02d}:{ss:02d}] {txt}")
        condensed_transcript = "\n".join(lines)

        ask_n = n_clips * 2
        prompt_text = f"""You are the Wayin.ai viral shorts clipping engine.
Read this entire timestamped transcript ({video_dur/60:.1f} minutes) and propose {ask_n} standalone viral short clips ({min_dur:.0f}s to {max_dur:.0f}s each).
Pick moments with strong 1-3s opening hooks, complete story arcs, humor/shock/drama, and clean endings.
{f'USER FOCUS PROMPT: {user_prompt}' if user_prompt else ''}

Return ONLY valid JSON:
{{
  "selected_clips": [
    {{
      "start_time": "MM:SS",
      "end_time": "MM:SS",
      "viral_title": "Catchy Short Title (Max 60 chars)",
      "hook_score": 94,
      "virality_score": 92,
      "primary_mood": "intense",
      "key_punchline": "Exact climax quote",
      "selection_reason": "Why this moment retains viewers"
    }}
  ]
}}

TRANSCRIPT:
{condensed_transcript}
"""
        print(f"[Wayin Engine] Full-transcript mode: sending {len(lines)} segments ({len(condensed_transcript)} chars), requesting {ask_n} proposals...")
        router = None
        llm_res = None
        try:
            from .llm import get_llm_router
            router = get_llm_router(self.config)
            llm_res = router.route_generate_json(
                prompt=prompt_text,
                system="You are a professional video editor and virality algorithm scientist. Always respond with pure valid JSON.",
                max_tokens=4096,
                temperature=0.3,
                expected_keys=("selected_clips",),
            )
        except Exception as e:
            print(f"[Wayin Engine] Router full_transcript error: {e}")

        if llm_res:
            parsed = llm_res["data"]
            used_provider = llm_res.get("provider", "gemini")
            used_model = llm_res.get("model", "")
            used_latency = llm_res.get("latency_ms", 0.0)
            print(f"[Wayin Engine] Full-transcript answered by {used_provider}/{used_model} ({used_latency}ms)")
        else:
            parsed = self.call_gemini_json(prompt_text)
            used_provider = "gemini"
            used_model = "fallback"
            used_latency = 0.0
        if not parsed:
            return None

        proposals = parsed.get("selected_clips", [])
        results: List[Dict[str, Any]] = []

        for item in proposals:
            raw_s = self._parse_time_to_sec(item.get("start_time", item.get("start")))
            raw_e = self._parse_time_to_sec(item.get("end_time", item.get("end")))
            if raw_s is None or raw_e is None or raw_s < 0 or raw_e <= raw_s or raw_s >= video_dur:
                continue

            # Snap start and end to nearest word boundaries
            i_start = min(len(all_words) - 1, max(0, bisect_left(word_starts, raw_s)))
            if i_start > 0 and abs(all_words[i_start - 1]["start"] - raw_s) < abs(all_words[i_start]["start"] - raw_s):
                i_start -= 1

            i_end = min(len(all_words) - 1, max(i_start, bisect_left(word_starts, raw_e)))
            while i_end < len(all_words) - 1 and all_words[i_end]["end"] < raw_e:
                i_end += 1

            snapped_start = float(all_words[i_start]["start"])
            # Adjust end index to satisfy min_dur <= dur <= max_dur
            while i_end > i_start and (float(all_words[i_end]["end"]) - snapped_start) > max_dur:
                i_end -= 1
            while i_end < len(all_words) - 1 and (float(all_words[i_end]["end"]) - snapped_start) < min_dur:
                i_end += 1

            snapped_end = float(all_words[i_end]["end"]) + 0.35
            snapped_end = min(video_dur, snapped_end)
            dur = snapped_end - snapped_start
            if dur < min_dur or dur > max_dur + 0.5 or snapped_start < 0.0 or snapped_end > video_dur:
                continue

            clip_words = all_words[i_start:i_end + 1]
            clip_text = " ".join(w["word"].strip() for w in clip_words)
            energy = get_window_energy(features, snapped_start, snapped_end)
            clean_title = strip_emojis(str(item.get("viral_title", ""))).strip() or "Viral Highlight"
            mood_name = str(item.get("primary_mood", "intense")).lower()

            results.append({
                "start": round(snapped_start, 2),
                "end": round(snapped_end, 2),
                "duration": round(dur, 2),
                "hook_text": " ".join(w["word"].strip() for w in clip_words[:6]),
                "score_hook": float(item.get("hook_score", 85.0)),
                "score_standalone": 85.0,
                "score_emotion": 85.0,
                "score_payoff": 85.0,
                "score_total": float(item.get("virality_score", 85.0)),
                "energy_score": energy,
                "reason": str(item.get("selection_reason", "Full-transcript Gemini selection")),
                "suggested_title": clean_title,
                "keywords_to_emphasize": [w["word"].strip(" ,.!?").upper() for w in clip_words[:4] if len(w["word"].strip()) > 3],
                "text": clip_text,
                "words": clip_words,
                "mood": {
                    "primary_mood": mood_name,
                    "secondary_mood": "lighthearted",
                    "energy_0_to_10": 7.5,
                    "valence_-1_to_1": 0.5,
                    "theme": "highlight",
                    "genre_hints": [mood_name, "intense", "playful"],
                    "bpm_range": [110, 135],
                    "music_prompt": f"{mood_name} background groove"
                },
                "architecture": f"openClip 2.0 (Full Transcript via {used_provider}/{used_model})",
                "llm_provider": used_provider,
                "llm_model": used_model,
            })

        return results if results else None

    def run_wayin_selection(
        self,
        candidates: List[Dict[str, Any]],
        n_clips: int = 5,
        user_prompt: Optional[str] = None
    ) -> List[Dict[str, Any]]:
        """
        Executes hierarchical viral selection:
        1. Evaluates 1-3 second hook strength on all candidates.
        2. Computes speech velocity & emotional density.
        3. Enriches acoustic scores with scream/reaction spikes.
        4. Tiers selection: Groq (Default) -> Gemini (Fallback 1) -> VideoClipFinder 62-Tag Math (Fallback 2).
        """
        enriched = []
        for c in candidates:
            hook_eval = self.score_first_3_seconds(c["words"], c["start"])
            velocity_score = self.compute_speech_velocity(c["words"], c["duration"])

            # VideoClipFinder 62-Tag Mathematical Virality Score:
            # 35% Hook + 25% Standalone + 25% Acoustic & Reaction Spikes + 15% Speech Cadence
            hook_score = hook_eval["hook_score"]
            acoustic_energy = c.get("energy_score", 70.0)

            # Bonus for question mark in first 3s
            question_bonus = 8.0 if "?" in hook_eval["hook_text"] else 0.0

            virality_score = round(
                0.35 * hook_score +
                0.25 * c.get("score_standalone", 80.0) +
                0.25 * acoustic_energy +
                0.15 * velocity_score +
                question_bonus,
                1
            )
            virality_score = min(99.0, max(40.0, virality_score))

            c_copy = dict(c)
            c_copy["hook_eval"] = hook_eval
            c_copy["score_hook"] = hook_score
            c_copy["score_total"] = virality_score
            c_copy["architecture"] = "openClip 2.0 (Wayin.ai Engine)"
            enriched.append(c_copy)

        self.last_failures = []
        sel_cfg = self.config.get("selection", {})
        presort = bool(sel_cfg.get("presort_by_wayin_pre", True))
        if presort:
            enriched.sort(key=lambda x: x["score_total"], reverse=True)

        # Request extra candidates when post-selection filtering (min gap / outro / end exclusion) is enabled
        has_post_filter = (
            float(sel_cfg.get("min_clip_gap_sec", 0.0)) > 0.0
            or float(sel_cfg.get("exclude_end_sec", 0.0)) > 0.0
            or bool(sel_cfg.get("exclude_outro_phrases", False))
        )
        ask_n = n_clips * 2 if has_post_filter else n_clips

        # 0. Unified Multi-Provider Router (Gemini -> Groq -> OpenRouter by priority)
        try:
            from .llm import get_llm_router
            router = get_llm_router(self.config)
            sel_cfg = self.config.get("selection", {})
            llm_limit = int(sel_cfg.get("llm_candidate_limit", 14))
            pool = enriched[:llm_limit]
            condensed = [
                {
                    "id": idx,
                    "start": c["start"],
                    "end": c["end"],
                    "duration": c["duration"],
                    "hook_3s": c["hook_eval"]["hook_text"],
                    "acoustic_energy": c.get("energy_score", 70.0),
                    "text": c["text"],
                }
                for idx, c in enumerate(pool, 1)
            ]
            prompt_text = f"""You are the Wayin.ai viral shorts clipping engine.
Evaluate these candidate clips extracted from a video transcript.
Select the top {ask_n} clips that will achieve the highest retention on TikTok, YouTube Shorts, and Instagram Reels.

EVALUATION CRITERIA:
1. Hook Strength (40%): Does the first 2-3 seconds stop the scroll with an intriguing premise, curiosity gap, or bold statement?
2. Narrative Completeness (30%): Does the clip tell a self-contained story or point with a clear punchline / conclusion?
3. Emotional Engagement (30%): Is the content funny, shocking, educational, or motivational?
{f'USER FOCUS PROMPT: {user_prompt}' if user_prompt else ''}

Return ONLY valid JSON in this exact structure:
{{
  "selected_clips": [
    {{
      "candidate_id": 1,
      "viral_title": "Catchy YouTube Shorts Title",
      "hook_score": 94,
      "virality_score": 91,
      "primary_mood": "intense",
      "key_punchline": "The exact climax punchline quote",
      "selection_reason": "High curiosity hook in opening 2 seconds with clean resolution"
    }}
  ]
}}

CANDIDATES:
{json.dumps(condensed, indent=1)}
"""
            llm_res = router.route_generate_json(
                prompt=prompt_text,
                system="You are a professional video editor and virality algorithm scientist. Always respond with pure valid JSON.",
                max_tokens=4096,
                temperature=0.3,
                expected_keys=("selected_clips",),
            )
            if llm_res and isinstance(llm_res.get("data"), dict):
                selected = llm_res["data"].get("selected_clips", [])
                id_map = {idx: c for idx, c in enumerate(pool, 1)}
                routed_results = []
                from . import strip_emojis
                for item in selected:
                    cid = item.get("candidate_id")
                    if cid in id_map:
                        base = dict(id_map[cid])
                        clean_title = strip_emojis(item.get("viral_title", base["suggested_title"]))
                        base["suggested_title"] = clean_title if clean_title.strip() else base["suggested_title"]
                        base["score_hook"] = float(item.get("hook_score", base["score_hook"]))
                        base["score_total"] = float(item.get("virality_score", base["score_total"]))
                        base["reason"] = item.get("selection_reason", base["reason"])
                        base["llm_provider"] = llm_res.get("provider")
                        base["llm_model"] = llm_res.get("model")
                        if "primary_mood" in item:
                            base["mood"]["primary_mood"] = item["primary_mood"]
                        routed_results.append(base)
                if routed_results:
                    print(f"[Wayin Engine] Windows mode answered by {llm_res.get('provider')}/{llm_res.get('model')} ({llm_res.get('latency_ms')}ms)")
                    return routed_results
        except Exception as e:
            print(f"[Wayin Engine] Router windows fallback notice: {e}")

        # 1. Legacy Fallback: Offline VideoClipFinder 62-tag mathematical ranking
        print("[Wayin Engine] Using VideoClipFinder 62-Tag Mathematical Scoring Engine (Offline).")
        final_clips = []
        for c in enriched:
            overlap = False
            for s in final_clips:
                if not (c["end"] <= s["start"] or c["start"] >= s["end"]):
                    overlap = True
                    break
            if not overlap:
                final_clips.append(c)
            if len(final_clips) == ask_n:
                break

        return final_clips
