"use client";

import { useEffect, useRef, useState } from "react";

// Built into Chrome, Edge and Safari but missing from TypeScript's DOM types, so the parts we use are typed here.
interface Recognition {
  lang: string; interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
type Voices = { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
const recogniser = () => (window as Voices).SpeechRecognition ?? (window as Voices).webkitSpeechRecognition;
const speaker = () => window.speechSynthesis as SpeechSynthesis | undefined; // browsers inside other apps may not have it

const BLOCKED = "The microphone is blocked. Allow it for this site in your browser and phone settings, then press Speak again.";
const NOT_HEARD = "I did not hear anything. Press Speak and try again.";
const PROBLEMS: Record<string, string> = {
  "not-allowed": BLOCKED,
  "service-not-allowed": "This browser does not allow speech. Open this page in Chrome or Safari, and on an iPhone turn on Dictation in the keyboard settings.",
  "audio-capture": "No microphone was found, or another app is using it.",
  network: "Speech needs an internet connection. Please try again.",
  "no-speech": NOT_HEARD,
};
const WAIT_FOR_SPEECH_MS = 15_000; // includes answering the "allow microphone?" question
const SILENCE_MS = 1_800;

/** Speech in and out using the browser. en-IN also understands Hinglish written in Latin letters. */
export function useVoice(onHeard: (text: string) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [hearing, setHearing] = useState(""); // the words so far
  const [problem, setProblem] = useState("");
  const finish = useRef<(send: boolean) => void>(null);

  useEffect(() => {
    setSupported(Boolean(recogniser()));
    return () => {
      finish.current?.(false); // the page is closing, so send nothing
      speaker()?.cancel();
    };
  }, []);

  function toggle() {
    if (finish.current) return finish.current(true);
    const Recogniser = recogniser();
    if (!Recogniser) return;
    speaker()?.cancel();
    const recognition = new Recogniser();
    let heard = "", failure = "";
    let timer: ReturnType<typeof setTimeout>;

    // Every way of stopping ends here, and only the first one counts, so a sentence is sent exactly once.
    const done = (send: boolean) => {
      if (finish.current !== done) return;
      finish.current = null;
      clearTimeout(timer);
      recognition.onresult = recognition.onerror = recognition.onend = null;
      try { recognition.abort(); } catch { /* it had already stopped */ }
      setListening(false);
      setHearing("");
      if (send && heard) onHeard(heard);
      else if (send) setProblem(failure || NOT_HEARD);
    };
    // Some phones never report that the user stopped talking, so we decide it ourselves after a short silence.
    const stopAfter = (ms: number) => { clearTimeout(timer); timer = setTimeout(() => done(true), ms); };

    recognition.lang = "en-IN";
    recognition.interimResults = true; // without it some phones report nothing until they are stopped
    // Phones report one sentence many times while it grows ("hi", "hi there", ...). The newest replaces the others.
    recognition.onresult = ({ results }) => {
      heard = results[results.length - 1][0].transcript.trim() || heard;
      setHearing(heard);
      stopAfter(SILENCE_MS);
    };
    recognition.onerror = ({ error }) => { failure = PROBLEMS[error] ?? `Speech did not work (${error}). You can type instead.`; done(true); };
    recognition.onend = () => done(true);

    finish.current = done;
    setProblem("");
    setListening(true);
    stopAfter(WAIT_FOR_SPEECH_MS);
    try { recognition.start(); } catch { failure = BLOCKED; done(true); }
  }

  function speak(text: string) {
    const voice = speaker();
    if (!voice) return;
    const speech = new SpeechSynthesisUtterance(text.replace(/₹\s*(\d+)/g, "$1 rupees"));
    speech.lang = "en-IN";
    voice.cancel();
    voice.speak(speech);
  }

  return { supported, listening, hearing, problem, toggle, speak };
}
