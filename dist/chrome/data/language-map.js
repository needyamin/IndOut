/*
 * IndOut — language reference data.
 * indiaAffinity is a heuristic weight (0..1), not a claim that every speaker
 * or every video in that language originates in India.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.YCF = root.YCF || {};
    root.YCF.LanguageMap = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const LANGUAGES = [
    // Indian languages and languages with significant Indian-language content
    { code: "hi", name: "Hindi", nativeName: "हिन्दी", countries: ["IN", "NP", "FJ"], indiaAffinity: 0.85, script: "devanagari", aliases: ["hindi", "हिंदी", "हिन्दी"], defaultBlocked: true },
    { code: "bn", name: "Bengali", nativeName: "বাংলা", countries: ["IN", "BD"], indiaAffinity: 0.55, script: "bengali", aliases: ["bengali", "bangla", "বাংলা"], defaultBlocked: true },
    { code: "ta", name: "Tamil", nativeName: "தமிழ்", countries: ["IN", "LK", "SG", "MY"], indiaAffinity: 0.65, script: "tamil", aliases: ["tamil", "தமிழ்"], defaultBlocked: true },
    { code: "te", name: "Telugu", nativeName: "తెలుగు", countries: ["IN"], indiaAffinity: 0.9, script: "telugu", aliases: ["telugu", "తెలుగు"], defaultBlocked: true },
    { code: "mr", name: "Marathi", nativeName: "मराठी", countries: ["IN"], indiaAffinity: 0.95, script: "devanagari", aliases: ["marathi", "मराठी"], defaultBlocked: true },
    { code: "gu", name: "Gujarati", nativeName: "ગુજરાતી", countries: ["IN"], indiaAffinity: 0.95, script: "gujarati", aliases: ["gujarati", "ગુજરાતી"], defaultBlocked: true },
    { code: "kn", name: "Kannada", nativeName: "ಕನ್ನಡ", countries: ["IN"], indiaAffinity: 0.95, script: "kannada", aliases: ["kannada", "ಕನ್ನಡ"], defaultBlocked: true },
    { code: "ml", name: "Malayalam", nativeName: "മലയാളം", countries: ["IN"], indiaAffinity: 0.95, script: "malayalam", aliases: ["malayalam", "മലയാളം"], defaultBlocked: true },
    { code: "pa", name: "Punjabi", nativeName: "ਪੰਜਾਬੀ", countries: ["IN", "PK"], indiaAffinity: 0.55, script: "gurmukhi", aliases: ["punjabi", "panjabi", "ਪੰਜਾਬੀ"], defaultBlocked: true },
    { code: "or", name: "Odia", nativeName: "ଓଡ଼ିଆ", countries: ["IN"], indiaAffinity: 0.95, script: "odia", aliases: ["odia", "oriya", "ଓଡ଼ିଆ"], defaultBlocked: true },
    { code: "as", name: "Assamese", nativeName: "অসমীয়া", countries: ["IN"], indiaAffinity: 0.9, script: "bengali", aliases: ["assamese", "অসমীয়া"], defaultBlocked: true },
    { code: "bho", name: "Bhojpuri", nativeName: "भोजपुरी", countries: ["IN", "NP"], indiaAffinity: 0.85, script: "devanagari", aliases: ["bhojpuri", "भोजपुरी"], defaultBlocked: true },
    { code: "sa", name: "Sanskrit", nativeName: "संस्कृतम्", countries: ["IN"], indiaAffinity: 0.8, script: "devanagari", aliases: ["sanskrit", "संस्कृत"], defaultBlocked: false },
    { code: "mai", name: "Maithili", nativeName: "मैथिली", countries: ["IN", "NP"], indiaAffinity: 0.8, script: "devanagari", aliases: ["maithili", "मैथिली"], defaultBlocked: false },
    { code: "doi", name: "Dogri", nativeName: "डोगरी", countries: ["IN"], indiaAffinity: 0.9, script: "devanagari", aliases: ["dogri"], defaultBlocked: false },
    { code: "kok", name: "Konkani", nativeName: "कोंकणी", countries: ["IN"], indiaAffinity: 0.9, script: "devanagari", aliases: ["konkani"], defaultBlocked: false },
    { code: "mni", name: "Manipuri", nativeName: "মৈতৈলোন্", countries: ["IN"], indiaAffinity: 0.9, script: "bengali", aliases: ["manipuri", "meitei"], defaultBlocked: false },
    { code: "sat", name: "Santali", nativeName: "ᱥᱟᱱᱛᱟᱲᱤ", countries: ["IN"], indiaAffinity: 0.9, script: "ol_chiki", aliases: ["santali"], defaultBlocked: false },
    { code: "ne", name: "Nepali", nativeName: "नेपाली", countries: ["NP", "IN"], indiaAffinity: 0.15, script: "devanagari", aliases: ["nepali", "नेपाली"], defaultBlocked: false },
    { code: "ur", name: "Urdu", nativeName: "اردو", countries: ["PK", "IN"], indiaAffinity: 0.25, script: "arabic", aliases: ["urdu", "اردو"], defaultBlocked: false },
    { code: "sd", name: "Sindhi", nativeName: "سنڌي", countries: ["PK", "IN"], indiaAffinity: 0.25, script: "arabic", aliases: ["sindhi", "سنڌي"], defaultBlocked: false },
    { code: "ks", name: "Kashmiri", nativeName: "کٲشُر", countries: ["IN"], indiaAffinity: 0.6, script: "arabic", aliases: ["kashmiri"], defaultBlocked: false },

    // Major world languages
    { code: "en", name: "English", nativeName: "English", countries: ["US", "GB", "CA", "AU", "NZ", "IE", "IN", "ZA", "SG", "PH", "NG", "PK", "BD", "LK", "KE", "GH"], indiaAffinity: 0.06, script: "latin", aliases: ["english"], defaultBlocked: false },
    { code: "ja", name: "Japanese", nativeName: "日本語", countries: ["JP"], indiaAffinity: 0.02, script: "kana", aliases: ["japanese", "日本語"], defaultBlocked: false },
    { code: "ko", name: "Korean", nativeName: "한국어", countries: ["KR"], indiaAffinity: 0.02, script: "hangul", aliases: ["korean", "한국어"], defaultBlocked: false },
    { code: "zh", name: "Chinese", nativeName: "中文", countries: ["CN", "TW", "HK", "SG", "MY"], indiaAffinity: 0.03, script: "han", aliases: ["chinese", "mandarin", "中文"], defaultBlocked: false },
    { code: "de", name: "German", nativeName: "Deutsch", countries: ["DE", "AT", "CH"], indiaAffinity: 0.02, script: "latin", aliases: ["german", "deutsch"], defaultBlocked: false },
    { code: "fr", name: "French", nativeName: "Français", countries: ["FR", "BE", "CH", "CA"], indiaAffinity: 0.02, script: "latin", aliases: ["french", "français", "francais"], defaultBlocked: false },
    { code: "es", name: "Spanish", nativeName: "Español", countries: ["ES", "MX", "AR", "CO", "CL", "PE", "VE", "EC", "BO", "PY", "UY", "CU", "DO", "GT", "HN", "SV", "NI", "CR", "PA", "US"], indiaAffinity: 0.03, script: "latin", aliases: ["spanish", "español", "espanol"], defaultBlocked: false },
    { code: "pt", name: "Portuguese", nativeName: "Português", countries: ["PT", "BR", "AO", "MZ", "CV", "GW", "ST", "TL"], indiaAffinity: 0.03, script: "latin", aliases: ["portuguese", "português", "portugues"], defaultBlocked: false },
    { code: "it", name: "Italian", nativeName: "Italiano", countries: ["IT", "CH", "SM"], indiaAffinity: 0.02, script: "latin", aliases: ["italian", "italiano"], defaultBlocked: false },
    { code: "ru", name: "Russian", nativeName: "Русский", countries: ["RU", "BY", "KZ", "KG", "UA"], indiaAffinity: 0.02, script: "cyrillic", aliases: ["russian", "русский"], defaultBlocked: false },
    { code: "uk", name: "Ukrainian", nativeName: "Українська", countries: ["UA"], indiaAffinity: 0.02, script: "cyrillic", aliases: ["ukrainian", "українська"], defaultBlocked: false },
    { code: "ar", name: "Arabic", nativeName: "العربية", countries: ["SA", "AE", "QA", "EG", "MA", "IQ", "JO", "LB", "SY", "KW", "BH", "OM", "YE", "DZ", "TN", "LY", "SD", "PS"], indiaAffinity: 0.05, script: "arabic", aliases: ["arabic", "العربية"], defaultBlocked: false },
    { code: "tr", name: "Turkish", nativeName: "Türkçe", countries: ["TR"], indiaAffinity: 0.02, script: "latin", aliases: ["turkish", "türkçe", "turkce"], defaultBlocked: false },
    { code: "id", name: "Indonesian", nativeName: "Bahasa Indonesia", countries: ["ID"], indiaAffinity: 0.03, script: "latin", aliases: ["indonesian", "bahasa indonesia"], defaultBlocked: false },
    { code: "ms", name: "Malay", nativeName: "Bahasa Melayu", countries: ["MY", "BN", "SG"], indiaAffinity: 0.04, script: "latin", aliases: ["malay", "bahasa melayu"], defaultBlocked: false },
    { code: "th", name: "Thai", nativeName: "ไทย", countries: ["TH"], indiaAffinity: 0.02, script: "thai", aliases: ["thai", "ไทย"], defaultBlocked: false },
    { code: "vi", name: "Vietnamese", nativeName: "Tiếng Việt", countries: ["VN"], indiaAffinity: 0.03, script: "latin", aliases: ["vietnamese", "tiếng việt", "tieng viet"], defaultBlocked: false },
    { code: "fil", name: "Filipino", nativeName: "Filipino", countries: ["PH"], indiaAffinity: 0.03, script: "latin", aliases: ["filipino", "tagalog"], defaultBlocked: false },
    { code: "nl", name: "Dutch", nativeName: "Nederlands", countries: ["NL", "BE"], indiaAffinity: 0.02, script: "latin", aliases: ["dutch", "nederlands"], defaultBlocked: false },
    { code: "pl", name: "Polish", nativeName: "Polski", countries: ["PL"], indiaAffinity: 0.02, script: "latin", aliases: ["polish", "polski"], defaultBlocked: false },
    { code: "sv", name: "Swedish", nativeName: "Svenska", countries: ["SE"], indiaAffinity: 0.02, script: "latin", aliases: ["swedish", "svenska"], defaultBlocked: false },
    { code: "no", name: "Norwegian", nativeName: "Norsk", countries: ["NO"], indiaAffinity: 0.02, script: "latin", aliases: ["norwegian", "norsk"], defaultBlocked: false },
    { code: "da", name: "Danish", nativeName: "Dansk", countries: ["DK"], indiaAffinity: 0.02, script: "latin", aliases: ["danish", "dansk"], defaultBlocked: false },
    { code: "fi", name: "Finnish", nativeName: "Suomi", countries: ["FI"], indiaAffinity: 0.02, script: "latin", aliases: ["finnish", "suomi"], defaultBlocked: false },
    { code: "cs", name: "Czech", nativeName: "Čeština", countries: ["CZ"], indiaAffinity: 0.02, script: "latin", aliases: ["czech", "čeština", "cestina"], defaultBlocked: false },
    { code: "el", name: "Greek", nativeName: "Ελληνικά", countries: ["GR", "CY"], indiaAffinity: 0.02, script: "greek", aliases: ["greek", "ελληνικά"], defaultBlocked: false },
    { code: "he", name: "Hebrew", nativeName: "עברית", countries: ["IL"], indiaAffinity: 0.02, script: "hebrew", aliases: ["hebrew", "עברית"], defaultBlocked: false },
    { code: "fa", name: "Persian", nativeName: "فارسی", countries: ["IR", "AF", "TJ"], indiaAffinity: 0.04, script: "arabic", aliases: ["persian", "farsi", "فارسی"], defaultBlocked: false },
    { code: "sw", name: "Swahili", nativeName: "Kiswahili", countries: ["KE", "TZ", "UG", "CD", "RW", "BI"], indiaAffinity: 0.02, script: "latin", aliases: ["swahili", "kiswahili"], defaultBlocked: false },
    { code: "ro", name: "Romanian", nativeName: "Română", countries: ["RO", "MD"], indiaAffinity: 0.02, script: "latin", aliases: ["romanian", "română", "romana"], defaultBlocked: false },
    { code: "hu", name: "Hungarian", nativeName: "Magyar", countries: ["HU"], indiaAffinity: 0.02, script: "latin", aliases: ["hungarian", "magyar"], defaultBlocked: false },
    { code: "bg", name: "Bulgarian", nativeName: "Български", countries: ["BG"], indiaAffinity: 0.02, script: "cyrillic", aliases: ["bulgarian", "български"], defaultBlocked: false },
    { code: "hr", name: "Croatian", nativeName: "Hrvatski", countries: ["HR", "BA"], indiaAffinity: 0.02, script: "latin", aliases: ["croatian", "hrvatski"], defaultBlocked: false },
    { code: "sr", name: "Serbian", nativeName: "Српски", countries: ["RS", "BA"], indiaAffinity: 0.02, script: "cyrillic", aliases: ["serbian", "српски"], defaultBlocked: false },
    { code: "sk", name: "Slovak", nativeName: "Slovenčina", countries: ["SK"], indiaAffinity: 0.02, script: "latin", aliases: ["slovak", "slovenčina"], defaultBlocked: false },
    { code: "sl", name: "Slovenian", nativeName: "Slovenščina", countries: ["SI"], indiaAffinity: 0.02, script: "latin", aliases: ["slovenian", "slovenščina"], defaultBlocked: false },
    { code: "lt", name: "Lithuanian", nativeName: "Lietuvių", countries: ["LT"], indiaAffinity: 0.02, script: "latin", aliases: ["lithuanian"], defaultBlocked: false },
    { code: "lv", name: "Latvian", nativeName: "Latviešu", countries: ["LV"], indiaAffinity: 0.02, script: "latin", aliases: ["latvian"], defaultBlocked: false },
    { code: "et", name: "Estonian", nativeName: "Eesti", countries: ["EE"], indiaAffinity: 0.02, script: "latin", aliases: ["estonian"], defaultBlocked: false },
    { code: "si", name: "Sinhala", nativeName: "සිංහල", countries: ["LK"], indiaAffinity: 0.03, script: "sinhala", aliases: ["sinhala", "සිංහල"], defaultBlocked: false },
    { code: "km", name: "Khmer", nativeName: "ខ្មែរ", countries: ["KH"], indiaAffinity: 0.02, script: "khmer", aliases: ["khmer", "cambodian"], defaultBlocked: false },
    { code: "my", name: "Burmese", nativeName: "မြန်မာ", countries: ["MM"], indiaAffinity: 0.02, script: "myanmar", aliases: ["burmese", "myanmar"], defaultBlocked: false },
    { code: "lo", name: "Lao", nativeName: "ລາວ", countries: ["LA"], indiaAffinity: 0.02, script: "lao", aliases: ["lao"], defaultBlocked: false },
    { code: "mn", name: "Mongolian", nativeName: "Монгол", countries: ["MN"], indiaAffinity: 0.02, script: "cyrillic", aliases: ["mongolian"], defaultBlocked: false },
    { code: "kk", name: "Kazakh", nativeName: "Қазақша", countries: ["KZ"], indiaAffinity: 0.02, script: "cyrillic", aliases: ["kazakh"], defaultBlocked: false },
    { code: "uz", name: "Uzbek", nativeName: "Oʻzbekcha", countries: ["UZ"], indiaAffinity: 0.02, script: "latin", aliases: ["uzbek"], defaultBlocked: false },
    { code: "ka", name: "Georgian", nativeName: "ქართული", countries: ["GE"], indiaAffinity: 0.02, script: "georgian", aliases: ["georgian"], defaultBlocked: false },
    { code: "hy", name: "Armenian", nativeName: "Հայերեն", countries: ["AM"], indiaAffinity: 0.02, script: "armenian", aliases: ["armenian"], defaultBlocked: false },
    { code: "am", name: "Amharic", nativeName: "አማርኛ", countries: ["ET"], indiaAffinity: 0.02, script: "ethiopic", aliases: ["amharic"], defaultBlocked: false },
    { code: "yo", name: "Yoruba", nativeName: "Yorùbá", countries: ["NG"], indiaAffinity: 0.02, script: "latin", aliases: ["yoruba"], defaultBlocked: false },
    { code: "ig", name: "Igbo", nativeName: "Igbo", countries: ["NG"], indiaAffinity: 0.02, script: "latin", aliases: ["igbo"], defaultBlocked: false },
    { code: "ha", name: "Hausa", nativeName: "Hausa", countries: ["NG", "NE"], indiaAffinity: 0.02, script: "latin", aliases: ["hausa"], defaultBlocked: false },
    { code: "zu", name: "Zulu", nativeName: "isiZulu", countries: ["ZA"], indiaAffinity: 0.02, script: "latin", aliases: ["zulu"], defaultBlocked: false },
    { code: "af", name: "Afrikaans", nativeName: "Afrikaans", countries: ["ZA", "NA"], indiaAffinity: 0.02, script: "latin", aliases: ["afrikaans"], defaultBlocked: false },
    { code: "sq", name: "Albanian", nativeName: "Shqip", countries: ["AL", "XK"], indiaAffinity: 0.02, script: "latin", aliases: ["albanian"], defaultBlocked: false },
    { code: "mk", name: "Macedonian", nativeName: "Македонски", countries: ["MK"], indiaAffinity: 0.02, script: "cyrillic", aliases: ["macedonian"], defaultBlocked: false },
    { code: "bs", name: "Bosnian", nativeName: "Bosanski", countries: ["BA"], indiaAffinity: 0.02, script: "latin", aliases: ["bosnian"], defaultBlocked: false },
    { code: "ca", name: "Catalan", nativeName: "Català", countries: ["ES", "AD"], indiaAffinity: 0.02, script: "latin", aliases: ["catalan"], defaultBlocked: false },
    { code: "eu", name: "Basque", nativeName: "Euskara", countries: ["ES"], indiaAffinity: 0.02, script: "latin", aliases: ["basque"], defaultBlocked: false },
    { code: "gl", name: "Galician", nativeName: "Galego", countries: ["ES"], indiaAffinity: 0.02, script: "latin", aliases: ["galician"], defaultBlocked: false },
    { code: "be", name: "Belarusian", nativeName: "Беларуская", countries: ["BY"], indiaAffinity: 0.02, script: "cyrillic", aliases: ["belarusian"], defaultBlocked: false },
    { code: "az", name: "Azerbaijani", nativeName: "Azərbaycanca", countries: ["AZ"], indiaAffinity: 0.02, script: "latin", aliases: ["azerbaijani"], defaultBlocked: false },
    { code: "ky", name: "Kyrgyz", nativeName: "Кыргызча", countries: ["KG"], indiaAffinity: 0.02, script: "cyrillic", aliases: ["kyrgyz"], defaultBlocked: false },
    { code: "tg", name: "Tajik", nativeName: "Тоҷикӣ", countries: ["TJ"], indiaAffinity: 0.02, script: "cyrillic", aliases: ["tajik"], defaultBlocked: false },
    { code: "tk", name: "Turkmen", nativeName: "Türkmençe", countries: ["TM"], indiaAffinity: 0.02, script: "latin", aliases: ["turkmen"], defaultBlocked: false },
    { code: "ps", name: "Pashto", nativeName: "پښتو", countries: ["AF", "PK"], indiaAffinity: 0.04, script: "arabic", aliases: ["pashto"], defaultBlocked: false },
    { code: "ku", name: "Kurdish", nativeName: "Kurdî", countries: ["IQ", "TR", "IR", "SY"], indiaAffinity: 0.02, script: "latin", aliases: ["kurdish"], defaultBlocked: false },
    { code: "so", name: "Somali", nativeName: "Soomaali", countries: ["SO"], indiaAffinity: 0.02, script: "latin", aliases: ["somali"], defaultBlocked: false },
    { code: "rw", name: "Kinyarwanda", nativeName: "Ikinyarwanda", countries: ["RW"], indiaAffinity: 0.02, script: "latin", aliases: ["kinyarwanda"], defaultBlocked: false },
    { code: "ny", name: "Chichewa", nativeName: "Chichewa", countries: ["MW"], indiaAffinity: 0.02, script: "latin", aliases: ["chichewa"], defaultBlocked: false },
    { code: "mg", name: "Malagasy", nativeName: "Malagasy", countries: ["MG"], indiaAffinity: 0.02, script: "latin", aliases: ["malagasy"], defaultBlocked: false },
    { code: "ht", name: "Haitian Creole", nativeName: "Kreyòl Ayisyen", countries: ["HT"], indiaAffinity: 0.02, script: "latin", aliases: ["haitian creole"], defaultBlocked: false },
    { code: "qu", name: "Quechua", nativeName: "Runasimi", countries: ["PE", "BO", "EC"], indiaAffinity: 0.02, script: "latin", aliases: ["quechua"], defaultBlocked: false },
    { code: "gn", name: "Guarani", nativeName: "Avañe'ẽ", countries: ["PY"], indiaAffinity: 0.02, script: "latin", aliases: ["guarani"], defaultBlocked: false }
  ];

  const BY_CODE = Object.create(null);
  LANGUAGES.forEach(function (language) {
    BY_CODE[language.code] = language;
  });

  // Weighted candidates for a script. Confidence values are deliberately
  // below certainty because script alone rarely proves a language.
  const SCRIPT_LANGUAGES = {
    devanagari: [["hi", 0.58], ["mr", 0.2], ["ne", 0.1], ["bho", 0.07], ["sa", 0.05]],
    bengali: [["bn", 0.58], ["as", 0.2], ["mni", 0.02]],
    gurmukhi: [["pa", 0.82]],
    gujarati: [["gu", 0.86]],
    tamil: [["ta", 0.88]],
    telugu: [["te", 0.88]],
    kannada: [["kn", 0.88]],
    malayalam: [["ml", 0.88]],
    odia: [["or", 0.88]],
    arabic: [["ur", 0.3], ["ar", 0.25], ["fa", 0.2], ["ps", 0.1], ["sd", 0.08], ["ks", 0.07]],
    hangul: [["ko", 0.95]],
    kana: [["ja", 0.95]],
    han: [["zh", 0.55], ["ja", 0.15]],
    cyrillic: [["ru", 0.45], ["uk", 0.2], ["bg", 0.08], ["sr", 0.08], ["kk", 0.05], ["mn", 0.05], ["be", 0.04], ["mk", 0.03], ["ky", 0.02], ["tg", 0.02]],
    thai: [["th", 0.9]],
    hebrew: [["he", 0.9]],
    greek: [["el", 0.9]],
    sinhala: [["si", 0.9]],
    georgian: [["ka", 0.9]],
    armenian: [["hy", 0.9]],
    ethiopic: [["am", 0.85]],
    myanmar: [["my", 0.9]],
    khmer: [["km", 0.9]],
    lao: [["lo", 0.9]],
    ol_chiki: [["sat", 0.9]],
    latin: []
  };

  const DEFAULT_BLOCKED_LANGUAGES = LANGUAGES.filter(function (l) { return l.defaultBlocked; }).map(function (l) { return l.code; });

  function get(code) {
    if (!code) return null;
    return BY_CODE[String(code).toLowerCase().split("-")[0]] || null;
  }

  function name(code) {
    const l = get(code);
    return l ? l.name : String(code || "").toUpperCase();
  }

  function nativeName(code) {
    const l = get(code);
    return l ? l.nativeName : String(code || "").toUpperCase();
  }

  function languagesForScript(script) {
    return SCRIPT_LANGUAGES[script] || [];
  }

  function isIndianLanguage(code) {
    const l = get(code);
    return !!l && l.indiaAffinity >= 0.5;
  }

  return {
    LANGUAGES: LANGUAGES,
    BY_CODE: BY_CODE,
    SCRIPT_LANGUAGES: SCRIPT_LANGUAGES,
    DEFAULT_BLOCKED_LANGUAGES: DEFAULT_BLOCKED_LANGUAGES,
    get: get,
    name: name,
    nativeName: nativeName,
    languagesForScript: languagesForScript,
    isIndianLanguage: isIndianLanguage
  };
});
