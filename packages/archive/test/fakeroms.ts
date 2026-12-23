// Invented cartridges for the archive tests: a Mega Drive header with a title, a product code and
// a valid checksum, and filler. Not a test file itself. The .7z fixtures in several.test.ts were
// made once with 7-Zip from exactly these bytes (fixtureFiles), so the tests need no 7-Zip.

/** An invented cartridge of `size` bytes: header fields set, checksum valid, the rest `fill`. */
export function fakeRom(title: string, fill: number, size = 0x8000, serial = "GM 00000000-00"): Uint8Array {
  const b = new Uint8Array(size).fill(fill);
  const put = (at: number, text: string) => {
    for (let i = 0; i < text.length; i++) b[at + i] = text.charCodeAt(i);
  };
  put(0x100, "SEGA MEGA DRIVE ");
  put(0x120, title.padEnd(48, " "));
  put(0x150, title.padEnd(48, " "));
  put(0x180, serial.padEnd(14, " "));
  put(0x1f0, "JUE");
  const end = size - 1;
  b[0x1a4] = (end >>> 24) & 0xff;
  b[0x1a5] = (end >>> 16) & 0xff;
  b[0x1a6] = (end >>> 8) & 0xff;
  b[0x1a7] = end & 0xff;
  let sum = 0;
  for (let i = 0x200; i < size; i += 2) sum = (sum + ((b[i] << 8) | b[i + 1])) & 0xffff;
  b[0x18e] = sum >> 8;
  b[0x18f] = sum & 0xff;
  return b;
}

/** Jungle Strike's product code and size (packages/games/catalogue/games.ts): an invented copy is "known", rank 1. */
export const JUNGLE = { serial: "GM T-50576 -00", size: 0x200000 };

/** The files of each .7z fixture, by name inside: what 7-Zip was given. */
export function fixtureFiles(): Record<string, { name: string; data: Uint8Array }[]> {
  const ten = Array.from({ length: 10 }, (_, i) => ({ name: `Ten/Game ${i + 1}.gen`, data: fakeRom(`INVENTED TEN ${i + 1}`, 0x10 + i) }));
  return {
    one: [
      { name: "readme.txt", data: new TextEncoder().encode("invented") },
      { name: "Only.gen", data: fakeRom("INVENTED ONLY", 7) },
    ],
    three: [
      { name: "A.gen", data: fakeRom("INVENTED A", 1) },
      { name: "B.md", data: fakeRom("INVENTED B", 2) },
      { name: "notes.txt", data: new TextEncoder().encode("invented notes") },
      { name: "C.bin", data: fakeRom("INVENTED C", 3) },
    ],
    ten,
    // Two altered copies first, the recognised one (Jungle Strike's code and size, valid checksum) last.
    jungle: [
      { name: "Jungle (1 alt).gen", data: fakeRom("SEGA GAME", 0x21, 0x8000) },
      { name: "Jungle (2 alt).gen", data: fakeRom("SEGA GAME", 0x22, 0x8000) },
      { name: "Jungle Strike (UE).gen", data: fakeRom("JUNGLE STRIKE", 0x23, JUNGLE.size, JUNGLE.serial) },
    ],
  };
}

