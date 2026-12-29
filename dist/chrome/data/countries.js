/*
 * IndOut — country reference data.
 * Kept as a classic script so it can be loaded by content scripts, the
 * background worker and Node-based tests without a bundler.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.YCF = root.YCF || {};
    root.YCF.Countries = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const COUNTRIES = [
    {
      code: "IN", name: "India", flag: "🇮🇳", region: "South Asia",
      aliases: ["india", "indian", "bharat", "bharatiya", "hindustan", "hindustani"],
      cities: ["mumbai", "bombay", "delhi", "new delhi", "bengaluru", "bangalore", "chennai", "madras", "kolkata", "calcutta", "hyderabad", "pune", "ahmedabad", "jaipur", "lucknow", "chandigarh", "surat", "indore", "bhopal", "patna", "varanasi", "benares", "kochi", "cochin", "goa", "srinagar", "amritsar", "ludhiana", "agra", "noida", "gurgaon", "gurugram", "thane", "nagpur", "kanpur", "ranchi", "guwahati", "bhubaneswar", "dehradun", "shimla", "manali", "rishikesh", "udaipur", "jodhpur", "mysuru", "mysore", "coimbatore", "madurai", "vijayawada", "visakhapatnam", "thrissur", "kozhikode", "nashik", "rajkot", "vadodara", "raipur", "jabalpur", "gwalior", "allahabad", "prayagraj", "ujjain", "haridwar"],
      defaultBlocked: true
    },
    { code: "US", name: "United States", flag: "🇺🇸", region: "North America", aliases: ["united states", "usa", "u.s.a", "u.s.", "america", "american"], cities: ["new york", "los angeles", "san francisco", "chicago", "houston", "seattle", "boston", "miami", "austin", "denver", "atlanta", "dallas", "washington dc", "silicon valley", "phoenix", "philadelphia", "san diego", "las vegas", "portland", "detroit"], defaultAllowed: true },
    { code: "GB", name: "United Kingdom", flag: "🇬🇧", region: "Europe", aliases: ["united kingdom", "uk", "u.k.", "britain", "british", "england", "english", "scotland", "scottish", "wales", "welsh"], cities: ["london", "manchester", "birmingham", "liverpool", "leeds", "glasgow", "edinburgh", "bristol", "cambridge", "oxford", "cardiff", "belfast", "newcastle", "sheffield"], defaultAllowed: true },
    { code: "CA", name: "Canada", flag: "🇨🇦", region: "North America", aliases: ["canada", "canadian"], cities: ["toronto", "vancouver", "montreal", "calgary", "ottawa", "edmonton", "winnipeg", "quebec", "halifax"], defaultAllowed: true },
    { code: "AU", name: "Australia", flag: "🇦🇺", region: "Oceania", aliases: ["australia", "australian", "aussie"], cities: ["sydney", "melbourne", "brisbane", "perth", "adelaide", "canberra", "gold coast", "hobart", "darwin"], defaultAllowed: true },
    { code: "NZ", name: "New Zealand", flag: "🇳🇿", region: "Oceania", aliases: ["new zealand", "kiwi", "aotearoa"], cities: ["auckland", "wellington", "christchurch", "queenstown", "hamilton"] },
    { code: "IE", name: "Ireland", flag: "🇮🇪", region: "Europe", aliases: ["ireland", "irish"], cities: ["dublin", "cork", "galway", "limerick"] },
    { code: "JP", name: "Japan", flag: "🇯🇵", region: "East Asia", aliases: ["japan", "japanese", "nippon", "nihon"], cities: ["tokyo", "osaka", "kyoto", "yokohama", "nagoya", "sapporo", "fukuoka", "kobe", "hiroshima"], defaultAllowed: true },
    { code: "KR", name: "South Korea", flag: "🇰🇷", region: "East Asia", aliases: ["south korea", "korea", "korean", "republic of korea"], cities: ["seoul", "busan", "incheon", "daegu", "daejeon", "gwangju", "jeju"], defaultAllowed: true },
    { code: "CN", name: "China", flag: "🇨🇳", region: "East Asia", aliases: ["china", "chinese", "prc"], cities: ["beijing", "shanghai", "shenzhen", "guangzhou", "hangzhou", "chengdu", "wuhan", "xi'an"] },
    { code: "HK", name: "Hong Kong, China", flag: "🇭🇰", region: "East Asia", aliases: ["hong kong", "hongkong"], cities: ["hong kong", "kowloon"] },
    { code: "TW", name: "Taiwan, China", flag: "🇹🇼", region: "East Asia", aliases: ["taiwan", "taipei"], cities: ["taipei", "kaohsiung", "taichung"] },
    { code: "SG", name: "Singapore", flag: "🇸🇬", region: "Southeast Asia", aliases: ["singapore", "singaporean"], cities: ["singapore"] },
    { code: "MY", name: "Malaysia", flag: "🇲🇾", region: "Southeast Asia", aliases: ["malaysia", "malaysian"], cities: ["kuala lumpur", "penang", "johor bahru"] },
    { code: "ID", name: "Indonesia", flag: "🇮🇩", region: "Southeast Asia", aliases: ["indonesia", "indonesian"], cities: ["jakarta", "bali", "surabaya", "bandung"] },
    { code: "PH", name: "Philippines", flag: "🇵🇭", region: "Southeast Asia", aliases: ["philippines", "filipino", "pinoy"], cities: ["manila", "cebu", "davao", "quezon city"] },
    { code: "TH", name: "Thailand", flag: "🇹🇭", region: "Southeast Asia", aliases: ["thailand", "thai"], cities: ["bangkok", "chiang mai", "phuket", "pattaya"] },
    { code: "VN", name: "Vietnam", flag: "🇻🇳", region: "Southeast Asia", aliases: ["vietnam", "vietnamese"], cities: ["hanoi", "ho chi minh", "saigon", "da nang"] },
    { code: "PK", name: "Pakistan", flag: "🇵🇰", region: "South Asia", aliases: ["pakistan", "pakistani"], cities: ["karachi", "lahore", "islamabad", "rawalpindi", "faisalabad", "peshawar", "multan"] },
    { code: "BD", name: "Bangladesh", flag: "🇧🇩", region: "South Asia", aliases: ["bangladesh", "bangladeshi"], cities: ["dhaka", "chittagong", "sylhet", "khulna"] },
    { code: "LK", name: "Sri Lanka", flag: "🇱🇰", region: "South Asia", aliases: ["sri lanka", "sri lankan", "ceylon"], cities: ["colombo", "kandy", "galle"] },
    { code: "NP", name: "Nepal", flag: "🇳🇵", region: "South Asia", aliases: ["nepal", "nepali", "nepalese"], cities: ["kathmandu", "pokhara", "lalitpur", "bhaktapur"] },
    { code: "BT", name: "Bhutan", flag: "🇧🇹", region: "South Asia", aliases: ["bhutan", "bhutanese"], cities: ["thimphu", "paro"] },
    { code: "MV", name: "Maldives", flag: "🇲🇻", region: "South Asia", aliases: ["maldives", "maldivian"], cities: ["male", "malé"] },
    { code: "AF", name: "Afghanistan", flag: "🇦🇫", region: "South Asia", aliases: ["afghanistan", "afghan"], cities: ["kabul", "herat", "kandahar"] },
    { code: "DE", name: "Germany", flag: "🇩🇪", region: "Europe", aliases: ["germany", "german", "deutschland", "deutsch"], cities: ["berlin", "munich", "münchen", "hamburg", "frankfurt", "cologne", "köln", "stuttgart", "düsseldorf", "leipzig", "dresden"], defaultAllowed: true },
    { code: "FR", name: "France", flag: "🇫🇷", region: "Europe", aliases: ["france", "french", "français", "francais"], cities: ["paris", "lyon", "marseille", "toulouse", "nice", "bordeaux", "lille", "nantes", "strasbourg"], defaultAllowed: true },
    { code: "IT", name: "Italy", flag: "🇮🇹", region: "Europe", aliases: ["italy", "italian", "italia"], cities: ["rome", "milan", "naples", "turin", "florence", "venice", "bologna"] },
    { code: "ES", name: "Spain", flag: "🇪🇸", region: "Europe", aliases: ["spain", "spanish", "españa", "espana"], cities: ["madrid", "barcelona", "valencia", "seville", "bilbao", "malaga"] },
    { code: "PT", name: "Portugal", flag: "🇵🇹", region: "Europe", aliases: ["portugal", "portuguese"], cities: ["lisbon", "porto", "braga", "coimbra"] },
    { code: "NL", name: "Netherlands", flag: "🇳🇱", region: "Europe", aliases: ["netherlands", "dutch", "holland"], cities: ["amsterdam", "rotterdam", "the hague", "utrecht", "eindhoven"] },
    { code: "BE", name: "Belgium", flag: "🇧🇪", region: "Europe", aliases: ["belgium", "belgian"], cities: ["brussels", "antwerp", "ghent", "bruges"] },
    { code: "CH", name: "Switzerland", flag: "🇨🇭", region: "Europe", aliases: ["switzerland", "swiss"], cities: ["zurich", "geneva", "basel", "bern", "lausanne"] },
    { code: "AT", name: "Austria", flag: "🇦🇹", region: "Europe", aliases: ["austria", "austrian", "österreich"], cities: ["vienna", "salzburg", "innsbruck", "graz"] },
    { code: "SE", name: "Sweden", flag: "🇸🇪", region: "Europe", aliases: ["sweden", "swedish", "sverige"], cities: ["stockholm", "gothenburg", "malmo"] },
    { code: "NO", name: "Norway", flag: "🇳🇴", region: "Europe", aliases: ["norway", "norwegian", "norge"], cities: ["oslo", "bergen", "trondheim"] },
    { code: "DK", name: "Denmark", flag: "🇩🇰", region: "Europe", aliases: ["denmark", "danish", "danmark"], cities: ["copenhagen", "aarhus", "odense"] },
    { code: "FI", name: "Finland", flag: "🇫🇮", region: "Europe", aliases: ["finland", "finnish", "suomi"], cities: ["helsinki", "tampere", "turku"] },
    { code: "IS", name: "Iceland", flag: "🇮🇸", region: "Europe", aliases: ["iceland", "icelandic"], cities: ["reykjavik"] },
    { code: "PL", name: "Poland", flag: "🇵🇱", region: "Europe", aliases: ["poland", "polish", "polska"], cities: ["warsaw", "krakow", "gdansk", "wroclaw"] },
    { code: "CZ", name: "Czechia", flag: "🇨🇿", region: "Europe", aliases: ["czechia", "czech republic", "czech"], cities: ["prague", "brno", "ostrava"] },
    { code: "HU", name: "Hungary", flag: "🇭🇺", region: "Europe", aliases: ["hungary", "hungarian", "magyar"], cities: ["budapest", "debrecen", "szeged"] },
    { code: "RO", name: "Romania", flag: "🇷🇴", region: "Europe", aliases: ["romania", "romanian"], cities: ["bucharest", "cluj", "timisoara"] },
    { code: "GR", name: "Greece", flag: "🇬🇷", region: "Europe", aliases: ["greece", "greek", "hellas"], cities: ["athens", "thessaloniki", "heraklion"] },
    { code: "UA", name: "Ukraine", flag: "🇺🇦", region: "Europe", aliases: ["ukraine", "ukrainian"], cities: ["kyiv", "kiev", "lviv", "odesa", "kharkiv"] },
    { code: "RU", name: "Russia", flag: "🇷🇺", region: "Europe/Asia", aliases: ["russia", "russian"], cities: ["moscow", "saint petersburg", "st petersburg", "novosibirsk", "kazan"] },
    { code: "TR", name: "Türkiye", flag: "🇹🇷", region: "Europe/Asia", aliases: ["turkey", "türkiye", "turkiye", "turkish"], cities: ["istanbul", "ankara", "izmir", "antalya"] },
    { code: "IL", name: "Israel", flag: "🇮🇱", region: "Middle East", aliases: ["israel", "israeli"], cities: ["tel aviv", "jerusalem", "haifa"] },
    { code: "SA", name: "Saudi Arabia", flag: "🇸🇦", region: "Middle East", aliases: ["saudi arabia", "saudi", "ksa"], cities: ["riyadh", "jeddah", "dammam", "mecca"] },
    { code: "AE", name: "United Arab Emirates", flag: "🇦🇪", region: "Middle East", aliases: ["united arab emirates", "uae", "emirati", "dubai", "abu dhabi"], cities: ["dubai", "abu dhabi", "sharjah"] },
    { code: "QA", name: "Qatar", flag: "🇶🇦", region: "Middle East", aliases: ["qatar", "qatari"], cities: ["doha"] },
    { code: "EG", name: "Egypt", flag: "🇪🇬", region: "Africa", aliases: ["egypt", "egyptian", "misr"], cities: ["cairo", "alexandria", "giza"] },
    { code: "MA", name: "Morocco", flag: "🇲🇦", region: "Africa", aliases: ["morocco", "moroccan"], cities: ["casablanca", "rabat", "marrakesh"] },
    { code: "NG", name: "Nigeria", flag: "🇳🇬", region: "Africa", aliases: ["nigeria", "nigerian", "naija"], cities: ["lagos", "abuja", "kano", "ibadan"] },
    { code: "KE", name: "Kenya", flag: "🇰🇪", region: "Africa", aliases: ["kenya", "kenyan"], cities: ["nairobi", "mombasa", "kisumu"] },
    { code: "ZA", name: "South Africa", flag: "🇿🇦", region: "Africa", aliases: ["south africa", "south african", "rsa"], cities: ["johannesburg", "cape town", "durban", "pretoria"] },
    { code: "GH", name: "Ghana", flag: "🇬🇭", region: "Africa", aliases: ["ghana", "ghanaian"], cities: ["accra", "kumasi"] },
    { code: "ET", name: "Ethiopia", flag: "🇪🇹", region: "Africa", aliases: ["ethiopia", "ethiopian"], cities: ["addis ababa"] },
    { code: "IR", name: "Iran", flag: "🇮🇷", region: "Middle East", aliases: ["iran", "iranian", "persia"], cities: ["tehran", "isfahan", "shiraz", "mashhad"] },
    { code: "IQ", name: "Iraq", flag: "🇮🇶", region: "Middle East", aliases: ["iraq", "iraqi"], cities: ["baghdad", "basra", "erbil"] },
    { code: "KZ", name: "Kazakhstan", flag: "🇰🇿", region: "Central Asia", aliases: ["kazakhstan", "kazakh"], cities: ["almaty", "astana", "nur-sultan"] },
    { code: "UZ", name: "Uzbekistan", flag: "🇺🇿", region: "Central Asia", aliases: ["uzbekistan", "uzbek"], cities: ["tashkent", "samarkand", "bukhara"] },
    { code: "MN", name: "Mongolia", flag: "🇲🇳", region: "East Asia", aliases: ["mongolia", "mongolian"], cities: ["ulaanbaatar"] },
    { code: "BR", name: "Brazil", flag: "🇧🇷", region: "South America", aliases: ["brazil", "brazilian", "brasil"], cities: ["sao paulo", "rio de janeiro", "brasilia", "salvador", "fortaleza"] },
    { code: "MX", name: "Mexico", flag: "🇲🇽", region: "North America", aliases: ["mexico", "mexican", "méxico"], cities: ["mexico city", "guadalajara", "monterrey", "cancun", "puebla"] },
    { code: "AR", name: "Argentina", flag: "🇦🇷", region: "South America", aliases: ["argentina", "argentinian", "argentine"], cities: ["buenos aires", "cordoba", "rosario", "mendoza"] },
    { code: "CL", name: "Chile", flag: "🇨🇱", region: "South America", aliases: ["chile", "chilean"], cities: ["santiago", "valparaiso", "concepcion"] },
    { code: "CO", name: "Colombia", flag: "🇨🇴", region: "South America", aliases: ["colombia", "colombian"], cities: ["bogota", "medellin", "cali", "cartagena"] },
    { code: "PE", name: "Peru", flag: "🇵🇪", region: "South America", aliases: ["peru", "peruvian", "perú"], cities: ["lima", "cusco", "arequipa"] },
    { code: "VE", name: "Venezuela", flag: "🇻🇪", region: "South America", aliases: ["venezuela", "venezuelan"], cities: ["caracas", "maracaibo", "valencia"] },
    { code: "EC", name: "Ecuador", flag: "🇪🇨", region: "South America", aliases: ["ecuador", "ecuadorian"], cities: ["quito", "guayaquil", "cuenca"] },
    { code: "BO", name: "Bolivia", flag: "🇧🇴", region: "South America", aliases: ["bolivia", "bolivian"], cities: ["la paz", "santa cruz", "cochabamba"] },
    { code: "PY", name: "Paraguay", flag: "🇵🇾", region: "South America", aliases: ["paraguay", "paraguayan"], cities: ["asuncion"] },
    { code: "UY", name: "Uruguay", flag: "🇺🇾", region: "South America", aliases: ["uruguay", "uruguayan"], cities: ["montevideo"] },
    { code: "CU", name: "Cuba", flag: "🇨🇺", region: "Caribbean", aliases: ["cuba", "cuban"], cities: ["havana"] },
    { code: "DO", name: "Dominican Republic", flag: "🇩🇴", region: "Caribbean", aliases: ["dominican republic", "dominican"], cities: ["santo domingo", "santiago"] },
    { code: "JM", name: "Jamaica", flag: "🇯🇲", region: "Caribbean", aliases: ["jamaica", "jamaican"], cities: ["kingston", "montego bay"] },
    { code: "TT", name: "Trinidad and Tobago", flag: "🇹🇹", region: "Caribbean", aliases: ["trinidad and tobago", "trinidad", "tobago"], cities: ["port of spain"] },
    { code: "CR", name: "Costa Rica", flag: "🇨🇷", region: "Central America", aliases: ["costa rica", "costa rican"], cities: ["san jose"] },
    { code: "PA", name: "Panama", flag: "🇵🇦", region: "Central America", aliases: ["panama", "panamanian"], cities: ["panama city"] },
    { code: "GT", name: "Guatemala", flag: "🇬🇹", region: "Central America", aliases: ["guatemala", "guatemalan"], cities: ["guatemala city"] },
    { code: "SV", name: "El Salvador", flag: "🇸🇻", region: "Central America", aliases: ["el salvador", "salvadoran"], cities: ["san salvador"] },
    { code: "HN", name: "Honduras", flag: "🇭🇳", region: "Central America", aliases: ["honduras", "honduran"], cities: ["tegucigalpa", "san pedro sula"] },
    { code: "NI", name: "Nicaragua", flag: "🇳🇮", region: "Central America", aliases: ["nicaragua", "nicaraguan"], cities: ["managua"] }
  ];

  const OTHER = {
    code: "OTHER", name: "Other countries", flag: "🌍", region: "Worldwide",
    aliases: [], cities: [], isCatchAll: true
  };

  const BY_CODE = Object.create(null);
  COUNTRIES.forEach(function (country) {
    country.aliases = country.aliases || [];
    country.cities = country.cities || [];
    BY_CODE[country.code] = country;
  });
  BY_CODE.OTHER = OTHER;

  const DEFAULT_BLOCKED = COUNTRIES.filter(function (c) { return c.defaultBlocked; }).map(function (c) { return c.code; });
  const DEFAULT_ALLOWED = COUNTRIES.filter(function (c) { return c.defaultAllowed; }).map(function (c) { return c.code; });

  function get(code) {
    if (!code) return null;
    return BY_CODE[String(code).toUpperCase()] || null;
  }

  function name(code) {
    const c = get(code);
    return c ? c.name : String(code || "").toUpperCase();
  }

  function flag(code) {
    const c = get(code);
    if (c) return c.flag;
    const cc = String(code || "").toUpperCase();
    if (!/^[A-Z]{2}$/.test(cc)) return "🏳️";
    return String.fromCodePoint(0x1F1E6 + cc.charCodeAt(0) - 65, 0x1F1E6 + cc.charCodeAt(1) - 65);
  }

  function isKnown(code) {
    return !!get(code);
  }

  return {
    COUNTRIES: COUNTRIES,
    OTHER: OTHER,
    BY_CODE: BY_CODE,
    DEFAULT_BLOCKED: DEFAULT_BLOCKED,
    DEFAULT_ALLOWED: DEFAULT_ALLOWED,
    get: get,
    name: name,
    flag: flag,
    isKnown: isKnown
  };
});
