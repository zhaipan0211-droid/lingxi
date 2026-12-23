"""本机语音转文字（faster-whisper，D11：免费、语音不出电脑）。

音频只进内存转写，不落盘（D7）。测试用 LINGXI_FAKE_ASR=1 替身。
"""
import io
import threading

_guard = threading.Lock()

from app.core.config import settings


class AsrError(Exception):
    def __init__(self, code: str, note: str = ""):
        super().__init__(code)
        self.code = code
        self.note = note


_model = None


def _get_model():
    global _model
    if _model is None:
        import os

        os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")  # 国内镜像下载模型
        from faster_whisper import WhisperModel

        _model = WhisperModel(settings.ASR_MODEL, device="cpu", compute_type="int8")
        # ASR_MODEL 可配（默认 small）：base 认不得"小猪佩奇"这类词，small 一次到位
    return _model


def transcribe(audio_bytes: bytes, ext: str | None = None) -> str:
    if not _guard.acquire(blocking=False):
        raise AsrError("busy","正在处理上一段录音")
    try:
        return _decode(audio_bytes, ext)
    finally:
        _guard.release()


def _decode(audio_bytes, ext):
    """音频字节 → 文字。空音频/识别失败归入 AsrError。"""
    if settings.FAKE_ASR:
        return "搜索一部热门电影并播放相关视频"
    if not audio_bytes:
        raise AsrError("empty_audio", "没收到声音")
    container = None
    try:
        import av

        container = av.open(io.BytesIO(audio_bytes),options={"protocol_whitelist":"file_disabled"})
        if ext:
            actual = {"webm":"webm","m4a":"mp4","mp4":"mp4","wav":"wav","ogg":"ogg"}[ext]
            if actual not in container.format.name.split(",") or len(container.streams)!=1:
                raise AsrError("bad_audio","录音内容和格式不匹配")
        stream = next((s for s in container.streams if s.type == "audio"), None)
        if stream is None:
            raise AsrError("bad_audio", "音频格式不认")
        import numpy as np

        chunks = []
        resampler = av.audio.resampler.AudioResampler(format="s16", layout="mono", rate=16000)
        samples = 0
        for frame in container.decode(stream):
            for out in resampler.resample(frame):
                samples += out.samples
                if samples > 32 * 16000:
                    raise AsrError("audio_too_long","一次最多说 30 秒")
                chunks.append(out.to_ndarray().flatten())
        audio = np.concatenate(chunks).astype("float32") / 32768.0 if chunks else np.zeros(0, dtype="float32")
    except AsrError:
        raise
    except Exception as exc:  # noqa: BLE001
        raise AsrError("bad_audio", f"音频解析失败：{type(exc).__name__}") from exc

    finally:
        if container is not None:
            container.close()

    if audio.size < 1600 or np.max(np.abs(audio)) < .008:  # <0.1s
        raise AsrError("empty_audio", "没听到声音")

    try:
        segments, _info = _get_model().transcribe(
            audio,
            language="zh",
            beam_size=5,
            vad_filter=True,
            hotwords="小猪佩奇,腾讯会议,电影,播放,视频,加会,创建,搜索,热门,动画片",
            initial_prompt="以下是普通话的句子，包含动画片名和常用指令：小猪佩奇、腾讯会议、电影。",
        )
        text = "".join(seg.text for seg in segments if seg.no_speech_prob < .8).strip()
    except Exception as exc:  # noqa: BLE001
        raise AsrError("asr_failed", f"转写失败：{type(exc).__name__}") from exc
    if not text or len(text)>500:
        raise AsrError("empty_audio", "没听清说什么")
    return text
