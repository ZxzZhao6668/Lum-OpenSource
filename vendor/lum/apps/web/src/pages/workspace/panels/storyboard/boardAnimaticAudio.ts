import { ref, shallowRef } from "vue";
import type { AnimaticFrame, ReadingLine } from "./boardAnimatic";

type SoundPreset = { frequency: number; gain: number; length?: number; impact?: boolean; wave?: boolean };
const soundPresets: Record<string, SoundPreset> = {
  雨声: { frequency: 3400, gain: .045 },
  风声: { frequency: 480, gain: .12 },
  浪声: { frequency: 950, gain: .12, wave: true },
  雷声: { frequency: 140, gain: .38, length: 2.1 },
  转场: { frequency: 950, gain: .12, length: .32 },
  脚步: { frequency: 280, gain: .28, length: .24, impact: true },
  敲击: { frequency: 950, gain: .28, length: .13, impact: true },
};

export function useAnimaticAudio() {
  const voices = shallowRef<SpeechSynthesisVoice[]>([]);
  const voice = ref("auto");
  const rate = ref(1);
  const lineIndex = ref(-1);
  const speechError = ref("");
  const soundError = ref("");
  let speech: SpeechSynthesis | undefined;
  let current: SpeechSynthesisUtterance | undefined;
  let watchdog = 0;
  let context: AudioContext | undefined;
  const sources = new Set<AudioBufferSourceNode>();

  function refreshVoices() {
    // 必须指定系统标记为本地的音色，不能让浏览器自行回落到网络朗读。
    let available: SpeechSynthesisVoice[] = [];
    try {
      available = (speech?.getVoices() ?? []).filter(item => item.localService && item.voiceURI);
    } catch {
      speechError.value = "无法读取本机音色，使用字幕和预估时长。";
    }
    if (voice.value !== "auto" && !available.some(item => item.voiceURI === voice.value)) voice.value = "auto";
    voices.value = available;
  }

  function connect() {
    speechError.value = "";
    soundError.value = "";
    speech = window.SpeechSynthesisUtterance ? window.speechSynthesis : undefined;
    refreshVoices();
    speech?.addEventListener("voiceschanged", refreshVoices);
  }

  function selectVoice(line: ReadingLine, index: number) {
    if (voice.value !== "auto") return voices.value.find(item => item.voiceURI === voice.value);
    const lang = /\p{Script=Han}/u.test(line.text) ? /^(zh|cmn|yue)\b/i : /^en\b/i;
    const choices = voices.value.filter(item => lang.test(item.lang.replace("_", "-")));
    return choices.length ? choices[index % choices.length] : undefined;
  }

  function cancelSpeech() {
    window.clearTimeout(watchdog);
    lineIndex.value = -1;
    if (current) {
      current = undefined;
      speech?.cancel();
    }
  }

  function speak(frame: AnimaticFrame, speakerOrder: string[], first: number, done: (seconds?: number) => void) {
    cancelSpeech();
    if (!speech || !window.SpeechSynthesisUtterance || !voices.value.length || first >= frame.lines.length) return done();
    if (speech.speaking || speech.pending) {
      speechError.value = "本机朗读正在使用中，暂时仅显示字幕。";
      return done();
    }
    let start: number | undefined;
    function failed() {
      cancelSpeech();
      speechError.value = "本机朗读不可用，请更换本地音色或使用字幕。";
      done();
    }
    function read(index: number) {
      const line = frame.lines[index];
      if (!line) {
        lineIndex.value = -1;
        return done(start === undefined || first !== 0 ? undefined : (performance.now() - start) / 1000);
      }
      const speaker = Math.max(0, speakerOrder.indexOf(line.speaker));
      const local = selectVoice(line, speaker);
      if (!local || !speech) {
        speechError.value = "缺少对应语言的本地音色，请选择其他音色或使用字幕。";
        lineIndex.value = -1;
        return done();
      }
      const utterance = new SpeechSynthesisUtterance(line.text);
      utterance.voice = local;
      utterance.lang = local.lang;
      utterance.rate = rate.value;
      utterance.pitch = voice.value === "auto" ? [1, .89, 1.1][speaker % 3]! : 1;
      current = utterance;
      lineIndex.value = index;
      utterance.onstart = () => {
        if (current !== utterance) return;
        start ??= performance.now();
        window.clearTimeout(watchdog);
        watchdog = window.setTimeout(failed, Math.max(30000, line.seconds * 3000 / rate.value));
      };
      utterance.onend = () => {
        if (current !== utterance) return;
        window.clearTimeout(watchdog);
        current = undefined;
        read(index + 1);
      };
      utterance.onerror = () => { if (current === utterance) failed(); };
      watchdog = window.setTimeout(failed, 6000);
      try { speech.speak(utterance); } catch { failed(); }
    }
    speechError.value = "";
    read(first);
  }

  // 本地合成低音量的临时声底和切点提示，不读取或改动项目音轨。
  function startSound() {
    soundError.value = "";
    try {
      context = new AudioContext();
      const local = context;
      void local.resume().catch(() => {
        if (context === local) soundError.value = "临时音效无法播放。";
      });
    } catch { soundError.value = "本机不支持临时音效。"; }
  }
  function clearCues() {
    for (const source of sources) source.stop();
    sources.clear();
  }
  function playCues(frame: AnimaticFrame, time: number) {
    clearCues();
    if (!context) return;
    const now = context.currentTime;
    try {
      for (const { from, to, effect } of frame.sounds) {
        const preset = soundPresets[effect];
        if (!preset) continue;
        const start = Math.max(time, from);
        const duration = Math.min(to, from + (preset.length ?? Infinity)) - start;
        if (duration > 0) synthesize(preset, now + (start - time), duration);
      }
    } catch {
      clearCues();
      soundError.value = "临时音效无法播放。";
    }
  }
  function synthesize(preset: SoundPreset, now: number, duration: number) {
    if (!context) return;
    const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * Math.min(2, duration)), context.sampleRate);
    const noise = buffer.getChannelData(0);
    for (let i = 0; i < noise.length; i++) {
      const amplitude = preset.wave ? .2 + Math.sin(Math.PI * i / noise.length) * .8 : 1;
      noise[i] = (Math.random() * 2 - 1) * amplitude;
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = preset.frequency;
    const volume = context.createGain();
    const { impact, gain } = preset;
    const fade = Math.min(.35, duration * .35);
    volume.gain.setValueAtTime(0, now);
    volume.gain.linearRampToValueAtTime(gain, now + (impact ? Math.min(.008, fade) : fade));
    if (!impact) volume.gain.setValueAtTime(gain, now + duration - fade);
    volume.gain.linearRampToValueAtTime(0, now + duration);
    source.connect(filter).connect(volume).connect(context.destination);
    source.start(now, 0, duration);
    sources.add(source);
    source.onended = () => sources.delete(source);
  }
  function stop() {
    cancelSpeech();
    clearCues();
    void context?.close().catch(() => {});
    context = undefined;
  }

  function disconnect() {
    stop();
    speech?.removeEventListener("voiceschanged", refreshVoices);
    speech = undefined;
  }

  return { voices, voice, rate, lineIndex, speechError, soundError, connect, disconnect, speak, cancelSpeech, startSound, playCues, stop };
}
