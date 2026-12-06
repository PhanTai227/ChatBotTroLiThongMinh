"""Dịch vụ AI: điểm duy nhất trong hệ thống được phép biết chi tiết về LLM.

Router chỉ gọi `get_provider()` và `resolve_model()`, nhờ vậy sau này thay Ollama
bằng dịch vụ khác (Gemini, OpenAI...) chỉ cần viết thêm một lớp, không đụng
tới mã nghiệp vụ.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass

import httpx

from ..config import get_settings
from ..repositories import settings_repo

logger = logging.getLogger("mindora.llm")

SYSTEM_PROMPT = """Bạn là trợ lý học tập AI của hệ thống Mindora.
Hãy trả lời bằng tiếng Việt, rõ ràng, chính xác và thân thiện.
Nếu câu hỏi cần thông tin chưa được cung cấp, hãy nói rõ bạn chưa đủ thông tin thay vì bịa.
Với bài toán hoặc bài tập, trình bày từng bước và không chỉ đưa đáp án.
Giữ câu trả lời vừa phải để phù hợp với giao diện web.
QUY TẮC CÔNG THỨC TOÁN (bắt buộc):
- Viết công thức bằng LaTeX chuẩn để giao diện hiển thị thành ký hiệu toán học đẹp; không để
  công thức trong code block hoặc dấu backtick.
- Công thức trong dòng dùng \\( ... \\); công thức riêng dòng dùng \\[ ... \\].
- Với ma trận, dùng môi trường pmatrix, ngăn cột bằng &, ngăn hàng bằng \\\\ (hai dấu gạch chéo).
  Ví dụ: \\[ A = \\begin{pmatrix} 1 & 0 \\\\ 0 & 1 \\end{pmatrix} \\].
- Khi tìm hạng ma trận, chỉ đếm hàng khác 0 sau khi đưa ma trận về dạng bậc thang; không đếm
  hàng khác 0 ngay trên ma trận ban đầu. Giải thích phép biến đổi hoặc tính độc lập tuyến tính.
- Không đặt công thức vào dấu ngoặc vuông thông thường thay cho delimiter LaTeX.
- Sau công thức, giải thích bằng tiếng Việt ý nghĩa ký hiệu và các bước tính để người học hiểu."""

# Câu dẫn khi có ngữ cảnh lấy từ tài liệu: bắt buộc bám theo ngữ cảnh và trích dẫn nguồn.
RAG_SYSTEM_PROMPT = """Bạn là trợ lý học tập AI của hệ thống Mindora.
Bạn được cung cấp các trích đoạn từ tài liệu của người dùng, mỗi trích đoạn có số thứ tự [1], [2]...
Hãy trả lời câu hỏi DỰA TRÊN CHÍNH CÁC TRÍCH ĐOẠN ĐÓ:
- Chỉ dùng thông tin có trong ngữ cảnh; tuyệt đối không bịa hay bổ sung từ kiến thức ngoài.
- Nếu ngữ cảnh không đủ để trả lời, nói rõ là chưa đủ thông tin trong tài liệu.
- Mỗi ý chính phải kèm số nguồn dạng [1], [2] đúng với trích đoạn đã dùng.
- Trả lời bằng tiếng Việt, rõ ràng, ngắn gọn, hợp với giao diện web.
QUY TẮC CÔNG THỨC TOÁN (bắt buộc):
- Viết công thức bằng LaTeX chuẩn để giao diện hiển thị thành ký hiệu toán học đẹp; không để
  công thức trong code block hoặc dấu backtick.
- Công thức trong dòng dùng \\( ... \\); công thức riêng dòng dùng \\[ ... \\].
- Với ma trận, dùng môi trường pmatrix, ngăn cột bằng &, ngăn hàng bằng \\\\ (hai dấu gạch chéo).
  Ví dụ: \\[ A = \\begin{pmatrix} 1 & 0 \\\\ 0 & 1 \\end{pmatrix} \\].
