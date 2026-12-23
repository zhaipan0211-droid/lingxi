"""Bound the multipart stream before parsing. Audio parts are never spooled to disk."""
import re
from starlette.formparsers import MultiPartParser, MultiPartException
from app.services.asr import AsrError

MAX_AUDIO_BYTES = 5 * 1024 * 1024
LIMIT = MAX_AUDIO_BYTES + 8192
TYPES = {"webm": ("audio/webm",), "mp4": ("audio/mp4","audio/x-m4a"), "m4a": ("audio/mp4","audio/x-m4a"),
         "wav": ("audio/wav","audio/x-wav"),"ogg":("audio/ogg",)}


class AudioForm(MultiPartParser):
    max_file_size = LIMIT


async def read_audio(request):
    async def bounded():
        total = 0
        async for chunk in request.stream():
            total += len(chunk)
            if total > LIMIT:
                raise MultiPartException("too_large")
            yield chunk

    if not request.headers.get("content-type","").lower().startswith("multipart/form-data;"):
        raise AsrError("bad_audio","请选择录音文件")
    try:
        form = await AudioForm(request.headers, bounded(), max_files=1, max_fields=0).parse()
    except MultiPartException as e:
        if e.message == "too_large":
            raise AsrError("audio_too_large","语音太长") from None
        raise AsrError("bad_audio","无效录音") from None
    except Exception:
        raise AsrError("bad_audio","无效录音") from None
    try:
        file = form.get("file")
        if file is None or not re.fullmatch(r"[a-zA-Z0-9_-]{1,64}\.(webm|mp4|m4a|wav|ogg)",file.filename or ""):
            raise AsrError("bad_audio","录音文件名或格式不支持")
        ext=file.filename.rsplit(".",1)[1]
        if (file.content_type or "").split(";")[0].lower() not in TYPES[ext]:
            raise AsrError("bad_audio","录音格式不匹配")
        data=await file.read(MAX_AUDIO_BYTES+1)
        if len(data)>MAX_AUDIO_BYTES:
            raise AsrError("audio_too_large","语音太长")
        return data,ext
    finally:
        await form.close()
