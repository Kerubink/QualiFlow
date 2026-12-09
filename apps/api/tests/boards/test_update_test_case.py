from src.boards.infrastructure.azure import test_cases


class _Resp:
    ok = True

    def json(self):
        return {"id": 22162}


def test_atualiza_o_ct_existente_sem_herdar_tags_do_card(monkeypatch):
    enviados = {}

    def fake_patch(url, headers, json, timeout):
        enviados["url"], enviados["patch"] = url, json
        return _Resp()

    monkeypatch.setattr(test_cases.requests, "patch", fake_patch)
    item = {"id_original": 22162, "title": "REG - x", "steps": [{"action": "DADO a", "expected": "b"}],
            "bdd_description": "DADO a", "parameters": {"@empresa": "Acme"}}

    test_cases.update_test_case("t", "https://dev.azure.com/o", "p", item, {"id": 1, "tags": "Backend; Kaua"})

    assert enviados["url"].startswith("https://dev.azure.com/o/p/_apis/wit/workitems/22162?")
    paths = [op["path"] for op in enviados["patch"]]
    assert "/fields/System.Title" in paths and "/fields/Microsoft.VSTS.TCM.Steps" in paths
    assert "/fields/System.Tags" not in paths  # mantem as tags do CT
