from __future__ import annotations

import json
from types import SimpleNamespace
from typing import Any

from fastapi.testclient import TestClient

from app import (
    DEFAULT_GROQ_MODEL,
    GroqSdkProvider,
    SlidingWindowRateLimiter,
    app,
    create_app,
)


def _valid_model_payload() -> dict[str, Any]:
    return {
        "summary": {
            "en": "An elegant, heartfelt two-year anniversary gallery.",
            "ar": "معرض أنيق ودافئ يحتفي بمرور عامين من الذكريات الجميلة.",
        },
        "detectedOccasion": "anniversary",
        "cards": [
            {
                "id": "theme_1",
                "category": "theme",
                "title": {"en": "Grand Gallery", "ar": "القاعة الكلاسيكية"},
                "description": {"en": "Warm gilded frames and calm museum lighting.", "ar": "إطارات ذهبية وإضاءة هادئة."},
                "reason": {"en": "Matches an elegant, non-cheesy anniversary mood.", "ar": "يناسب الذوق الأنيق الهادئ."},
                "relevanceScore": 96,
                "payload": {
                    "themeId": "grand-gallery",
                    "occasionTemplateId": "anniversary",
                    "suggestedTitle": {"en": "Two Years of Us", "ar": "عامان من حكايتنا"},
                },
            },
            {
                "id": "welcome_1",
                "category": "welcome_wall",
                "title": {"en": "Welcome Wall", "ar": "جدار الترحيب"},
                "description": {"en": "A warm greeting in the lobby.", "ar": "ترحيب دافئ في البهو."},
                "reason": {"en": "Sets a calm romantic tone right at the entrance.", "ar": "يمنح أجواء دافئة عند الدخول."},
                "relevanceScore": 92,
                "payload": {
                    "slotSpecial": "welcome",
                    "text": {"en": "Two years of memories we built together.", "ar": "عامان من أجمل الذكريات معاً."},
                    "styleId": "golden-engraved",
                    "fontId": "playfair",
                    "color": "#D4AF37",
                    "animation": "writeOn",
                },
            },
            {
                "id": "final_1",
                "category": "final_wall",
                "title": {"en": "Final Letter", "ar": "الرسالة الختامية"},
                "description": {"en": "Closing reflection at the end of the tour.", "ar": "كلمة ختامية في نهاية الجولة."},
                "reason": {"en": "Leaves a lasting emotional finish.", "ar": "يترك أثراً جميلاً في النهاية."},
                "relevanceScore": 90,
                "payload": {
                    "slotSpecial": "message",
                    "text": {"en": "Here is to every chapter still ahead of us.", "ar": "إلى كل الفصول القادمة في حكايتنا."},
                    "styleId": "handwritten-ink",
                    "fontId": "amiri",
                    "color": "#7C2D12",
                    "animation": "writeOn",
                },
            },
        ],
    }


class _FakeCompletions:
    def __init__(self, handler: Any) -> None:
        self._handler = handler
        self.last_kwargs: dict[str, Any] = {}

    def create(self, **kwargs: Any) -> Any:
        self.last_kwargs = kwargs
        return self._handler(**kwargs)


def _make_fake_client(handler: Any) -> tuple[Any, _FakeCompletions]:
    comp = _FakeCompletions(handler)
    client = SimpleNamespace(chat=SimpleNamespace(completions=comp))
    return client, comp


def test_health_default_model_and_privacy_headers() -> None:
    client = TestClient(app)
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is True
    assert body["service"] == "museum-ai"
    assert body["contractVersion"] == "1.0.0"
    assert body["phase"] == 8
    assert body["aiModel"] == DEFAULT_GROQ_MODEL == "qwen/qwen3.8-27b"
    assert res.headers["x-robots-tag"] == "noindex, nofollow"


