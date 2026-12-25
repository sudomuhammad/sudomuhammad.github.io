"""Unit tests for the pure parts of build_map (no model download, no UMAP)."""

import base64

import numpy as np
import pytest

import build_map as bm

THEMES: list[bm.Theme] = [
    {"key": "llm", "name": "LLM work", "summary": ""},
    {"key": "ml", "name": "ML", "summary": ""},
]

CV = {
    "person": {"line": "I build AI.", "summary": "Five years."},
    "roles": [
        {
            "title": "AI Engineer",
            "org": "Acme",
            "theme": "llm",
            "context": "Builds agents.",
            "points": [
                {"title": "RAG", "text": "Built RAG with Qdrant."},
                {"title": "Deploys", "text": "Deployed with Docker.", "theme": "ml"},
            ],
            "tech": ["Qdrant", "Docker", "Rust", "Go"],
        },
        {"title": "Analyst", "org": "Beta", "theme": "ml", "context": "Reports.", "points": [], "tech": ["Excel"]},
    ],
    "education": [
        {"degree": "MSc AI", "org": "Uni", "theme": "ml", "note": "Thesis on NLP."},
        {"degree": "BSc EE", "org": "Uni"},
    ],
    "skills": [
        {"theme": "llm", "items": ["Qdrant"]},
        {"theme": "ml", "items": ["topic modelling", "Rust", "Excel", "Docker"]},
    ],
    "facts": ["Open to relocation."],
}


def collect(cv=CV):
    return bm.collect_passages(cv, THEMES)


class TestCollectPassages:
    def test_ids_are_sequential_and_kinds_cover_cv(self):
        passages = collect()
        assert [p["id"] for p in passages] == list(range(len(passages)))
        kinds = [p["kind"] for p in passages]
        assert kinds.count("point") == 2
        assert kinds.count("tools") == 2
        assert kinds.count("education") == 2
        assert kinds.count("skills") == 2
        assert kinds.count("fact") == 1

    def test_every_passage_has_a_title(self):
        passages = collect()
        titles = {p["kind"]: p["title"] for p in passages}
        assert [p["title"] for p in passages if p["kind"] == "point"] == ["RAG", "Deploys"]
        assert titles["context"] == "Beta"  # role context is titled by its org
        assert titles["tools"] == "Beta toolkit"
        assert titles["skills"] == "ML"  # skills are titled by their theme
        assert all(p["title"] for p in passages)

    def test_education_note_is_optional(self):
        texts = [p["text"] for p in collect() if p["kind"] == "education"]
        assert texts == ["MSc AI, Uni. Thesis on NLP.", "BSc EE, Uni."]

    def test_points_inherit_the_role_theme_unless_they_name_one(self):
        themes = {p["title"]: p["theme"] for p in collect() if p["kind"] in ("point", "context", "tools")}
        assert themes == {"Acme": 0, "RAG": 0, "Deploys": 1, "Acme toolkit": 0, "Beta": 1, "Beta toolkit": 1}

    def test_only_tagged_prose_is_drawn(self):
        # Untagged passages and lists (tools, skills) stay searchable but get no place on the map.
        hidden = {p["title"] for p in collect() if not bm.is_drawn(p)}
        assert hidden == {"BSc EE", "About", "Acme toolkit", "Beta toolkit", "LLM work", "ML"}

    def test_unknown_theme_fails_loudly(self):
        cv = {**CV, "skills": [{"theme": "nope", "items": []}]}
        with pytest.raises(ValueError, match="unknown theme 'nope'"):
            collect(cv)


def test_quantise_round_trip_preserves_ranking():
    rng = np.random.default_rng(0)
    vectors = bm.normalise_rows(rng.normal(size=(20, 384)).astype(np.float32))
    decoded = np.frombuffer(base64.b64decode(bm.quantise(vectors)), dtype=np.int8).reshape(20, 384) / 127
    query = vectors[0]
    assert np.argsort(vectors @ query)[-5:].tolist() == np.argsort(decoded @ query)[-5:].tolist()


def test_source_hash_changes_with_any_input(tmp_path):
    a, b = tmp_path / "a.json", tmp_path / "b.json"
    a.write_text("{}")
    before = bm.source_hash(a, b)  # b missing counts as empty
    b.write_text('{"clusters": []}')
    assert bm.source_hash(a, b) != before
