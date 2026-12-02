//! Devanagari to everyday Hinglish ("tera naam", not "terā nāma"): letters by rule, the silent
//! inherent "a" dropped at word ends and between syllables, common words as people spell them.

/// Hindi or Punjabi letters (Devanagari or Gurmukhi) make up at least half the line's letters.
/// LRCLIB has Punjabi songs in Gurmukhi (owner, Nov 24 2026: Dil Nu by AP Dhillon stayed in
/// Gurmukhi whatever was picked: only Devanagari was converted).
pub fn is_indic(s: &str) -> bool {
    let (mut ours, mut letters) = (0, 0);
    for c in s.chars() {
        if c.is_alphabetic() {
            letters += 1;
            if ('\u{0900}'..='\u{097F}').contains(&c) || ('\u{0A00}'..='\u{0A7F}').contains(&c) {
                ours += 1;
            }
        }
    }
    letters > 0 && ours * 2 >= letters
}

fn gurmukhi_consonant(c: char) -> bool {
    ('\u{0A15}'..='\u{0A39}').contains(&c) || ('\u{0A59}'..='\u{0A5E}').contains(&c)
}

/// Gurmukhi written in Devanagari (Hindi script). The two blocks share one layout (U+0A15 ਕ is
/// U+0915 क plus 0x100); Gurmukhi's own marks: tippi (ੰ) is the nasal ं, addak (ੱ) doubles the
/// next consonant, and the vowel bearers ੲ / ੳ with their sign are one Devanagari vowel.
/// Devanagari and everything else pass unchanged.
pub fn to_devanagari(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut it = s.chars().peekable();
    while let Some(c) = it.next() {
        match c {
            '\u{0A70}' => out.push('ं'),
            '\u{0A71}' => {
                // An aspirate is doubled by its plain letter: ਪੁੱਛ is पुच्छ, not पुछ्छ.
                if let Some(&n) = it.peek().filter(|n| gurmukhi_consonant(**n)) {
                    let d = char::from_u32(n as u32 - 0x100).unwrap_or(n);
                    out.push(match d {
                        'ख' => 'क', 'घ' => 'ग', 'छ' => 'च', 'झ' => 'ज', 'ठ' => 'ट', 'ढ' => 'ड', 'थ' => 'त', 'ध' => 'द', 'फ' => 'प', 'भ' => 'ब',
                        x => x,
                    });
                    out.push('्');
                }
            }
            '\u{0A72}' => {
                let v = match it.peek() {
                    Some('\u{0A40}') => 'ई',
                    Some('\u{0A47}') => 'ए',
                    Some('\u{0A48}') => 'ऐ',
                    Some('\u{0A3F}') => 'इ',
                    _ => {
                        out.push('इ');
                        continue;
                    }
                };
                it.next();
                out.push(v);
            }
            '\u{0A73}' => {
                let v = match it.peek() {
                    Some('\u{0A41}') => 'उ',
                    Some('\u{0A42}') => 'ऊ',
                    Some('\u{0A4B}') => 'ओ',
                    _ => {
                        out.push('उ');
                        continue;
                    }
                };
                it.next();
                out.push(v);
            }
            '\u{0A75}' => out.push_str("्य"),
            '\u{0A51}' => {}
            c if ('\u{0A01}'..='\u{0A6F}').contains(&c) => out.push(char::from_u32(c as u32 - 0x100).unwrap_or(c)),
            c => out.push(c),
        }
    }
    out
}

pub fn is_devanagari(s: &str) -> bool {
    let (mut deva, mut letters) = (0, 0);
    for c in s.chars() {
        if c.is_alphabetic() {
            letters += 1;
            if ('\u{0900}'..='\u{097F}').contains(&c) {
                deva += 1;
            }
        }
    }
    letters > 0 && deva * 2 >= letters
}

fn consonant(c: char) -> Option<&'static str> {
    Some(match c {
        'क' => "k", 'ख' => "kh", 'ग' => "g", 'घ' => "gh", 'ङ' => "n",
        'च' => "ch", 'छ' => "chh", 'ज' => "j", 'झ' => "jh", 'ञ' => "n",
        'ट' => "t", 'ठ' => "th", 'ड' => "d", 'ढ' => "dh", 'ण' => "n",
        'त' => "t", 'थ' => "th", 'द' => "d", 'ध' => "dh", 'न' => "n",
        'प' => "p", 'फ' => "ph", 'ब' => "b", 'भ' => "bh", 'म' => "m",
        'य' => "y", 'र' => "r", 'ल' => "l", 'व' => "v", 'श' => "sh",
        'ष' => "sh", 'स' => "s", 'ह' => "h", 'ळ' => "l",
        '\u{0958}' => "q", '\u{0959}' => "kh", '\u{095A}' => "gh", '\u{095B}' => "z", '\u{095C}' => "d", '\u{095D}' => "rh", '\u{095E}' => "f", '\u{095F}' => "y",
        _ => return None,
    })
}

fn with_nukta(c: char) -> Option<&'static str> {
    Some(match c {
        'क' => "q", 'ख' => "kh", 'ग' => "gh", 'ज' => "z", 'ड' => "d", 'ढ' => "rh", 'फ' => "f", 'य' => "y",
        _ => return None,
    })
}

