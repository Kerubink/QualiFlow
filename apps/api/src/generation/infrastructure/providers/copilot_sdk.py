"""
Integracao com o GitHub Copilot via SDK oficial em Python (pacote `github-copilot-sdk`).

O SDK controla o runtime do Copilot CLI como processo filho (JSON-RPC por stdio). Nao exige Node.js, npm nem
instalacao global: o pacote vem do `pip install -r requirements.txt` e o runtime nativo e baixado (e cacheado)
na primeira execucao a partir do GitHub Releases, com verificacao de checksum.

O token GitHub da sessao OAuth do usuario e entregue ao runtime pelo proprio SDK (`github_token`), com
`use_logged_in_user=False`: nunca cai no login da maquina, nunca vai para argumentos, logs ou disco. O runtime
roda em um diretorio temporario vazio, sem ferramentas, usado apenas como "motor de texto".
"""
import asyncio
import os
import tempfile
import threading
import time

from ....shared.clock import now_iso
from ....shared.usage_meter import current_meter
from .agent_skills import skills_directory
from .copilot import (
    CopilotAuthError,
    _acquire_copilot_slot,
    _get_fallback_github_token,
    _get_int_env,
    _normalize_model_name,
    _release_copilot_slot,
    get_copilot_status,
)

_AUTH_MARKERS = (
    "no github oauth token",
    "not authenticated",
    "authentication",
    "unauthorized",
    "bad credentials",
    "401",
    "403",
    "subscription",
    "not enabled",
    "no access",
)

_work_dir = None
_work_dir_lock = threading.Lock()


def sdk_available():
    try:
        import copilot  # noqa: F401
    except ImportError:
        return False
    return True


def _get_work_dir():
    global _work_dir
    with _work_dir_lock:
        if not _work_dir or not os.path.isdir(_work_dir):
            _work_dir = tempfile.mkdtemp(prefix="qualiflow-copilot-")
        return _work_dir


def warm_up_runtime():
    """Baixa o runtime do Copilot em segundo plano (primeira execucao), para nao estourar o timeout da 1a geracao."""

    def _download():
        try:
            from copilot._cli_download import download_cli

            download_cli()
            print(f"[{now_iso()}] [copilot-sdk] Runtime do Copilot pronto.")
        except Exception as error:
            print(f"[{now_iso()}] [copilot-sdk] Nao foi possivel baixar o runtime agora: {error}")

    threading.Thread(target=_download, daemon=True, name="copilot-runtime-download").start()


def get_sdk_model_candidates(preferred_model=None):
    """Modelos a tentar, em ordem. `None` = modelo padrao do Copilot (sempre o ultimo recurso)."""
    ordered = [
        _normalize_model_name(preferred_model or ""),
        _normalize_model_name(os.environ.get("COPILOT_MODEL", "")),
        *[_normalize_model_name(v) for v in (os.environ.get("COPILOT_MODEL_FALLBACKS", "") or "").split(",")],
    ]
    result = []
    for model in ordered:
        if model and model not in result:
            result.append(model)
    result.append(None)
    return result


def _redact(text, token):
    return (text or "").replace(token, "<token>") if token else (text or "")


def _quota_from_snapshots(snapshots):
    """Cota de requisicoes premium da conta (campos internos do SDK: lidos com cuidado, sem quebrar se mudarem)."""
    if not isinstance(snapshots, dict) or not snapshots:
        return None
    name = next((key for key in snapshots if "premium" in str(key).lower()), next(iter(snapshots)))
    snap = snapshots[name]

    def field(*names):
        for attr in names:
            value = getattr(snap, attr, None)
            if value is not None:
                return value
        return None

    reset = field("_reset_date", "reset_date")
    quota = {
        "entitlement": field("_entitlement_requests", "entitlement_requests"),
        "used": field("_used_requests", "used_requests"),
        "remainingPercentage": field("_remaining_percentage", "remaining_percentage"),
        "unlimited": field("_is_unlimited_entitlement", "is_unlimited_entitlement"),
        "overage": field("_overage", "overage"),
        "resetDate": reset.isoformat() if hasattr(reset, "isoformat") else (str(reset) if reset else None),
    }
    quota = {key: value for key, value in quota.items() if value is not None}
    return {"name": str(name)[:40], **quota} if quota else None


def _usage_listener(meter):
    """Ouvinte do evento `assistant.usage` do SDK: registra tokens, custo (AIU) e cota reais de cada chamada ao modelo.
    Recebe o medidor ja capturado porque o evento pode chegar fora do contexto da requisicao."""

    def handler(event):
        try:
            event_type = getattr(event, "type", None)
            if getattr(event_type, "value", event_type) != "assistant.usage":
                return
            data = getattr(event, "data", None)
            copilot_usage = getattr(data, "copilot_usage", None)
            snapshots = getattr(data, "_quota_snapshots", None) or getattr(data, "quota_snapshots", None)
            meter.add(
                "copilot",
                getattr(data, "model", None),
                getattr(data, "input_tokens", None),
                getattr(data, "output_tokens", None),
                nano_aiu=getattr(copilot_usage, "total_nano_aiu", None),
                quota=_quota_from_snapshots(snapshots),
            )
        except Exception:
            pass  # medir nunca pode derrubar a chamada

    return handler


def _blob_attachments(images):
    """Capturas de tela ({mimeType, data base64}) como anexos blob do SDK."""
    return [
        {"type": "blob", "data": image["data"], "mimeType": image["mimeType"], "displayName": f"tela-{index + 1}"}
        for index, image in enumerate(images or [])
    ]


