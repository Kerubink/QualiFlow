from src.boards.domain.deploy_validation import extract_qa_responsibles


def test_extracts_known_qas_from_tags_ignoring_case_and_accents():
    assert extract_qa_responsibles(["Backend", "KAUÁ"]) == ["Kaua"]
    assert extract_qa_responsibles(["QA Brunão", "Camila"]) == ["Bruno", "Camila"]


def test_vitor_is_a_qa_responsible():
    assert extract_qa_responsibles(["Front", "Vitor"]) == ["Vitor"]
    assert extract_qa_responsibles(["vitor qa", "Kaua"]) == ["Kaua", "Vitor"]


def test_no_qa_tag_gives_empty_list():
    assert extract_qa_responsibles(["Front", "Liberado deploy"]) == []
    assert extract_qa_responsibles(None) == []
