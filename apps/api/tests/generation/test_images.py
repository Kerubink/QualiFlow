import json

from src.generation.application.generation_service import GenerationService
from src.generation.domain.images import MAX_IMAGES, analysis_to_text, image_refs, prepare_images
from src.generation.infrastructure.prompts import PromptCatalog

from tests.generation.test_orchestration_prompts import CARD_DATA, FakeAi

PNG = "data:image/png;base64,iVBORw0KGgo="


def test_prepare_images_valida_formato_tamanho_e_limite():
    items = [{"name": "a.png", "dataUrl": PNG, "source": "card"}, {"dataUrl": "data:image/gif;base64,AAAA"},
             {"dataUrl": "texto"}, "x", {"dataUrl": "data:image/jpeg;base64," + "A" * 1_500_001}]
    prepared, dropped = prepare_images(items)
    assert [(i["index"], i["name"], i["source"], i["mimeType"]) for i in prepared] == [(1, "a.png", "card", "image/png")]
    assert dropped == 4
    many, _ = prepare_images([{"dataUrl": PNG}] * 20)
    assert len(many) == MAX_IMAGES
    assert prepare_images(None) == ([], 0)
    assert image_refs(prepared)[0]["origin"] == "imagem do card"


def test_analysis_to_text_junta_resumo_elementos_e_ideias():
    text = analysis_to_text({"overall": "Tela de contratos", "images": [
        {"index": 1, "name": "a.png", "summary": "Lista", "visible_elements": ["Valor hora"], "rules_or_flows": ["PIS/COFINS"], "test_ideas": ["Editar"]}]})
    assert "Tela de contratos" in text and "Valor hora" in text and "PIS/COFINS" in text and "Editar" in text
    assert analysis_to_text(None) == ""


class VisionAi(FakeAi):
    def __init__(self, handler, vision=True, fail=False):
        super().__init__(handler)
        self.vision, self.fail, self.vision_calls = vision, fail, []

    def supports_vision(self, selected_ai):
        return self.vision

    def vision_json_prompt(self, selected_ai, ai_settings, prompt, images, temperature=0.1, github_token=None):
        self.vision_calls.append(images)
        if self.fail:
            raise RuntimeError("boom")
        return {"overall": "Tela X", "images": [{"index": 1, "name": "a.png", "summary": "Lista", "visible_elements": ["Valor hora"]}]}


def _run(ai, images):
    seen = {}

    def handler(prompt):
        payload = json.loads(prompt)
        stage = payload.get("stage")
        if stage == "decomposition":
            seen["decomposition"] = payload["image_analysis"]
            return {"rules": [], "test_plan": [{"id": "CT01", "title": "t", "type": "Functional", "prefix": "FUNC", "acceptance_refs": []}]}
        if stage == "batch-generation":
            seen["batch"] = payload["image_analysis"]
            return {"test_cases": [{"id": "CT01", "title": "t", "bdd_description": "", "steps": []}]}
        return {"coverage_analysis": {"rtm_matrix": [], "insights": "x", "coverage_score": "0%"}}

    ai.handler = handler
    ai._handler = handler
    service = GenerationService(ai, PromptCatalog())
    events = list(service.orchestrate_scenario_generation("gemini", {}, CARD_DATA, "foco", "d", {}, images=images))
    return seen, [p for k, p in events if k == "result"][0]


IMAGES = [{"index": 1, "name": "a.png", "source": "upload", "mimeType": "image/png", "data": "iVBORw0KGgo="}]


def test_imagens_sao_analisadas_e_o_texto_vai_para_planejamento_e_lotes():
    ai = VisionAi(None)
    seen, result = _run(ai, IMAGES)
    assert ai.vision_calls == [[{"mimeType": "image/png", "data": "iVBORw0KGgo="}]]
    assert "Valor hora" in seen["decomposition"] and "Valor hora" in seen["batch"]
    assert "notices" not in result


def test_provedor_sem_visao_avisa_e_segue_sem_imagens():
    ai = VisionAi(None, vision=False)
    seen, result = _run(ai, IMAGES)
    assert ai.vision_calls == [] and seen["decomposition"] == ""
    assert "nao le imagens" in result["notices"][0]


def test_falha_na_analise_nao_derruba_a_geracao():
    seen, result = _run(VisionAi(None, fail=True), IMAGES)
    assert result["total_tests"] == 1 and seen["batch"] == ""
    assert "Nao consegui analisar" in result["notices"][0]


def test_sem_imagens_nao_chama_a_visao():
    ai = VisionAi(None)
    _run(ai, None)
    assert ai.vision_calls == []