def test_recommend_valid_groq_sdk_structured_output_uses_exact_model() -> None:
    fake_client, fake_comp = _make_fake_client(
        lambda **_: SimpleNamespace(
            choices=[
                SimpleNamespace(
                    message=SimpleNamespace(content="<think>internal</think>" + json.dumps(_valid_model_payload()))
                )
            ]
        )
    )
    provider = GroqSdkProvider(
        api_key="gsk_test_fake_key_never_real_12345",
        client_factory=lambda _k, _t: fake_client,
    )
    client = TestClient(create_app(provider=provider))
    res = client.post(
        "/recommend",
        json={
            "text": "I want to make a romantic museum for my girlfriend. We have been together for two years.",
            "locale": "en",
            "occasion": "anniversary",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is True
    assert body["source"] == "ai"
    assert body["provider"] == "groq"
    assert body["model"] == "qwen/qwen3.8-27b"
    assert body["photoAnalysisUsed"] is False
    assert fake_comp.last_kwargs["model"] == "qwen/qwen3.8-27b"
    assert len(body["cards"]) == 3


def test_recommend_missing_key_falls_back_cleanly_en_and_ar() -> None:
    provider = GroqSdkProvider(api_key="")
    client = TestClient(create_app(provider=provider))

    en_res = client.post(
        "/recommend",
        json={"text": "A birthday museum for someone who loves flowers, books, and music.", "locale": "en"},
    )
    assert en_res.status_code == 200
    en_body = en_res.json()
    assert en_body["source"] == "fallback"
    assert en_body["provider"] == "rule-based"
    assert en_body["fallbackReason"] == "not_configured"
    assert en_body["detectedOccasion"] == "birthday"
    assert en_body["photoAnalysisUsed"] is False

    ar_res = client.post(
        "/recommend",
        json={"text": "أريد عمل متحف عن صداقة الطفولة والذكريات الجميلة والضحك معاً", "locale": "ar"},
    )
    assert ar_res.status_code == 200
    ar_body = ar_res.json()
    assert ar_body["source"] == "fallback"
    assert len(ar_body["cards"]) >= 5
    assert any(c["category"] == "welcome_wall" for c in ar_body["cards"])


def test_recommend_rejects_html_urls_and_unknown_ids_from_model_and_falls_back() -> None:
    bad_payload = _valid_model_payload()
    bad_payload["cards"][0]["payload"]["themeId"] = "non-existent-theme"
    fake_client, _ = _make_fake_client(
        lambda **_: SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(bad_payload)))]
        )
    )
    provider = GroqSdkProvider(
        api_key="gsk_test_fake_key_never_real_12345",
        client_factory=lambda _k, _t: fake_client,
    )
    client = TestClient(create_app(provider=provider))
    res = client.post("/recommend", json={"text": "A romantic museum for our anniversary", "locale": "en"})
    assert res.status_code == 200
    body = res.json()
    assert body["source"] == "fallback"
    assert body["fallbackReason"] == "invalid_output"

    # Script injection inside model response also rejected cleanly -> fallback
    xss_payload = _valid_model_payload()
    xss_payload["cards"][1]["payload"]["text"]["en"] = "<script>alert(1)</script> Hello"
    fake_client2, _ = _make_fake_client(
        lambda **_: SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(xss_payload)))]
        )
    )
    provider2 = GroqSdkProvider(
        api_key="gsk_test_fake_key_never_real_12345",
        client_factory=lambda _k, _t: fake_client2,
    )
    client2 = TestClient(create_app(provider=provider2))
    res2 = client2.post("/recommend", json={"text": "A romantic museum for our anniversary", "locale": "en"})
    assert res2.status_code == 200
    assert res2.json()["source"] == "fallback"
    assert res2.json()["fallbackReason"] == "invalid_output"


def test_recommend_handles_timeout_and_disabled_and_validation_and_rate_limit() -> None:
    def _boom(**_: Any) -> Any:
        raise TimeoutError("simulated timeout")

    fake_client, _ = _make_fake_client(_boom)
    provider = GroqSdkProvider(
        api_key="gsk_test_fake_key_never_real_12345",
        client_factory=lambda _k, _t: fake_client,
    )
    client = TestClient(create_app(provider=provider, rate_limiter=SlidingWindowRateLimiter(limit=3, window_sec=60)))

    # Rejects unexpected photo field (strict schema)
    bad = client.post(
        "/recommend",
        json={"text": "Our romantic anniversary trip", "locale": "en", "photos": ["data:image/png;base64,AAA"]},
    )
    assert bad.status_code == 400
    assert bad.json()["code"] == "INVALID_AI_REQUEST"

    # Rejects too short text
    short = client.post("/recommend", json={"text": "hi", "locale": "en"})
    assert short.status_code == 400

    # Timeout falls back safely without leaking secrets
    ok = client.post("/recommend", json={"text": "Our trips and funny moments together", "locale": "en"})
    assert ok.status_code == 200
    body = ok.json()
    assert body["source"] == "fallback"
    assert body["fallbackReason"] == "timeout"
    assert "gsk_test_fake_key" not in json.dumps(body)

    # Next request hits rate limit (limit=3; 3 requests already counted!)
    limited = client.post("/recommend", json={"text": "Our trips and funny moments together", "locale": "en"})
    assert limited.status_code == 429
    assert limited.json()["code"] == "AI_RATE_LIMITED"


