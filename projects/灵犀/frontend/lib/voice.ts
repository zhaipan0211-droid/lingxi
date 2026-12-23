import { Issue, transcribe } from "./api";

export type VoicePhase = "ready" | "permission" | "listening" | "thinking";
type Handlers = {
  phase: (p: VoicePhase) => void;
  level: (v: number) => void;
  receive: (s: string) => void;
  error: (s: string) => void;
};

// Only sustained energy starts the silence timer. Very brief clicks are ignored.
export class Silence {
  private first = -1;
  private last = -1;
  private talking = false;
  constructor(private digits: boolean) {}
  sample(ms: number, rms: number) {
    if (ms >= 30000) return "limit";
    if (rms >= 0.016) {
      if (this.first < 0 || ms - this.last > 240) this.first = ms;
      this.last = ms;
      if (ms - this.first >= 130) this.talking = true;
    }
    if (!this.talking && ms >= 6500) return "empty";
    if (this.talking && ms - this.last >= (this.digits ? 2100 : 1400))
      return "send";
    return "listen";
  }
}

export function recording(digits: boolean, ui: Handlers) {
  const abort = new AbortController();
  let stream: MediaStream | undefined,
    rec: MediaRecorder | undefined,
    ctx: AudioContext | undefined;
  let timer: number | undefined,
    finished = false;
  const signal = abort.signal;
  const release = () => {
    clearInterval(timer);
    stream?.getTracks().forEach((t) => t.stop());
    if (ctx && ctx.state !== "closed") void ctx.close().catch(() => {});
  };
  const cancel = () => {
    if (signal.aborted) return;
    abort.abort();
    if (rec?.state === "recording") rec.stop();
    release();
  };
  function fail(message: string) {
    if (signal.aborted) return;
    cancel();
    ui.error(message);
  }
  async function start() {
    if (
      !window.isSecureContext ||
      !navigator.mediaDevices?.getUserMedia ||
      !window.MediaRecorder ||
      !window.AudioContext
    )
      return fail("麦克风不可用，可打字或查看语音帮助");
    ui.phase("permission");
    try {
      ctx = new AudioContext();
      void ctx.resume().catch(() => {});
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      if (signal.aborted || document.hidden) {
        release();
        return;
      }
      const input = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      input.connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const mimeType = [
        "audio/webm;codecs=opus",
        "audio/mp4",
        "audio/webm",
        "audio/ogg;codecs=opus",
      ].find((t) => MediaRecorder.isTypeSupported(t));
      if (!mimeType) return fail("浏览器不支持录音，请使用 Safari 或 Chrome");
      const ext = mimeType.split(";")[0].split("/")[1];
      rec = new MediaRecorder(stream, { mimeType });
      const chunks: Blob[] = [];
      let bytes = 0;
      rec.ondataavailable = ({ data }) => {
        if (signal.aborted) return;
        bytes += data.size;
        if (bytes > 5 * 1024 * 1024) return fail("录音太大，请说短一点");
        if (data.size) chunks.push(data);
      };
      rec.onerror = () => fail("录音中断，请再试一次");
      rec.onstop = async () => {
        release();
        if (signal.aborted) return;
        if (!finished || !bytes) return fail("没有录到声音，请再试一次");
        try {
          const result = await transcribe(
            new Blob(chunks, { type: mimeType.split(";")[0] }),
            ext,
            signal,
          );
          if (signal.aborted || document.hidden) return;
          abort.abort();
          ui.receive(result.text);
        } catch (err) {
          const code = err instanceof Issue ? err.code : "";
          fail(
            code === "empty_audio"
              ? "没听清，请再说一次"
              : code === "busy"
                ? "上一段还在处理，请稍后再试"
                : code === "bad_audio"
                  ? "录音格式不支持，请换浏览器或打字"
                  : "语音识别暂时不可用，请重试或打字",
          );
        }
      };
      stream.getTracks().forEach(
        (track) =>
          (track.onended = () => {
            if (!finished) fail("麦克风已断开，请重新录音");
          }),
      );
      const silence = new Silence(digits);
      rec.start(400);
      const began = performance.now();
      ui.phase("listening");
      timer = window.setInterval(() => {
        if (signal.aborted || finished || !rec) return;
        analyser.getFloatTimeDomainData(samples);
        const rms = Math.sqrt(
          samples.reduce((n, x) => n + x * x, 0) / samples.length,
        );
        ui.level(Math.min(1, rms * 9));
        const next = silence.sample(performance.now() - began, rms);
        if (next === "empty") return fail("没听到声音，点麦克风再试");
        if (next === "limit") return fail("超过 30 秒，请分短句说");
        if (next === "send" && rec.state === "recording") {
          finished = true;
          clearInterval(timer);
          ui.phase("thinking");
          rec.stop();
        }
      }, 50);
    } catch (e) {
      fail(
        e instanceof DOMException && e.name === "NotAllowedError"
          ? "请允许麦克风访问，也可以打字"
          : "无法使用麦克风，请查看语音帮助",
      );
    }
  }
  return { start, cancel };
}
