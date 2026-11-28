"""
OpenStory DSH CLI LLM provider（OS-234）——给 HyperGraphRAG worker 用。

为什么需要它：worker 在 Python 进程里，而本机唯一可用的模型通道是 `dsh` CLI
（Node）。本模块把 DSH 的 JSONL stdio 协议包成官方的 `llm_model_func` 形状：
每次调用起**一个新子进程**、跑一次 execute、拿完结果即退——单程短任务，
不续接会话、不碰 agent 会话存储。

契约（与 worker._make_llm 对齐）：
    llmModule   "openstory_dsh_llm"
    llmFactory  "make_llm"
    llmConfig   { dshCmd, profile, model, timeoutMs, cwd }

用法示例（worker payload）：
    {"llmModule":"openstory_dsh_llm","llmFactory":"make_llm",
     "llmConfig":{"dshCmd":"dsh","profile":"openstory","model":"deepseek-account/deepseek-flash"}}
"""
from __future__ import annotations

import json
import os
import subprocess
import threading
import time
from typing import Any, Callable

DEFAULT_DSH = "dsh"
DEFAULT_PROFILE = "openstory"
DEFAULT_TIMEOUT_MS = 60_000
MAX_TIMEOUT_MS = 300_000  # 单次调用的硬上限（仍是「一次请求一次响应」，不因更长而变成长任务编排）


def _model_selection(value: str) -> dict[str, str] | None:
    """`provider/id` → {"provider","id"}。DSH 只认这个对象形状，传字符串会回
    DSH_PROFILE_INVALID_COMMAND（作者环境实测）。"""
    raw = str(value or "").strip()
    if not raw or raw == "default" or "/" not in raw:
        return None
    provider, _, model_id = raw.partition("/")
    provider, model_id = provider.strip(), model_id.strip()
    return {"provider": provider, "id": model_id} if provider and model_id else None


def _resolve_dsh(cmd: str) -> str:
    """Windows 上 npm 全局装的是 `dsh.cmd` 外壳；Python 直接 spawn `dsh` 会找不到。
    按 PATH 解析出真正可执行的变体（.cmd/.exe/.bat 优先）。"""
    import shutil

    if os.path.isabs(cmd) and os.path.exists(cmd):
        return cmd
    found = shutil.which(cmd)
    if found:
        return found
    for suffix in (".cmd", ".exe", ".bat"):
        candidate = shutil.which(cmd + suffix)
        if candidate:
            return candidate
    return cmd


