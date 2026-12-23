// The .7z reader (sevenzip.ts) against small archives made once with 7-Zip (no file times: -mtm=off)
// from invented data (a paragraph written for the purpose, a repeating pattern, pseudo-random bytes,
// made-up x86-like bytes, a ramp of 16-bit values). The archives are embedded as base64, so the tests
// need neither 7-Zip nor any file.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SevenZipLimitError,
  checkedWork,
  list7z,
  sevenZipHasTimes,
  unpack7zEach,
  unpack7zEntries,
  unpack7zEntry,
  SevenZipError,
} from "../sevenzip.ts";

const SOURCES: Record<string, string> = {
  "text.txt":
    "VGhlIGxpZ2h0aG91c2Uga2VlcGVyIGNvdW50ZWQgdGhlIGJvYXRzIHR3aWNlIGVhY2ggZXZlbmluZywgb25jZSBieSBsYW50ZXJu" +
    "IGFuZCBvbmNlIGJ5IG1lbW9yeS4KT24gdGhlIG5pbnRoIG5pZ2h0IHRoZSB0d28gY291bnRzIGRpZCBub3QgYWdyZWUsIGFuZCBo" +
    "ZSB3cm90ZSBib3RoIG51bWJlcnMgaW4gdGhlIGxlZGdlci4KQSBsZWRnZXIsIGhlIHNhaWQsIGlzIGEgcGxhY2UgZm9yIHdoYXQg" +
    "aGFwcGVuZWQgYW5kIGFsc28gZm9yIHdoYXQgd2FzIGV4cGVjdGVkIHRvIGhhcHBlbi4KVGhlIGJvYXRzIGNhbWUgYmFjayBpbiB0" +
    "aGUgbW9ybmluZzogc2V2ZW4gYnkgbGFudGVybiwgc2V2ZW4gYnkgbWVtb3J5LCBhbmQgb25lIHRoYXQgbm9ib2R5IGhhZCBjb3Vu" +
    "dGVkLgpUSEUgTElHSFRIT1VTRSBLRUVQRVIgQ09VTlRFRCBUSEUgQk9BVFMgVFdJQ0UgRUFDSCBFVkVOSU5HLCBPTkNFIEJZIExB" +
    "TlRFUk4gQU5EIE9OQ0UgQlkgTUVNT1JZLgpPTiBUSEUgTklOVEggTklHSFQgVEhFIFRXTyBDT1VOVFMgRElEIE5PVCBBR1JFRSwg" +
    "QU5EIEhFIFdST1RFIEJPVEggTlVNQkVSUyBJTiBUSEUgTEVER0VSLgpBIExFREdFUiwgSEUgU0FJRCwgSVMgQSBQTEFDRSBGT1Ig" +
    "V0hBVCBIQVBQRU5FRCBBTkQgQUxTTyBGT1IgV0hBVCBXQVMgRVhQRUNURUQgVE8gSEFQUEVOLgpUSEUgQk9BVFMgQ0FNRSBCQUNL" +
    "IElOIFRIRSBNT1JOSU5HOiBTRVZFTiBCWSBMQU5URVJOLCBTRVZFTiBCWSBNRU1PUlksIEFORCBPTkUgVEhBVCBOT0JPRFkgSEFE" +
    "IENPVU5URUQuClRoZSBsaWdodGhvdXNlIGtlZXBlciBjb3VudGVkIHRoZSBib2F0cyB0d2ljZSBlYWNoIGV2ZW5pbmcsIG9uY2Ug" +
    "YnkgbGFudGVybiBhbmQgb25jZSBieSBtZW1vcnkuCk9uIHRoZSBuaW50aCBuaWdodCB0aGUgdHdvIGNvdW50cyBkaWQgbm90IGFn" +
    "cmVlLCBhbmQgaGUgd3JvdGUgYm90aCBudW1iZXJzIGluIHRoZSBsZWRnZXIuCkEgbGVkZ2VyLCBoZSBzYWlkLCBpcyBhIHBsYWNl" +
    "IGZvciB3aGF0IGhhcHBlbmVkIGFuZCBhbHNvIGZvciB3aGF0IHdhcyBleHBlY3RlZCB0byBoYXBwZW4uClRoZSBib2F0cyBjYW1l" +
    "IGJhY2sgaW4gdGhlIG1vcm5pbmc6IHNldmVuIGJ5IGxhbnRlcm4sIHNldmVuIGJ5IG1lbW9yeSwgYW5kIG9uZSB0aGF0IG5vYm9k" +
    "eSBoYWQgY291bnRlZC4K",
  "pattern.bin":
    "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8gISIjJAABAgMEBQYHCAkKCwwNDg8QERITFBUWFxgZGhgfHh0cIyIhICcD" +
    "AgEABwYFBAsKCQgPDg0MExIREBcWFRQbGhkYHx4dHCMiISAnAwIBAAcGBQQLCgkIDw4NDBMXFBUSExARHh8cHRobGBkmJyQlIgYH" +
    "BAUCAwABDg8MDQoLCAkWFxQVEhMQER4fHB0aGxgZJickJSIGBwQFAgMADgEAAwIFBAcGGRgbGh0cHx4REBMSFRQXFikoKyotCQgL" +
    "Cg0MDw4BAAMCBQQHBhkYGxodHB8eERATEhUUFxYpKC4vKAwNDg8ICQoLBAUGBwABAgMcHR4fGBkaGxQVFhcQERITLC0uLygMDQ4P" +
    "CAkKCwQFBgcAAQIDHB0eHxgZGhsXFhUUExIREC8uLSwrDw4NDAsKCQgHBgUEAwIBAB8eHRwbGhkYFxYVFBMSERAvLi0sKw8ODQwL" +
    "CgkIBwYFBAMCHB0CAwABBgcEBQoLCAkODwwNMjMwMTYSExARFhcUFRobGBkeHxwdAgMAAQYHBAUKCwgJDg8MDTIzMDE2EhMQEREQ" +
    "ExIdHB8eGRgbGgUEBwYBAAMCDQwPDgkICwo1NDc2MRUUFxYREBMSHRwfHhkYGxoFBAcGAQADAg0MDw4JCAsHODk6OzwYGRobHB0e" +
    "HxAREhMUFRYXCAkKCwwNDg8AAQIDBAUGBzg5Ojs8GBkaGxwdHh8QERITFBUWFwgJCgsMDg0MAwIBAAcGBQQ7Ojk4PxsaGRgfHh0c" +
    "ExIREBcWFRQLCgkIDw4NDAMCAQAHBgUEOzo5OD8bGhkYHx4dHBMSERUSExARDg8MDQoLCAkGBwQFAgMAAT4/PD06Hh8cHRobGBkW" +
    "FxQVEhMQEQ4PDA0KCwgJBgcEBQIDAAE+Pzw9Oh4gIyIlJCcmKSgrKi0sLy4xMDMyNTQ3Njk4Ozo9PD8+AQADAgUhICMiJSQnJiko" +
    "KyotLC8uMTAzMjU0NzY5ODs6ODk6OwQFBgcAJCUmJyAhIiMsLS4vKCkqKzQ1NjcwMTIzPD0+Pzg5OjsEBQYHACQlJicgISIjLC0u" +
    "LygpKis0NTU0MzIxMD8+PTw7Ojk4BwYFBAMnJiUkIyIhIC8uLSwrKikoNzY1NDMyMTA/Pj08Ozo5OAcGBQQDJyYlJCMiISAiIyAh" +
    "JickJTo7ODk+Pzw9MjMwMTY3NDUKCwgJDiorKCkuLywtIiMgISYnJCU6Ozg5Pj88PTIzMDE2NzQ1CgsIDgktLC8uKSgrKiUkJyYh" +
    "ICMiPTw/Pjk4Ozo1NDc2MTAzMg0MDw4JLSwvLikoKyolJCcmISAjIj08Pz45ODs6NSkqKywtLi8QERITFDAxMjM0NTY3ODk6Ozw9" +
    "Pj8gISIjJCUmJygpKissLS4vEBESExQwMTIzNDU2Nzg5Ojs8PT48IyIhICcmJSQrKikoLy4tLBMSERAXMzIxMDc2NTQ7Ojk4Pz49" +
    "PCMiISAnJiUkKyopKC8uLSwTEhEQFzMyMTA3MzAxPj88PTo7ODkmJyQlIiMgIS4vLC0qKygpFhcUFRI2NzQ1MjMwMT4/PD06Ozg5" +
    "JickJSIjICEuLywtKisoKRkYGxodOTg7Oj08Pz4xMDMyNTQ3NikoKyotLC8uISAjIiUkJyYZGBsaHTk4Ozo9PD8+MTAzMjU0NzYp" +
    "KCsqLSwqKyQlJicgISIjHB0eHxg8PT4/ODk6OzQ1NjcwMTIzLC0uLygpKiskJSYnICEiIxwdHh8YPD0+Pzg5Ojs0NTY3MzIxMC8u" +
    "LSwrKikoJyYlJCMiISAfHh0cGz8+PTw7Ojk4NzY1NDMyMTAvLi0sKyopKCcmJSQjIiEgHx4dHBs/PkBBRkdERUpLSElOT0xNUlNQ" +
    "UVZXVFVaW1hZXl9cXWJjYGFmQkNAQUZHREVKS0hJTk9MTVJTUFFWV1RVWltYWV5YW1plZGdmYUVER0ZBQENCTUxPTklIS0pVVFdW",
  "random.bin":
    "CwmO7EwWT1JlkJaQWnqy/srfPEXOqkyWxn+U+YdiXdRaqJW9EEjNVyXXNVy44wFnqO6OZzD+iwhMf+A28FiJxO+pgLNhEjF8SI0a" +
    "F01CIBD4XD+3IQF4Ga4tUa65K6fxl/eN/1IAKXoV37xFkSFpcyx7oU2wgCsuOx4c7qHF96fcmfJlg+0Cqop5ImSS7+arKcmS1UgG" +
    "XP+/tgK2umuvJirGxIelWjcx1co5I7zLCdwwswn3IR0LanfUMbSjG+03c+sbYXZVJ1nn0otFdHkv1IfSbspvkx7/HqqlAfSs6k33" +
    "LDt45mqUzq2fjP/9HzJhd2kE+CcCpOaMHFYehAujYh8F6JxZ/BNcb/TDqmPqcHDaZvoIJm1JjHE1bSavCxEDJ8AXaG7kyOhmfcUj" +
    "QcDlgIGeiIngonowmi3+VQA7iFoq1czQNUhnberHxk3Wh7fdsCYfIFZ7ln7QUV8/dPT1N9SXGO1Z8t4iIr6qpafjnph8ZAn/ms/P" +
    "RrurHdts0rzudZek/rAoJAeCFg50xXCqig==",
  "x86.bin":
    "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",
  "wave.bin":
    "AwEGAgkDDAQPBRIGFQcYCBsJHgohCyQMJw0qDi0PMBA0ETgSPBNAFEQVSBZMF1AYVBlYGlwbYBxkHWgebB9wIHUheiJ/I4QkiSWO" +
    "JpMnmCidKaIqpyusLLEtti67L8AwxjHMMtIz2DTeNeQ26jfwOPY5/DoCPAg9Dj4UPxpAIEEjQiZDKUQsRS9GMkc1SDhJO0o+S0FM" +
    "RE1HTkpPTVBQUVRSWFNcVGBVZFZoV2xYcFl0WnhbfFyAXYReiF+MYJBhlWKaY59kpGWpZq5ns2i4ab1qwmvHbMxt0W7Wb9tw4HHm" +
    "cuxz8nT4df52BHgKeRB6FnscfCJ9KH4ufzSAOoFAgkODRoRJhUyGT4dSiFWJWIpbi16MYY1kjmePapBtkXCSdJN4lHyVgJaEl4iY" +
    "jJmQmpSbmJycnaCepJ+ooKyhsKK1o7qkv6XEpsmnzqjTqdiq3avirOet7K7xr/aw+7EAswa0DLUSthi3HrgkuSq6MLs2vDy9Qr5I" +
    "v07AVMFawmDDY8RmxWnGbMdvyHLJdcp4y3vMfs2BzoTPh9CK0Y3SkNOU1JjVnNag16TYqNms2rDbtNy43bzewN/E4MjhzOLQ49Xk" +
    "2uXf5uTn6eju6fPq+Ov97ALuB+8M8BHxFvIb8yD0JvUs9jL3OPg++UT6SvtQ/Fb9XP5i/2gAbgF0AnoDgASDBYYGiQeMCI8JkgqV" +
    "C5gMmw2eDqEPpBCnEaoSrROwFLQVuBa8F8AYxBnIGswb0BzUHdge3B/gIOQh6CLsI/Ak9SX6Jv8nBCkJKg4rEywYLR0uIi8nMCwx" +
    "MTI2Mzs0QDVGNkw3UjhYOV46ZDtqPHA9dj58P4JAiEGOQpRDmkSgRaNGpkepSKxJr0qyS7VMuE27Tr5PwVDEUcdSylPNVNBV1FbY" +
    "V9xY4FnkWuhb7FzwXfRe+F/8YABiBGMIZAxlEGYVZxpoH2kkailrLmwzbThuPW9CcEdxTHJRc1Z0W3VgdmZ3bHhyeXh6fnuEfIp9" +
    "kH6Wf5yAooGogq6DtIS6hcCGw4fGiMmJzIrPi9KM1Y3YjtuP3pDhkeSS55PqlO2V8JY=",
  "Ünïcødé – 日本語.txt": "bmFtZXMgYXJlIHN0b3JlZCBhcyBVVEYtMTYK",
  "sub/inner.txt": "YSBmaWxlIGluc2lkZSBhIGZvbGRlcgo=",
};

