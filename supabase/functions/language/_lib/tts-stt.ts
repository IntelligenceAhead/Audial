import { openai, assertOpenaiConfigured } from "../../_shared/openai-client.ts";

function audioFile(audioBuffer: Uint8Array, format: string): File {
  const normalized = format.toLowerCase().trim();
  const ext = ["mp3", "wav", "webm", "m4a", "mp4", "ogg", "flac"].includes(normalized)
    ? normalized
    : "wav";
  const mime = ext === "m4a" || ext === "mp4" ? "audio/mp4" : `audio/${ext}`;
  const blob = new Blob([audioBuffer], { type: mime });
  return new File([blob], `audio.${ext}`, { type: mime });
}

export async function ensureWavFormat(
  audioBuffer: Uint8Array,
  format: string,
): Promise<{ buffer: Uint8Array; format: "wav" }> {
  const dir = await Deno.makeTempDir({ prefix: "audial-audio-" });
  const safeFormat = format.toLowerCase().replace(/[^a-z0-9]/g, "") || "bin";
  const inputPath = `${dir}/input.${safeFormat}`;
  const outputPath = `${dir}/output.wav`;

  try {
    await Deno.writeFile(inputPath, audioBuffer);
    const command = new Deno.Command("ffmpeg", {
      args: [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-i",
        inputPath,
        "-vn",
        "-f",
        "wav",
        "-ar",
        "16000",
        "-ac",
        "1",
        "-acodec",
        "pcm_s16le",
        outputPath,
      ],
      stdout: "null",
      stderr: "piped",
    });
    const result = await command.output();
    if (!result.success) {
      const detail = new TextDecoder().decode(result.stderr).slice(0, 300);
      throw new Error(`ffmpeg failed: ${detail}`);
    }
    return { buffer: await Deno.readFile(outputPath), format: "wav" };
  } finally {
    await Deno.remove(dir, { recursive: true }).catch(() => {});
  }
}

// Text-to-speech using OpenAI Speech API with gpt-4o-mini-tts model.
// gpt-audio model was deprecated — gpt-4o-mini-tts is the replacement.
export async function textToSpeech(
  text: string,
  voice: "alloy" | "echo" | "fable" | "onyx" | "nova" | "shimmer" = "nova",
  format: "mp3" | "wav" = "mp3",
): Promise<Uint8Array> {
  assertOpenaiConfigured();
  const response = await openai.audio.speech.create({
    model: "gpt-4o-mini-tts",
    voice,
    input: text,
    response_format: format,
  });
  const buf = await response.arrayBuffer();
  return new Uint8Array(buf);
}

// Speech-to-text using OpenAI Whisper
// Accepts WAV or MP3 audio buffer directly (no ffmpeg conversion)
export async function speechToText(
  audioBuffer: Uint8Array,
  format: string = "wav",
  language?: string,
): Promise<string> {
  assertOpenaiConfigured();
  const file = audioFile(audioBuffer, format);
  const response = await openai.audio.transcriptions.create({
    model: "gpt-4o-mini-transcribe",
    file,
    language: language || undefined,
  });
  return response.text;
}

// Detailed STT with word timestamps
export interface DetailedTranscriptWord {
  word: string;
  start: number;
  end: number;
}

export interface DetailedTranscriptSegment {
  start: number;
  end: number;
  text: string;
  avg_logprob: number;
  no_speech_prob: number;
}

export interface DetailedTranscript {
  text: string;
  duration: number;
  words: DetailedTranscriptWord[];
  segments: DetailedTranscriptSegment[];
}

export async function speechToTextDetailed(
  audioBuffer: Uint8Array,
  format: string = "wav",
  language?: string,
): Promise<DetailedTranscript> {
  assertOpenaiConfigured();
  const file = audioFile(audioBuffer, format);

  const response = await openai.audio.transcriptions.create({
    model: "whisper-1",
    file,
    response_format: "verbose_json",
    timestamp_granularities: ["word", "segment"],
    language: language || undefined,
  }) as DetailedTranscript;
  return response;
}
