import df3 from './3';
import df5 from './5';
import df6 from './6';
import dfC5 from './c5';
import dfE0 from './e0';
import dfE1 from './e1';
import df2and4 from './2and4';
import logger from '../utils/logger';

const ruu_vi = "ruu.vi/#"
function decoder(data) {
    try {
        var companyIndex = data.indexOf("FF9904");
        if (companyIndex === -1) {
            let asStr = String.fromCharCode(...hexToBytes(data))
            let ruuViIndex = asStr.indexOf(ruu_vi)
            if (ruuViIndex !== -1) {
                let pl = asStr.substring(ruuViIndex + ruu_vi.length, asStr.length)
                let buf = base64ToHex(pl)
                if (buf) {
                    let bytes = hexToBytes(buf)
                    if (bytes[0] === 2 || bytes[0] === 4) {
                        return df2and4.parse(bytes)
                    }
                }
            }
            return null;
        }
        var rData = data.substring(companyIndex + 2, data.length);
        switch (rData.substring(4, 6)) {
            case "03":
                return df3.parse(rData)
            case "05":
                return df5.parse(hexToBytes(rData))
            case "06":
                return df6.parse(hexToBytes(rData))
            case "C5":
                return dfC5.parse(hexToBytes(rData))
            case "E0":
                return dfE0.parse(hexToBytes(data))
            case "E1":
                return dfE1.parse(hexToBytes(data))
            default:
                logger.warn("Unknown data format", rData.substring(4, 6))
                return null;
        }
    } catch (error) {
        logger.error("parse error", error)
        return null;
    }
}

function base64ToHex(base64) {
    let raw = '';
    let result = '';
    const base64Chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    for (let i = 0; i < base64.length; i++) {
        const char = base64.charAt(i);
        const index = base64Chars.indexOf(char);
        if (index === -1) {
            return ''
        }
        const bits = index.toString(2).padStart(6, '0');
        raw += bits;
    }
    for (let i = 0; i < raw.length; i += 4) {
        const chunk = raw.substr(i, 4);
        const hex = parseInt(chunk, 2).toString(16);
        result += hex;
    }
    return result;
}

// A history page contains tens of thousands of bytes. Decode the two digits
// directly, without allocating a substring and calling parseInt for each byte.
const hexDigits = new Int8Array(128).fill(-1);
for (let i = 0; i < 16; i++) {
    hexDigits[i.toString(16).charCodeAt(0)] = i;
    hexDigits[i.toString(16).toUpperCase().charCodeAt(0)] = i;
}

function hexToBytes(hex) {
    const bytes = new Array(Math.ceil(hex.length / 2));
    for (let i = 0; i < hex.length; i += 2) {
        const high = hexDigits[hex.charCodeAt(i)];
        const low = hexDigits[hex.charCodeAt(i + 1)];
        // Preserve the decoder's handling of malformed and odd-length packets.
        bytes[i / 2] = high >= 0 && low >= 0 ? (high << 4) | low : parseInt(hex.slice(i, i + 2), 16);
    }
    return bytes;
}

export default decoder