const ARCHIVES: Record<string, string> = {
  "lzma-1":
    "N3q8ryccAATU9dcx4QEAAAAAAABOAAAAAAAAACC6BBAAKhoIogL7+e+MCHa2u8GoXxkofHNqpFBR1Od9/v+bQ+7rSEZ+NOw2cKFP" +
    "NzmPgHgRlkMIVfOb85VXd49XvNI9HJJzrdk9rwb+qYOWPiHw7fn7EWc7IXOM7X+s2y+2wurAZGVx50fbwJrkPqTeVz2KJV71as2h" +
    "fy13+GaaPZLiff2d5QqYESjzzLtWkSXENb4KXSeZZeX0QxzcMDJ5Gg8tyfpf92c39a2kN4OodhpkKxiHSWMwUAOx1osVYienyF/n" +
    "b8SxEKID+ORigW1UUmYBBiWXKnoPrVJ6D0iNKIPWZ8ZiQv+qu9Zo5EE0Ka9/QiYqr0grz2LLgcaJk5e4JP6d4orczSy88kKTGfiF" +
    "LGRVUc5gnwfQ6qujYHOD72r+aeS+roXNwvqmudXkCJyjkq4LGEMxivAbU6nni3FCisLht9XFczb232v5a8kZXDvUqWW+Ch5hNIFv" +
    "dhjuFXriPY5QGJ38uvUWGhVTs/dDXr7ACQXVwbjsXEnWQgau+orxvWJvJOCPcsM4U/Dgf1W5KHANfcRJyK2GT5PyY6f/4ZoX/fUx" +
    "Jyx/0WPuE0HpEKvd0qQATTuebTQLUJn1EkKiUS1IiU27eo1FzI3jk0h/ENh+LLNLOxEMOqivYMece3nT/gAAAQQGAAEJgeEABwsB" +
    "AAEjAwEBBV0AEAAADIR0AAgKAYeDD94AAAUBGQQAAAAAERMAdABlAHgAdAAuAHQAeAB0AAAAGQAVBgEAIAAAAAAA",
  "lzma-5":
    "N3q8ryccAASV0XPU2AEAAAAAAABOAAAAAAAAAJL6LyUAKhoIogL7+e+MCHa2u8GoXxkofHNqpFBR1Od9/v+bQ+7rSEZ+NOw2cKFP" +
    "NzmPgHgRlkMIVfOb85VXd8ESSWBFaL+qTT9SlecC7vuUk+nxHKBI0fdAKkHF0ZsP79jZAYOy8AcG9x3UGYEF6NDeHjvGifpp7aMG" +
    "o7vob55dadmdFJAA/xjPyIykybHSam7wTj7YZ4arXpn5aauDYxnPLLUNYkWeCN/720QACH3ZzYEVMnbMKG4mFv9/W/BzAcEbKwU5" +
    "9cc0xYkTu2UWYKlRyNWqsRqyGu9yKFMEka/T4gj8FbCSqglNaCv7UEHGBc/eKxjTVLjlanzuJphtmpcAR+QlqsEgvInD0Nz3/wfJ" +
    "EiuRH/8dpd4t4HvXbyWyCMvd0gRW+0gN1CGg63RyqUGQGBvEl/Z60VJrQIKjJ+DDK+G0H/PESFxEKD/dmwwBZkOAfTjjP2MVnZLk" +
    "C3eFUbWMfP1zYWm3wkmdfb8g3GEIcvWlzJvov1i30YwU9nSxV7ExMAB9lqLY6qDyt7hjJ9UWJ+oOQ+ixwtRDG9dSHbEFby8YYZ9y" +
    "H5ORzJLO81nepOJAQDMaC9Kj982pbA8CSiuty56mwutx5Xfp1KfndNLNRgDo0mOCDHYvq2sAAQQGAAEJgdgABwsBAAEjAwEBBV0A" +
    "EAAADIR0AAgKAYeDD94AAAUBGQQAAAAAERMAdABlAHgAdAAuAHQAeAB0AAAAGQAVBgEAIAAAAAAA",
  "lzma-9":
    "N3q8ryccAASV0XPU2AEAAAAAAABOAAAAAAAAAJL6LyUAKhoIogL7+e+MCHa2u8GoXxkofHNqpFBR1Od9/v+bQ+7rSEZ+NOw2cKFP" +
    "NzmPgHgRlkMIVfOb85VXd8ESSWBFaL+qTT9SlecC7vuUk+nxHKBI0fdAKkHF0ZsP79jZAYOy8AcG9x3UGYEF6NDeHjvGifpp7aMG" +
    "o7vob55dadmdFJAA/xjPyIykybHSam7wTj7YZ4arXpn5aauDYxnPLLUNYkWeCN/720QACH3ZzYEVMnbMKG4mFv9/W/BzAcEbKwU5" +
    "9cc0xYkTu2UWYKlRyNWqsRqyGu9yKFMEka/T4gj8FbCSqglNaCv7UEHGBc/eKxjTVLjlanzuJphtmpcAR+QlqsEgvInD0Nz3/wfJ" +
    "EiuRH/8dpd4t4HvXbyWyCMvd0gRW+0gN1CGg63RyqUGQGBvEl/Z60VJrQIKjJ+DDK+G0H/PESFxEKD/dmwwBZkOAfTjjP2MVnZLk" +
    "C3eFUbWMfP1zYWm3wkmdfb8g3GEIcvWlzJvov1i30YwU9nSxV7ExMAB9lqLY6qDyt7hjJ9UWJ+oOQ+ixwtRDG9dSHbEFby8YYZ9y" +
    "H5ORzJLO81nepOJAQDMaC9Kj982pbA8CSiuty56mwutx5Xfp1KfndNLNRgDo0mOCDHYvq2sAAQQGAAEJgdgABwsBAAEjAwEBBV0A" +
    "EAAADIR0AAgKAYeDD94AAAUBGQQAAAAAERMAdABlAHgAdAAuAHQAeAB0AAAAGQAVBgEAIAAAAAAA",
  "lzma2-1":
    "N3q8ryccAAR5S84Y6AEAAAAAAABOAAAAAAAAAGO4fKHgBHMB4F0AKhoIogL7+e+MCHa2u8GoXxkofHNqpFBR1Od9/v+bQ+7rSEZ+" +
    "NOw2cKFPNzmPgHgRlkMIVfOb85VXd49XvNI9HJJzrdk9rwb+qYOWPiHw7fn7EWc7IXOM7X+s2y+2wurAZGVx50fbwJrkPqTeVz2K" +
    "JV71as2hfy13+GaaPZLiff2d5QqYESjzzLtWkSXENb4KXSeZZeX0QxzcMDJ5Gg8tyfpf92c39a2kN4OodhpkKxiHSWMwUAOx1osV" +
    "YienyF/nb8SxEKID+ORigW1UUmYBBiWXKnoPrVJ6D0iNKIPWZ8ZiQv+qu9Zo5EE0Ka9/QiYqr0grz2LLgcaJk5e4JP6d4orczSy8" +
    "8kKTGfiFLGRVUc5gnwfQ6qujYHOD72r+aeS+roXNwvqmudXkCJyjkq4LGEMxivAbU6nni3FCisLht9XFczb232v5a8kZXDvUqWW+" +
    "Ch5hNIFvdhjuFXriPY5QGJ38uvUWGhVTs/dDXr7ACQXVwbjsXEnWQgau+orxvWJvJOCPcsM4U/Dgf1W5KHANfcRJyK2GT5PyY6f/" +
    "4ZoX/fUxJyx/0WPuE0HpEKvd0qQATTuebTQLUJn1EkKiUS1IiU27eo1FzI3jk0h/ENh+LLNLOxEMOqivYMece3nT/gAAAAEEBgAB" +
    "CYHoAAcLAQABISEBAAyEdAAICgGHgw/eAAAFARkKAAAAAAAAAAAAABETAHQAZQB4AHQALgB0AHgAdAAAABkAFQYBACAAAAAAAA==",
  "lzma2-5":
    "N3q8ryccAAQ+mvUP3wEAAAAAAABOAAAAAAAAAGfcK0LgBHMB110AKhoIogL7+e+MCHa2u8GoXxkofHNqpFBR1Od9/v+bQ+7rSEZ+" +
    "NOw2cKFPNzmPgHgRlkMIVfOb85VXd8ESSWBFaL+qTT9SlecC7vuUk+nxHKBI0fdAKkHF0ZsP79jZAYOy8AcG9x3UGYEF6NDeHjvG" +
    "ifpp7aMGo7vob55dadmdFJAA/xjPyIykybHSam7wTj7YZ4arXpn5aauDYxnPLLUNYkWeCN/720QACH3ZzYEVMnbMKG4mFv9/W/Bz" +
    "AcEbKwU59cc0xYkTu2UWYKlRyNWqsRqyGu9yKFMEka/T4gj8FbCSqglNaCv7UEHGBc/eKxjTVLjlanzuJphtmpcAR+QlqsEgvInD" +
    "0Nz3/wfJEiuRH/8dpd4t4HvXbyWyCMvd0gRW+0gN1CGg63RyqUGQGBvEl/Z60VJrQIKjJ+DDK+G0H/PESFxEKD/dmwwBZkOAfTjj" +
    "P2MVnZLkC3eFUbWMfP1zYWm3wkmdfb8g3GEIcvWlzJvov1i30YwU9nSxV7ExMAB9lqLY6qDyt7hjJ9UWJ+oOQ+ixwtRDG9dSHbEF" +
    "by8YYZ9yH5ORzJLO81nepOJAQDMaC9Kj982pbA8CSiuty56mwutx5Xfp1KfndNLNRgDo0mOCDHYvq2sAAAEEBgABCYHfAAcLAQAB" +
    "ISEBAAyEdAAICgGHgw/eAAAFARkKAAAAAAAAAAAAABETAHQAZQB4AHQALgB0AHgAdAAAABkAFQYBACAAAAAAAA==",
  "lzma2-9":
    "N3q8ryccAAQ+mvUP3wEAAAAAAABOAAAAAAAAAGfcK0LgBHMB110AKhoIogL7+e+MCHa2u8GoXxkofHNqpFBR1Od9/v+bQ+7rSEZ+" +
    "NOw2cKFPNzmPgHgRlkMIVfOb85VXd8ESSWBFaL+qTT9SlecC7vuUk+nxHKBI0fdAKkHF0ZsP79jZAYOy8AcG9x3UGYEF6NDeHjvG" +
    "ifpp7aMGo7vob55dadmdFJAA/xjPyIykybHSam7wTj7YZ4arXpn5aauDYxnPLLUNYkWeCN/720QACH3ZzYEVMnbMKG4mFv9/W/Bz" +
    "AcEbKwU59cc0xYkTu2UWYKlRyNWqsRqyGu9yKFMEka/T4gj8FbCSqglNaCv7UEHGBc/eKxjTVLjlanzuJphtmpcAR+QlqsEgvInD" +
    "0Nz3/wfJEiuRH/8dpd4t4HvXbyWyCMvd0gRW+0gN1CGg63RyqUGQGBvEl/Z60VJrQIKjJ+DDK+G0H/PESFxEKD/dmwwBZkOAfTjj" +
    "P2MVnZLkC3eFUbWMfP1zYWm3wkmdfb8g3GEIcvWlzJvov1i30YwU9nSxV7ExMAB9lqLY6qDyt7hjJ9UWJ+oOQ+ixwtRDG9dSHbEF" +
    "by8YYZ9yH5ORzJLO81nepOJAQDMaC9Kj982pbA8CSiuty56mwutx5Xfp1KfndNLNRgDo0mOCDHYvq2sAAAEEBgABCYHfAAcLAQAB" +
    "ISEBAAyEdAAICgGHgw/eAAAFARkKAAAAAAAAAAAAABETAHQAZQB4AHQALgB0AHgAdAAAABkAFQYBACAAAAAAAA==",
  copy:
    "N3q8ryccAAR8jTmekAEAAAAAAABSAAAAAAAAABnyX7ULCY7sTBZPUmWQlpBaerL+yt88Rc6qTJbGf5T5h2Jd1Fqolb0QSM1XJdc1" +
    "XLjjAWeo7o5nMP6LCEx/4DbwWInE76mAs2ESMXxIjRoXTUIgEPhcP7chAXgZri1Rrrkrp/GX943/UgApehXfvEWRIWlzLHuhTbCA" +
    "Ky47HhzuocX3p9yZ8mWD7QKqinkiZJLv5qspyZLVSAZc/7+2Ara6a68mKsbEh6VaNzHVyjkjvMsJ3DCzCfchHQtqd9QxtKMb7Tdz" +
    "6xthdlUnWefSi0V0eS/Uh9Juym+THv8eqqUB9KzqTfcsO3jmapTOrZ+M//0fMmF3aQT4JwKk5owcVh6EC6NiHwXonFn8E1xv9MOq" +
    "Y+pwcNpm+ggmbUmMcTVtJq8LEQMnwBdobuTI6GZ9xSNBwOWAgZ6IieCiejCaLf5VADuIWirVzNA1SGdt6sfGTdaHt92wJh8gVnuW" +
    "ftBRXz909PU31JcY7Vny3iIivqqlp+OemHxkCf+az89Gu6sd22zSvO51l6T+sCgkB4IWDnTFcKqKAQQGAAEJgZAABwsBAAEBAAyB" +
    "kAAICgF5UzqOAAAFARkMAAAAAAAAAAAAAAAAERcAcgBhAG4AZABvAG0ALgBiAGkAbgAAABkAFQYBACAAAAAAAA==",
  solid3:
    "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",
  nonsolid3:
    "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" +
    "gKIKAXkHEZ4AAA==",
  nohc:
    "N3q8ryccAARW5wnxCQIAAAAAAABSAAAAAAAAAPtUicbgBdsCAV0AAABSUAqE+ZuygCGpadYn4D4GWl8EjVPUBLo5VwUJwVUk3p26" +
    "j/AWh+zIGQq1luxPiO8SHZfAJ87FK/LJQ9Q/ZjsB9BTrTfxcC8k/Nd9ay1Y6W5En7bcYQCUR8eRa5NrFtSchOMbdGjiGjZNZvoAI" +
    "Xxwdg/j9dhM9uSEJWeXxUy/78rJfu1c2JjTJJCU3tR1H/tVF1jjkXYUlcn57fHA867kT82gWqdn51zEqJtAEu8zfpI3SXhg+uL6W" +
    "3HgyvEjcpL/9LnuXIRTumqpVQrcotLl2Ie3gqt7S8dL7aocii5rqsE8r7DIk22i/T3/P/HMPBf5nlc9M3FfLQJRJXqE600zOkGdr" +
    "M9vGRX4qV7fq76HaVNBWBd/1u8q5CV8daWTX870k9IKerzl9uL4z0vfxEaJ0uYU8B0EgrCWaNixeEesTc5JKnU420g36RrCsMrBe" +
    "V4pNyHtAObrH79VTSh4USFHp+DPma7Jf1FX2sNBr69/HwnyfWg4ksN7jbzdDWFIkc4tqyxyozzNpseLBM3wILU/ebmxoUt9UacTN" +
    "UzWN/GGSdqeVuz4X605tFkQ2+Wxy2bgEfTl8BuwWfcukBliV+/RHAxH8WSLRpOM6FTVVoPUpyJjKSG3XloeG8zEgOOahjV2X6+NX" +
    "cudzwocUsPut8O7xBhyyo8qbr7PlORpFPmp6AAEEBgABCYIJAAcLAQABISEBAAyF3AAICgGw/THDAAAFARkKAAAAAAAAAAAAABEZ" +
    "AHAAYQB0AHQAZQByAG4ALgBiAGkAbgAAABUGAQAgAAAAAAA=",
  enc:
    "N3q8ryccAARYuAjG4AEAAAAAAABeAAAAAAAAAPaNa2hT2DSYNAOQaXaoiSWEunhnZXFGTC9hNb85UbHD25PKpNj7VkmiRIxz0zUB" +
    "rznN8MpCtR8u4gc2Bej0TkJj3e6M/lhyYSHjxHQc2jO26ADkofsV/gAPXBDKytkbPvz5f0UDk80z8kNxYr5erHeP+EswxcV8g9Im" +
    "5wdsae9j8/ULxfy4A/XeSUHgcykJx6SbqPzhGsmpAHjxKM7sZtha1e6sm8HtzR+zglfdPjDxRVO/bIneS7CGmKsozjNPK/DeWC3S" +
    "H3gqOS7TooakhIs0b/uSEEyy7SAgXaf7nnxDgiBP/YOFpzwAdGrZiHUS5vgIQPkqd3BqbJokCoMfud5zMo64023sP1dVDQSBgG26" +
    "J1L4mLKAJwA1++muZpYTiOzuHFnnnlAE8O+hu0YPK2EohFSCNldkzTOBs142vTFp1hhYNO+hjP7gxpQg7M8IQQ8016/dSrHCxNnF" +
    "nNRNwysneqaa0Mj1FS+reP9Dyq518SoOmrx/sfwwhfZYojBTocv7mckQ+U1+ESrGbEoymA+X3kAB2F5demj5lnykif+mybkzMYVV" +
    "6Y1sQdssRDB7RgQgIAtNAUEwBgzZDOppAJWBg1u9TbMEtogs3aeLYXFf+pFT+2/LmXdqLICnDjnrHQpWUyQBBAYAAQmB4AAHCwEA" +
    "AiQG8QcBElMP32xlJyr5wTAFc91W4iAwqSEhAQABAAyB34R0AAgKAYeDD94AAAUBERMAdABlAHgAdAAuAHQAeAB0AAAAGQAVBgEA" +
    "IAAAAAAA",
  enchdr:
    "N3q8ryccAASNHnfDQAIAAAAAAAAvAAAAAAAAAKFsyeaNzH7TG2eLNQYJsPP79LOGWjqG0SUPQ/aXV+pgiQ4HTvzuN+eOti5rbFFN" +
    "1g/5ALqkse/aCSWrdSIkLxJ4JyERcQrLfsk+ZLwQ6Q/qzVQwAFnf27yyXAU4pCIssMdkek/hQs0j4ybnLvE9cD9rwqEA7laP5Lgg" +
    "YRXzpAmauKi2aHyHRxMSnVzxlqi0XqYRWun1pgItwANhfQCTo1jYmsWdD+8vJlWjE3fRcc4bMQkLdrSAWPEN8dqXaB8U8p8sr3Pz" +
    "5jLeE4g8bCkSwmyD1ExSl+Sz37TFwVlKryIMYVLbAk8RUjAsHcbaaqOzE44jSlaEZukh2/sGtGubONUkyCEL6fbUmz6Mv6U03kHM" +
    "lbfl0p0A/bzlcleGBmiEf52k/268Uj6snZdbNyxNBU4mMDv6cBXXsRlYP9SCoYnzDR9KXzIIUkCRBu9mQC+XBQjVeDavNt7sYMkM" +
    "h8X+OIkUXKHhmT4CjQ4kodR3urvFOQkAetwj9E05BcmLBKOQNK22UuQO/LZnRcH4skz6+uduUJxgtt9jG65/Frbd41FcCGZhvG4L" +
    "KcL3uFtglBG3F+GiWv23QulFSe88jgfi8MBRgR9vw+zVemRvC45Vgh6hexmO/BsoQmXm7N6W5Wjjg+q8B2E0/yD9wcGUNntV7VqG" +
    "seKxXPkZOzrndEsmVr7nb/OrOsjD61aM+ZU0q3lmy90Lgt2QR68dgfyzNqVoRj10RAasbblGDQcu/ifZtvsk01Ws1N8owGRT4acb" +
    "kUycM2cW6nIXBoHgAQlgAAcLAQABJAbxBwESUw/7sNe1Nx4sFHJY+bv7KYCdDF4KAXq92UYAAA==",
  bcj:
    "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",
  delta:
    "N3q8ryccAAR3C6l5NAAAAAAAAABOAAAAAAAAANYWFevgAx8ALF0AAYB6DrBRzZQ0YvjRt/3QuRSkfnO/rQM+Mr0cf3F4IKT2n2Fb" +
    "kmBudXHTEQAAAQQGAAEJNAAHCwEAAiEhAQAhAwEBAQAMgyCDIAAICgFbLfs3AAAFARkDAAAAERMAdwBhAHYAZQAuAGIAaQBuAAAA" +
    "GQAVBgEAIAAAAAAA",
  empty:
    "N3q8ryccAAQf9CNjOgIAAAAAAAAhAAAAAAAAAB5pPS/gBHMB110AKhoIogL7+e+MCHa2u8GoXxkofHNqpFBR1Od9/v+bQ+7rSEZ+" +
    "NOw2cKFPNzmPgHgRlkMIVfOb85VXd8ESSWBFaL+qTT9SlecC7vuUk+nxHKBI0fdAKkHF0ZsP79jZAYOy8AcG9x3UGYEF6NDeHjvG" +
    "ifpp7aMGo7vob55dadmdFJAA/xjPyIykybHSam7wTj7YZ4arXpn5aauDYxnPLLUNYkWeCN/720QACH3ZzYEVMnbMKG4mFv9/W/Bz" +
    "AcEbKwU59cc0xYkTu2UWYKlRyNWqsRqyGu9yKFMEka/T4gj8FbCSqglNaCv7UEHGBc/eKxjTVLjlanzuJphtmpcAR+QlqsEgvInD" +
    "0Nz3/wfJEiuRH/8dpd4t4HvXbyWyCMvd0gRW+0gN1CGg63RyqUGQGBvEl/Z60VJrQIKjJ+DDK+G0H/PESFxEKD/dmwwBZkOAfTjj" +
    "P2MVnZLkC3eFUbWMfP1zYWm3wkmdfb8g3GEIcvWlzJvov1i30YwU9nSxV7ExMAB9lqLY6qDyt7hjJ9UWJ+oOQ+ixwtRDG9dSHbEF" +
    "by8YYZ9yH5ORzJLO81nepOJAQDMaC9Kj982pbA8CSiuty56mwutx5Xfp1KfndNLNRgDo0mOCDHYvq2sAAAAAgTMHrg/VPMLc1yTT" +
    "/rNwGIFAHl6AWwsKlLW2hpXqUYmXOpD7e0o92gPKe9VwNmoerSVH8BKR4+HjGGmXdAnvsjtS1NGwW/Yujj/mfkVLtStf2js0dGCw" +
    "GAAXBoHfAQlbAAcLAQABIwMBAQVdABAAAAxmCgF6Yi6PAAA=",
  unicode:
    "N3q8ryccAASDKWReHwAAAAAAAABeAAAAAAAAAC36sN8BABpuYW1lcyBhcmUgc3RvcmVkIGFzIFVURi0xNgoAAQQGAAEJHwAHCwEA" +
    "ASEhAQAMGwAICgEWHqgoAAAFARkMAAAAAAAAAAAAAAAAESUA3ABuAO8AYwD4AGQA6QAgABMgIADlZSxnnoouAHQAeAB0AAAAFQYB" +
    "ACAAAAAAAA==",
  folder:
    "N3q8ryccAAR0Y9bYaQAAAAAAAAAgAAAAAAAAACp30igBABZhIGZpbGUgaW5zaWRlIGEgZm9sZGVyCgAAAIEzB64Pz7XvEA/r6py/" +
    "Nj3+dICx5CPfTW2HZOwMeGy+MUB5grA5WTleUQW7/Dd8fZpbQJLZATZvPW7Oj0zO4uOFJDPYgMzIvdKcAAAXBhsBCU4ABwsBAAEj" +
    "AwEBBV0AEAAADGIKAerydQwAAA==",
  bcj2:
    "N3q8ryccAATYMV6UPgUAAAAAAAB6AAAAAAAAADw75HUAdDqLUXEPFBVb6xdJYE4WtaXGyUNsDvoS9pbueQ6Xn0r53BQ2qV/5AaUR" +
    "ZCr5/SzTaoVp+DIpQ1Hkq8y39pe2/Kpm388llTufJHayQnxy5d5fjnO+nlftt1/aeOrB0qXiBCXGOm/MLE5kwmF4UH6i9Rkm9Vz3" +
    "T5C/AKobBNjo+Wt/jv5MHKR85aLK03FRUmryukgrKl/HQTN1e70x/XpeMCTYa6ED5+RDRLkhyo5C09w0/gGPHU3WJWGhCU3KSeO6" +
    "NJIk0bJaHxDeLr99rDG+KiOGRrFgU28HPR6rkhreSgxdxo+WqStkDahaqNOXqgEBSgGubh2+hxHTIeUL+mnsdyE8g1gtMUGS7+4c" +
    "gQ3ZKzTFvYFdC43hmWIdWOC47984a+lQINFU1ypskAcWUwzC7ZCN6FpJzIEncpxqu3uVRN3Z+85+eFkPFoLgXvrvggmAh39sJTpZ" +
    "Ono47L106yNXKuIdCKVDQW9a7X3cQlMIOD0RR3TrKrGC7Gg3VMWlqh5qEzWMYkmfwQylMI+DtXniRgI+mH81GpwUOb8F6s8ih6T1" +
    "9AjQ8x3+MvzLe5Cq6GfcqGPcAwP9tNjqhL9O/0bOP7TKGxGakLlGtUOrzgOjFWXRCE7rDWvIF8v1LQ3xcR8wHXlpf787U4iHP+w/" +
    "9r54lMxRt53hCCMMliLNeZvTLOjTEK5JqEgtrUEo5+0/y5AI+wuIcF1QHIdCksez77Ot3Thymfgv/Ei/bGS0AhtsQH3hGZ0p2v56" +
    "NnH/xGvwe6p609csClekxN/IKbUcfCyipCvMAAN9sxX7FUgfvNJbHfrW0Hz6iw9GhiQbtcl1BG1+46ylKTY+ppsRpf/PCgwnIC6b" +
    "d/VfQRqsAi+nV/bLiztDHuCfXIa4lx/l20+n7BH1GlNH8AjV23pIIsQ7uDsrubX9172mO2+burKqbrBaFz/bXzlj1CRW6LLWDzQY" +
    "sWEPaSEQKbVArn+1HB0o0VwDDI8AVC9fCQ3nKEyWrxzScHN1A/IbvXudXTvnDwttqu4a0yRvdTRkrlTLdCpum84xJnUffD8QVnOe" +
    "ZGQ21RO6FA0n2gBcRpzeWEL8smtQS4J0NhVy4/8MUe30SgtyPuJTi8kJmwj4vjgZxz9a4waWgk6ozeBARYdfx26PpFMLY/8+aX3N" +
    "uIWkLppd0TipXG4G7k1qt7z/ELNDsRmY1jvS2qv6s/s9r3ohZ8y7jXItk9PYz1L2bvT29lk5tVGMLrJcc+t9BxJNI2UAmM2SKySt" +
    "zfrBm+anjEdTA12dHcTqkkSaDRsLFHWJ0AwJIY5FXKDoAC6GoRkC837oM3uqtSkOZWI5n82IxOUTYVXI0Y2GpLzJ9oymeSeJyovZ" +
    "/0+kj+Lu2wIc6Gm3+OFOIWqkPsuKZTLn5TiM3TAMER8JKFp+SQysOwXtc/Ki3luoAnN65zkYHpQuiMHnDCelh+uTa6bMrXUNykQy" +
    "2Vc62QG2p9piNWXr4c7nWR60D1ssQ5QIdXgyl2QrN15huOyEDbPP8e1DP/OAfaZV8j/0VXy63gsPcKhMKYL1cL4DE5/HDvmJ005g" +
    "ApplzKFcZEo53ST1GGqiTaMbEDU6wh8tk/iOZTpJU1yAiqRmhx8eLwU3SiIPJkW4nM59HikbpOEO3HAK8wXePpZonZPadPH0d/G/" +
    "raufaZlfeFmRKuwqGo6koLN/8gWvltdh5LWdsoUJbWHzqSg2S+US11qFnDqVwbRbueGTmxB77chN7XhKchsAAAAAAAAAAAAAAAAA" +
    "AAAKCBQAAAAAAAAAAGAL/coIAAAAAAAAAQQGAAQJhRkYCAUABwsBAAQjAwEBBWwAEAAAIwMBAQVsABAAACMDAQEFXQAQAAAUAwMB" +
    "GwQBBQAEAQMCAgYBAAwABIV0hXgACAoBdZBtmQAABQEZCAAAAAAAAAAAEREAeAA4ADYALgBiAGkAbgAAABUGAQAgAAAAAAA=",
  ppmd:
    "N3q8ryccAATQm8JMrQEAAAAAAABOAAAAAAAAABBdH4cAVBY7tre+KsrmtjM853iGaSxZYwS+OdQR2kg8FGGCqvwUXO7xRPe9Bi+8" +
    "46Zf7IsqQ6rydHGmCu8XOFGimyIM9uuzd6yQvdzfRNlIRDKaFoNfWFolfmxaO4JBatxCw1yrD89/aBpRa9H7iPYDoZFZPXDT6yC3" +
    "6SnvwJU59NsgWbXxt/srmTC20jHk0+qBzRMT83YTU0p59RQXP42mQsRSKIq7kBrr7dymReZ8NvxY0SXOPN5zXo/UwqkLz5NEImwA" +
    "PyD3Jq7sCvB9tnneqMFEA3xNZ3exjq5YXglVgBC2coJwFJXHuucmt6t75eYkXERWxcnTAhCEgARjwWMOT57k3kpoTh1BHoQZdaCM" +
    "dIxEj3FVu+QfjV/tRrR44SAuHYQqw+//rfa3z/qjY5bPKsoosGbjS+mR9bbDeLWyN8OICJm5NxlJ+nMiqpvpzl4YVCR2SjbbPqXr" +
    "bJyLnNV3TFicnZ/nyGhCTiWMcOc7F210zrQ280fHVY0KDfZO5J4kJuACpS89V2MamP+Fg0iD8JfEUL4+3CIjGQYAoFfhMFiP3TGM" +
    "BhM0MMlzYao0IAABBAYAAQmBrQAHCwEAASMDBAEFBgAAAQAMhHQACAoBh4MP3gAABQEZBAAAAAAREwB0AGUAeAB0AC4AdAB4AHQA" +
    "AAAZABUGAQAgAAAAAAA=",
};