fn vowel(c: char) -> Option<&'static str> {
    Some(match c {
        'अ' => "a", 'आ' => "aa", 'इ' => "i", 'ई' => "ee", 'उ' => "u", 'ऊ' => "oo", 'ऋ' => "ri",
        'ए' => "e", 'ऐ' => "ai", 'ओ' => "o", 'औ' => "au", 'ऑ' => "o", 'ऍ' => "e",
        _ => return None,
    })
}

fn sign(c: char) -> Option<&'static str> {
    Some(match c {
        'ा' => "aa", 'ि' => "i", 'ी' => "ee", 'ु' => "u", 'ू' => "oo", 'ृ' => "ri",
        'े' => "e", 'ै' => "ai", 'ो' => "o", 'ौ' => "au", 'ॉ' => "o", 'ॅ' => "e",
        _ => return None,
    })
}

const VIRAMA: char = '्';
const NUKTA: char = '़';

/// Words people spell one way whatever the letters say.
fn common(word: &str) -> Option<&'static str> {
    Some(match word {
        "है" => "hai", "हैं" => "hain", "में" => "mein", "मैं" => "main", "यह" => "yeh", "वह" => "woh",
        "नहीं" => "nahi", "नही" => "nahi", "क्या" => "kya", "प्यार" => "pyaar", "दिल" => "dil", "तू" => "tu",
        "तेरा" => "tera", "तेरी" => "teri", "तेरे" => "tere", "मेरा" => "mera", "मेरी" => "meri", "मेरे" => "mere",
        "कि" => "ki", "की" => "ki", "जो" => "jo", "तो" => "toh", "हो" => "ho", "था" => "tha", "थी" => "thi",
        "ये" => "ye", "वो" => "woh", "मुझे" => "mujhe", "तुझे" => "tujhe", "हम" => "hum", "तुम" => "tum",
        "और" => "aur", "भी" => "bhi", "ही" => "hi", "सा" => "sa", "से" => "se", "के" => "ke", "का" => "ka",
        "को" => "ko", "पर" => "par", "जब" => "jab", "तब" => "tab", "अब" => "ab", "सब" => "sab", "कब" => "kab",
        "रहा" => "raha", "रही" => "rahi", "रहे" => "rahe", "कहाँ" => "kahaan", "यहाँ" => "yahaan", "वहाँ" => "wahaan",
        // Punjabi (Gurmukhi lyrics arrive here in Devanagari), as people type it.
        "नूं" => "nu", "तूं" => "tu", "मैनूं" => "mainu", "तैनूं" => "tainu", "सानूं" => "saanu", "तुहानूं" => "tuhanu",
        "वी" => "vi", "किउं" => "kyun", "नाल" => "naal", "विच" => "vich", "हुण" => "hun", "ऐ" => "ae",
        _ => return None,
    })
}

#[derive(Debug)]
struct Syl {
    cons: String,      // consonant cluster ("pr", "k", or "" for a bare vowel)
    vowel: String,     // written vowel, or "a" for the inherent one
    inherent: bool,    // the vowel is the unwritten "a"
    nasal: &'static str,
}

fn word(w: &str) -> String {
    if let Some(c) = common(w) {
        return c.to_owned();
    }
    let chars: Vec<char> = w.chars().collect();
    let mut syls: Vec<Syl> = Vec::new();
    let mut i = 0;
    let mut out_extra = String::new();
    while i < chars.len() {
        let c = chars[i];
        if let Some(v) = vowel(c) {
            syls.push(Syl { cons: String::new(), vowel: v.into(), inherent: false, nasal: "" });
            i += 1;
        } else if consonant(c).is_some() {
            // A cluster: consonant (+ nukta) (+ virama consonant ...)
            let mut cons = String::new();
            loop {
                let base = chars[i];
                let mut roman = consonant(base).unwrap_or("");
                i += 1;
                if i < chars.len() && chars[i] == NUKTA {
                    roman = with_nukta(base).unwrap_or(roman);
                    i += 1;
                }
                cons.push_str(roman);
                if i + 1 < chars.len() && chars[i] == VIRAMA && consonant(chars[i + 1]).is_some() {
                    i += 1;
                    continue;
                }
                break;
            }
            if i < chars.len() && chars[i] == VIRAMA {
                i += 1;
                syls.push(Syl { cons, vowel: String::new(), inherent: false, nasal: "" });
            } else if i < chars.len() && sign(chars[i]).is_some() {
                syls.push(Syl { cons, vowel: sign(chars[i]).unwrap().into(), inherent: false, nasal: "" });
                i += 1;
            } else {
                syls.push(Syl { cons, vowel: "a".into(), inherent: true, nasal: "" });
            }
        } else if c == 'ं' || c == 'ँ' {
            if let Some(last) = syls.last_mut() {
                last.nasal = "n";
            }
            i += 1;
        } else if c == 'ः' {
            if let Some(last) = syls.last_mut() {
                last.nasal = "h";
            }
            i += 1;
        } else {
            out_extra.push(c);
            i += 1;
        }
    }
    // The silent inherent "a": at the end of a word of more than one syllable, and in the middle
    // between a sounded syllable and one with a written vowel ("kal-ya-nee" stays, "sam-jha" -> "samjha").
    let n = syls.len();
    if n > 1 && syls[n - 1].inherent && syls[n - 1].nasal.is_empty() {
        syls[n - 1].vowel.clear();
    }
    for k in 1..n.saturating_sub(1) {
        if syls[k].inherent && syls[k].nasal.is_empty() && !syls[k - 1].vowel.is_empty() && !syls[k + 1].cons.is_empty() && !syls[k + 1].vowel.is_empty() {
            syls[k].vowel.clear();
        }
    }
    let mut s: String = syls.iter().map(|x| format!("{}{}{}", x.cons, x.vowel, x.nasal)).collect();
    // As people type it: a long vowel at the very end is written short ("teraa" -> "tera").
    for (long, short) in [("aa", "a"), ("ee", "i"), ("oo", "u")] {
        if s.len() > long.len() + 1 && s.ends_with(long) {
            s.truncate(s.len() - long.len());
            s.push_str(short);
        }
    }
    s + &out_extra
}

