"""
OpenStory HTTP LLM provider（OS-234）——给 HyperGraphRAG worker 用。

直连 OpenAI 兼容端点（opencode /zen/go、DeepSeek 官方、任何兼容网关）。
每次调用一次请求一次响应，不续接会话——符合「单程短任务」定位。

契约：
    llmModule   "openstory_http_llm"
    llmFactory  "make_llm"
    llmConfig   { endpoint, model, apiKey, timeoutMs, systemPrompt? }
"""
from __future__ import annotations

import json
import urllib.error
import urllib.request
import uuid
from typing import Any, Callable

DEFAULT_TIMEOUT_MS = 120_000
MAX_TIMEOUT_MS = 300_000


def _post_with_retry(endpoint: str, api_key: str, model: str, prompt: str, timeout: float, extra: dict[str, Any]) -> str:
    """网络层瞬时错误（SSL EOF / 连接重置）重试一次；业务错误直接抛。"""
    import time

    last: Exception | None = None
    for attempt in range(2):
        try:
            return _post(endpoint, api_key, model, prompt, timeout, extra)
        except RuntimeError as error:
            message = str(error)
            transient = any(token in message for token in ("UNEXPECTED_EOF", "端点不可达", "Connection reset", "timed out"))
            if not transient or attempt == 1:
                raise
            last = error
            time.sleep(1.5)
    raise last if last else RuntimeError("LLM 调用失败")


def _post(endpoint: str, api_key: str, model: str, prompt: str, timeout: float, extra: dict[str, Any]) -> str:
    body = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "max_tokens": int(extra.get("maxTokens") or 8192),
        "temperature": float(extra.get("temperature") if extra.get("temperature") is not None else 0.2),
        "stream": False,
    }
    request = urllib.request.Request(
        endpoint,
        data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
        headers={
            "content-type": "application/json",
            # 默认 python-urllib UA 会被 Cloudflare 挡（实测回 403 code 1010）；
            # 用常规客户端标识，避免被当脚本流量。
            "user-agent": "OpenStory/0.3 (+local; provider)",
            # 部分网关要求逐请求唯一 session（opencode /zen/go 缺它会 400 MissingSessionID）
            "x-opencode-session": str(uuid.uuid4()),
            **({"authorization": f"Bearer {api_key}"} if api_key else {}),
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", "replace")[:400]
        raise RuntimeError(f"LLM HTTP {error.code}：{detail}") from error
    except urllib.error.URLError as error:
        raise RuntimeError(f"LLM 端点不可达（{endpoint}）：{error}") from error
    message = (payload.get("choices") or [{}])[0].get("message") or {}
    content = message.get("content")
    if isinstance(content, str) and content.strip():
        return content
    # content 为空但 reasoning 很长：逐级翻倍预算重试（最多 2 次，仍是单程请求）。
    for budget in (16384, 32768):
        if int(body["max_tokens"]) >= budget:
            continue
        body["max_tokens"] = budget
        req = urllib.request.Request(
            endpoint,
            data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
            headers={
                "content-type": "application/json",
                "user-agent": "OpenStory/0.3 (+local; provider)",
                "x-opencode-session": str(uuid.uuid4()),
                **({"authorization": f"Bearer {api_key}"} if api_key else {}),
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as response:
                payload = json.loads(response.read().decode("utf-8"))
        except (urllib.error.HTTPError, urllib.error.URLError):
            continue
        message = (payload.get("choices") or [{}])[0].get("message") or {}
        content = message.get("content")
        if isinstance(content, str) and content.strip():
            return content
    hint = "（只有 reasoning_content，max_tokens 可能太小）" if message.get("reasoning_content") else ""
    raise RuntimeError(f"LLM 返回空内容{hint}")


def make_llm(config: dict[str, Any] | None = None) -> Callable[..., Any]:
    config = config or {}
    endpoint = str(config.get("endpoint") or "").strip()
    model = str(config.get("model") or "").strip()
    api_key = str(config.get("apiKey") or "").strip()
    timeout_ms = min(int(config.get("timeoutMs") or DEFAULT_TIMEOUT_MS), MAX_TIMEOUT_MS)
    if not endpoint:
        raise RuntimeError("openstory_http_llm 需要 llmConfig.endpoint")

    async def llm_model_func(prompt: str, *args: Any, **kwargs: Any) -> str:
        # 官方会 await 这个函数；HTTP 调用放线程池，避免阻塞事件循环。
        import asyncio

        del args, kwargs
        return await asyncio.get_running_loop().run_in_executor(
            None,
            lambda: _post_with_retry(endpoint, api_key, model, str(prompt), timeout_ms / 1000.0, config),
        )

    llm_model_func.__name__ = "openstory_http_llm_model_func"
    return llm_model_func