const bytesOf = (b64: string): Uint8Array => new Uint8Array(Buffer.from(b64, "base64"));
const archive = (name: string): Uint8Array => bytesOf(ARCHIVES[name]);
const source = (name: string): Uint8Array => (name in SOURCES ? bytesOf(SOURCES[name]) : new Uint8Array(0));

/** Every file listed unpacks to the bytes it was made from. */
function checkAll(name: string, expected: string[]): void {
  const bytes = archive(name);
  const list = list7z(bytes);
  assert.deepEqual(list.map((e) => e.name).sort(), [...expected].sort(), name);
  for (const entry of list) {
    const want = source(entry.name);
    assert.equal(entry.size, want.length, `${name}: size of ${entry.name}`);
    assert.deepEqual(unpack7zEntry(bytes, entry.name), want, `${name}: bytes of ${entry.name}`);
  }
}

function refuses(work: () => unknown, pattern: RegExp): void {
  assert.throws(work, (error: unknown) => {
    assert.ok(error instanceof SevenZipError, `expected a SevenZipError, got ${String(error)}`);
    assert.match(error.message, pattern);
    return true;
  });
}

function crc32(data: Uint8Array, start: number, end: number): number {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) {
    c ^= data[i];
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** Rebuilds an archive whose end header is plain, with that header changed, and both CRCs put right. */
function withHeader(bytes: Uint8Array, change: (header: number[]) => void): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const offset = view.getUint32(12, true);
  const size = view.getUint32(20, true);
  const header = Array.from(bytes.subarray(32 + offset, 32 + offset + size));
  assert.equal(header[0], 0x01, "this fixture must have a plain header");
  change(header);
  const out = new Uint8Array(32 + offset + header.length);
  out.set(bytes.subarray(0, 32 + offset));
  out.set(header, 32 + offset);
  const o = new DataView(out.buffer);
  o.setUint32(20, header.length, true);
  o.setUint32(28, crc32(out, 32 + offset, out.length), true);
  o.setUint32(8, crc32(out, 12, 32), true);
  return out;
}

