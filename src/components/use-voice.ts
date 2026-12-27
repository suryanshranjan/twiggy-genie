"use client";

import { useEffect, useRef, useState } from "react";

// Built into Chrome, Edge and Safari but missing from TypeScript's DOM types, so the parts we use are typed here.
interface Recognition {
  lang: string; interimResults: boolean;
  onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onend: (() => void) | null;
  start(): void; stop(): void;
}
type Voices = { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
const recogniser = () => (window as Voices).SpeechRecognition ?? (window as Voices).webkitSpeechRecognition;

/** Speech in and out using the browser. en-IN also understands Hinglish written in Latin letters. */
export function useVoice(onHeard: (text: string) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const current = useRef<Recognition>(null);

  useEffect(() => {
    setSupported(Boolean(recogniser()));
    return () => {
      if (current.current) current.current.onend = null; // the page is closing, so send nothing
      current.current?.stop();
      speechSynthesis?.cancel();
    };
  }, []);

  function toggle() {
    if (listening) return current.current?.stop();
    const Recogniser = recogniser();
    if (!Recogniser) return;
    speechSynthesis.cancel();
    const recognition = new Recogniser();
    recognition.lang = "en-IN";
    recognition.interimResults = false;
    // Phones report one sentence many times while it grows ("hi", "hi there", ...). Keep the newest and send it once, at the end.
    let heard = "";
    recognition.onresult = ({ results }) => { heard = results[results.length - 1][0].transcript; };
    recognition.onend = () => {
      setListening(false);
      if (heard) onHeard(heard);
    };
    current.current = recognition;
    recognition.start();
    setListening(true);
  }

  function speak(text: string) {
    const speech = new SpeechSynthesisUtterance(text.replace(/₹\s*(\d+)/g, "$1 rupees"));
    speech.lang = "en-IN";
    speechSynthesis.cancel();
    speechSynthesis.speak(speech);
  }

  return { supported, listening, toggle, speak };
}