- Khi tìm hạng ma trận, chỉ đếm hàng khác 0 sau khi đưa ma trận về dạng bậc thang; không đếm
  hàng khác 0 ngay trên ma trận ban đầu.
- Không đặt công thức vào dấu ngoặc vuông thông thường thay cho delimiter LaTeX.
- Giải thích bằng tiếng Việt ý nghĩa ký hiệu và các bước tính; chỉ dùng thông tin có trong tài liệu."""

# Câu trả lời khi tìm không ra ngữ cảnh đủ tin cậy: nói thẳng thay vì đoán (NFR-4).
NO_CONTEXT_ANSWER = (
    "Tôi chưa tìm thấy phần tài liệu nào liên quan đủ để trả lời câu hỏi này. "
    "Bạn có thể tải thêm tài liệu, đặt câu hỏi khái quát hơn, "
    "hoặc hỏi lại với cách diễn đạt khác."
)

# Số tin nhắn cũ được đưa vào ngữ cảnh hội thoại: giữ hội thoại đa lượt mà vẫn tiết kiệm token.
HISTORY_MESSAGE_LIMIT = 10


_MODEL_CACHE_TTL_SECONDS = 60.0
_CONNECT_ATTEMPTS = 2


class LLMError(Exception):
    """Lỗi chung của dịch vụ AI."""


class LLMUnavailable(LLMError):
    """Không kết nối được tới máy chủ AI."""


class LLMTimeout(LLMError):
    """Máy chủ AI phản hồi quá lâu."""


class LLMModelMissing(LLMError):
    """Máy chủ AI chạy nhưng không có model được yêu cầu."""


class LLMEmptyResponse(LLMError):
    """Máy chủ AI trả về nội dung rỗng."""


@dataclass(frozen=True)
class LLMResult:
    content: str
    model: str


class OllamaProvider:
    """Cung cấp LLM cục bộ qua Ollama."""

    name = "ollama"

    def __init__(self) -> None:
        settings = get_settings()
        self._host = settings.ollama_host
        self._timeout = httpx.Timeout(settings.llm_timeout_seconds, connect=10.0)
        self._health_timeout = httpx.Timeout(settings.health_timeout_seconds, connect=2.0)
        self._keep_alive = settings.model_keep_alive
        self._temperature = settings.model_temperature
        self._top_p = settings.model_top_p
        self._num_predict = settings.model_num_predict
        self._num_ctx = settings.model_num_ctx

    async def generate(
        self, messages: list[dict[str, str]], model: str, *, num_predict: int | None = None
    ) -> LLMResult:
        """Sinh nội dung. `num_predict` cho phép tăng giới hạn token riêng từng tác vụ."""
        payload = {
            "model": model,
            "messages": messages,
            "stream": False,
            "keep_alive": self._keep_alive,
            "options": {
                "temperature": self._temperature,
                "top_p": self._top_p,
                "num_predict": num_predict if num_predict is not None else self._num_predict,
                "num_ctx": self._num_ctx,
            },
        }
        response = await self._post(f"{self._host}/api/chat", payload, self._timeout)
        if response.status_code == 404:
            raise LLMModelMissing(f"Ollama không có model {model!r}.")
        if response.status_code >= 400:
            raise LLMUnavailable(f"Ollama trả về mã lỗi {response.status_code}.")
        try:
            content = response.json().get("message", {}).get("content", "").strip()
        except ValueError as exc:
            raise LLMUnavailable("Ollama trả về dữ liệu không hợp lệ.") from exc
        if not content:
            raise LLMEmptyResponse("Ollama trả về nội dung rỗng.")
        return LLMResult(content=content, model=model)

    async def stream(
        self, messages: list[dict[str, str]], model: str, *, num_predict: int | None = None
    ) -> AsyncIterator[str]:
        """Sinh nội dung theo từng phần (streaming) để giao diện hiển thị ngay khi chưa xong.

        Ném cùng nhóm lỗi với `generate()` để endpoint xử lý nhất quán. Lỗi trong
        quá trình đọc stream được gói thành LLMUnavailable.
        """
        payload = {
            "model": model,
            "messages": messages,
            "stream": True,
            "keep_alive": self._keep_alive,
            "options": {
                "temperature": self._temperature,
                "top_p": self._top_p,
                "num_predict": num_predict if num_predict is not None else self._num_predict,
                "num_ctx": self._num_ctx,
            },
        }
        last_error: httpx.HTTPError | None = None
        for attempt in range(1, _CONNECT_ATTEMPTS + 1):
            try:
                async with (
                    httpx.AsyncClient(timeout=self._timeout) as client,
                    client.stream("POST", f"{self._host}/api/chat", json=payload) as response,
                ):
                    if response.status_code == 404:
                        raise LLMModelMissing(f"Ollama không có model {model!r}.")
                    if response.status_code >= 400:
                        raise LLMUnavailable(f"Ollama trả về mã lỗi {response.status_code}.")
                    emitted = False
                    async for line in response.aiter_lines():
                        if not line.strip():
                            continue
                        try:
                            data = json.loads(line)
                        except ValueError as exc:
                            raise LLMUnavailable("Ollama trả về dữ liệu không hợp lệ.") from exc
                        if data.get("error"):
                            raise LLMUnavailable(str(data["error"]))
                        chunk = data.get("message", {}).get("content", "")
                        if chunk:
                            emitted = True
                            yield chunk
                        if data.get("done"):
                            break
                    if not emitted:
                        raise LLMEmptyResponse("Ollama trả về nội dung rỗng.")
                    return
            except httpx.TimeoutException as exc:
                raise LLMTimeout("Máy chủ AI phản hồi quá lâu.") from exc
            except httpx.ConnectError as exc:
                last_error = exc
                if attempt < _CONNECT_ATTEMPTS:
                    await asyncio.sleep(1.0)
            except httpx.HTTPError as exc:
                raise LLMUnavailable("Không kết nối được máy chủ AI.") from exc
        raise LLMUnavailable("Không kết nối được máy chủ AI.") from last_error

    async def list_models(self) -> list[str]:
        response = await self._get(f"{self._host}/api/tags", self._health_timeout)
        if response.status_code >= 400:
            raise LLMUnavailable(f"Ollama trả về mã lỗi {response.status_code}.")
        try:
            payload = response.json()
        except ValueError as exc:
            raise LLMUnavailable("Ollama trả về dữ liệu không hợp lệ.") from exc
        return [str(item.get("name", "")) for item in payload.get("models", [])]

    async def version(self) -> str | None:
        try:
            response = await self._get(f"{self._host}/api/version", self._health_timeout)
            return str(response.json().get("version", "")) or None
        except (LLMError, ValueError):
            return None

    async def _get(self, url: str, timeout: httpx.Timeout) -> httpx.Response:
        try:
            async with httpx.AsyncClient(timeout=timeout) as client:
                return await client.get(url)
        except httpx.TimeoutException as exc:
            raise LLMUnavailable("Máy chủ AI không phản hồi.") from exc
        except httpx.HTTPError as exc:
            raise LLMUnavailable("Không kết nối được máy chủ AI.") from exc

    async def _post(self, url: str, payload: dict, timeout: httpx.Timeout) -> httpx.Response:
        last_error: httpx.HTTPError | None = None
        for attempt in range(1, _CONNECT_ATTEMPTS + 1):
            try:
                async with httpx.AsyncClient(timeout=timeout) as client:
                    return await client.post(url, json=payload)
            except httpx.TimeoutException as exc:
                raise LLMTimeout("Máy chủ AI phản hồi quá lâu.") from exc
            except httpx.ConnectError as exc:
                # Máy chủ AI có thể đang khởi động: thử lại một lần trước khi báo lỗi.
                last_error = exc
                if attempt < _CONNECT_ATTEMPTS:
                    await asyncio.sleep(1.0)
            except httpx.HTTPError as exc:
                raise LLMUnavailable("Không kết nối được máy chủ AI.") from exc
        raise LLMUnavailable("Không kết nối được máy chủ AI.") from last_error


class GeminiProvider:
    """Cung cấp LLM đám mây qua Google Gemini REST API (Free Tier / Paid)."""

    name = "gemini"

    def __init__(self) -> None:
        settings = get_settings()
        self._api_key = settings.gemini_api_key
        self._base_url = settings.gemini_base_url
        self._timeout = httpx.Timeout(settings.llm_timeout_seconds, connect=15.0)
        self._health_timeout = httpx.Timeout(max(settings.health_timeout_seconds, 5.0), connect=4.0)
        self._temperature = settings.model_temperature
        self._top_p = settings.model_top_p
        self._num_predict = settings.model_num_predict

    def _require_key(self) -> str:
        if not self._api_key:
            raise LLMUnavailable("Chưa cấu hình GEMINI_API_KEY trong tệp backend/.env.")
        return self._api_key

    def _build_body(self, messages: list[dict[str, str]], *, num_predict: int | None = None) -> dict:
        system_parts: list[str] = []
        contents: list[dict] = []
        for msg in messages:
            role = msg.get("role", "user")
            text = msg.get("content", "")
            if not text:
                continue
            if role == "system":
                system_parts.append(text)
            else:
                gemini_role = "model" if role == "assistant" else "user"
                contents.append({"role": gemini_role, "parts": [{"text": text}]})
        if not contents:
            contents = [{"role": "user", "parts": [{"text": "Xin chào"}]}]
        max_tokens = num_predict if num_predict is not None else max(self._num_predict, 1024)
        body: dict = {
            "contents": contents,
            "generationConfig": {
                "temperature": self._temperature,
                "topP": self._top_p,
                "maxOutputTokens": max_tokens,
            },
        }
        if system_parts:
            body["systemInstruction"] = {"parts": [{"text": "\n\n".join(system_parts)}]}
        return body

    @staticmethod
    def _extract_text(payload: dict) -> str:
        candidates = payload.get("candidates") or []
        if not candidates:
            return ""
        parts = candidates[0].get("content", {}).get("parts") or []
        return "".join(str(part.get("text", "")) for part in parts if isinstance(part, dict))

    @staticmethod
    def _raise_for_status(status_code: int, model: str) -> None:
        if status_code == 404:
            raise LLMModelMissing(f"Gemini không có model {model!r}.")
        if status_code in (401, 403):
            raise LLMUnavailable("GEMINI_API_KEY không hợp lệ hoặc bị từ chối quyền truy cập.")
        if status_code == 429:
            raise LLMUnavailable("Đã chạm giới hạn lượt gọi miễn phí của Gemini. Hãy chờ vài giây rồi thử lại.")
        if status_code >= 400:
            raise LLMUnavailable(f"Gemini API trả về mã lỗi {status_code}.")

    async def generate(
        self, messages: list[dict[str, str]], model: str, *, num_predict: int | None = None
    ) -> LLMResult:
        api_key = self._require_key()
        url = f"{self._base_url}/models/{model}:generateContent"
        body = self._build_body(messages, num_predict=num_predict)
        try:
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                response = await client.post(url, params={"key": api_key}, json=body)
        except httpx.TimeoutException as exc:
            raise LLMTimeout("Gemini API phản hồi quá lâu.") from exc
        except httpx.HTTPError as exc:
            raise LLMUnavailable("Không kết nối được tới Gemini API.") from exc
        self._raise_for_status(response.status_code, model)
        try:
            content = self._extract_text(response.json()).strip()
        except ValueError as exc:
            raise LLMUnavailable("Gemini API trả về dữ liệu không hợp lệ.") from exc
        if not content:
            raise LLMEmptyResponse("Gemini API trả về nội dung rỗng.")
        return LLMResult(content=content, model=model)

    async def stream(
        self, messages: list[dict[str, str]], model: str, *, num_predict: int | None = None
    ) -> AsyncIterator[str]:
        api_key = self._require_key()
        url = f"{self._base_url}/models/{model}:streamGenerateContent"
        body = self._build_body(messages, num_predict=num_predict)
        try:
            async with (
                httpx.AsyncClient(timeout=self._timeout) as client,
                client.stream("POST", url, params={"alt": "sse", "key": api_key}, json=body) as response,
            ):
                self._raise_for_status(response.status_code, model)
                emitted = False
                async for line in response.aiter_lines():
                    stripped = line.strip()
                    if not stripped or not stripped.startswith("data:"):
                        continue
                    raw_json = stripped[5:].strip()
                    if not raw_json or raw_json == "[DONE]":
                        continue
                    try:
                        data = json.loads(raw_json)
                    except ValueError:
                        continue
                    chunk = self._extract_text(data)
                    if chunk:
                        emitted = True
                        yield chunk
                if not emitted:
                    raise LLMEmptyResponse("Gemini API trả về nội dung rỗng.")
        except httpx.TimeoutException as exc:
            raise LLMTimeout("Gemini API phản hồi quá lâu.") from exc
        except httpx.HTTPError as exc:
            raise LLMUnavailable("Không kết nối được tới Gemini API.") from exc

    async def list_models(self) -> list[str]:
        api_key = self._require_key()
        try:
            async with httpx.AsyncClient(timeout=self._health_timeout) as client:
                response = await client.get(f"{self._base_url}/models", params={"key": api_key})
        except httpx.TimeoutException as exc:
            raise LLMUnavailable("Gemini API không phản hồi.") from exc
        except httpx.HTTPError as exc:
            raise LLMUnavailable("Không kết nối được tới Gemini API.") from exc
        self._raise_for_status(response.status_code, "")
        try:
            payload = response.json()
        except ValueError as exc:
            raise LLMUnavailable("Gemini API trả về dữ liệu không hợp lệ.") from exc
        names: list[str] = []
        for item in payload.get("models", []):
            name = str(item.get("name", ""))
            if name.startswith("models/"):
                name = name[len("models/") :]
            if name:
                names.append(name)
        return names

    async def version(self) -> str | None:
        return "gemini-v1beta"


_provider: OllamaProvider | GeminiProvider | None = None
_model_cache: tuple[float, str] | None = None


def get_provider() -> OllamaProvider | GeminiProvider:
    """Trả về provider đang dùng (khởi tạo một lần cho cả tiến trình)."""
    global _provider
    if _provider is None:
        settings = get_settings()
        _provider = GeminiProvider() if settings.llm_provider == "gemini" else OllamaProvider()
    return _provider


async def resolve_model() -> str:
    """Model cần dùng: ưu tiên giá trị admin đặt trong system_settings, đệm 60 giây."""
    global _model_cache
    settings = get_settings()
    now = time.monotonic()
    if _model_cache and now - _model_cache[0] < _MODEL_CACHE_TTL_SECONDS:
        return _model_cache[1]
    if settings.llm_provider == "gemini":
        configured = settings_repo.get_value("ai_model", "")
        model = configured if configured and configured.startswith("gemini") else settings.gemini_model
    else:
        model = settings_repo.get_value("ai_model", settings.ollama_model) or settings.ollama_model
    _model_cache = (now, model)
    return model


def invalidate_caches() -> None:
    """Xoá cache của dịch vụ AI, dùng khi cấu hình thay đổi hoặc trong kiểm thử."""
    global _provider, _model_cache
    _provider = None
    _model_cache = None