/** Where the folder's one coder (LZMA2: flags 21, id 21, one property byte) sits in a plain header. */
function findLzma2Coder(header: number[]): number {
  for (let i = 0; i + 3 < header.length; i++) {
    if (header[i] === 0x0b && header[i + 3] === 0x01 && header[i + 4] === 0x21 && header[i + 5] === 0x21 && header[i + 6] === 0x01)
      return i + 4;
  }
  throw new Error("coder not found in the fixture");
}

for (const method of ["lzma", "lzma2"]) {
  for (const level of [1, 5, 9]) {
    test(`7z: ${method.toUpperCase()} at level ${level}`, () => checkAll(`${method}-${level}`, ["text.txt"]));
  }
}

test("7z: stored (Copy)", () => checkAll("copy", ["random.bin"]));

test("7z: solid, three files in one folder", () => {
  checkAll("solid3", ["text.txt", "pattern.bin", "random.bin"]);
  // The result is a copy, not a view that changes with the archive or with another call.
  const bytes = archive("solid3");
  const first = unpack7zEntry(bytes, "pattern.bin");
  first[0] ^= 0xff;
  assert.deepEqual(unpack7zEntry(bytes, "pattern.bin"), source("pattern.bin"));
});

test("7z: not solid, three files in three folders", () => checkAll("nonsolid3", ["text.txt", "pattern.bin", "random.bin"]));

