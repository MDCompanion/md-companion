MD Companion for Linux handhelds with two screens
=================================================

An early test version. One player has used version 0.71 on a real Anbernic
RG DS Plus. This version, 0.72, has never been run on a real handheld, and
Sega CD has never been run on one at all. We promise nothing about its speed.
Keep a copy of your saves.

Made for: Anbernic RG DS and RG DS Plus with BananaOS (64-bit ARM).

MD Companion plays your own Mega Drive, Genesis and Sega CD games on the upper
screen and shows maps, status and more for many of them on the lower one. No
games or BIOS files are included.


Install
-------
1. Put the first memory card, the system's own, in a computer. The app has to
   be on this card: from a second card it does not see what is on the first.
2. Unpack this archive into the folder roms/ports on the card. You then have
   roms/ports/MD Companion.sh and the folder roms/ports/MDCompanion.
3. Your games go into roms/megadrive. All of them are in the list, also those
   in roms/megadrive on a second card.
4. On the handheld, open Ports and start MD Companion.


Sega CD
-------
- Games go into roms/megacd, on either card. Each one is a .cue with all its
  tracks, loose or together in one ZIP. CHD can't be used.
- MD Companion finds that folder by itself. Add each new disc to the list once:
  open Add games and choose the files there.
- A disc needs the BIOS of its region (US, Europe or Japan): an unzipped .bin
  file of 128 KB. Put your BIOS files into the folder bios on the card that
  MD Companion is on.


Games in other folders
----------------------
In Add games you can choose more folders with games, and another folder for the
BIOS, on either card. Move with the D-pad, open with A, go back with B, or tap
the lower screen. Your folders stay chosen, also while a card is out.


Playing
-------
- A chooses, B goes back, by the letters on the handheld.
- F opens the menu, and so does Select. F + Start leaves MD Companion.
- Select + R1 saves a state, Select + L1 loads it.
- The lower screen is worked by touch.


Saves
-----
- Saves, states and settings are in roms/ports/MDCompanion, in the folders
  saves and own. Copy both to keep them safe.
- Export saves writes a backup file into roms/ports/MDCompanion. Earlier backups
  stay there.
- A game's own save reaches the card within about two seconds. Wait that long
  after saving before you close the lid.
- To update, unpack the newer archive over the old one. Your saves stay.
- To remove it, delete "MD Companion.sh" and the folder MDCompanion.


If it does not start, or something looks wrong
----------------------------------------------
Please send roms/ports/MDCompanion/MDCompanion.log (the time before that:
MDCompanion.old.log), with what you saw. In a game, Menu > Advanced > Test
report writes a report into the same folder. Both can hold the names of your
game files. Please never send games or saves.


Licences
--------
MD Companion: LICENSE.txt. Work it builds on: NOTICES.txt, and every licence in
full under Menu > Advanced > About > Licences.
