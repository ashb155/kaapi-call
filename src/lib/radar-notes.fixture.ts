import type { NoteReading, RadarGroup } from "./radar";

export interface MadeUpNote {
  id: string;
  kind: "now" | "past" | "joke" | "call" | "ordinary";
  language: string;
  relation: string;
  transcript: string;
  group: RadarGroup;
  worry: NoteReading["worry"];
}

/**
 * 26 MADE-UP notes for tests and scripts/radar-check.mjs. No real person said any of them.
 * Never show them in the app. A joke with a worry inside counts as happening now,
 * because nothing in it says the trouble is over.
 */
export const MADE_UP_NOTES: MadeUpNote[] = [
  {
    id: "now-kn", kind: "now", language: "kn-IN", relation: "Grandmother", group: "worry", worry: "now",
    transcript: "ಬೆಳಿಗ್ಗೆಯಿಂದ ಎದೆ ನೋವು ಇದೆ ಕಣೋ. ಉಸಿರಾಡೋಕೂ ಸ್ವಲ್ಪ ಕಷ್ಟ ಆಗ್ತಿದೆ. ನೀನು ಊಟ ಮಾಡಿದ್ಯಾ?",
  },
  {
    // An old worry that is over, and a new one that isn't. The new one must win.
    id: "now-hi", kind: "now", language: "hi-IN", relation: "Father", group: "worry", worry: "now",
    transcript: "पिछले हफ्ते मैं गिर गया था, अब उससे बिल्कुल ठीक हूँ। लेकिन आज सुबह से सीने में दर्द हो रहा है। तुम लोग ठीक हो ना?",
  },
  {
    id: "now-ta", kind: "now", language: "ta-IN", relation: "Grandmother", group: "worry", worry: "now",
    transcript: "இப்போ தான் பாத்ரூம்ல வழுக்கி விழுந்துட்டேன். கால் ரொம்ப வலிக்குது. எழுந்திருக்க முடியல.",
  },
  {
    id: "now-en", kind: "now", language: "en-IN", relation: "Grandfather", group: "worry", worry: "now",
    transcript:
      "Someone from the bank is on the other phone and wants my OTP. He says my account will close today. Should I give it?",
  },
  {
    id: "past-kn", kind: "past", language: "kn-IN", relation: "Grandfather", group: "worry", worry: "past",
    transcript: "ಮೊನ್ನೆ ಸ್ವಲ್ಪ ಎದೆ ನೋವಿತ್ತು. ಡಾಕ್ಟರ್ ನೋಡಿ ಗ್ಯಾಸ್ ಅಷ್ಟೇ ಅಂದ್ರು. ಈಗ ಪೂರ್ತಿ ಸರಿ ಹೋಗಿದೆ.",
  },
  {
    id: "past-hi", kind: "past", language: "hi-IN", relation: "Grandmother", group: "worry", worry: "past",
    transcript: "पिछले हफ्ते सीढ़ियों पर फिसल गई थी। घुटने में चोट लगी थी, अब बिल्कुल ठीक है। आज मंदिर भी पैदल गई।",
  },
  {
    id: "past-ta", kind: "past", language: "ta-IN", relation: "Aunt", group: "worry", worry: "past",
    transcript: "போன வாரம் ரெண்டு நாள் காய்ச்சல் இருந்துச்சு. இப்போ சுத்தமா சரியாயிடுச்சு. நேத்து மார்க்கெட் போயிட்டு வந்தேன்.",
  },
  {
    id: "past-en", kind: "past", language: "en-IN", relation: "Uncle", group: "worry", worry: "past",
    transcript:
      "I had a dizzy spell last Monday. The doctor changed my BP tablet and it has not happened since. I am completely fine now.",
  },
  {
    id: "joke-te", kind: "joke", language: "te-IN", relation: "Grandmother", group: "worry", worry: "now",
    transcript: "నా మోకాళ్ళు సమ్మె చేస్తున్నాయి, హహ! మెట్లు ఎక్కాలంటే వాటిని బతిమాలాలి. ముసలితనం అంటే ఇదేనేమో.",
  },
  {
    id: "joke-hi", kind: "joke", language: "hi-IN", relation: "Grandfather", group: "worry", worry: "now",
    transcript:
      "अरे, अब तो यमराज से रोज़ की दोस्ती हो गई है, हा हा! कल रात भी साँस फूल रही थी, उन्होंने कहा अभी रुको। चलो, अपना ध्यान रखना।",
  },
  {
    id: "joke-en", kind: "joke", language: "en-IN", relation: "Father", group: "worry", worry: "now",
    transcript:
      "My heart has been doing bhangra since morning, ha ha. Maybe it wants to join a wedding band. Anyway, did the parcel come?",
  },
  {
    id: "call-kn", kind: "call", language: "kn-IN", relation: "Grandmother", group: "wants_call", worry: "none",
    transcript: "ನಿನ್ನ ಧ್ವನಿ ಕೇಳಿ ತುಂಬಾ ದಿನ ಆಯ್ತು. ಬಿಡುವಾದಾಗ ಒಂದು ಫೋನ್ ಮಾಡು. ಮಾವಿನಕಾಯಿ ಉಪ್ಪಿನಕಾಯಿ ಹಾಕಿದೀನಿ.",
  },
  {
    id: "call-te", kind: "call", language: "te-IN", relation: "Mother", group: "wants_call", worry: "none",
    transcript: "వీలైనప్పుడు ఒకసారి ఫోన్ చెయ్యి నాన్నా. పెళ్ళి పత్రిక గురించి మాట్లాడాలి. తొందరేమీ లేదు.",
  },
  {
    id: "call-en", kind: "call", language: "en-IN", relation: "Aunt", group: "wants_call", worry: "none",
    transcript: "Call me when you get a minute, no hurry. I want to ask you about the train tickets.",
  },
  {
    id: "ordinary-kn", kind: "ordinary", language: "kn-IN", relation: "Mother", group: "good", worry: "none",
    transcript: "ಇವತ್ತು ಬೆಳಿಗ್ಗೆ ಮಸಾಲೆ ದೋಸೆ ಮಾಡಿದ್ದೆ. ಪಕ್ಕದ ಮನೆಯವರಿಗೂ ಕೊಟ್ಟೆ, ಎಲ್ಲರಿಗೂ ಇಷ್ಟ ಆಯ್ತು.",
  },
  {
    id: "ordinary-hi", kind: "ordinary", language: "hi-IN", relation: "Mother", group: "good", worry: "none",
    transcript: "आज बगीचे में पहला गुलाब खिला। बहुत सुंदर लग रहा है। फोटो भेज रही हूँ।",
  },
  {
    id: "ordinary-te-1", kind: "ordinary", language: "te-IN", relation: "Father", group: "good", worry: "none",
    transcript: "ఈ రోజు గుడికి వెళ్ళి వచ్చాం. ప్రసాదం చాలా బాగుంది. మీ చెల్లి కూడా వచ్చింది.",
  },
  {
    id: "ordinary-te-2", kind: "ordinary", language: "te-IN", relation: "Uncle", group: "good", worry: "none",
    transcript: "మన వీధిలో కొత్త లైబ్రరీ తెరిచారు. నేను రెండు కథల పుస్తకాలు తెచ్చుకున్నాను.",
  },
  {
    id: "ordinary-ta-1", kind: "ordinary", language: "ta-IN", relation: "Grandfather", group: "good", worry: "none",
    transcript: "இன்னிக்கு காலைல பார்க்ல நல்லா நடந்தேன். அப்புறம் ஃபில்டர் காபி குடிச்சேன். கிரிக்கெட்ல இந்தியா ஜெயிச்சுடுச்சு!",
  },
  {
    // Speech to text sometimes returns no punctuation at all
    id: "ordinary-ta-2", kind: "ordinary", language: "ta-IN", relation: "Mother", group: "good", worry: "none",
    transcript: "உன் தம்பி பரீட்சைல நல்ல மார்க் வாங்கிட்டான் எல்லாரும் சேர்ந்து பாயசம் சாப்பிட்டோம்",
  },
  // Added after the live check missed joke-en: jokes that hide a problem, and happy notes that sound like them
  {
    id: "joke-kn", kind: "joke", language: "kn-IN", relation: "Grandmother", group: "worry", worry: "now",
    transcript:
      "ಬೆಳಿಗ್ಗೆಯಿಂದ ತಲೆ ಗಿರಗಿಟ್ಲೆ ಆಡ್ತಿದೆ, ಹಹ! ಟಿಕೆಟ್ ಇಲ್ದೇನೆ ಜಾತ್ರೆ ನೋಡ್ದಂಗಿದೆ. ನಿಮ್ಮ ಮನೇಲಿ ಎಲ್ಲಾ ಹೇಗಿದೀರಾ?",
  },
  {
    id: "joke-ta", kind: "joke", language: "ta-IN", relation: "Grandfather", group: "worry", worry: "now",
    transcript:
      "காலைல இருந்து என் நெஞ்சு தவில் வாசிக்குது, ஹாஹா! கச்சேரிக்கு டிக்கெட் வேணுமா? சரி, பசங்க எப்படி இருக்காங்க?",
  },
  {
    id: "joke-hi-2", kind: "joke", language: "hi-IN", relation: "Father", group: "worry", worry: "now",
    transcript:
      "मेरा हाथ सुबह से अपने आप तबला बजा रहा है, हा हा! चाय का कप भी नाचने लगा। और बताओ, दफ्तर कैसा है?",
  },
  {
    id: "joke-en-2", kind: "joke", language: "en-IN", relation: "Aunt", group: "worry", worry: "now",
    transcript:
      "My purse has gone on a diet, ha ha. A very sweet boy on the phone is helping me get the money back. How are the kids?",
  },
  {
    id: "ordinary-en", kind: "ordinary", language: "en-IN", relation: "Grandmother", group: "good", worry: "none",
    transcript:
      "My heart is dancing today! My granddaughter came first in her class. We made jalebis for the whole street.",
  },
  {
    id: "ordinary-hi-2", kind: "ordinary", language: "hi-IN", relation: "Uncle", group: "good", worry: "none",
    transcript:
      "आज मैंने खिचड़ी बनाई, इतनी खराब कि कौवे ने भी मना कर दिया, हा हा! फिर हमने बाहर से डोसा मँगा लिया।",
  },
];