test("7z: end header not packed", () => {
  assert.equal(archive("nohc")[32 + new DataView(archive("nohc").buffer).getUint32(12, true)], 0x01);
  checkAll("nohc", ["pattern.bin"]);
});

test("7z: x86 filter (BCJ) before LZMA2", () => checkAll("bcj", ["x86.bin"]));

test("7z: Delta filter before LZMA2", () => checkAll("delta", ["wave.bin"]));

test("7z: an empty file beside a file with data", () => {
  checkAll("empty", ["empty.bin", "text.txt"]);
  assert.equal(unpack7zEntry(archive("empty"), "empty.bin").length, 0);
});

test("7z: a name with letters outside ASCII", () => checkAll("unicode", ["Ünïcødé – 日本語.txt"]));

test("7z: a file in a folder is listed with a slash, the folder itself is not", () => checkAll("folder", ["sub/inner.txt"]));

test("7z: a name that is not in the archive", () => {
  refuses(() => unpack7zEntry(archive("copy"), "missing.bin"), /no file named "missing.bin"/);
});

test("7z: encrypted data is refused", () => {
  assert.deepEqual(list7z(archive("enc")), [{ name: "text.txt", size: 1140 }]);
  refuses(() => unpack7zEntry(archive("enc"), "text.txt"), /encrypted \(AES, coder 06F10701\)/);
});

