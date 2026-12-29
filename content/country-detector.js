/*
 * Country and language detection engine.
 *
 * The detector is deliberately evidence-based. It never treats a single
 * keyword, script or language as proof of origin. Each signal contributes a
 * weight, and the filtering engine applies the user's threshold and policy to
 * the resulting probability and confidence.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.YCF = root.YCF || {};
    root.YCF.CountryDetector = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function dep(name, fallbackPath) {
    if (globalThis.YCF && globalThis.YCF[name]) return globalThis.YCF[name];
    try {
      return (typeof module !== "undefined" && module && typeof module.require === "function") ? module.require(fallbackPath) : null;
    } catch (_) { return null; }
  }

  const Scoring = dep("Scoring", "../utils/scoring.js");
  const Countries = dep("Countries", "../data/countries.js");
  const LanguageMap = dep("LanguageMap", "../data/language-map.js");

  const CHANNEL_GROUPS = new Set([
    "channelCountry", "channelName", "channelScript", "channelDescription", "channelLinks", "channelTopic",
    "channelFlag", "channelLocation"
  ]);

  const INDIA_STRONG_TERMS = [
    "india", "indian", "bharat", "bharatiya", "hindustan", "hindustani", "desi", "bollywood",
    "t-series", "tseries", "zee music", "zee tv", "star plus", "colors tv", "sony sab", "hotstar",
    "jiocinema", "jio", "aadhaar", "isro", "drdo", "ndtv", "aaj tak", "abp live", "india today",
    "republic bharat", "indiatv", "times of india", "hindustan times", "indian railways", "irctc",
    "cbse", "icse", "upsc", "ibps", "rrb", "sarkari", "naukri", "yojana", "pm modi", "narendra modi",
    "rahul gandhi", "lok sabha", "bhojpuri", "bhangra", "garba", "navratri", "diwali", "rakhi",
    "karwa chauth", "chhath", "durga puja", "ganesh chaturthi", "onam", "pongal", "baisakhi", "lohri",
    "makar sankranti", "vada pav", "masala dosa", "paneer", "dal makhani", "chole bhature",
    "butter chicken", "samosa", "pani puri", "golgappa", "jalebi", "gulab jamun", "ladoo", "mithai",
    "₹", "inr", "rupee", "rupees", "jai hind", "vande mataram", "swadeshi", "vocal for local",
    "make in india", "digital india", "beti bachao", "beti padhao", "swachh bharat", "ayushman bharat",
    "jan dhan", "pm kisan", "kisan samman", "atal pension", "mudra loan", "udyam", "gst india",
    "india gate", "red fort", "qutub minar", "gateway of india", "hawa mahal", "charminar", "taj mahal",
    "vaishno devi", "kedarnath", "badrinath", "amarnath", "tirupati", "shirdi", "ajmer sharif",
    "bharat mata", "indian army", "indian navy", "indian air force", "indian cricket", "team india",
    "virat kohli", "rohit sharma", "ms dhoni", "sachin tendulkar", "ipl", "pro kabaddi",
    "nifty", "sensex", "zerodha", "groww", "upstox", "paytm", "phonepe", "razorpay", "flipkart", "meesho",
    "swiggy", "zomato", "irctc", "indigo airlines", "air india", "indian oil", "reliance jio", "jio cinema",
    // Explicit Indian-language media phrasing (Latin script).
    "hindi song", "hindi songs", "hindi video", "hindi videos", "hindi movie", "hindi movies", "hindi film",
    "hindi films", "hindi news", "hindi serial", "hindi jukebox", "hindi status", "hindi shayari", "hindi kahani",
    "hindi kahaniyan", "hindi story", "hindi stories", "hindi rhymes", "hindi poem", "hindi poetry", "hindi bhajan",
    "hindi bhajans", "hindi devotional", "hindi gana", "hindi gaana", "hindi geet", "hindi gane", "hindi dj",
    "hindi remix", "hindi cover", "hindi comedy", "hindi standup", "hindi podcast", "hindi vlog", "hindi vlogs",
    "hindi tech", "hindi tutorial", "hindi cartoon", "hindi medium", "old hindi songs", "new hindi song",
    "new hindi songs", "hindi old songs", "hindi romantic songs", "hindi sad songs", "hindi love songs",
    "hindi party songs", "hindi dance songs", "top hindi songs", "best hindi songs", "bollywood song",
    "bollywood songs", "bollywood movie", "bollywood movies", "bollywood hits", "bollywood video",
    "bollywood masala", "bangla song", "bangla songs", "bangla movie", "bangla news", "bangla gaan",
    "bengali song", "bengali songs", "bengali movie", "bengali news", "bengali film", "tamil song",
    "tamil songs", "tamil movie", "tamil movies", "tamil news", "tamil film", "telugu song", "telugu songs",
    "telugu movie", "telugu movies", "telugu news", "telugu film", "malayalam song", "malayalam songs",
    "malayalam movie", "malayalam news", "malayalam film", "kannada song", "kannada songs", "kannada movie",
    "kannada news", "kannada film", "marathi song", "marathi songs", "marathi movie", "marathi news",
    "marathi film", "punjabi song", "punjabi songs", "punjabi movie", "punjabi movies", "punjabi news",
    "bhojpuri song", "bhojpuri songs", "bhojpuri movie", "bhojpuri movies", "bhojpuri news", "gujarati song",
    "gujarati songs", "gujarati movie", "gujarati news", "odia song", "odia movie", "assamese song",
    "indian song", "indian songs", "indian music", "indian movie", "indian movies", "indian news", "desi song",
    "desi songs", "desi music", "desi video", "desi videos",
    // Popular Hindi film / devotional titles that commonly appear in Latin script.
    "kesariya", "brahmastra", "apna bana le", "tum hi ho", "channa mereya", "raataan lambiyan", "ranjha",
    "srivalli", "naatu naatu", "baahubali", "pushpa", "kabir singh", "bhediya", "adipurush", "bhool bhulaiyaa",
    "pathaan", "jawan", "dunki", "salaar", "gadar", "dilwale", "tera ban jaunga", "dil diyan gallan",
    "lagdi lahore di", "ishq wala love", "hanuman chalisa", "om jai jagdish", "jai shri ram", "ram siya ram",
    "mere ram", "shri ram", "achutam keshavam", "jai hanuman", "bajrang baan", "shiv tandav", "durga chalisa",
    "lakshmi chalisa", "sai baba aarti", "om namah shivaya", "radhe radhe", "hare krishna", "hare rama",
    "vaishno devi", "char dham", "jyotirlinga", "ganga aarti", "aarti sangrah",
    "ramaiya vastavaiya", "jeene laga hoon", "shreya goshal", "shruti haasan", "shraddha kapoor",
    // More mainstream Bollywood actors, comedians and public figures whose names
    // appear in film clips, comedy scenes and news titles.
    "shahrukh khan", "anil kapoor", "nana patekar", "arshad warsi", "sanjay dutt", "javed jaffrey",
    "ritesh deshmukh", "nawazuddin", "manoj bajpayee", "pankaj tripathi", "irrfan khan", "rajkummar rao",
    "sonu sood", "amitabh bachchan", "priyanka gandhi", "rahul gandhi", "narendra modi", "kangana ranaut",
    "madhuri dixit", "kajol", "sonakshi sinha", "janhvi kapoor", "sara ali khan", "ananya panday",
    "emraan hashmi", "emraan", "shahid kapoor", "ranveer singh", "kartik aaryan", "tiger shroff",
    "sidharth malhotra", "john abraham", "abhishek bachchan", "aditya roy kapur", "arjun kapoor",
    "bhumi pednekar", "taapsee pannu", "tapsee pannu", "malaika arora", "amisha patel", "preity zinta",
    "rani mukerji", "mammootty", "mohanlal", "dulquer salmaan", "fahadh faasil", "nivin pauly",
    "mahesh babu", "pawan kalyan", "vijay devarakonda", "ravi teja", "nagarjuna", "ajith kumar",
    "suriya", "kamal haasan", "shiva raj kumar", "puneeth rajkumar", "sudeep", "roopkumar rathod",
    "roop kumar rathod", "kalyug", "aadat", "jhalak dikhla ja", "saregama", "t-series",
    // Iconic Hindi film titles that show up in song clips and lo-fi mixes.
    "om shanti om", "main agar kahoon", "kabhi khushi kabhie gham", "kuch kuch hota hai",
    "kal ho naa ho", "dilwale dulhania le jayenge", "ddlj", "veer zaara", "devdas", "lagaan",
    "3 idiots", "dangal", "bajrangi bhaijaan", "chennai express", "jab we met", "yeh jawani hai deewani",
    "znmd", "ae dil hai mushkil", "gully boy", "andhadhun", "stree", "drishyam", "barfi", "raazi",
    "golmaal", "housefull", "singh is king", "tumhari sulu", "humpty sharma", "badrinath ki dulhania",
    "sooryavanshi", "shershaah", "dhoom", "kaho na kaho", "bichdann", "son of sardaar", "s8ul", "bgmi",
    "silambarasan", "vetri maaran", "anirudh ravichander",
    "imran hasmi", "imran hashmi",
    // Indian playback singers' own channels.
    "alka yagnik", "shreya ghoshal", "arijit singh", "sonu nigam", "udit narayan", "kumar sanu",
    "lata mangeshkar", "kishore kumar", "neha kakkar", "jubin nautiyal", "darshan raval",
    "himesh reshammiya", "a. r. rahman", "ar rahman", "amit trivedi", "tanishk bagchi",
    "daler mehndi", "mika singh", "honey singh", "diljit dosanjh", "guru randhawa", "b praak",
    "karan aujla", "shankar mahadevan", "kailash kher", "zubeen garg", "javed ali", "mohit chauhan",
    "palak muchhal", "dhvani bhanushali", "tulsi kumar", "payal dev", "bappi lahiri", "r d burman",
    "sachin jigar", "pritam", "raftaar", "badshah", "mika",
    // Bengali / Punjabi music and film markers.
    "rabindra sangeet", "rabindranath tagore", "tagore songs", "hindusthan record", "brown munde",
    "ap dhillon", "gurinder gill", "shinda kahlon", "sidhu moose wala", "ammy virk", "jassie gill",
    // Indian short-video / status formats and re-upload phrasing.
    "whatsapp status", "movie scene status", "movie status", "attitude status", "boys attitude",
    "love status", "song status", "whatsapp status video", "new released full movie", "south indian movie",
    "south movie", "hindi dubbed", "hindi comedy", "hindi comedy video", "hindi motivation",
    "hindi motivational", "hindi quotes", "hindi suvichar", "hindi thought", "hindi gyan", "tamizh",
    // Well-known Indian playback singers, composers and film personalities that
    // regularly appear in Latin-script song / trailer titles.
    "arijit singh", "shreya ghoshal", "udit narayan", "alka yagnik", "kumar sanu", "sonu nigam",
    "kavita krishnamurthy", "neha kakkar", "jubin nautiyal", "lata mangeshkar", "kishore kumar",
    "mohammed rafi", "asha bhosle", "himesh reshammiya", "pritam", "a. r. rahman", "ar rahman",
    "amit trivedi", "mithoon", "tanishk bagchi", "daler mehndi", "mika singh", "honey singh", "badshah",
    "diljit dosanjh", "guru randhawa", "b praak", "karan aujla", "raftaar", "sachin jigar",
    "shankar mahadevan", "kailash kher", "zubeen garg", "darshan raval", "javed ali", "mohit chauhan",
    "palak muchhal", "dhvani bhanushali", "tulsi kumar", "payal dev", "bappi lahiri", "r d burman",
    "shah rukh khan", "salman khan", "aamir khan", "akshay kumar", "ajay devgn", "hrithik roshan",
    "ranbir kapoor", "alia bhatt", "deepika padukone", "priyanka chopra", "katrina kaif", "kareena kapoor",
    "anushka sharma", "varun dhawan", "kriti sanon", "ayushmann khurrana", "vicky kaushal", "kiara advani",
    "prabhas", "allu arjun", "ram charan", "jr ntr", "rajinikanth", "dhanush", "nayanthara",
    "rashmika mandanna", "samantha ruth prabhu", "kajal agarwal", "tamannaah", "sunny leone",
    // Native-script India markers (Devanagari, Bengali, Tamil, Telugu, Kannada, Malayalam, Gujarati, Gurmukhi, Odia, Assamese).
    "भारत", "भारतीय", "हिंदी", "हिन्दी", "हिंदी गाना", "हिंदी गाने", "हिंदी गीत", "हिंदी सॉन्ग", "बॉलीवुड",
    "भजन", "भजन स्पेशल", "कथा", "समाचार", "ताज़ा खबरें", "आज की खबरें", "न्यूज़", "गाना", "गाने", "गीत",
    "फिल्म", "मूवी", "सीरियल", "शॉर्ट वीडियो", "वायरल वीडियो", "ভারত", "ভারতীয়", "বাংলা", "বাংলা গান",
    "বাংলা গানের", "বাংলা ছবি", "বাংলা নিউজ", "বাংলা খবর", "গান", "গল্প", "কবিতা", "খবর", "தமிழ்", "தமிழ் பாடல்",
    "பாடல்", "திரைப்படம்", "செய்திகள்", "తెలుగు", "తెలుగు పాట", "పాట", "సినిమా", "వార్తలు", "ಕನ್ನಡ", "ಕನ್ನಡ ಹಾಡು",
    "ಹಾಡು", "ಚಲನಚಿತ್ರ", "സിനിമ", "പാട്ട്", "വാർത്ത", "મરાઠી", "મરાઠી ગીત", "ગીત", "ગુજરાતી", "ਪੰਜਾਬੀ", "ਗੀਤ",
    "ਫਿਲਮ", "ଓଡ଼ିଆ", "ଗୀତ", "ଚଳଚ୍ଚିତ୍ର", "অসমীয়া", "গীত"
  ];

  const INDIA_MEDIUM_TERMS = [
    "hindi", "hindustani", "hinglish", "hindi song", "hindi songs", "hindi movie", "hindi movies", "hindi film",
    "hindi news", "hindi serial", "hindi drama", "hindi status", "hindi shayari", "hindi kahani", "hindi story",
    "hindi stories", "hindi rhymes", "hindi poem", "hindi poetry", "hindi grammar", "learn hindi", "hindi speaking",
    "bhajan", "bhajans", "devotional", "kirtan", "satsang", "aarti", "chalisa", "hanuman", "mahadev", "krishna",
    "radha", "mahabharat", "ramayan", "gita", "bhagavad", "upanishad", "sanskrit", "ayurveda", "vedic", "mantra",
    "puja", "pooja", "vrat", "katha", "ganga", "ganges", "varanasi", "ayodhya", "mathura", "vrindavan", "dwarka",
    "jagannath", "india travel", "india tour", "india trip", "indian food", "indian cuisine", "indian cooking",
    "indian recipe", "indian recipes", "indian culture", "indian history", "indian festival", "indian festivals",
    "indian wedding", "indian fashion", "indian makeup", "indian outfit", "indian dance", "indian classical",
    "indian music", "indian stock market", "indian economy", "indian politics", "indian election", "indian news",
    "auto rickshaw", "rickshaw", "chai", "masala chai", "biryani", "tandoori", "naan", "roti", "dosa", "idli",
    "sambar", "rasam", "pav bhaji", "chaat", "kulfi", "lassi", "thali", "kabaddi", "kho kho", "tollywood",
    "kollywood", "mollywood", "sandalwood", "pollywood", "chhollywood", "haryanvi", "rajasthani", "bengali",
    "tamil", "telugu", "malayalam", "kannada", "marathi", "gujarati", "punjabi", "odia", "assamese", "kashmiri",
    "goan", "indian english", "indian accent", "indian reaction", "indian reacts", "indian vlogger", "indian vlog",
    "indian youtuber", "indian creator", "indian lifestyle", "indian village", "indian city", "indian street food",
    "indian sweets", "indian snacks", "indian breakfast", "indian dinner", "indian lunch", "desi food", "desi vlog",
    "desi style", "desi swag", "desi girl", "desi boy", "desi couple", "namaste", "diwali special", "holi special",
    "rakhi special", "karwa chauth special", "independence day india", "republic day india", "gandhi jayanti",
    "indian festival", "indian temple", "indian mosque", "indian church", "indian gurudwara", "indian monument",
    // Distinctive Hindi/Urdu song, poetry and film vocabulary that appears in Latin-script titles.
    "dilruba", "dilnasheen", "mehfil", "mahfil", "sanam", "bewafa", "wafa", "tanhai", "tanha", "judaai", "judai",
    "khamoshi", "khamosh", "sukoon", "aashiqui", "ashiqui", "deewana", "deewani", "nadaaniyan", "nadaaniya",
    "ishq", "mohabbat", "chand", "sitare", "naina", "saawan", "sawan", "bahaar", "khwab", "khwaab", "dhadkan",
    "zindagi", "yaadein", "manzil", "raasta", "safar", "mausam", "silsila", "kismat", "naseeb", "aarzu", "aarzoo",
    "alfaaz", "dil", "pyar", "pyaar", "shayari", "ghazal", "qawwali", "barsaat", "baarish", "aansu", "muskurahat",
    "muskaan", "hasi", "zakhm", "bewafai", "dhokha", "fareb", "tadap", "betaab", "bekarar", "nazm", "tarana",
    "raag", "sargam", "full video song", "video song", "lyrical video", "haqeeqat", "manwa", "laage", "manwa laage",
    "mann mera", "tera sang yaara", "tu hi haqeeqat", "diwana", "yaara", "mann", "dopohor", "svf music",
    // Devotional and film-scene vocabulary that is overwhelmingly Indian.
    "bholenath", "bhole baba", "mahakal", "shiv parvati", "shivparvati", "sati mata", "shakti peeth",
    "comedy scene", "movie scene", "bollywood comedy", "south indian", "whatsapp status video",
    "kasol", "manali", "spiti", "mcleodganj", "dharamshala", "rishikesh", "kedarnath", "badrinath",
    "yogi ji", "yogi adityanath", "punjab", "tamil nadu", "andhra", "telangana", "kerala", "karnataka"
  ];

  const CHANNEL_STRONG_TERMS = [
    "india", "indian", "bharat", "bharatiya", "hindustan", "desi", "t-series", "tseries", "zee", "star plus",
    "colors", "sony sab", "sab tv", "hotstar", "jio", "aaj tak", "abp", "ndtv", "india today", "republic bharat",
    "indiatv", "news18", "times now", "mirror now", "alt balaji", "mx player", "ullu", "hoichoi", "etv", "maa",
    "gemini tv", "asianet", "star maa", "star jalsha", "jalsha", "saregama", "yrf", "dharma", "balaji", "eros",
    "shemaroo", "goldmines", "b4u", "mastiii", "dhinchaak", "manoranjan", "voot", "sonyliv", "aha", "sun nxt",
    "sun tv", "ktv", "vijay tv", "shemaroo movies", "pen movies", "ultra movie", "bharat", "swadeshi", "indian",
    "tips official", "tips industries", "tips music", "tips films", "eros now", "saregama", "saregama music",
    "speed records", "white hill music", "ishtar music", "drj records", "aditya music", "lahari music",
    "khushmit bhatt music", "wave music", "ultra bollywood", "prime media", "hombale films", "red chillies",
    "yrf", "dharma productions", "nadiadwala", "maddock films", "sri balaji", "sun pictures", "zeal music",
    "sony music india", "zee music", "zee music company", "t-series", "tseries", "bollywood", "bhojpuri",
    "haryanvi", "rajasthani", "pollywood", "chhollywood", "tollywood", "kollywood", "mollywood", "sandalwood",
    "bhakti", "bhajan", "kirtan", "filmy", "sangeet", "devotional",
    // Prominent Indian YouTubers, educators, comedians and podcasters.
    "dhruv rathee", "carryminati", "carry minati", "bb ki vines", "ashish chanchlani", "triggered insaan",
    "amit bhadana", "round2hell", "sourav joshi", "technical guruji", "gaurav chaudhary", "flying beast",
    "sandeep maheshwari", "khan sir", "physics wallah", "abhi and niyu", "nitish rajput", "pranjal kamra",
    "study iq", "studyiq", "adda247", "wifistudy", "unacademy", "byju's", "vedantu", "apni kaksha",
    "gate smashers", "code with harry", "chai aur code", "hitesh choudhary", "anuj bhaiya", "take u forward",
    "love babbar", "tech burner", "techno gamerz", "mumbiker nikhil", "be younick", "mostly sane", "tanmay bhat",
    "samay raina", "zakir khan", "vir das", "kenny sebastian", "abish mathew", "harsh gujral",
    "anubhav singh bassi", "akash gupta", "ravi gupta", "rahul subramanian", "akshath", "sahil patel",
    "svf music", "svf", "gajendra verma", "anuj diwana",
    // Regional music labels and film studios (VEVO / official channels).
    "news 24", "news24", "news24india", "sony music south", "sonymusicsouthvevo", "sony music india", "sonymusicindiavevo",
    "zeemusiccompany", "zeemusic", "tseriesbollywood", "tseries", "saregamamusic", "saregamapunjabi",
    "saregamatamila", "saregamatelegu", "saregamabangla", "saregamamarathi", "adityamusic", "adityamusic",
    "laharimusic", "lahari", "thinkmusic", "think music", "sunmusic", "svfmusic",
    "speedrecords", "whitehillmusic", "ishtarmusic", "ishtar music", "wave music",
    "hindusthan record", "hindusthan records", "hindustan records", "mangomusic",
    "vyrl originals", "colour records", "hum records", "rajshri", "rajshri productions", "tipsofficial",
    "ultra bollywood", "ultra movie", "shemaroo movies", "shemaroo", "goldmines telefilms", "pen movies",
    "eros now", "erosnow", "hombale films", "red chillies", "nadiadwala", "maddock",
    "sri balaji", "sun pictures", "zeal music", "khushmit bhatt", "tollywood", "kollywood", "mollywood",
    "sandalwood", "pollywood", "bhojpuri", "haryanvi", "rajasthani", "bhakti", "bhajan", "kirtan",
    "filmy", "sangeet", "devotional", "indianexpress", "the indian express", "hindustan times",
    "firstpost", "wion", "india today", "indiatoday", "aaj tak", "aajtak", "abp news", "abplive",
    "ndtv", "news18", "times now", "republic bharat", "mirror now", "telugu filmnagar",
    "filmnagar", "bollywood hungama", "bollywoodhungama", "koimoi", "filmibeat", "tellychakkar",
    "scoop whoop", "scoopwhoop", "the quint", "thequint", "alt news", "altnews", "factly", "boom live"
  ];

  const CHANNEL_MEDIUM_TERMS = [
    "hindi", "tamil", "telugu", "malayalam", "kannada", "marathi", "gujarati", "punjabi", "bengali", "odia",
    "assamese", "bhojpuri", "haryanvi", "rajasthani", "kashmiri", "goan", "desi", "filmy", "bollywood", "bhakti",
    "bhajan", "devotional", "kirtan", "sangeet", "bharat", "swadeshi", "vocal for local", "indian",
    "dopohor", "diwana", "anuj", "tanmay", "sahil", "gajendra",
    // Common Indian given names: a creator channel using one is usually Indian-origin.
    "nikhil", "rahul", "rohit", "amit", "sumit", "ankit", "abhishek", "arjun", "karan", "rohan", "aditya",
    "siddharth", "siddhant", "varun", "kunal", "harsh", "ayush", "aryan", "vivek", "saurabh", "deepak",
    "manish", "rajesh", "suresh", "ramesh", "mahesh", "vikas", "pankaj", "gaurav", "tarun", "arun", "praveen",
    "naveen", "vinay", "vijay", "ajay", "sanjay", "manoj", "ravi", "kiran", "priya", "pooja", "neha", "shreya",
    "ananya", "kavya", "divya", "sonam", "kajal", "deepika", "anushka", "shraddha", "rashmika", "nayanthara",
    "keerthy", "akash", "abhinav",
    "prateek", "pratik", "ankush", "ashish", "nishant", "aman", "anmol", "ansh", "arnav", "atharva", "bhavesh",
    "chetan", "darshan", "dhruv", "divyansh", "harshit", "hemant", "himanshu", "ishaan", "jatin", "kabir",
    "kartik", "kaushik", "krish", "lakshay", "mohit", "mukul", "nakul", "nandan", "neeraj", "nitin", "parth",
    "piyush", "pradeep", "pranav", "prashant", "rajat", "rajeev", "ranveer", "rishi", "ritesh", "sagar",
    "sameer", "sandeep", "sarthak", "satish", "shashank", "shivam", "shubham", "sourabh", "sujan", "tejas",
    "ujjwal", "utkarsh", "vicky", "vishal", "aditi", "aishwarya", "akanksha", "alisha", "amrita", "anjali",
    "ankita", "aparna", "archana", "arpita", "bhavna", "chandni", "diksha", "ekta", "gayatri", "geeta",
    "ishita", "jyoti", "kanika", "kavita", "komal", "kritika", "madhuri", "manisha", "megha", "mitali",
    "mohini", "monika", "namrata", "nandini", "neelam", "neetu", "nidhi", "nikita", "nisha", "nupur",
    "pallavi", "payal", "pragya", "pratibha", "preeti", "rachana", "radhika", "rashmi", "reema", "rekha",
    "renuka", "reshma", "richa", "riddhi", "ritu", "sadhana", "sakshi", "saloni", "sangeeta", "sanjana",
    "sarita", "savita", "shalini", "shilpa", "shivani", "shweta", "sneha", "srishti", "swati", "trisha",
    "vandana", "varsha", "veena", "vidya", "vinita", "yamini", "yashika",
    // Common Indian surnames: a creator channel using one is almost always Indian-origin.
    "patel", "sharma", "verma", "gupta", "singh", "kumar", "reddy", "naidu", "iyer", "iyengar", "pillai", "nair",
    "menon", "chauhan", "rathore", "yadav", "mehta", "joshi", "desai", "kapoor", "malhotra", "chopra", "bhatt",
    "rao", "banerjee", "mukherjee", "chatterjee", "ghosh", "dutta", "sen", "agarwal", "aggarwal", "jain",
    "bansal", "mittal", "goyal", "jindal", "saxena", "srivastava", "trivedi", "pandey", "mishra", "tiwari",
    "dubey", "shukla", "kulkarni", "deshmukh", "patil", "jadhav", "shinde", "pawar", "thakur", "solanki",
    "kohli", "dhoni", "rohit", "virat", "sachin", "sehwag", "yuvraj", "dhawan", "bumrah", "shami", "jadeja",
    "ashwin", "hardik", "suryakumar",
    // More Indian given names and surnames (personal-name creator channels).
    "shreeja", "ashwani", "machal", "niru", "sonu", "rajkummar", "nawazuddin", "irrfan", "kajol",
    "janhvi", "karisma", "sonakshi", "swara", "sonali", "urmila", "divyanka", "mouni", "drashti",
    "chaturvedi", "bajpai", "upadhyay", "tripathi", "pathak", "chakraborty", "bhattacharya", "banik",
    "bose", "basu", "saha", "grewal", "sandhu", "sidhu", "brar", "dhillon", "kaur",
    "cheema", "bhullar", "saini", "choudhary", "chowdhury", "goud", "kashyap", "bhardwaj", "arora",
    "khanna", "sethi", "bajaj", "bhandari", "hegde", "shetty", "kamath", "kini", "prasad", "bhagat",
    "raina", "bhat", "krishnan", "subramanian", "sundaram", "murthy", "murty", "chowdary", "patnaik",
    "mohanty", "sahoo", "sahu", "behera", "nayak", "jena", "borah", "saikia", "bordoloi", "hazarika",
    "gogoi", "goshal", "ghoshal", "bindrakhia", "aujla", "randhawa", "masti", "mastizaade",
    "rathod", "roopkumar", "emraan", "vineet", "kalosiya", "alka", "yagnik", "arijit", "jubin", "dhvani",
    "yogita", "girme", "geet", "s8ul", "bgmi", "shree", "anirudh", "silambarasan"
  ];

  const INDIA_CITIES = (Countries && Countries.get("IN") && Countries.get("IN").cities) ? Countries.get("IN").cities.slice() : [];

  const SELF_ID_PATTERN = /(?:i\s*am|i'm|we\s*are|we're|this\s+is|it's|it\s+is)?\s*(?:an?\s+)?(?:indian|india[- ]based)\s+(?:youtuber|creator|vlogger|content\s+creator|channel|gamer|artist|musician|singer|dancer|chef|teacher|educator|reviewer|tech\s+reviewer|podcaster|comedian|filmmaker|student|engineer|doctor|blogger|influencer|animator|editor|photographer|writer|author|entrepreneur|business\s+owner|reaction(?:er)?|commentator|host|presenter|journalist)/i;

  const INDIA_LOCATION_PATTERN = /\b(?:based\s+in|located\s+in|living\s+in|live\s+in|residing\s+in|settled\s+in|born\s+in|raised\s+in|from|headquartered\s+in|made\s+in|operating\s+from|working\s+from)\s+(?:the\s+)?(?:india|bharat|hindustan|new\s+delhi|delhi|mumbai|bombay|bengaluru|bangalore|chennai|madras|kolkata|calcutta|hyderabad|pune|ahmedabad|jaipur|lucknow|chandigarh|surat|indore|bhopal|patna|varanasi|kochi|cochin|goa|amritsar|ludhiana|agra|noida|gurgaon|gurugram|nagpur|kanpur|ranchi|guwahati|bhubaneswar|dehradun|shimla|udaipur|jodhpur|mysuru|mysore|coimbatore|madurai|vijayawada|visakhapatnam|kozhikode|nashik|rajkot|vadodara|raipur|jabalpur|gwalior|prayagraj|haridwar)\b/i;

  const INDIA_BASED_PATTERN = /\b(?:india[- ]based|based\s+in\s+india|from\s+india|living\s+in\s+india|made\s+in\s+india|proud(?:ly)?\s+indian|indian\s+by\s+birth|born\s+and\s+raised\s+in\s+india|belongs?\s+to\s+india)\b/i;

  const HINGLISH_TOKENS = new Set([
    "kaise", "kaisa", "kaisi", "kya", "kyun", "kyon", "kaun", "kab", "kahan", "kidhar", "kitna", "kitne", "kitni",
    "nahi", "nahin", "karo", "karein", "kare", "karna", "karte", "karta", "karti", "dekho", "dekhein", "dekha",
    "dekhta", "dekhti", "dekhte", "suno", "sunao", "batao", "bataye", "batata", "batati", "batate", "chahiye",
    "sakte", "sakta", "sakti", "hoga", "hogi", "honge", "raha", "rahi", "rahe", "gaya", "gayi", "gaye", "liye",
    "bina", "saath", "liya", "diya", "kiya", "kijiye", "kripya", "doston", "dosto", "bhai", "bhaiyo", "bhaiyon",
    "bhaiya", "aap", "aapka", "aapki", "aapke", "hamara", "hamari", "hamare", "mera", "meri", "mere", "tera",
    "teri", "tere", "iska", "iski", "iske", "uske", "uski", "uska", "inke", "unke", "yeh", "woh", "yah", "vah",
    "kuch", "sab", "sabhi", "log", "logon", "hai", "hain", "aur", "mein", "tha", "thi", "hota", "hoti", "hote",
    "wala", "wali", "wale", "bhi", "toh", "phir", "abhi", "jab", "tab", "agar", "lekin", "magar", "isliye",
    "kyunki", "warna", "jaisa", "jaisi", "jaise", "aisa", "aisi", "aise", "vaisa", "vaisi", "vaise", "koi", "kisi",
    "banaye", "banayein", "banana", "banane", "bana", "banate", "banata", "banati", "banao", "kholo", "kholiye",
    "chalu", "band", "kharido", "kharide", "becho", "bekar", "badhiya", "mast", "zabardast", "shandar", "kamaal",
    "dhamaka", "maza", "masti", "jugaad", "videshi", "angrezi", "matlab", "yaar", "arre", "arey", "wah", "haan",
    "nahin", "sirf", "bas", "taki", "aaj", "kal", "parso", "subah", "shaam", "raat", "ghar", "paisa", "paise",
    "kaam", "naukri", "sarkari", "padhai", "padho", "sikho", "sikhe", "samjho", "samjhe", "samjha", "jaante",
    "jante", "janta", "chaliye", "chalo", "aaiye", "aao", "lijiye", "dijiye", "padta", "padti", "padte", "lagta",
    "lagti", "lagte", "milta", "milti", "milte", "deta", "deti", "dete", "leta", "leti", "lete", "hoon", "hun",
    "zaroori", "zaroor", "bilkul", "thoda", "thodi", "thode", "bahut", "bohot", "zyada", "kam", "accha", "achha",
    "theek", "sahi", "galat", "mushkil", "aasan", "asaan", "koshish", "mehnat", "sapna", "sapne", "zindagi",
    "dosti", "pyar", "pyaar", "mohabbat", "khushi", "gham", "dil", "duniya", "desh", "vatan", "khabar", "khabrein",
    "samachar", "kahani", "kahaniyan", "shayari", "kavita", "geet", "gaana", "gane", "bhajan", "kirtan", "aarti",
    "puja", "pooja", "vrat", "tyohar", "utsav", "bazaar", "bazar", "kheti", "kisan", "gaon", "shehar", "shahar",
    "sarkar", "chunav", "neta", "party", "result", "admit card", "syllabus",
    "ka", "ke", "ki", "ko", "se", "ne", "na", "ho", "hu", "ji", "pehla", "pehli", "pehle", "naya", "nayi",
    "naye", "purana", "purani", "purane", "safar", "safarnama", "ishq", "jigar", "yaari", "sach", "jhooth",
    "sabse", "kyu", "matlab", "samajh", "samjha", "bolo", "bol", "jaldi", "dhire", "jao", "jaao", "krna",
    "krdo", "dikhao", "dikha", "sikhao", "sikha", "likho", "likha", "itna", "itne", "utna", "utne", "jhoom",
    "nach", "baja", "bajao", "dhun", "sur", "taal", "sargam", "raag", "mela", "haat", "chai", "samosa",
    "paneer", "dosa", "idli", "biryani", "thali", "masala", "tadka", "shadi", "shaadi", "byah", "didi",
    "behen", "maa", "beta", "beti", "bhaiya", "bhaiyya", "bhabhi", "devar", "nanad", "sasural", "maya",
    "moh", "junoon", "arjun", "radhe", "shyam", "bhole", "bappa", "ganpati", "bajrang", "hanuman", "mahadev",
    "dilruba", "dilnasheen", "mehfil", "mahfil", "sanam", "jaan", "jaana", "bewafa", "wafa", "yaad", "yaadein",
    "tanha", "tanhai", "tanhaiyan", "dhoop", "chand", "chanda", "sitare", "taare", "aasmaan", "asmaan",
    "zameen", "badal", "barsaat", "baarish", "sawan", "saawan", "bahaar", "bahar", "khwab", "khwaab",
    "naina", "aankhein", "ankhen", "hothon", "saanson", "saans", "mausam", "silsila", "kismat", "naseeb",
    "takdeer", "dua", "aashiqui", "ashiqui", "deewana", "deewani", "pagal", "mastana", "sharaabi", "nasha",
    "bekhudi", "anjaan", "akela", "akeli", "judaai", "judai", "ruswai", "khamoshi", "khamosh", "sukoon",
    "karar", "bekarar", "betaab", "tadap", "tarap", "aansu", "ansu", "aansoo", "ashq", "muskurahat",
    "muskaan", "hasi", "hansi", "zakhm", "nishaan", "bewafai", "dhokha", "fareb", "manzil", "raasta",
    "rasta", "raste", "raah", "raahen", "dhun", "tarana", "nazm", "ghazal", "gazal", "qawwali", "qawali"
  ]);

  const ENGLISH_STOPWORDS = new Set([
    "the", "and", "this", "that", "with", "for", "you", "your", "how", "what", "why", "when", "where", "which",
    "who", "is", "are", "was", "were", "of", "to", "in", "on", "at", "from", "by", "or", "be", "as", "an", "a",
    "it", "its", "we", "our", "they", "their", "he", "she", "his", "her", "have", "has", "had", "will", "would",
    "can", "could", "should", "do", "does", "did", "not", "but", "if", "then", "than", "so", "my", "me", "i",
    "about", "into", "over", "after", "before", "more", "most", "best", "new", "top", "vs", "review", "tutorial",
    "guide", "official", "video", "full", "how", "make", "made", "using", "use", "get", "got", "out", "up", "down"
  ]);

  const HINDI_MARKERS = ["है", "हैं", "और", "में", "से", "का", "की", "के", "को", "नहीं", "क्या", "कैसे", "कर", "हो", "था", "थी", "थे", "यह", "वह", "लिए", "साथ", "बहुत", "अच्छा", "किया", "गया", "रहा", "रही", "रहे", "आप", "हम", "मैं", "ये", "वो", "जो", "तो", "भी", "ही", "पर", "एक", "नया", "सकते", "चाहिए"];
  const MARATHI_MARKERS = ["आहे", "आहेत", "आणि", "मध्ये", "साठी", "करा", "कसे", "काय", "नाही", "हा", "ही", "हे", "ते", "मी", "तुम्ही", "आम्ही", "पण", "खूप", "छान", "नवीन", "आज", "उद्या", "करून", "झाले", "आले", "गेले", "पाहा", "सांगा", "घ्या", "द्या"];
  const NEPALI_MARKERS = ["छ", "छन्", "हुन्छ", "गर्न", "भने", "लाई", "बाट", "सँग", "पनि", "हामी", "तपाईं", "केही", "अब", "यो", "त्यो", "गरेको", "भएको", "पर्छ", "गर्छ", "जान्छ", "आएको", "गएको", "राम्रो", "नयाँ", "आज", "भोलि", "किन", "कसरी", "कहाँ", "धेरै", "थोरै"];

  const SCRIPT_RANGES = [
    ["devanagari", /[\u0900-\u097F]/g],
    ["bengali", /[\u0980-\u09FF]/g],
    ["gurmukhi", /[\u0A00-\u0A7F]/g],
    ["gujarati", /[\u0A80-\u0AFF]/g],
    ["odia", /[\u0B00-\u0B7F]/g],
    ["tamil", /[\u0B80-\u0BFF]/g],
    ["telugu", /[\u0C00-\u0C7F]/g],
    ["kannada", /[\u0C80-\u0CFF]/g],
    ["malayalam", /[\u0D00-\u0D7F]/g],
    ["sinhala", /[\u0D80-\u0DFF]/g],
    ["thai", /[\u0E00-\u0E7F]/g],
    ["lao", /[\u0E80-\u0EFF]/g],
    ["myanmar", /[\u1000-\u109F]/g],
    ["georgian", /[\u10A0-\u10FF]/g],
    ["hangul", /[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/g],
    ["ethiopic", /[\u1200-\u137F]/g],
    ["armenian", /[\u0530-\u058F]/g],
    ["hebrew", /[\u0590-\u05FF]/g],
    ["arabic", /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g],
    ["kana", /[\u3040-\u30FF\u31F0-\u31FF]/g],
    ["han", /[\u4E00-\u9FFF\u3400-\u4DBF]/g],
    ["cyrillic", /[\u0400-\u04FF]/g],
    ["greek", /[\u0370-\u03FF]/g],
    ["khmer", /[\u1780-\u17FF]/g],
    ["ol_chiki", /[\u1C50-\u1C7F]/g],
    ["latin", /[A-Za-z\u00C0-\u024F]/g]
  ];

  const NON_INDIA_SCRIPTS = new Set(["kana", "hangul", "cyrillic", "thai", "hebrew", "greek", "georgian", "armenian", "ethiopic", "myanmar", "khmer", "lao", "sinhala"]);
  const INDIAN_SCRIPTS = new Set(["devanagari", "bengali", "gurmukhi", "gujarati", "odia", "tamil", "telugu", "kannada", "malayalam"]);

  // Language names that explicitly identify Indian-language media in titles or
  // descriptions (Latin or native script). Used as a language-group signal.
  const LANGUAGE_NAME_TERMS = [
    ["hi", ["hindi", "हिंदी", "हिन्दी"]],
    ["bn", ["bengali", "bangla", "বাংলা"]],
    ["ta", ["tamil", "தமிழ்"]],
    ["te", ["telugu", "తెలుగు"]],
    ["mr", ["marathi", "मराठी"]],
    ["gu", ["gujarati", "ગુજરાતી"]],
    ["kn", ["kannada", "ಕನ್ನಡ"]],
    ["ml", ["malayalam", "മലയാളം"]],
    ["pa", ["punjabi", "ਪੰਜਾਬੀ"]],
    ["or", ["odia", "oriya", "ଓଡ଼ିଆ"]],
    ["as", ["assamese", "অসমীয়া"]],
    ["bho", ["bhojpuri"]],
    ["sa", ["sanskrit"]]
  ];

  function findLanguageNames(text) {
    const found = [];
    if (!text) return found;
    for (let i = 0; i < LANGUAGE_NAME_TERMS.length; i += 1) {
      const entry = LANGUAGE_NAME_TERMS[i];
      const matched = findTerms(text, entry[1]);
      if (matched.length) found.push({ code: entry[0], terms: matched });
    }
    return found;
  }

  function baseLanguage(value) {
    const raw = String(value == null ? "" : value).trim().toLowerCase();
    return raw ? raw.split(/[-_]/)[0] : "";
  }

  function normalizeText(value) {
    return String(value == null ? "" : value)
      .normalize ? String(value == null ? "" : value).normalize("NFKC").toLowerCase() : String(value == null ? "" : value).toLowerCase();
  }

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function containsTerm(text, term) {
    const haystack = normalizeText(text);
    const needle = normalizeText(term);
    if (!needle) return false;
    if (/^[\x00-\x7F]+$/.test(needle)) {
      const pattern = "(?:^|[^a-z0-9])" + escapeRegExp(needle).replace(/\\ /g, "\\s+") + "(?=$|[^a-z0-9])";
      return new RegExp(pattern, "i").test(haystack);
    }
    return haystack.indexOf(needle) >= 0;
  }

  function compactKey(value) {
    return normalizeText(value).replace(/[^a-z0-9\u0900-\u0DFF]+/g, "");
  }

  function findTerms(text, terms) {
    const found = [];
    const seen = new Set();
    const source = String(text == null ? "" : text);
    let hashtags = null;
    for (let i = 0; i < terms.length; i += 1) {
      const term = terms[i];
      if (seen.has(term)) continue;
      if (containsTerm(source, term)) {
        seen.add(term);
        found.push(term);
        continue;
      }
      // Hashtags concatenate words ("#hindicomedy", "#bholenathbhajan"), so a
      // multi-word or word-like term never matches them through normal word
      // boundaries. Compare the compact form against each hashtag body too.
      if (/^[\x00-\x7F]+$/.test(term) && compactKey(term).length >= 6) {
        if (!hashtags) {
          const tags = source.match(/#[\p{L}\p{N}_]+/gu) || [];
          hashtags = tags.map(function (tag) { return compactKey(tag); });
        }
        const needle = compactKey(term);
        for (let h = 0; h < hashtags.length; h += 1) {
          if (hashtags[h].indexOf(needle) >= 0) {
            seen.add(term);
            found.push(term);
            break;
          }
        }
      }
    }
    return found;
  }

  function countScripts(text) {
    const counts = {};
    const source = String(text || "");
    if (!source) return counts;
    for (let i = 0; i < SCRIPT_RANGES.length; i += 1) {
      const name = SCRIPT_RANGES[i][0];
      const regex = SCRIPT_RANGES[i][1];
      regex.lastIndex = 0;
      const matches = source.match(regex);
      if (matches && matches.length) counts[name] = matches.length;
    }
    return counts;
  }

  function dominantScript(counts, options) {
    const opts = options || {};
    const excludeLatin = opts.excludeLatin !== false;
    let best = null;
    let bestCount = 0;
    let total = 0;
    Object.keys(counts).forEach(function (script) {
      const count = counts[script];
      total += count;
      if (excludeLatin && script === "latin") return;
      if (count > bestCount) {
        bestCount = count;
        best = script;
      }
    });
    if (!best) return null;
    const minCount = opts.minCount || 2;
    const minShare = opts.minShare || 0.25;
    if (bestCount < minCount) return null;
    const denom = opts.includeLatinInShare ? total : (total - (counts.latin || 0));
    if (denom > 0 && bestCount / denom < minShare) return null;
    return { script: best, count: bestCount, share: denom > 0 ? bestCount / denom : 1 };
  }

  function addLanguageCandidate(map, code, confidence, source) {
    if (!LanguageMap || !LanguageMap.get(code)) return;
    const c = Math.max(0, Math.min(1, confidence));
    if (c <= 0) return;
    if (!map[code]) map[code] = { code: code, confidence: 0, sources: [] };
    if (c > map[code].confidence) map[code].confidence = c;
    if (map[code].sources.indexOf(source) < 0) map[code].sources.push(source);
  }

  function countMarkers(text, markers) {
    let count = 0;
    for (let i = 0; i < markers.length; i += 1) {
      if (text.indexOf(markers[i]) >= 0) count += 1;
    }
    return count;
  }

  function refineDevanagari(map, text) {
    const source = String(text || "");
    if (!/[\u0900-\u097F]/.test(source)) return;
    const hi = countMarkers(source, HINDI_MARKERS);
    const mr = countMarkers(source, MARATHI_MARKERS);
    const ne = countMarkers(source, NEPALI_MARKERS);
    if (mr >= 2 && mr >= hi * 0.6) {
      addLanguageCandidate(map, "mr", 0.72, "script-markers");
      if (map.hi) map.hi.confidence = Math.min(map.hi.confidence, 0.32);
    } else if (ne >= 2 && ne >= hi * 0.6) {
      addLanguageCandidate(map, "ne", 0.72, "script-markers");
      if (map.hi) map.hi.confidence = Math.min(map.hi.confidence, 0.28);
    }
  }

  function addScriptCandidates(map, text, source, scale, options) {
    const opts = options || {};
    const counts = countScripts(text);
    const dom = dominantScript(counts, { minCount: opts.minCount || 2, minShare: opts.minShare || 0.25 });
    if (!dom) return null;
    const script = dom.script;
    const candidates = LanguageMap ? LanguageMap.languagesForScript(script) : [];
    if (script === "han" && counts.kana && counts.kana >= 2) {
      // Kana wins over Han for Japanese text.
      addLanguageCandidate(map, "ja", 0.95 * scale, source);
      return { script: "kana", count: (counts.kana || 0) + (counts.han || 0) };
    }
    candidates.forEach(function (pair) {
      addLanguageCandidate(map, pair[0], pair[1] * scale, source);
    });
    if (script === "devanagari") refineDevanagari(map, text);
    return dom;
  }

  function detectEnglish(map, text) {
    const tokens = normalizeText(text).match(/[a-z']+/g) || [];
    if (tokens.length < 3) return;
    const distinct = new Set();
    let stopCount = 0;
    tokens.forEach(function (token) {
      if (ENGLISH_STOPWORDS.has(token)) {
        stopCount += 1;
        distinct.add(token);
      }
    });
    const share = stopCount / tokens.length;
    if (distinct.size >= 2 && share >= 0.12) {
      const confidence = Math.min(0.75, 0.5 + distinct.size * 0.025 + Math.min(0.1, share * 0.2));
      addLanguageCandidate(map, "en", confidence, "latin-stopwords");
    }
  }

  function detectHinglish(map, title, description) {
    function tokensIn(text) {
      const tokens = normalizeText(text).match(/[a-z]+/g) || [];
      const set = new Set();
      tokens.forEach(function (t) { if (HINGLISH_TOKENS.has(t)) set.add(t); });
      return set;
    }
    const titleSet = tokensIn(title);
    const descSet = tokensIn(description);
    const all = new Set(Array.from(titleSet).concat(Array.from(descSet)));
    let confidence = 0;
    if (titleSet.size >= 3) confidence = Math.min(0.75, 0.62 + (titleSet.size - 3) * 0.03);
    else if (titleSet.size === 2) confidence = 0.6;
    else if (all.size >= 4) confidence = Math.min(0.68, 0.58 + (all.size - 4) * 0.02);
    else if (all.size === 3) confidence = 0.55;
    if (confidence > 0) {
      addLanguageCandidate(map, "hi", confidence, "romanized-hinglish");
    }
    return { titleTokens: titleSet.size, descTokens: descSet.size, allTokens: all.size, confidence: confidence };
  }

  /**
   * Detect languages from API language metadata, title/description script and
   * romanized Hindi (Hinglish). Returns candidates sorted by confidence.
   */
  function detectLanguages(meta, apiMeta) {
    const input = normalizeInput(meta, apiMeta);
    const map = Object.create(null);

    const apiLang = baseLanguage(input.defaultAudioLanguage);
    if (apiLang) addLanguageCandidate(map, apiLang, 0.95, "api-language");
    const apiTextLang = baseLanguage(input.defaultLanguage);
    if (apiTextLang && apiTextLang !== apiLang) addLanguageCandidate(map, apiTextLang, 0.45, "api-text-language");

    // Probed audio-track / spoken-language metadata from the video's player
    // response. This reflects what is actually spoken, not the title language.
    if (input.audioMeta) {
      input.audioOriginalLanguages.forEach(function (code) {
        addLanguageCandidate(map, code, 0.97, "audio-track");
      });
      if (input.audioSpokenSource === "audio-track" && input.audioDefaultLanguage) {
        addLanguageCandidate(map, input.audioDefaultLanguage, 0.93, "audio-track");
      }
      if (input.audioSpokenSource === "asr-captions" && input.audioSpokenLanguage) {
        addLanguageCandidate(map, input.audioSpokenLanguage, input.audioSpokenAmbiguous ? 0.72 : 0.92, "asr-captions");
      } else if (input.audioSpokenSource === "captions" && input.audioSpokenLanguage) {
        addLanguageCandidate(map, input.audioSpokenLanguage, 0.62, "captions");
      }
      // Auto-generated caption tracks exist for dubbed audio too. Only use the
      // remaining ASR tracks when no explicit original audio track was found.
      if (!input.audioOriginalLanguages.length) {
        input.audioAsrLanguages.forEach(function (code) {
          if (input.audioSpokenLanguage && code === input.audioSpokenLanguage) return;
          addLanguageCandidate(map, code, 0.6, "asr-captions");
        });
      }
    }

    const titleScript = addScriptCandidates(map, input.title, "title-script", 0.95, { minCount: 2, minShare: 0.25 });
    const descScript = addScriptCandidates(map, input.description, "description-script", 0.85, { minCount: 8, minShare: 0.2 });

    const hinglish = detectHinglish(map, input.title, input.description);
    detectEnglish(map, input.title + " " + input.description);

    // If a description contains a different script than the title, keep both
    // candidates but do not let a short translated blurb dominate.
    if (titleScript && descScript && titleScript.script !== descScript.script) {
      const titleCandidates = LanguageMap ? LanguageMap.languagesForScript(titleScript.script) : [];
      const descCandidates = LanguageMap ? LanguageMap.languagesForScript(descScript.script) : [];
      const titleIsStrong = titleCandidates.length > 0 && descCandidates.length > 0;
      if (titleIsStrong && map[descCandidates[0][0]] && map[titleCandidates[0][0]]) {
        const titleConf = map[titleCandidates[0][0]].confidence;
        if (titleConf > 0.7 && map[descCandidates[0][0]].sources.indexOf("description-script") >= 0) {
          map[descCandidates[0][0]].confidence = Math.min(map[descCandidates[0][0]].confidence, 0.45);
        }
      }
    }

    const languages = Object.keys(map).map(function (code) {
      const item = map[code];
      const info = LanguageMap ? LanguageMap.get(code) : null;
      return {
        code: code,
        name: info ? info.name : code.toUpperCase(),
        nativeName: info ? info.nativeName : code.toUpperCase(),
        confidence: Math.round(item.confidence * 1000) / 1000,
        sources: item.sources,
        indiaAffinity: info ? info.indiaAffinity : 0
      };
    }).sort(function (a, b) { return b.confidence - a.confidence; });

    return {
      languages: languages,
      primary: languages.length ? languages[0].code : null,
      confidence: languages.length ? languages[0].confidence : 0,
      titleScript: titleScript ? titleScript.script : null,
      descriptionScript: descScript ? descScript.script : null,
      hinglish: hinglish
    };
  }

  function normalizeInput(meta, apiMeta) {
    const m = meta || {};
    const a = apiMeta || {};
    const audio = a.audioMeta && typeof a.audioMeta === "object" ? a.audioMeta : null;
    function audioList(value) {
      return (Array.isArray(value) ? value : []).map(baseLanguage).filter(Boolean);
    }
    return {
      videoId: String(m.videoId || a.videoId || ""),
      title: String(m.title || a.title || ""),
      description: String(a.description || m.description || m.descriptionSnippet || ""),
      channelId: String(m.channelId || a.channelId || ""),
      channelName: String(m.channelName || a.channelTitle || a.channelName || ""),
      channelHandle: String(m.channelHandle || a.channelHandle || ""),
      channelDescription: String(a.channelDescription || m.channelDescription || ""),
      channelCountry: String(a.channelCountry || "").toUpperCase(),
      tags: Array.isArray(a.tags) ? a.tags : [],
      topicCategories: Array.isArray(a.topicCategories) ? a.topicCategories : [],
      channelTopicCategories: Array.isArray(a.channelTopicCategories) ? a.channelTopicCategories : [],
      defaultAudioLanguage: String(a.defaultAudioLanguage || ""),
      defaultLanguage: String(a.defaultLanguage || ""),
      audioMeta: audio,
      audioOriginalLanguages: audio ? audioList(audio.originalAudioLanguages) : [],
      audioDefaultLanguage: audio ? baseLanguage(audio.defaultAudioLanguage) : "",
      audioAsrLanguages: audio ? audioList(audio.asrLanguages) : [],
      audioSpokenLanguage: audio ? baseLanguage(audio.primarySpokenLanguage) : "",
      audioSpokenSource: audio ? String(audio.spokenSource || "none") : "none",
      audioSpokenAmbiguous: !!(audio && audio.spokenAmbiguous),
      audioRegionIndia: !!(audio && audio.regionIndia),
      categoryId: String(m.categoryId || a.categoryId || ""),
      isLive: !!m.isLive
    };
  }

  function weightFromTerms(strong, medium, options) {
    const opts = options || {};
    const strongFirst = opts.strongFirst == null ? 0.55 : opts.strongFirst;
    const strongStep = opts.strongStep == null ? 0.12 : opts.strongStep;
    const strongCap = opts.strongCap == null ? 0.95 : opts.strongCap;
    const mediumFirst = opts.mediumFirst == null ? 0.25 : opts.mediumFirst;
    const mediumStep = opts.mediumStep == null ? 0.08 : opts.mediumStep;
    const mediumCap = opts.mediumCap == null ? 0.5 : opts.mediumCap;
    const totalCap = opts.totalCap == null ? 1.1 : opts.totalCap;
    let weight = 0;
    if (strong > 0) weight += Math.min(strongCap, strongFirst + (strong - 1) * strongStep);
    if (medium > 0) weight += Math.min(mediumCap, mediumFirst + (medium - 1) * mediumStep);
    return Math.min(totalCap, weight);
  }

  function detectLocationInDescription(description) {
    if (!description || !Countries) return null;
    const text = normalizeText(description);
    let best = null;
    const prepositions = "(?:based\\s+in|located\\s+in|living\\s+in|live\\s+in|residing\\s+in|settled\\s+in|born\\s+in|raised\\s+in|from|headquartered\\s+in|made\\s+in|operating\\s+from|working\\s+from)";
    for (let i = 0; i < Countries.COUNTRIES.length; i += 1) {
      const country = Countries.COUNTRIES[i];
      if (country.code === "IN") continue;
      const places = country.aliases.concat(country.cities).map(normalizeText).filter(Boolean);
      // Avoid extremely generic aliases that produce false location claims.
      const filtered = places.filter(function (p) {
        if (["america", "american", "english", "korea", "korean", "china", "chinese", "indian"].indexOf(p) >= 0) return false;
        return p.length >= 3;
      });
      if (!filtered.length) continue;
      const placePattern = filtered.map(function (p) { return escapeRegExp(p).replace(/\\ /g, "\\s+"); }).join("|");
      const regex = new RegExp(prepositions + "\\s+(?:the\\s+)?(?:" + placePattern + ")\\b", "i");
      const match = regex.exec(text);
      if (match) {
        const score = match[0].length;
        if (!best || score > best.score) {
          best = { code: country.code, score: score, match: match[0] };
        }
      }
    }
    if (best) return { code: best.code, confidence: 0.72, source: "channel-description" };
    return null;
  }

  function splitCamelWords(value) {
    return String(value || "")
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
  }

  function channelNameText(input) {
    const raw = [input.channelName, input.channelHandle].filter(Boolean).join(" ");
    return raw ? splitCamelWords(raw) : "";
  }

  function buildSignals(input, langInfo) {
    const signals = [];
    const apiCountry = input.channelCountry;
    const apiCountryKnown = !!(apiCountry && /^[A-Z]{2}$/.test(apiCountry));

    // 1. YouTube Data API channel country (self-reported by the channel owner).
    if (apiCountryKnown) {
      if (apiCountry === "IN") {
        signals.push({ id: "api-channel-country", group: "channelCountry", direction: "india", weight: 3.2, label: "YouTube API channel country: India", detail: "Channel's self-reported country is India." });
      } else {
        signals.push({ id: "api-channel-country", group: "channelCountry", direction: "non-india", weight: 3.2, label: "YouTube API channel country: " + Countries.name(apiCountry), detail: "Channel's self-reported country is " + Countries.name(apiCountry) + "." });
      }
    }

    // 2. Channel name and handle.
    const cName = channelNameText(input);
    if (cName) {
      const strong = findTerms(cName, CHANNEL_STRONG_TERMS);
      const medium = findTerms(cName, CHANNEL_MEDIUM_TERMS).filter(function (t) { return strong.indexOf(t) < 0; });
      if (strong.length || medium.length) {
        const weight = weightFromTerms(strong.length, medium.length, { strongFirst: 0.8, strongStep: 0.1, strongCap: 1.0, mediumFirst: 0.5, mediumStep: 0.1, mediumCap: 0.7, totalCap: 1.15 });
        signals.push({
          id: "channel-name-terms", group: "channelName", direction: "india", weight: weight,
          label: "Channel name/handle: " + strong.concat(medium).slice(0, 4).join(", "),
          detail: "Channel name or handle contains India-related terms."
        });
      }
    }

    // 3. Channel name script.
    const channelCounts = countScripts(input.channelName);
    const channelDom = dominantScript(channelCounts, { minCount: 2, minShare: 0.3 });
    if (channelDom) {
      if (INDIAN_SCRIPTS.has(channelDom.script)) {
        signals.push({ id: "channel-script", group: "channelScript", direction: "india", weight: 0.75, label: "Indian script in channel name (" + channelDom.script + ")", detail: "The channel name is written in an Indian script." });
      } else if (NON_INDIA_SCRIPTS.has(channelDom.script)) {
        signals.push({ id: "channel-script", group: "channelScript", direction: "non-india", weight: 0.8, label: "Non-Indian script in channel name (" + channelDom.script + ")", detail: "The channel name uses a script associated with another language." });
      } else if (channelDom.script === "han") {
        signals.push({ id: "channel-script", group: "channelScript", direction: "non-india", weight: 0.55, label: "Chinese characters in channel name", detail: "The channel name is written in Han characters." });
      }
    }

    // 4. Channel description.
    let channelSelfId = false;
    const cDesc = input.channelDescription;
    if (cDesc) {
      const selfPattern = SELF_ID_PATTERN.test(cDesc);
      const basedPattern = INDIA_BASED_PATTERN.test(cDesc);
      const locPattern = INDIA_LOCATION_PATTERN.test(cDesc);
      channelSelfId = selfPattern || basedPattern || locPattern;
      const strong = findTerms(cDesc, INDIA_STRONG_TERMS);
      const medium = findTerms(cDesc, INDIA_MEDIUM_TERMS).filter(function (t) { return strong.indexOf(t) < 0; });
      const cities = findTerms(cDesc, INDIA_CITIES);
      let weight = weightFromTerms(strong.length + cities.length, medium.length, { strongFirst: 0.55, strongStep: 0.1, strongCap: 1.0, mediumFirst: 0.25, mediumStep: 0.07, mediumCap: 0.5, totalCap: 1.15 });
      if (channelSelfId) weight += 0.75;
      const descHinglish = (function () {
        const tokens = normalizeText(cDesc).match(/[a-z]+/g) || [];
        const set = new Set();
        tokens.forEach(function (t) { if (HINGLISH_TOKENS.has(t)) set.add(t); });
        return set.size;
      })();
      if (descHinglish >= 3) weight += 0.45;
      weight = Math.min(1.55, weight);
      if (weight > 0) {
        const labelTerms = [];
        if (channelSelfId) labelTerms.push("self-identifies as Indian");
        labelTerms.push.apply(labelTerms, strong.slice(0, 3));
        labelTerms.push.apply(labelTerms, cities.slice(0, 2));
        labelTerms.push.apply(labelTerms, medium.slice(0, 2));
        signals.push({
          id: "channel-description", group: "channelDescription", direction: "india", weight: weight,
          label: "Channel description: " + labelTerms.slice(0, 5).join(", "),
          detail: channelSelfId ? "The channel description explicitly identifies Indian origin or location." : "The channel description contains multiple India-related terms."
        });
      }

      const links = [];
      if (/(?:https?:\/\/)?(?:[\w-]+\.)+in(?:\/|\b)/i.test(cDesc)) links.push(".in domain");
      if (/(?:\+91|wa\.me\/91|wa\.me\/\+91)/i.test(cDesc)) links.push("+91 contact");
      if (/₹|\binr\b|\brupees?\b/i.test(cDesc)) links.push("rupee pricing");
      if (links.length) {
        signals.push({ id: "channel-links", group: "channelLinks", direction: "india", weight: Math.min(0.85, 0.55 + (links.length - 1) * 0.12), label: "Channel contact/pricing: " + links.join(", "), detail: "Channel description uses India-specific contact or pricing signals." });
      }
    }

    // 5. Explicit non-India location in the channel description.
    const location = detectLocationInDescription(cDesc);
    if (location) {
      signals.push({ id: "channel-location", group: "channelLocation", direction: "non-india", weight: 0.9, label: "Channel location: " + Countries.name(location.code), detail: "Channel description states a location outside India." });
    }

    // 6. Channel topic categories from the API.
    if (input.channelTopicCategories.length) {
      const topicText = input.channelTopicCategories.join(" ");
      const topicStrong = findTerms(topicText, INDIA_STRONG_TERMS.concat(["music of india", "cinema of india", "culture of india", "india", "hindi", "bollywood"]));
      if (topicStrong.length) {
        signals.push({ id: "channel-topic", group: "channelTopic", direction: "india", weight: 0.7, label: "Channel topics: " + topicStrong.slice(0, 3).join(", "), detail: "Channel topic categories reference India or Indian-language media." });
      }
    }

    // 7. Video title script.
    const titleCounts = countScripts(input.title);
    const titleDom = dominantScript(titleCounts, { minCount: 2, minShare: 0.25 });
    if (titleDom) {
      if (INDIAN_SCRIPTS.has(titleDom.script)) {
        let weight = 1.0;
        if (titleDom.script === "devanagari" && langInfo && langInfo.languages.some(function (l) { return l.code === "ne" && l.confidence >= 0.6; })) {
          weight = 0.35;
        }
        signals.push({ id: "title-script", group: "script", direction: "india", weight: weight, label: "Indian script in title (" + titleDom.script + ")", detail: "Video title uses an Indian script." });
      } else if (NON_INDIA_SCRIPTS.has(titleDom.script)) {
        signals.push({ id: "title-script", group: "script", direction: "non-india", weight: 0.8, label: "Non-Indian script in title (" + titleDom.script + ")", detail: "Video title uses a script associated with another language." });
      } else if (titleDom.script === "han") {
        signals.push({ id: "title-script", group: "script", direction: "non-india", weight: 0.55, label: "Chinese characters in title", detail: "Video title is written in Han characters." });
      }
    }

    // 8. Video title terms.
    if (input.title) {
      const strong = findTerms(input.title, INDIA_STRONG_TERMS);
      const medium = findTerms(input.title, INDIA_MEDIUM_TERMS).filter(function (t) { return strong.indexOf(t) < 0; });
      const cities = findTerms(input.title, INDIA_CITIES);
      const flag = input.title.indexOf("🇮🇳") >= 0;
      if (strong.length || medium.length || cities.length) {
        const weight = weightFromTerms(strong.length, medium.length + cities.length, { strongFirst: 0.55, strongStep: 0.12, strongCap: 0.95, mediumFirst: 0.25, mediumStep: 0.08, mediumCap: 0.5, totalCap: 1.05 });
        signals.push({
          id: "title-terms", group: "titleKeywords", direction: "india", weight: weight,
          label: "Title terms: " + strong.concat(cities).concat(medium).slice(0, 5).join(", "),
          detail: "Video title contains India-related terms."
        });
      }
      if (flag) {
        signals.push({ id: "title-flag", group: "videoFlag", direction: "india", weight: 0.8, label: "Indian flag emoji in title", detail: "Video title includes the Indian flag." });
      }
    }

    // 9. Video description.
    if (input.description) {
      const strong = findTerms(input.description, INDIA_STRONG_TERMS);
      const medium = findTerms(input.description, INDIA_MEDIUM_TERMS).filter(function (t) { return strong.indexOf(t) < 0; });
      const cities = findTerms(input.description, INDIA_CITIES);
      if (strong.length || medium.length || cities.length) {
        const weight = weightFromTerms(strong.length + cities.length, medium.length, { strongFirst: 0.5, strongStep: 0.1, strongCap: 0.9, mediumFirst: 0.25, mediumStep: 0.06, mediumCap: 0.5, totalCap: 1.0 });
        signals.push({
          id: "description-terms", group: "description", direction: "india", weight: weight,
          label: "Description terms: " + strong.concat(cities).concat(medium).slice(0, 5).join(", "),
          detail: "Video description contains India-related terms."
        });
      }
      const links = [];
      if (/(?:https?:\/\/)?(?:[\w-]+\.)+in(?:\/|\b)/i.test(input.description)) links.push(".in domain");
      if (/(?:\+91|wa\.me\/91|wa\.me\/\+91)/i.test(input.description)) links.push("+91 contact");
      if (links.length) {
        signals.push({ id: "video-links", group: "videoLinks", direction: "india", weight: 0.65, label: "Video description links: " + links.join(", "), detail: "Video description contains India-specific contact details." });
      }
    }

    // 10. Video tags / topic categories from the API.
    const tagText = (input.tags || []).join(" ");
    if (tagText) {
      const tagStrong = findTerms(tagText, INDIA_STRONG_TERMS);
      const tagMedium = findTerms(tagText, INDIA_MEDIUM_TERMS);
      if (tagStrong.length || tagMedium.length) {
        const weight = weightFromTerms(tagStrong.length, tagMedium.length, { strongFirst: 0.45, strongStep: 0.08, strongCap: 0.7, mediumFirst: 0.2, mediumStep: 0.05, mediumCap: 0.4, totalCap: 0.75 });
        signals.push({ id: "video-tags", group: "videoTopic", direction: "india", weight: weight, label: "Tags: " + tagStrong.concat(tagMedium).slice(0, 4).join(", "), detail: "Video tags reference India or Indian-language media." });
      }
    }
    if (input.topicCategories.length) {
      const topicText = input.topicCategories.join(" ");
      const topicStrong = findTerms(topicText, INDIA_STRONG_TERMS.concat(["music of india", "cinema of india", "culture of india", "india", "hindi", "bollywood"]));
      if (topicStrong.length) {
        signals.push({ id: "video-topic", group: "videoTopic", direction: "india", weight: 0.7, label: "Video topics: " + topicStrong.slice(0, 3).join(", "), detail: "Video topic categories reference India or Indian-language media." });
      }
    }

    // 11. Romanized Hindi (Hinglish) in title and description. Treated as
    // separate field-level evidence so a single word can never block a video.
    if (langInfo && langInfo.hinglish) {
      const h = langInfo.hinglish;
      if (h.titleTokens >= 2) {
        const weight = Math.min(0.75, 0.55 + (h.titleTokens - 2) * 0.05);
        signals.push({
          id: "hinglish-title", group: "romanizedTitle", direction: "india", weight: weight,
          label: "Romanized Hindi (Hinglish) in title (" + h.titleTokens + " markers)",
          detail: "Title contains multiple distinctive romanized Hindi words."
        });
      }
      if (h.descTokens >= 3) {
        const weight = Math.min(0.6, 0.45 + (h.descTokens - 3) * 0.04);
        signals.push({
          id: "hinglish-description", group: "romanizedDescription", direction: "india", weight: weight,
          label: "Romanized Hindi (Hinglish) in description (" + h.descTokens + " markers)",
          detail: "Description contains multiple distinctive romanized Hindi words."
        });
      }
    }

    // 11b. Explicit Indian-language names in the title/description. This is a
    // language-group signal so it combines with title keywords instead of
    // double-counting the same field.
    const languageNames = findLanguageNames(input.title + " " + input.description);
    if (languageNames.length) {
      const weight = Math.min(0.85, 0.55 + (languageNames.length - 1) * 0.08);
      signals.push({
        id: "language-name", group: "language", direction: "india", weight: weight,
        label: "Indian language mentioned: " + languageNames.map(function (l) { return l.terms[0]; }).slice(0, 3).join(", "),
        detail: "Title or description explicitly references an Indian language."
      });
    }

    // 12. Language evidence (aggregate: best Indian and best non-Indian language).
    if (langInfo && langInfo.languages.length) {
      let bestIndia = null;
      let bestOther = null;
      langInfo.languages.forEach(function (lang) {
        if (lang.confidence < 0.5) return;
        if (lang.indiaAffinity >= 0.5) {
          const onlyRomanized = lang.sources.length === 1 && lang.sources[0] === "romanized-hinglish";
          if (onlyRomanized) return;
          const weight = (0.25 + 0.65 * lang.indiaAffinity) * lang.confidence;
          if (!bestIndia || weight > bestIndia.weight) bestIndia = { lang: lang, weight: weight };
        } else if (lang.code !== "en" && lang.indiaAffinity < 0.2) {
          const weight = 0.35 * lang.confidence;
          if (!bestOther || weight > bestOther.weight) bestOther = { lang: lang, weight: weight };
        }
      });
      if (bestIndia) {
        signals.push({
          id: "language-india", group: "language", direction: "india", weight: bestIndia.weight,
          label: "Language: " + bestIndia.lang.name + " (" + bestIndia.lang.sources.join(", ") + ")",
          detail: "Detected language has Indian-language affinity, weighted by detection confidence."
        });
      }
      if (bestOther) {
        signals.push({
          id: "language-other", group: "language", direction: "non-india", weight: bestOther.weight,
          label: "Language: " + bestOther.lang.name + " (" + bestOther.lang.sources.join(", ") + ")",
          detail: "Detected language is primarily associated with another country."
        });
      }
      // English is only a very weak non-India signal because India has a large
      // English-language creator base.
      const english = langInfo.languages.find(function (l) { return l.code === "en"; });
      if (english && english.confidence >= 0.5) {
        signals.push({ id: "language-english", group: "language", direction: "non-india", weight: 0.05 * english.confidence, label: "Language: English", detail: "English is treated as a neutral/very weak signal." });
      }
    }

    // 13. Audio-track / spoken-language evidence probed from the video's
    // player metadata. Independent of the title language, so an English-titled
    // video whose audio is Hindi is still identified.
    if (input.audioMeta) {
      const spokenCode = input.audioSpokenLanguage;
      const spokenInfo = spokenCode && LanguageMap ? LanguageMap.get(spokenCode) : null;
      const sourceLabels = { "audio-track": "original audio track", "asr-captions": "auto-captions", "captions": "captions" };
      const sourceLabel = sourceLabels[input.audioSpokenSource] || "audio";
      if (spokenCode && spokenInfo && spokenInfo.indiaAffinity >= 0.5) {
        // The original audio track is the strongest evidence. Manual captions
        // alone are only a weak hint (they can be translations), so they never
        // block on their own.
        let weight = 0.55;
        if (input.audioSpokenSource === "audio-track") weight = input.audioSpokenAmbiguous ? 1.8 : 3.0;
        else if (input.audioSpokenSource === "asr-captions") weight = input.audioSpokenAmbiguous ? 1.4 : 2.4;
        else if (input.audioSpokenSource === "captions") weight = input.audioSpokenAmbiguous ? 0.4 : 0.55;
        signals.push({
          id: "audio-track-language", group: "audioLanguage", direction: "india", weight: weight,
          label: "Audio language: " + spokenInfo.name + " (" + sourceLabel + ")",
          detail: "The video's spoken audio is in an Indian language, regardless of the title language."
        });
      } else if (spokenCode === "en") {
        // An explicit English original audio track is stronger counter-evidence
        // than auto-captions (which can be wrong or translated), but it is
        // still weak enough that Indian English creators with Indian channel
        // signals remain blocked.
        const englishWeight = input.audioSpokenSource === "audio-track"
          ? (input.audioSpokenAmbiguous ? 0.3 : 0.45)
          : (input.audioSpokenSource === "captions" ? 0.2 : 0.35);
        signals.push({
          id: "audio-track-language", group: "audioLanguage", direction: "non-india", weight: englishWeight,
          label: "Audio language: English (" + sourceLabel + ")",
          detail: "The original audio is English; treated as a weak non-India signal."
        });
      } else if (spokenCode && spokenInfo && spokenInfo.indiaAffinity < 0.2) {
        const otherWeight = input.audioSpokenSource === "captions" ? 0.6 : (input.audioSpokenSource === "asr-captions" ? 1.0 : 1.2);
        signals.push({
          id: "audio-track-language", group: "audioLanguage", direction: "non-india", weight: otherWeight,
          label: "Audio language: " + spokenInfo.name + " (" + sourceLabel + ")",
          detail: "The original audio is in a language associated with another country."
        });
      }
      if (input.audioRegionIndia) {
        signals.push({
          id: "audio-region-india", group: "audioLanguage", direction: "india", weight: 0.45,
          label: "Indian English (en-IN) audio/caption metadata",
          detail: "Audio or caption tracks use the Indian English regional variant."
        });
      }
    }

    return { signals: signals, channelSelfId: channelSelfId, apiCountryKnown: apiCountryKnown };
  }

  function pickDetectedCountry(input, apiCountryKnown, location, langInfo, channelStats) {
    if (apiCountryKnown) {
      return { code: input.channelCountry, confidence: 0.95, source: "api" };
    }
    if (location) {
      return { code: location.code, confidence: location.confidence, source: location.source };
    }
    const ja = langInfo.languages.find(function (l) { return l.code === "ja"; });
    const ko = langInfo.languages.find(function (l) { return l.code === "ko"; });
    if (ja && ja.confidence >= 0.75) return { code: "JP", confidence: Math.round(Math.max(0.75, ja.confidence * 0.9) * 1000) / 1000, source: "language-script" };
    if (ko && ko.confidence >= 0.75) return { code: "KR", confidence: Math.round(Math.max(0.75, ko.confidence * 0.9) * 1000) / 1000, source: "language-script" };
    if (channelStats.channelSelfId) {
      return { code: "IN", confidence: Math.round(Math.max(0.65, channelStats.channelIndiaProbability * 0.85) * 1000) / 1000, source: "channel-self-description" };
    }
    if (channelStats.channelIndiaProbability >= 0.7 && channelStats.channelConfidence >= 0.5) {
      return { code: "IN", confidence: Math.round(Math.max(0.55, channelStats.channelIndiaProbability * 0.8) * 1000) / 1000, source: "channel-signals" };
    }
    return null;
  }

  /**
   * Classify a video/card from DOM metadata plus optional YouTube Data API metadata.
   */
  function classify(meta, apiMeta) {
    const input = normalizeInput(meta, apiMeta);
    const langInfo = detectLanguages(meta, apiMeta);
    const built = buildSignals(input, langInfo);
    const signals = built.signals;

    const combined = Scoring.combineEvidence(signals);
    const channelSignals = signals.filter(function (s) { return CHANNEL_GROUPS.has(s.group); });
    const channelCombined = Scoring.combineEvidence(channelSignals);

    const channelCountryKnown = built.apiCountryKnown;
    const location = detectLocationInDescription(input.channelDescription);
    const channelStats = {
      channelSelfId: built.channelSelfId,
      channelIndiaProbability: channelCombined.indiaProbability,
      channelConfidence: channelCombined.confidence
    };
    const detectedCountry = pickDetectedCountry(input, channelCountryKnown, location, langInfo, channelStats);

    const channelCountry = {
      code: channelCountryKnown ? input.channelCountry : (built.channelSelfId ? "IN" : (location ? location.code : null)),
      confidence: channelCountryKnown ? 0.95 : (built.channelSelfId ? 0.75 : (location ? 0.72 : 0)),
      source: channelCountryKnown ? "api" : (built.channelSelfId ? "channel-description" : (location ? "channel-description" : null))
    };

    const topEvidence = signals.slice().sort(function (a, b) {
      return Math.abs(b.weight) - Math.abs(a.weight);
    }).slice(0, 6);

    let rawClassification;
    if (combined.confidence < 0.2) rawClassification = "unclassified";
    else if (combined.indiaProbability >= 0.7) rawClassification = "india";
    else if (combined.indiaProbability <= 0.3) rawClassification = detectedCountry && detectedCountry.code !== "IN" ? "other-country" : "other-unidentified";
    else rawClassification = "uncertain";

    return {
      videoId: input.videoId,
      indiaProbability: Math.round(combined.indiaProbability * 1000) / 1000,
      otherCountryProbability: Math.round(combined.otherCountryProbability * 1000) / 1000,
      confidence: Math.round(combined.confidence * 1000) / 1000,
      languageConfidence: Math.round(langInfo.confidence * 1000) / 1000,
      channelCountryConfidence: Math.round(channelCountry.confidence * 1000) / 1000,
      channelIndiaProbability: Math.round(channelCombined.indiaProbability * 1000) / 1000,
      channelConfidence: Math.round(channelCombined.confidence * 1000) / 1000,
      independentGroups: combined.independentGroups,
      channelGroups: channelCombined.independentGroups,
      channelSelfId: built.channelSelfId,
      channelCountry: channelCountry,
      detectedCountry: detectedCountry,
      detectedLanguages: langInfo.languages,
      primaryLanguage: langInfo.primary,
      audioLanguage: {
        spoken: input.audioSpokenLanguage || "",
        source: input.audioSpokenSource,
        ambiguous: input.audioSpokenAmbiguous,
        original: input.audioOriginalLanguages,
        defaultAudio: input.audioDefaultLanguage,
        regionIndia: input.audioRegionIndia
      },
      languageDetection: {
        primary: langInfo.primary,
        confidence: langInfo.confidence,
        titleScript: langInfo.titleScript,
        descriptionScript: langInfo.descriptionScript,
        hinglish: langInfo.hinglish
      },
      evidence: topEvidence,
      allEvidence: signals,
      rawClassification: rawClassification,
      totalWeight: Math.round(combined.totalWeight * 1000) / 1000,
      apiCountryKnown: channelCountryKnown,
      apiCountry: channelCountryKnown ? input.channelCountry : ""
    };
  }

  return {
    classify: classify,
    detectLanguages: detectLanguages,
    normalizeInput: normalizeInput,
    countScripts: countScripts,
    containsTerm: containsTerm,
    findTerms: findTerms,
    CHANNEL_GROUPS: CHANNEL_GROUPS,
    INDIA_STRONG_TERMS: INDIA_STRONG_TERMS,
    INDIA_MEDIUM_TERMS: INDIA_MEDIUM_TERMS,
    HINGLISH_TOKENS: HINGLISH_TOKENS
  };
});