async def _ask(github_token, prompt, model, timeout_s, images=None, skills_dir=None):
    from copilot import CopilotClient, PermissionHandler

    work_dir = _get_work_dir()
    env = {k: v for k, v in os.environ.items() if k not in ("GH_TOKEN", "GITHUB_TOKEN", "COPILOT_GITHUB_TOKEN")}
    env["COPILOT_HOME"] = os.path.join(work_dir, "home")

    client = CopilotClient(
        github_token=github_token, use_logged_in_user=False, working_directory=work_dir, env=env
    )
    await client.start()
    try:
        options = {"on_permission_request": PermissionHandler.approve_all, "available_tools": [], "working_directory": work_dir}
        if model:
            options["model"] = model
        if skills_dir:
            options["skill_directories"] = [skills_dir]
            options["enable_skills"] = True
        session = await client.create_session(**options)
        meter = current_meter()
        if meter is not None:
            session.on(_usage_listener(meter))
        try:
            attachments = _blob_attachments(images)
            if attachments:
                event = await session.send_and_wait(prompt, attachments=attachments, timeout=timeout_s)
            else:
                event = await session.send_and_wait(prompt, timeout=timeout_s)
        finally:
            await session.disconnect()
    finally:
        await client.stop()

    content = getattr(getattr(event, "data", None), "content", None)
    return content.strip() if isinstance(content, str) else ""


def _ask_sync(github_token, prompt, model, timeout_s, images=None, skills_dir=None):
    try:
        if images or skills_dir:
            content = asyncio.run(_ask(github_token, prompt, model, timeout_s, images, skills_dir))
        else:
            content = asyncio.run(_ask(github_token, prompt, model, timeout_s))
    except (TimeoutError, asyncio.TimeoutError):
        raise RuntimeError("COPILOT_TIMEOUT: tempo limite excedido na execucao do Copilot.")
    except ImportError:
        raise RuntimeError("COPILOT_SDK_NOT_INSTALLED: instale as dependencias com `pip install -r requirements.txt`.")
    except Exception as error:
        detail = _redact(str(error), github_token)[:300]
        if any(marker in detail.lower() for marker in _AUTH_MARKERS):
            raise CopilotAuthError(f"acesso negado pelo Copilot: {detail}")
        raise RuntimeError(f"Copilot falhou: {detail or type(error).__name__}")
    if not content:
        raise RuntimeError("Copilot retornou resposta vazia.")
    return content


def send_prompt_to_copilot_sdk(prompt, github_token=None, preferred_model=None, images=None, skills=None):
    """`images`: capturas de tela anexadas ao prompt; `skills`: skills do QA entregues ao runtime como skills nativas
    (diretorio temporario removido ao final)."""
    token = (github_token or _get_fallback_github_token() or "").strip()
    if not token:
        raise RuntimeError("COPILOT_AUTH_MISSING_TOKEN")

    _acquire_copilot_slot()
    try:
        with skills_directory(skills) as skills_dir:
            return _send_with_fallbacks(prompt, token, preferred_model, images, skills_dir)
    finally:
        _release_copilot_slot()


def _send_with_fallbacks(prompt, token, preferred_model, images, skills_dir):
    per_model_timeout_ms = _get_int_env("COPILOT_PER_MODEL_TIMEOUT_MS", 90000)
    total_timeout_ms = _get_int_env("COPILOT_TOTAL_TIMEOUT_MS", 240000)
    started_at = time.time() * 1000
    last_error = None

    for model in get_sdk_model_candidates(preferred_model):
        elapsed_ms = time.time() * 1000 - started_at
        if elapsed_ms >= total_timeout_ms:
            raise RuntimeError("COPILOT_TOTAL_TIMEOUT")
        timeout_s = min(per_model_timeout_ms, max(5000, total_timeout_ms - elapsed_ms)) / 1000
        label = model or "padrao do Copilot"

        try:
            print(f"[{now_iso()}] [copilot-sdk] Tentando modelo: {label}")
            content = _ask_sync(token, prompt, model, timeout_s, images, skills_dir)
            print(f"[{now_iso()}] [copilot-sdk] Resposta recebida (modelo: {label})")
            return content
        except CopilotAuthError as error:
            print(f"[{now_iso()}] [copilot-sdk] Autenticacao recusada pelo Copilot: {error}")
            raise
        except RuntimeError as error:
            if str(error).startswith("COPILOT_SDK_NOT_INSTALLED"):
                raise
            last_error = error
            print(f"[{now_iso()}] [copilot-sdk] Falha no modelo {label}: {error}")

    raise last_error or RuntimeError("Nenhum modelo disponivel respondeu com sucesso.")


def get_copilot_sdk_status():
    return {**get_copilot_status(), "mode": "copilot-sdk", "sdkAvailable": sdk_available()}


class CopilotSdkGateway:
    """Implementa a porta CopilotGateway (application/ports.py) sobre o SDK oficial do Copilot."""

    # O SDK aceita anexos blob (imagens) e diretorios de skills; o gateway http-direct nao tem nenhum dos dois.
    supports_images = True
    supports_native_skills = True

    def send_prompt(self, prompt, github_token=None, preferred_model=None, images=None, skills=None):
        return send_prompt_to_copilot_sdk(
            prompt, github_token=github_token, preferred_model=preferred_model, images=images, skills=skills
        )

    def get_model_candidates(self, preferred_model=None):
        return [m for m in get_sdk_model_candidates(preferred_model) if m]

    def get_status(self):
        return get_copilot_sdk_status()