/** The .7z fixtures (7-Zip, -mx=9, solid, no file times: -mtm=off), made from fixtureFiles: base64 by set. */
export const SEVEN: Record<string, string> = {
  one:
    "N3q8ryccAAQZRsgl8AAAAAAAAAAhAAAAAAAAAN3DuUzggAcAh10AA+/WUyKSEBE/k7EoTj8EvbqkEJCq2Lk8Sd2LjCmsKYCDy7qB" +
    "Z9oEZBMGRpke96PKiTDfT4nKpO5ZrwzVZAcVf5CxCYT1hUjBcRV3fL7VoYD0l90JZrTtxQbNwznogMX0mDjpmj9cfpYRSqf1EjG5" +
    "xI8P4S96QJtx4chhVc3nZRpBnqmkojgAAAAAgTMHrg/VL/yI1mwpH0gdmPRSXotP6eDgEkH0vi1JLn2dBC8JlkASoJLd/A5iZGIW" +
    "VBlp9NU26m6eq77yUlr4Wn4sMtUBdZal5ta/w/4fL0YXDc4Wb7sC54tvf+oo5AAXBoCPAQlhAAcLAQABIwMBAQVdABAAAAx2CgEV" +
    "zPZUAAA=",
  three:
    "N3q8ryccAASsZ2z2VgEAAAAAAAAiAAAAAAAAAEhgBrDhgA0A2l0AAO/Wk7lFhcM4EbEoTj8EvbqkEJCq2Lk8Sd2LjCsWtD4EiRdc" +
    "ZHP7NFBJ+KggLVAvFUi87/1NCtcqMPe8stmUv7Ax1y0dXtYty6ZDFJvGHZnNBJqEFBkdoBZ8LYzsJRheu8FgPAQb9TkXI5gTo9dL" +
    "HpFuXgEhYUVam51kjVUe4pjo6lAOxyz1kDFVIalzGXFTjyYvxzJBYfaKxD00DRD1iMVAM/k8vKqc1CtvWOirYNS8f+VUpGNWZOTV" +
    "dYAAKEHIKZ3Cb6Bpvrq5ZqV76ZfTxbV/W3d3j7EdYgAAAACBMweuD9Ux02G3JUdXBdMa03kERiGfHZO0IJB3MeH4a37xT5BfVSAX" +
    "3nUUzRQoy50SyHnPj8JjI/NLOwOi1UEkv7fV4rUBhNsd5OsSgreeOqgysU1P+SWYPqRaL0AbjADqxPzqyIAipkVhXhbWLri8QtEX" +
    "BoDiAQl0AAcLAQABIwMBAQVdABAAAAyAjgoBKbZ2LQAA",
  ten:
    "N3q8ryccAAT4AtJeXgIAAAAAAAAjAAAAAAAAABrD3ZLk//8BuF0ACG/WUyKSEBE/k7EoTj8EvbqkEJCq2Lk8Sd2LjCsU0BqpvKCm" +
    "L6LNSeWr8TpSUKxpMlflS9F87CZQX1bUrDwlYAUwoYADkxTbvnWNEkXUF6sXwzcGqcfXG3+U1sj4bkBZ0Hl/B+se5HzhGhwkF76x" +
    "vB337uqXK/rkLUGchc82+OppBafkDohlufgCf6SqgM/1OiAOG6oqW2wRpbkaXp1N5vxBfjn3wQBR90vo2eXnK9G28gJNMMHCh4bA" +
    "c7h4sAP7BeKkZMTQozNyFUuJUHsk01jUBhwS6HBZXY0XMY0Z+FdVdZyRtSRDWgArY/zcSW4x3Ozpzz+yhqRXR2SqLpTsja6KVHSe" +
    "MN8RgiHXX7aDPqPmhTG51iJZ37GRW21Ven+ftcNVpZSUEj03KTCZjWO90UXfvGDiMO+RtnZOqhvcYr6JG3FMGldgSq1+W0OCxKDh" +
    "PVLdr6ETvEn+krjfZSFYEj5Q8gN0N+9nxXJEtSUhAOTDuAyUD5kEPeVt3oy3tBl9UcxQG+p8RrLqaou4NPJlC1vhuBdqO+nY61tP" +
    "9JTgVEEOeVfIDWOpd9KbOBn/kG74XU7I0jtFBmQAAACBMweuD9U8EwEXJNP+s3AWsW9XCvEulMasQcP1jQaY8G6nVzGELS6XD0pk" +
    "3//0RrxkjKpJVFXI8FguE9q6WuAkxrc2QxcYwuhxE+0WSouRehBxoM/XunjuGSJVx0uKKufynTAP99drBdZCpqAbacxVPoAqCoiv" +
    "33+2I9jyKwrQ5RPVe+CKkxzk9jm3CBsFgQeEXu7OWO7R3dHoUAAXBoHAAQmAngAHCwEAASMDAQEFXQAQAAAMgdoKAW2vqWQAAA==",
  jungle:
    "N3q8ryccAATfHYfMiAIAAAAAAAAiAAAAAAAAAC/Jprr/93sB8F0AEO/WUyKSEBE/k4b362JNeOPhEbmmSSU2Cx22A4jub5gzZLa5" +
    "8kIEcPJR5lic9h2LSKrQZsDtbwFbLx8qtdOHmkN9tgI1YnqohNz/CgR5Cdn1jqTvi7e6Lp8ovTfH8QQPnVxKgNkXJnpeBS+HrJOe" +
    "fNOgViotZ5Ji4Rf1UKcX/TkSt5Ej08HdSoJP36+ePMqiu+VO5xPW2YAFmZskIk0Z9A2NxR5F9Z2Mms/SRdODwCxpRiXCXpiY0RrJ" +
    "c5fqWpvzFrCtmGNoMLx0RsDl32mebcHXYJNqvREx1kFMI8kUDTQqPrYymudEK7lcRnKZ2gA+rSbAQACPtRlaVTnhvaI+VmV+SPTQ" +
    "dFaDnARuzL3Z6Iqtly3/LuuaHbrOsScYXFmG6WZSWL7pdqxZ5OVbBQj5x9qt/PtSK3TNHlsgQvndUz34KWQJO4DLKmzftTvwxL0u" +
    "X6oPPktmQpATDv8Qk/hxeFn4C83/lShGD6n8fN77mjAuVsCPhfODgcBlxCVT+PWRNjEFpbDub8FwTUcM0ZERqq1gHbrOsScYXFmG" +
    "6WZSWL7pdqxZ5OVbBQj5x9qt/PtSK3TNHlsgQvndUz34KWQJO4DLKmzftTvwxL0uX6oPPktmQpATDv8Qk/hxeFn4C83/lShGD6n8" +
    "fN77mjAuSLusuIEIgwAOAOxzU6f9vq58MRAyhDsAAAAAgTMHrg/VQxZkOcZm2o3z7dDhUqf00tvA+8HmxuhdXV3ZfXfbO2Ihzp2L" +
    "iCK+LS8LXUtnbF6VQ57xW35IkLWzgkBV+2rYIT6jB7ZWi0D14GlV9/bu5AdsmKW1cQmV2X8lC5+Gk3FfIspE4n1YPTJzeNZU1h/V" +
    "qbVA2QAXBoIMAQl8AAcLAQABIwMBAQVdABAAAAyAzgoBzeYI4QAA",
};