def _run_dsh_once(*, dsh_cmd: str, profile: str, prompt: str, model: str, timeout_ms: int, cwd: str | None) -> str:
    """起一个 dsh stdio 子进程，发一次 execute，收齐 text 帧后返回。"""
    timeout = min(max(1, timeout_ms), MAX_TIMEOUT_MS) / 1000.0
    executable = _resolve_dsh(dsh_cmd)
    args = [executable, "--profile", profile, "--stdio"]
    env = dict(os.environ)
    try:
        child = subprocess.Popen(
            args,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            cwd=cwd or None,
            env=env,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
        )
    except FileNotFoundError as error:
        raise RuntimeError(f"dsh 不可用：{dsh_cmd}（{error}）") from error

    collected: list[str] = []
    ready = threading.Event()
    done = threading.Event()
    failure: dict[str, Any] = {}
    request_id = f"os-llm-{int(time.time() * 1000)}"

    def reader() -> None:
        assert child.stdout is not None
        for raw in child.stdout:
            line = raw.strip()
            if not line:
                continue
            try:
                frame = json.loads(line)
            except json.JSONDecodeError:
                continue
            kind = frame.get("type")
            if kind == "ready":
                ready.set()
                payload = {
                    "v": 1,
                    "type": "execute",
                    "request_id": request_id,
                    "cwd": cwd or os.getcwd(),
                    "prompt": prompt,
                    "mcp_servers": [],
                }
                selection = _model_selection(model)
                if selection:
                    payload["model"] = selection
                try:
                    assert child.stdin is not None
                    child.stdin.write(json.dumps(payload, ensure_ascii=False) + "\n")
                    child.stdin.flush()
                except Exception as error:  # noqa: BLE001——写失败要如实上报
                    failure["error"] = f"写入 dsh 失败：{error}"
                    done.set()
            elif kind == "text":
                content = frame.get("content")
                if isinstance(content, str):
                    collected.append(content)
            elif kind == "result":
                status = frame.get("status")
                failure["status"] = status
                if status != "completed":
                    failure["error"] = f"dsh 状态 {status}：{frame.get('error') or '无详情'}"
                done.set()
                break

    thread = threading.Thread(target=reader, daemon=True)
    thread.start()

    deadline = time.time() + timeout
    while time.time() < deadline and not done.is_set():
        if child.poll() is not None and not done.is_set():
            failure.setdefault("error", f"dsh 提前退出（code={child.returncode}）")
            break
        time.sleep(0.05)

    if not done.is_set() and "error" not in failure:
        failure["error"] = f"dsh 单发超时（{timeout:.0f}s）"

    # 无论成败都收掉子进程：单程任务不留后台进程。
    try:
        if child.poll() is None:
            child.terminate()
            try:
                child.wait(timeout=3)
            except subprocess.TimeoutExpired:
                child.kill()
    except Exception:  # noqa: BLE001
        pass

    if "error" in failure:
        raise RuntimeError(failure["error"])
    text = "".join(collected).strip()
    if not text:
        # 空响应要能自证原因：有没有 ready、收了几帧、result 状态是什么。
        raise RuntimeError(
            f"dsh 返回空内容（ready={ready.is_set()}, frames={len(collected)}, "
            f"result_status={failure.get('status') or 'none'}）"
        )
    return text


def make_llm(config: dict[str, Any] | None = None) -> Callable[..., Any]:
    """返回 worker 认得的 llm_model_func 形状（可调用，收 prompt 返回字符串）。"""
    config = config or {}
    dsh_cmd = str(config.get("dshCmd") or DEFAULT_DSH)
    profile = str(config.get("profile") or DEFAULT_PROFILE)
    model = str(config.get("model") or "")
    timeout_ms = int(config.get("timeoutMs") or DEFAULT_TIMEOUT_MS)
    cwd = config.get("cwd") or None

    # HyperGraphRAG 建索引时会并发发多个 LLM 请求（官方源码里 14 处 asyncio.gather）。
    # 每个请求起一个 dsh 子进程会互相抢资源并把单次耗时推到超时——实测 1 篇短文也超 120s。
    # 这里串行化：同一 worker 进程内同时只允许一个 dsh 在跑，其余排队。
    _gate = threading.Semaphore(1)

    async def llm_model_func(prompt: str, *args: Any, **kwargs: Any) -> str:
        # 官方 llm_model_func 会被 `await`（同步函数会报 object str can't be used in 'await'）；
        # 子进程调用放线程池，避免堵事件循环。
        import asyncio

        del args, kwargs

        def _guarded() -> str:
            with _gate:
                return _run_dsh_once(
                    dsh_cmd=dsh_cmd,
                    profile=profile,
                    prompt=str(prompt),
                    model=model,
                    timeout_ms=timeout_ms,
                    cwd=str(cwd) if cwd else None,
                )

        return await asyncio.get_running_loop().run_in_executor(None, _guarded)

    llm_model_func.__name__ = "openstory_dsh_llm_model_func"
    return llm_model_func


async def llm_model_func_async(prompt: str, *args: Any, **kwargs: Any) -> str:
    """异步包装：worker 可能 await。用线程避免阻塞事件循环。"""
    import asyncio

    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(None, lambda: make_llm()(prompt, *args, **kwargs))
