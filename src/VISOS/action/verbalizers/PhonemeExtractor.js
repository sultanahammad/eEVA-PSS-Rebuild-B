import {doubleMetaphone} from "double-metaphone";
import WinkTokenizer from "wink-tokenizer";

class PhonemeExtractor {
    constructor() {
        this.tokenizer = WinkTokenizer();
    }

    extractPhonemes(text) {
        const tokens = this.tokenizer.tokenize(text);
        const phonemes = [];

        tokens.forEach((token, index) => {
            // Check if token is punctuation or space
            if (token.tag === 'punctuation' || token.tag === 'space') {
                phonemes.push(this.getPauseForChar(token.value));
            } else if (token.tag === 'word') {
                // Get phonetic representation (returns array [primary, secondary])
                const phoneticRepresentations = doubleMetaphone(token.value);
                // Use primary representation (first element)
                phoneticRepresentations[0].split('').forEach(phoneme => phonemes.push(phoneme));
            }

            // Add a pause if the token is not the last one
            if (index < tokens.length - 1) {
                phonemes.push(this.getPauseForChar(' '));
            }
        });
        console.log(phonemes);
        return phonemes;
    }

    getPauseForChar(char) {
        switch (char) {
            case ' ':
                return 'PAUSE_500'; // 500ms pause for space
            case ',':
                return 'PAUSE_300'; // 300ms pause for comma
            case '.':
            case '!':
            case '?':
                return 'PAUSE_700'; // 700ms pause for sentence end
            default:
                return 'PAUSE_100'; // 100ms for regular characters
        }
    }
}

export default PhonemeExtractor;