def test_no_emoji_in_fallback_profiles_and_strips_emoji_from_groq_output() -> None:
    from app import EMOJI_STRIP_RE, FALLBACK_PROFILES, build_system_prompt

    # 1. Every rule-based fallback profile string must be completely emoji-free and exclamation-free (R-178, R-244)
    for prof in FALLBACK_PROFILES:
        for field in (
            prof.title_en,
            prof.title_ar,
            prof.summary_en,
            prof.summary_ar,
            prof.welcome_en,
            prof.welcome_ar,
            prof.final_en,
            prof.final_ar,
            prof.quote_en,
            prof.quote_ar,
            prof.guestbook_en,
            prof.guestbook_ar,
            prof.reason_en,
            prof.reason_ar,
        ):
            assert EMOJI_STRIP_RE.search(field) is None, f"Emoji in fallback {prof.key}: {field}"
            assert "!" not in field, f"Exclamation in fallback {prof.key}: {field}"

    # 2. System prompt explicitly forbids emoji, sparkle language, and exclamation marks (R-179)
    sys_prompt = build_system_prompt(("grand-gallery",), ("golden-engraved",), ("playfair",))
    assert "NEVER use emojis" in sys_prompt

    # 3. Mocked Groq payload containing EN & AR emojis is sanitized cleanly (R-180, R-244)
    emoji_payload = _valid_model_payload()
    emoji_payload["summary"]["en"] = "A quiet gallery of memories ✨❤️"
    emoji_payload["summary"]["ar"] = "معرض هادئ لأجمل الذكريات ✨❤️"
    emoji_payload["cards"][1]["payload"]["text"]["en"] = "Welcome inside 💌"
    emoji_payload["cards"][1]["payload"]["text"]["ar"] = "أهلًا بك في الداخل 💌"

    fake_client, _ = _make_fake_client(
        lambda **_: SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(emoji_payload)))]
        )
    )
    provider = GroqSdkProvider(
        api_key="gsk_test_fake_key_never_real_12345",
        client_factory=lambda _k, _t: fake_client,
    )
    client = TestClient(create_app(provider=provider))
    res = client.post(
        "/recommend",
        json={"text": "Two quiet years together by the sea", "locale": "en", "occasion": "anniversary"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["source"] == "ai"
    assert body["summary"]["en"] == "A quiet gallery of memories"
    assert body["summary"]["ar"] == "معرض هادئ لأجمل الذكريات"
    assert body["cards"][1]["payload"]["text"]["en"] == "Welcome inside"
    assert body["cards"][1]["payload"]["text"]["ar"] == "أهلًا بك في الداخل"
    assert EMOJI_STRIP_RE.search(json.dumps(body, ensure_ascii=False)) is None


def test_phase9_manifest_theme_routing_and_nonexistent_id_dropping() -> None:
    from app import AVAILABLE_THEME_IDS

    assert len(AVAILABLE_THEME_IDS) == 16
    client = TestClient(create_app(provider=GroqSdkProvider(api_key="")))

    cases = [
        ("Trip along the Nile and Luxor Egyptian temple memories", "en", "egyptian-temple"),
        ("متحف لرحلتنا إلى مصر والأقصر والنيل", "ar", "egyptian-temple"),
        ("Quiet Kyoto tea house and Japanese zen garden", "en", "japanese-zen"),
        ("ذكريات رحلتنا الهادئة في اليابان وكيوتو", "ar", "japanese-zen"),
        ("Marrakech terracotta courtyard Moroccan riad lanterns", "en", "moroccan-riad"),
        ("متحف عن المغرب ومراكش والزليج", "ar", "moroccan-riad"),
        ("Istanbul Ottoman palace and Iznik tiles in Turkey", "en", "ottoman-turkish-palace"),
        ("ذكريات رحلتنا إلى تركيا واسطنبول وقصر عثماني", "ar", "ottoman-turkish-palace"),
        ("Dramatic stone arches and stained glass gothic cathedral", "en", "gothic-cathedral"),
        ("1920s jazz party with brass and teal art deco glamour", "en", "art-deco"),
    ]
    for prompt, locale, expected in cases:
        res = client.post("/recommend", json={"text": prompt, "locale": locale})
        assert res.status_code == 200
        cards = res.json()["cards"]
        theme_cards = [c for c in cards if c["category"] == "theme"]
        assert len(theme_cards) == 1
        assert theme_cards[0]["payload"]["themeId"] == expected

    # Model returns 1 nonexistent theme card + 1 valid theme card -> invalid dropped cleanly
    mixed_payload = _valid_model_payload()
    bogus = json.loads(json.dumps(mixed_payload["cards"][0]))
    bogus["id"] = "theme_fake"
    bogus["payload"]["themeId"] = "nonexistent-atlantis-theme"
    mixed_payload["cards"] = [bogus, *mixed_payload["cards"]]

    fake_client, _ = _make_fake_client(
        lambda **_: SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(mixed_payload)))]
        )
    )
    provider = GroqSdkProvider(
        api_key="gsk_test_fake_key_never_real_12345",
        client_factory=lambda _k, _t: fake_client,
    )
    ai_client = TestClient(create_app(provider=provider))
    res = ai_client.post("/recommend", json={"text": "Romantic anniversary museum", "locale": "en"})
    assert res.status_code == 200
    body = res.json()
    assert body["source"] == "ai"
    theme_ids = [c["payload"]["themeId"] for c in body["cards"] if c["category"] == "theme"]
    assert "nonexistent-atlantis-theme" not in theme_ids
    assert len(theme_ids) == 1

