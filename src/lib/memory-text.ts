import type { SupportedLang } from "./types";

// The question on every new memory card. A fixed line, so that no AI writes it and it costs nothing.
// Not yet checked by a reader of every language.
export const MEMORY_QUESTION: Record<SupportedLang, string> = {
  "en-IN": "What do you remember about this?",
  "hi-IN": "इसके बारे में आपको क्या याद है?",
  "kn-IN": "ಇದರ ಬಗ್ಗೆ ನಿಮಗೆ ಏನು ನೆನಪಿದೆ?",
  "ta-IN": "இதைப் பற்றி உங்களுக்கு என்ன நினைவிருக்கிறது?",
  "te-IN": "దీని గురించి మీకు ఏమి గుర్తుంది?",
  "ml-IN": "ഇതിനെക്കുറിച്ച് നിങ്ങൾക്ക് എന്താണ് ഓർമ്മയുള്ളത്?",
  "bn-IN": "এটা সম্পর্কে আপনার কী মনে আছে?",
  "mr-IN": "याबद्दल तुम्हाला काय आठवतं?",
  "gu-IN": "આના વિશે તમને શું યાદ છે?",
  "pa-IN": "ਇਸ ਬਾਰੇ ਤੁਹਾਨੂੰ ਕੀ ਯਾਦ ਹੈ?",
  "od-IN": "ଏହା ବିଷୟରେ ଆପଣଙ୍କର କଣ ମନେ ଅଛି?",
};