test("7z: an encrypted header is refused", () => {
  refuses(() => list7z(archive("enchdr")), /encrypted header/);
  refuses(() => unpack7zEntry(archive("enchdr"), "text.txt"), /encrypted header/);
});

test("7z: other coders are refused by id", () => {
  refuses(() => unpack7zEntry(archive("bcj2"), "x86.bin"), /unsupported coder: 0303011B \(BCJ2\)/);
  refuses(() => unpack7zEntry(archive("ppmd"), "text.txt"), /unsupported coder: 030401 \(PPMd\)/);
});

test("7z: not an archive, and too short to be one", () => {
  refuses(() => list7z(new Uint8Array(64)), /not a 7z archive/);
  refuses(() => list7z(bytesOf("UEsDBBQAAAAIAA==").slice()), /truncated/);
  refuses(() => list7z(new Uint8Array(0)), /truncated/);
});

test("7z: every shorter cut of an archive is refused", () => {
  for (const name of ["lzma2-5", "copy", "nohc"]) {
    const bytes = archive(name);
    for (let cut = 0; cut < bytes.length; cut++) {
      assert.throws(() => list7z(bytes.subarray(0, cut)), SevenZipError, `${name} cut to ${cut}`);
    }
  }
  refuses(() => list7z(archive("copy").subarray(0, 300)), /beyond the end of the file .*multi-volume/);
});