/// A doubled "ch" ending a word is written once ("sach", "puchh"); inside a word it stays
/// ("bachcha").
fn tidy(w: String) -> String {
    for (long, short) in [("chchh", "chh"), ("chch", "ch")] {
        if let Some(stem) = w.strip_suffix(long) {
            return format!("{stem}{short}");
        }
    }
    w
}

/// A whole line: words converted, everything else (spaces, punctuation, Latin) kept.
pub fn line(text: &str) -> String {
    let text = &to_devanagari(text);
    let mut out = String::new();
    let mut cur = String::new();
    for c in text.chars() {
        let deva = ('\u{0900}'..='\u{097F}').contains(&c) && c != '।' && c != '॥';
        if deva {
            cur.push(c);
        } else {
            if !cur.is_empty() {
                out.push_str(&tidy(word(&cur)));
                cur.clear();
            }
            out.push(match c { '।' | '॥' => '.', x => x });
        }
    }
    if !cur.is_empty() {
        out.push_str(&tidy(word(&cur)));
    }
    // Capital at the start of the line, as lyrics are written.
    let mut chars = out.chars();
    match chars.next() {
        Some(f) => f.to_uppercase().collect::<String>() + chars.as_str(),
        None => out,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn everyday_spelling() {
        assert_eq!(line("तुम ही हो"), "Tum hi ho");
        assert_eq!(line("मेरा नाम"), "Mera naam");
        assert_eq!(line("दिल है"), "Dil hai");
        assert_eq!(line("समझा"), "Samjha");
        assert_eq!(line("कल"), "Kal");
        assert_eq!(line("प्यार में"), "Pyaar mein");
        assert_eq!(line("चाँद"), "Chaand");
        // A real caption line (Zaalima, YouTube's Hindi captions).
        assert_eq!(line("जो तेरी खातिर तड़पे पहले से ही क्या उसे तड़पाना ओ जालिमा"), "Jo teri khaatir tadpe pahle se hi kya use tadpaana o jaalima");
        assert!(is_devanagari("तुम ही हो"));
        assert!(!is_devanagari("Tum hi ho"));
    }

    #[test]
    fn punjabi_in_gurmukhi() {
        // LRCLIB's Dil Nu (AP Dhillon) is in Gurmukhi.
        let l = "ਕੋਲ਼ ਹੀ ਐ ਤੂੰ, ਤਾਂ ਵੀ ਲੱਗੇ ਮੈਨੂੰ ਦੂਰ";
        assert!(is_indic(l));
        assert!(!is_devanagari(l));
        assert_eq!(to_devanagari("ਦਿਲ ਨੂੰ"), "दिल नूं");
        assert_eq!(to_devanagari("ਲੱਗੇ"), "लग्गे");
        assert_eq!(to_devanagari("ਪੁੱਛ ਸੱਚ"), "पुच्छ सच्च");
        assert_eq!(line("ਪੁੱਛ ਕੇ ਤੂੰ ਦੱਸ ਸੱਚ ਮੇਰੇ ਦਿਲ ਨੂੰ"), "Puchh ke tu dass sach mere dil nu");
        assert_eq!(line("बच्चा"), "Bachcha");
        assert_eq!(to_devanagari("ਇਹ ੲਿਹ ੳੁਹ"), "इह इह उह");
        assert_eq!(to_devanagari("ਜ਼ਰਾ ਖ਼ਬਰ ਫ਼ਿਕਰ"), "ज़रा ख़बर फ़िकर");
        assert_eq!(line("ਦਿਲ ਨੂੰ"), line("दिल नूं"));
        assert!(line(l).is_ascii(), "{}", line(l));
        assert_eq!(line(l), "Kol hi ae tu, taan vi lagge mainu door");
        // Devanagari and Latin pass unchanged.
        assert_eq!(to_devanagari("तुम ही हो, Tum"), "तुम ही हो, Tum");
    }
}