test("7z: CRC mismatches are named", () => {
  const data = archive("copy");
  data[40] ^= 0x10; // inside the stored file
  refuses(() => unpack7zEntry(data, "random.bin"), /CRC mismatch in "random.bin"/);
  const packed = archive("lzma-5");
  packed[60] ^= 0x10; // inside the LZMA stream: either the decoder or the CRC objects
  assert.throws(() => unpack7zEntry(packed, "text.txt"), SevenZipError);
  const header = archive("copy");
  header[header.length - 3] ^= 0x10;
  refuses(() => list7z(header), /CRC mismatch in the end header/);
  const start = archive("copy");
  start[13] ^= 0x10;
  refuses(() => list7z(start), /CRC mismatch in the start header/);
});

test("7z: a declared size over 64 MB is refused", () => {
  const big = withHeader(archive("nohc"), (header) => {
    const at = header.indexOf(0x0c, findLzma2Coder(header)); // the folders' unpacked sizes
    assert.deepEqual(header.slice(at + 1, at + 3), [0x85, 0xdc]); // 1500 as a 7z number
    header.splice(at + 1, 2, 0xe5, 0x00, 0x00, 0x00); // 80 MB
  });
  assert.deepEqual(list7z(big), [{ name: "pattern.bin", size: 5 * 16777216 }]);
  refuses(() => unpack7zEntry(big, "pattern.bin"), /80 MB of unpacked data; the limit is 64 MB/);
});

test("7z: a dictionary over 256 MB is refused, one of exactly 256 MB is not", () => {
  // The limit is the solid block's: a collection's archive of every version of one large game
  // names a dictionary as large as its contents, well past 64 MB. No memory is taken for a dictionary.
  const huge = withHeader(archive("nohc"), (header) => {
    header[findLzma2Coder(header) + 3] = 33; // 3 << 27, 384 MB
  });
  refuses(() => unpack7zEntry(huge, "pattern.bin"), /dictionary of 384 MB; the limit is 256 MB/);
  for (const size of [28, 32]) {
    const fine = withHeader(archive("nohc"), (header) => {
      header[findLzma2Coder(header) + 3] = size; // 2 << 25, 64 MB; 2 << 27, 256 MB
    });
    assert.deepEqual(unpack7zEntry(fine, "pattern.bin"), source("pattern.bin"));
  }
});

test("7z: an unknown coder id is named", () => {
  const odd = withHeader(archive("nohc"), (header) => {
    header[findLzma2Coder(header) + 1] = 0x7e;
  });
  refuses(() => unpack7zEntry(odd, "pattern.bin"), /unsupported coder: 7E$/);
});

test("7z: damaged archives give the right bytes or a SevenZipError, quickly", () => {
  let seed = 0x2545f491;
  const random = (): number => {
    seed ^= seed << 13;
    seed >>>= 0;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    seed >>>= 0;
    return seed;
  };
  const rounds = 3000;
  const began = performance.now();
  for (const name of ["lzma2-5", "solid3", "bcj", "lzma-9", "nohc"]) {
    const original = archive(name);
    const names = list7z(original).map((e) => e.name);
    let right = 0;
    let refused = 0;
    for (let i = 0; i < rounds; i++) {
      let bytes = original.slice();
      const kind = i % 4;
      if (kind < 2) {
        for (let k = 1 + (random() % 3); k > 0; k--) bytes[random() % bytes.length] ^= 1 << (random() % 8);
      } else if (kind === 2) {
        bytes = bytes.slice(0, random() % bytes.length);
      } else {
        const longer = new Uint8Array(bytes.length + 1 + (random() % 64));
        longer.set(bytes);
        for (let k = bytes.length; k < longer.length; k++) longer[k] = random() & 0xff;
        bytes = longer;
      }
      try {
        assert.deepEqual(
          list7z(bytes).map((e) => e.name),
          names,
        );
        for (const file of names) assert.deepEqual(unpack7zEntry(bytes, file), source(file));
        right++;
      } catch (error) {
        if (!(error instanceof SevenZipError)) throw new Error(`${name}, round ${i}: ${String(error)}`, { cause: error });
        refused++;
      }
    }
    assert.equal(right + refused, rounds);
    assert.ok(right >= rounds / 4, `${name}: bytes added after the end must not matter (${right} right)`);
    assert.ok(refused >= rounds / 4, `${name}: cuts must be refused (${refused} refused)`);
  }
  assert.ok(performance.now() - began < 30000, "the damaged archives took too long");
});

test("7z: the reader imports nothing, so it runs in a browser as it is", () => {
  const text = readFileSync(new URL("../sevenzip.ts", import.meta.url), "utf8");
  assert.doesNotMatch(text, /^\s*import\s/m);
  assert.doesNotMatch(text, /node:|require\(|\bBuffer\b|\bprocess\./);
});

test("7z: the fixtures store no file times, and an archive that does is told apart", () => {
  for (const name of Object.keys(ARCHIVES)) if (name !== "enchdr") assert.equal(sevenZipHasTimes(archive(name)), false, name);
  const timed = withHeader(archive("nohc"), (header) => {
    const at = header.length - 2; // the file table's end, before the header's own
    header.splice(at, 0, 0x14, 0x0a, 0x01, 0x00, 0, 0, 0, 0, 0, 0, 0, 0); // one modified time, every byte 0
  });
  assert.equal(sevenZipHasTimes(timed), true);
});

test("7z: several folders are decoded one at a time, and a damaged one costs only its own files", () => {
  const names = ["text.txt", "pattern.bin", "random.bin"];
  for (const name of ["nonsolid3", "solid3"]) {
    assert.deepEqual(unpack7zEach(archive(name), names), names.map(source), name);
  }
  const damaged = archive("nonsolid3");
  damaged[32 + 4] ^= 0xff; // inside the first packed stream only
  const got = unpack7zEach(damaged, names);
  const good = got.filter((g, i) => !(g instanceof Error) && Buffer.from(g).equals(Buffer.from(source(names[i]))));
  const bad = got.filter((g) => g instanceof Error);
  assert.equal(good.length, 2, "the two undamaged folders still give their files");
  assert.equal(bad.length, 1);
  assert.ok(bad[0] instanceof SevenZipError);
  assert.throws(() => unpack7zEntries(damaged, names), SevenZipError, "the all-or-nothing call still throws");
});

test("7z: a packed header over 64 MB is refused before it is decoded", () => {
  const bytes = archive("solid3");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const offset = view.getUint32(12, true);
  const size = view.getUint32(20, true);
  const header = Array.from(bytes.subarray(32 + offset, 32 + offset + size));
  assert.equal(header[0], 0x17, "this fixture must have a packed header");
  const at = header.indexOf(0x0c); // the packed header's unpacked size
  const first = header[at + 1];
  const length = first < 0x80 ? 1 : first < 0xc0 ? 2 : first < 0xe0 ? 3 : 4;
  header.splice(at + 1, length, 0xe5, 0x00, 0x00, 0x00); // 80 MB
  const out = new Uint8Array(32 + offset + header.length);
  out.set(bytes.subarray(0, 32 + offset));
  out.set(header, 32 + offset);
  const o = new DataView(out.buffer);
  o.setUint32(20, header.length, true);
  o.setUint32(28, crc32(out, 32 + offset, out.length), true);
  o.setUint32(8, crc32(out, 12, 32), true);
  refuses(() => list7z(out), /80 MB of unpacked data; the limit is 64 MB/);
});

test("7z: the work of one call is bounded in all, and a refusal by size says so at once", () => {
  const MB = 1048576;
  assert.equal(checkedWork([256 * MB, 256 * MB]), 512 * MB);
  assert.throws(() => checkedWork([256 * MB, 256 * MB, 1]), SevenZipLimitError);
  const huge = withHeader(archive("nohc"), (header) => {
    header[findLzma2Coder(header) + 3] = 33; // a 384 MB dictionary
  });
  assert.throws(() => unpack7zEach(huge, ["pattern.bin"]), SevenZipLimitError, "thrown, not retried file by file");
});
