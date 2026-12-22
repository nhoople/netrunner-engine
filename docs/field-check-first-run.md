# Field check: the first run over every choice

What `npx tsx scripts/field-check.ts --all` listed on 2026-12-22, before any test was added for it. It is a snapshot: line numbers move. To see where a file stands now, run the check on it (`--files src/<file>`, [field-check.md](field-check.md)). Delete this file once each area below has been through its list.

It found 685 choices and tests open 638 of them. It tried 4,406 changes: tests catch 2,474, and no test catches the 1,932 below. Not every one needs a test. A wrong label or prompt (the Wording column) makes no difference to the rules, and neither does the size of an effect that does nothing (`gain_credits.amount` on an option that gains 0).

| Area | Choices listed | Hides or shows | Cards offered | Who chooses | May decline | What an option does | Wording | No test opens |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 15 Keywords and credits | 36 | 0 | 24 | 28 | 24 | 20 | 51 | 4 |
| 12 Counters and advancement | 21 | 0 | 7 | 12 | 11 | 11 | 23 | 9 |
| 13 Search, shuffle and deck order | 73 | 3 | 56 | 48 | 48 | 24 | 95 | 9 |
| 11 Turn structure and actions | 43 | 0 | 21 | 21 | 17 | 33 | 47 | 3 |
| 10 Card flags | 1 | 2 | 0 | 0 | 0 | 0 | 1 | 0 |
| 1 Hosting and trash | 102 | 0 | 41 | 49 | 45 | 26 | 120 | 5 |
| 2 Uninstall, ice removal, run position, rearrange | 24 | 0 | 6 | 9 | 10 | 6 | 28 | 3 |
| 3 Swap | 18 | 1 | 6 | 7 | 5 | 5 | 22 | 0 |
| 4 Visibility | 48 | 1 | 34 | 18 | 24 | 18 | 54 | 2 |
| 5 Corp install | 11 | 4 | 6 | 5 | 3 | 15 | 22 | 1 |
| 6 Runner install | 29 | 2 | 8 | 15 | 11 | 17 | 39 | 1 |
| 7 Rez and derez | 38 | 0 | 22 | 22 | 19 | 20 | 53 | 1 |
| 8 Access | 31 | 1 | 13 | 16 | 15 | 28 | 34 | 1 |
| 9 Damage and prevention | 16 | 1 | 7 | 11 | 12 | 12 | 20 | 3 |
| 14 Run flow | 21 | 0 | 9 | 10 | 8 | 13 | 25 | 0 |
| 16 Setup and end | 3 | 2 | 2 | 0 | 1 | 0 | 4 | 0 |
| RA-1 Timing and triggers | 45 | 1 | 9 | 15 | 12 | 89 | 53 | 5 |
| RA-2 Continuous effects | 18 | 0 | 15 | 12 | 15 | 6 | 16 | 0 |
| All | 578 | 18 | 286 | 298 | 280 | 343 | 707 | 47 |

Paths are under `src/`. Each line is a choice, then the changes to it that no test catches.

## 15 Keywords and credits

- effects/keywordsAndCredits/gainKinds.ts:58 (gain\_lycian\_subtype): decline label; option labels
- effects/keywordsAndCredits/gainKinds.ts:88 (may\_gain\_click\_then\_tag\_at\_turn\_end): decline label; option labels; who chooses
- effects/keywordsAndCredits/hostedCreditPrimitives.ts:123 (may\_take\_any\_hosted\_credits\_skip\_breach): decline label; may not decline; offers all but the first option; take\_hosted\_credits\_skip\_breach.amount; option labels
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:1055 (win\_jackpot\_take\_credits): option labels; who chooses
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:1079 (win\_standard\_procedure): may decline; offers all but the last option; option labels; who chooses
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:1141 (sealed\_vault\_store\_from\_pool): may decline; offers all but the first option; offers all but the last option; option labels; who chooses
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:1166 (take\_to\_pool): may decline; offers all but the last option; option labels; who chooses
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:1238 (spend\_x\_remove\_tags): decline label; may not decline; offers all but the first option; offers all but the last option; option labels; who chooses
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:1330 (may\_move\_up\_to\_credits\_from\_pool\_to\_self): decline label; may not decline; offers all but the first option; option labels; who chooses
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:1399 (lose\_2\_per\_resource\_or\_trash): may decline; option labels; who chooses
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:1421 (pay\_or\_trash\_top\_stack): offers all but the last option; lose\_credits.amount; lose\_credits.side; option labels; who chooses
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:149 (may\_give\_runner\_credits\_then): decline label; may not decline; option labels; who chooses
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:1504 (resolve\_two): may decline; offers all but the first option; offers all but the last option; draw.amount; draw.side; remove\_tags.amount; option labels; who chooses
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:1543 (pay\_credits\_or\_trash\_installed): may decline; offers all but the last option; lose\_credits.amount; lose\_credits.side; option labels
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:1552 (tallie\_perrault\_on\_ops\_trashed): decline label; option labels; who chooses
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:238 (charge): option labels
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:293 (fully\_operational\_step): may decline; offers all but the last option; draw.amount; draw.side; option labels; who chooses
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:358 (may\_take\_bad\_publicity\_then\_add\_agenda\_counters\_equal\_to\_bad\_publicity): decline label; may not decline; offers all but the first option; give\_bad\_publicity.amount; option labels; who chooses
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:456 (lawyer\_up): may decline; offers all but the first option; remove\_tags.amount; option labels; who chooses
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:476 (remove\_bad\_publicity\_up\_to): option labels
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:512 (may\_gain\_7\_or\_7\_meat\_if\_tagged): decline label; may not decline; offers all but the last option; meat\_damage.amount; option labels; who chooses
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:541 (choose\_x\_and\_load\_power): may decline; offers all but the first option; offers all but the last option; option labels; who chooses
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:566 (tag\_or\_end\_the\_run): may decline; offers all but the last option; option labels
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:599 (take\_any\_hosted\_credits): may decline; offers all but the first option; take\_hosted\_credits.amount; option labels; who chooses
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:624 (o2\_shortage\_runner\_may\_trash\_random\_grip\_or\_corp\_gains\_clicks): decline label; offers all but the first option; option labels; who chooses
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:657 (choose\_type): may decline; offers all but the last option; option labels; who chooses
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:675 (resolve\_biased\_reporting): decline label; option labels; who chooses
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:746 (mark\_yale\_spend\_any\_agenda\_counter\_gain\_2): may decline; option labels; who chooses
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:853 (may\_spend\_voting\_machine\_lose\_click): decline label; may not decline; option labels; who chooses
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:908 (cotc\_azmari\_name\_card\_type): may decline; offers all but the last option; option labels; who chooses
- effects/keywordsAndCredits/payKinds.ts:112 (may\_pay\_credits\_for\_trash\_programs\_per\_advancement): decline label
- effects/keywordsAndCredits/payKinds.ts:158 (may\_pay\_credits\_for\_shuffle\_installed\_runner\_per\_advancement): decline label; may not decline; lose\_credits.amount; lose\_credits.side; option labels; who chooses
- effects/keywordsAndCredits/payKinds.ts:248 (pay\_rez\_additional\_cost): option labels; who chooses
- effects/keywordsAndCredits/payKinds.ts:336 (may\_pay\_credits\_gain\_click\_trash\_at\_turn\_end\_if\_no\_successful\_run): decline label; may not decline; option labels; who chooses
- effects/keywordsAndCredits/payKinds.ts:55 (may\_pay\_credits\_add\_virus\_counter): decline label; may not decline; offers all but the first option; pay\_credits\_add\_virus\_counter.amount; pay\_credits\_add\_virus\_counter.credits; option labels; who chooses
- state/keywordsAndCredits/keywords.ts:67 (offerSabotagePick): gain\_credits.amount; gain\_credits.side; option labels

No test opens:

- effects/keywordsAndCredits/badPublicityPrimitives.ts:32 (may\_host\_bad\_publicity\_then)
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:820 (give\_bad\_publicity\_unless\_corp\_pays)
- effects/keywordsAndCredits/keywordAndCreditKinds.ts:998 (net\_mercur\_place\_or\_draw)
- effects/keywordsAndCredits/payKinds.ts:264 (may\_pay\_place)

## 12 Counters and advancement

- effects/counters/counterKinds.ts:1146 (place\_agenda\_counter): may decline; offers all but the first option; option labels; who chooses
- effects/counters/counterKinds.ts:115 (add\_or\_remove\_power): may decline; remove\_power\_counter.amount; option labels; who chooses
- effects/counters/counterKinds.ts:1193 (tennin\_place\_advancement\_on\_installed): decline label; option labels; who chooses
- effects/counters/counterKinds.ts:150 (place\_advancement\_on\_root\_of\_this\_server): may decline; offers one more card from the zone; option labels; who chooses
- effects/counters/counterKinds.ts:296 (helium3\_place\_up\_to\_2\_power): decline label; may not decline; offers all but the first option; offers one more card from the zone
- effects/counters/counterKinds.ts:322 (move\_virus\_counters): may decline; move\_incubator\_apply.amount; option labels; who chooses
- effects/counters/counterKinds.ts:373 (rex\_campaign\_when\_empty): remove\_bad\_publicity.amount; option labels; who chooses
- effects/counters/counterKinds.ts:442 (spend\_credits\_place\_power\_counters): gain\_credits.side; option labels
- effects/counters/counterKinds.ts:612 (move\_counter): may decline; offers one more card from the zone; option labels; who chooses
- effects/counters/counterKinds.ts:654 (move\_friday\_chip\_virus): may decline; option labels
- effects/counters/counterKinds.ts:787 (may\_spend\_to\_place\_power): decline label; option labels; who chooses
- effects/counters/counterKinds.ts:806 (place\_x\_counters): option labels; who chooses
- effects/counters/counterKinds.ts:884 (advance\_sso\_ice): who chooses
- effects/counters/counterKinds.ts:930 (tdatd\_oduduwa\_encounter): decline label; option labels; who chooses
- effects/counters/placeKinds.ts:413 (place\_up\_to): decline label; may not decline; offers all but the last option
- effects/counters/placeKinds.ts:664 (may\_place\_up\_to\_advancements\_on\_remote\_root\_then\_access\_unless\_pay): decline label; may not decline; option labels
- effects/counters/placeKinds.ts:683 (place\_advancements\_then\_access\_unless\_pay): option labels
- effects/counters/removeKinds.ts:173 (remove\_co\_2\_look\_rd): option labels
- effects/counters/removeKinds.ts:268 (remove\_all\_virus\_from\_one\_installed): may decline
- effects/counters/removeKinds.ts:309 (may\_remove\_advancement\_from\_installed\_gain\_credits): decline label; may not decline; offers all but the first option; remove\_advancement\_from\_installed\_gain\_credits.credits; option labels; who chooses
- state/counters/advanceTargets.ts:117 (openAdvanceTargetChoice): move\_advancements\_resolve.amount; place\_advancements.anyCard; place\_advancements.excludeSelf; place\_advancements.preferNotInstalledThisTurn; place\_advancements.sameServerRootAsSource; place\_advancements.sameServerRootOrIceAsSource

No test opens:

- effects/counters/counterKinds.ts:240 (may\_place\_advancement\_on\_self\_meat)
- effects/counters/counterKinds.ts:847 (tdatd\_knobkierie\_place\_virus)
- effects/counters/counterKinds.ts:981 (win\_contaminate)
- effects/counters/counterKinds.ts:1055 (move\_mumbad\_construction\_advancement\_to\_faceup)
- effects/counters/placeKinds.ts:117 (place\_virus\_on\_program\_that\_received\_virus\_this\_turn)
- effects/counters/removeKinds.ts:88 (remove\_bigger\_picture\_tags)
- effects/counters/removeKinds.ts:135 (remove\_enforcement\_tags)
- effects/counters/removeKinds.ts:239 (remove\_nihilist\_virus\_from)
- effects/counters/removeKinds.ts:368 (remove\_power\_from\_hosted\_card\_install\_at\_zero\_ignore\_costs)

## 13 Search, shuffle and deck order

- effects/searchAndDeck/addKinds.ts:106 (may\_add\_archives\_card\_to\_rd\_top): decline label; may not decline; option labels
- effects/searchAndDeck/addKinds.ts:167 (add\_from\_heap\_to\_grip): may decline; option labels
- effects/searchAndDeck/addKinds.ts:205 (may\_add\_hq\_agenda\_ap\_lte\_to\_score): decline label; option labels
- effects/searchAndDeck/addKinds.ts:300 (may\_add\_archives\_card\_to\_rd\_top\_or\_bottom): decline label; may not decline; offers all but the first option; offers all but the last option; add\_archives\_card\_to\_rd.position; option labels; who chooses
- effects/searchAndDeck/addKinds.ts:339 (add\_installed\_runner\_to\_grip): may decline; option labels
- effects/searchAndDeck/addKinds.ts:382 (may\_add\_hosted\_card\_to\_grip): decline label; may not decline; option labels
- effects/searchAndDeck/addKinds.ts:448 (may\_add\_from\_heap\_to\_stack\_bottom): decline label; may not decline; offers all but the first option; option labels; who chooses
- effects/searchAndDeck/addKinds.ts:502 (may\_add\_from\_heap\_to\_stack\_top): decline label; may not decline; option labels; who chooses
- effects/searchAndDeck/addKinds.ts:562 (may\_add\_one\_of\_card\_ids\_to\_stack\_bottom): decline label; may not decline; offers one more card from the zone; option labels; who chooses
- effects/searchAndDeck/addKinds.ts:676 (add\_installed\_resource\_to\_stack\_top): may decline; option labels
- effects/searchAndDeck/addKinds.ts:707 (add\_installed\_program\_to\_stack\_top): option labels
- effects/searchAndDeck/archivesAndHeapRetrievalKinds.ts:137 (deja\_vu\_from\_heap): may decline; option labels; who chooses
- effects/searchAndDeck/archivesAndHeapRetrievalKinds.ts:215 (pick\_facedown\_archives): may decline; offers all but the last option; pick\_facedown\_archives.remaining; option labels; who chooses
- effects/searchAndDeck/archivesAndHeapRetrievalKinds.ts:283 (may\_add\_operation\_from\_archives\_to\_hq): offers one more card from the zone
- effects/searchAndDeck/archivesAndHeapRetrievalKinds.ts:339 (cotc\_next\_sapphire\_archives\_to\_hq): decline label; may not decline; pick\_next\_sapphire\_archives.remaining; option labels; who chooses
- effects/searchAndDeck/deckOrderKinds.ts:1006 (add\_n\_hq\_to\_top\_rd\_continue): may decline; offers all but the first option; offers all but the last option; add\_n\_hq\_to\_top\_rd\_continue.remaining; option labels
- effects/searchAndDeck/deckOrderKinds.ts:1085 (draw\_next\_sapphire): draw.amount; draw.side; option labels; who chooses
- effects/searchAndDeck/deckOrderKinds.ts:109 (offerDiscardDownToHandSize): may decline; option labels; who chooses
- effects/searchAndDeck/deckOrderKinds.ts:1096 (cotc\_next\_sapphire\_hq\_to\_rd): decline label; may not decline; offers all but the last option; pick\_next\_sapphire\_hq.remaining; option labels; who chooses
- effects/searchAndDeck/deckOrderKinds.ts:1141 (cotc\_anansi\_arrange\_rd): may decline; offers all but the first option; offers all but the last option; option labels
- effects/searchAndDeck/deckOrderKinds.ts:1237 (may\_add\_archives\_card\_to\_rd\_bottom\_only): decline label; may not decline; option labels; who chooses
- effects/searchAndDeck/deckOrderKinds.ts:1287 (tdatd\_sadaka\_arrange): offers all but the first option; offers all but the last option; option labels
- effects/searchAndDeck/deckOrderKinds.ts:1366 (choose\_card\_type\_reveal\_stack\_top): may decline; offers all but the last option; option labels; who chooses
- effects/searchAndDeck/deckOrderKinds.ts:141 (offerStackArrangeChoice): may decline; offers all but the first option; offers all but the last option; option labels
- effects/searchAndDeck/deckOrderKinds.ts:1456 (choose\_hq): may decline; offers one more card from the zone; option labels; who chooses
- effects/searchAndDeck/deckOrderKinds.ts:205 (draw\_n\_then\_bottom\_one\_of\_drawn): may decline; offers all but the first option; offers all but the last option; offers one more card from the zone; option labels; who chooses
- effects/searchAndDeck/deckOrderKinds.ts:350 (hq\_to\_top\_rd): may decline; offers all but the first option; offers all but the last option; option labels
- effects/searchAndDeck/deckOrderKinds.ts:432 (nihilist\_may\_remove\_2\_virus\_draw\_unless\_corp\_trash\_top\_rd): decline label; may not decline; offers all but the first option; offers all but the last option; offers one more card from the zone; remove\_nihilist\_virus\_from.amount; option labels; who chooses
- effects/searchAndDeck/deckOrderKinds.ts:452 (nihilist\_corp\_trash\_top\_rd\_or\_runner\_draws\_2): may decline; draw.amount; option labels; who chooses
- effects/searchAndDeck/deckOrderKinds.ts:48 (offerSiStackTrashOrArrange): decline label; may not decline; offers all but the first option; offers all but the last option; option labels; who chooses
- effects/searchAndDeck/deckOrderKinds.ts:553 (reeducation\_hq\_bottom\_rd\_draw\_runner\_grip\_to\_stack): decline label; option labels
- effects/searchAndDeck/deckOrderKinds.ts:578 (pick\_continue): decline label; offers all but the last option; option labels; who chooses
- effects/searchAndDeck/deckOrderKinds.ts:669 (corp\_draw\_syn\_attack\_discard\_2\_or\_4): offers all but the last option; choose\_syn\_attack\_discard.remaining; option labels; who chooses
- effects/searchAndDeck/deckOrderKinds.ts:690 (levy\_take\_program\_rest\_bottom): may decline; offers one more card from the zone; option labels; prompt; who chooses
- effects/searchAndDeck/deckOrderKinds.ts:723 (choose\_n\_grip\_to\_stack\_top): may decline; offers all but the last option; option labels; who chooses
- effects/searchAndDeck/deckOrderKinds.ts:768 (choose\_n\_grip\_to\_stack\_top\_continue): may decline; offers all but the last option; option labels; who chooses
- effects/searchAndDeck/deckOrderKinds.ts:809 (dtwn\_bacterial\_programming): may decline; option labels
- effects/searchAndDeck/deckOrderKinds.ts:864 (dtwn\_bacterial\_partition): decline label; offers all but the first option; offers all but the last option; option labels; who chooses
- effects/searchAndDeck/deckOrderKinds.ts:939 (sensie\_add\_one\_hq\_to\_bottom\_rd): may decline; offers all but the first option; offers all but the last option; option labels; who chooses
- effects/searchAndDeck/draw.ts:323 (draw\_up\_to): gain\_credits.amount; gain\_credits.side; option labels; prompt; who chooses
- effects/searchAndDeck/searchAndArrange.ts:219 (finishRdArrange): decline label; may not decline; offers all but the first option; draw.amount; draw.side; option labels; who chooses
- effects/searchAndDeck/searchAndArrange.ts:277 (offerCultivateTrashChoice): may decline; offers all but the last option
- effects/searchAndDeck/searchAndArrange.ts:298 (offerCultivateHqChoice): may decline; offers all but the last option; option labels; who chooses
- effects/searchAndDeck/searchAndShuffleKinds.ts:1024 (search\_stack\_take\_to\_grip): may decline; offers all but the last option; option labels; who chooses
- effects/searchAndDeck/searchAndShuffleKinds.ts:1042 (shuffle\_any\_hq\_draw): decline label; offers all but the last option; option labels; who chooses
- effects/searchAndDeck/searchAndShuffleKinds.ts:1174 (search\_rosetta\_rfg\_program\_install\_non\_virus): option labels; who chooses
- effects/searchAndDeck/searchAndShuffleKinds.ts:1249 (shuffle\_n\_heap\_cards\_into\_stack\_per\_power\_counter): may decline; option labels; who chooses
- effects/searchAndDeck/searchAndShuffleKinds.ts:1295 (shuffle\_trope\_pick): may decline; offers all but the last option; option labels; who chooses
- effects/searchAndDeck/searchAndShuffleKinds.ts:175 (shuffle\_distract\_archives): may decline; gain\_credits.amount; gain\_credits.side; shuffle\_distract\_one.remainingAfter; option labels; who chooses
- effects/searchAndDeck/searchAndShuffleKinds.ts:227 (shuffle\_one\_grip\_into\_stack): may decline; offers all but the first option; offers all but the last option; option labels; who chooses
- effects/searchAndDeck/searchAndShuffleKinds.ts:355 (shuffle\_n\_installed\_runner\_into\_stack): may decline; offers all but the last option; option labels; who chooses
- effects/searchAndDeck/searchAndShuffleKinds.ts:378 (shuffle\_installed\_pick): may decline; option labels; who chooses
- effects/searchAndDeck/searchAndShuffleKinds.ts:403 (search\_rd\_or\_archives\_agenda\_to\_bottom\_rd): may decline
- effects/searchAndDeck/searchAndShuffleKinds.ts:639 (shuffle\_hq): decline label; offers all but the first option; option labels; who chooses
- effects/searchAndDeck/searchAndShuffleKinds.ts:715 (search\_compile): decline label; **flag** optionCountHidden; option labels
- effects/searchAndDeck/searchAndShuffleKinds.ts:90 (offerHeapShufflePick): option labels; who chooses
- effects/searchAndDeck/searchAndShuffleKinds.ts:912 (search\_foundry\_copy\_to\_hq): decline label
- effects/searchAndDeck/searchKinds.ts:1152 (search\_stack\_same\_title\_may\_install\_paying): search\_stack\_same\_title\_may\_install\_paying.amount; search\_stack\_same\_title\_may\_install\_paying.n; search\_stack\_same\_title\_may\_install\_paying.x; who chooses
- effects/searchAndDeck/searchKinds.ts:1383 (may\_search\_rd\_install\_rez\_ignore\_costs): decline label; **flag** hiddenFromOpponent; offers all but the last option; offers one more card from the zone; option labels
- effects/searchAndDeck/searchKinds.ts:1469 (search\_install\_non\_daemon): who chooses
- effects/searchAndDeck/searchKinds.ts:1504 (search\_zone): decline label; option labels
- effects/searchAndDeck/searchKinds.ts:218 (search\_stack\_subtype\_may\_install): decline label; offers one more card from the zone; option labels
- effects/searchAndDeck/searchKinds.ts:379 (search\_rd\_reveal\_may\_install\_ignore\_costs\_else\_hq): decline label; may not decline; offers all but the last option; option labels; who chooses
- effects/searchAndDeck/searchKinds.ts:408 (search\_rd\_reveal\_pick\_install\_or\_hq): may decline; option labels
- effects/searchAndDeck/searchKinds.ts:608 (search\_stack\_icebreaker): **flag** look; offers one more card from the zone; search\_stack\_icebreaker\_resolve.fail; option labels
- effects/searchAndDeck/searchKinds.ts:689 (search\_stack\_icebreaker\_resolve): option labels; who chooses
- effects/searchAndDeck/searchKinds.ts:894 (search\_zone\_agenda\_to\_hq\_or\_rd\_bottom): may decline
- effects/searchAndDeck/shuffleKinds.ts:248 (shuffle\_pick\_continue): may decline; offers all but the first option; offers all but the last option; shuffle\_pick\_continue.need; option labels; who chooses
- effects/searchAndDeck/shuffleKinds.ts:336 (shuffle\_up\_to\_n\_heap\_cards\_with\_trash\_abilities\_into\_stack\_continue): decline label; shuffle\_up\_to\_n\_heap\_cards\_with\_trash\_abilities\_into\_stack\_continue.maxRemaining; option labels; who chooses
- effects/searchAndDeck/shuffleKinds.ts:379 (shuffle\_up\_to\_n\_distinct\_heap\_titles\_into\_stack): decline label; may not decline; shuffle\_up\_to\_n\_distinct\_heap\_titles\_into\_stack\_continue.maxRemaining; option labels; who chooses
- effects/searchAndDeck/shuffleKinds.ts:502 (shuffle\_installed\_runner\_into\_stack): may decline; option labels; who chooses
- effects/searchAndDeck/shuffleKinds.ts:734 (may\_shuffle\_title\_from\_heap\_into\_stack): decline label; offers one more card from the zone; who chooses
- effects/searchAndDeck/shuffleKinds.ts:93 (shuffle\_any\_number\_hq\_to\_rd): decline label; may not decline; offers all but the first option; offers all but the last option; option labels; who chooses

No test opens:

- effects/searchAndDeck/archivesAndHeapRetrievalKinds.ts:379 (pick\_next\_sapphire\_archives)
- effects/searchAndDeck/archivesAndHeapRetrievalKinds.ts:417 (pick\_next\_sapphire\_hq)
- effects/searchAndDeck/deckOrderKinds.ts:86 (offerSiStackArrangeChoice)
- effects/searchAndDeck/deckOrderKinds.ts:1412 (add\_installed\_program\_to\_stack\_bottom)
- effects/searchAndDeck/deckOrderKinds.ts:1492 (bamboo\_dome\_order\_rest)
- effects/searchAndDeck/searchAndArrange.ts:158 (offerBurnerMoves)
- effects/searchAndDeck/searchAndShuffleKinds.ts:337 (shuffle\_white\_hat\_one)
- effects/searchAndDeck/searchAndShuffleKinds.ts:584 (shuffle\_one\_archives\_into\_rd)
- effects/searchAndDeck/shuffleKinds.ts:447 (shuffle\_up\_to\_n\_distinct\_heap\_titles\_into\_stack\_continue)

## 11 Turn structure and actions

- actions/apply.ts:1604 (basic\_run): decline label; gain\_credits.amount; gain\_credits.side; option labels; who chooses
- actions/chooseOption.ts:419 (chooseOption): decline label; gain\_credits.amount; gain\_credits.side
- actions/costCards.ts:289 (offer): gain\_credits.amount; gain\_credits.side; prompt; who chooses
- actions/costCards.ts:319 (offer): offers one more card from the zone; gain\_credits.amount; gain\_credits.side
- actions/costCards.ts:350 (openInstallTrashChoice): prompt
- actions/costCards.ts:380 (openCostChoice): prompt
- actions/costCards.ts:411 (openCostXChoice): prompt; who chooses
- actions/play.ts:1170 (playEvent): may decline; offers all but the first option; offers all but the last option; gain\_credits.amount; gain\_credits.side; option labels; who chooses
- actions/play.ts:744 (playOperation): gain\_credits.amount; gain\_credits.side; who chooses
- actions/play.ts:767 (playOperation): may decline; gain\_credits.amount; gain\_credits.side; option labels; who chooses
- effects/turnAndActions/breakAndPlayHooks.ts:132 (fireAfterBreakSubroutineHooks): decline label; may not decline; option labels
- effects/turnAndActions/breakKinds.ts:105 (openSpareSubroutineChoice): gain\_credits.amount; gain\_credits.side; option labels
- effects/turnAndActions/breakKinds.ts:204 (score\_unorthodox\_predictions\_on): may decline; offers all but the last option; option labels; who chooses
- effects/turnAndActions/breakKinds.ts:440 (break\_matryoshka): may decline; offers all but the first option; option labels
- effects/turnAndActions/breakKinds.ts:655 (break\_sentry\_or\_code\_gates): option labels; prompt; who chooses
- effects/turnAndActions/breakKinds.ts:764 (break\_etr\_subroutine\_trash\_installed): option labels; who chooses
- effects/turnAndActions/breakKinds.ts:944 (spend\_x\_pump\_and\_break): decline label; may not decline; offers all but the last option; option labels; who chooses
- effects/turnAndActions/playKinds.ts:126 (play\_event\_from\_heap\_paying\_costs): offers one more card from the zone; option labels; who chooses
- effects/turnAndActions/playKinds.ts:193 (may\_play\_transaction\_from\_archives): offers one more card from the zone
- effects/turnAndActions/playKinds.ts:311 (may\_play\_operation\_from\_hq): decline label; offers all but the last option; option labels
- effects/turnAndActions/playKinds.ts:364 (may\_play\_nonterminal\_operation\_from\_hq): decline label; option labels
- effects/turnAndActions/playKinds.ts:53 (may\_play\_or\_install\_from\_hq): offers all but the last option; offers one more card from the zone
- effects/turnAndActions/scoreAndForfeitKinds.ts:119 (score\_profiteering\_on): may decline; offers all but the first option; offers all but the last option; option labels; who chooses
- effects/turnAndActions/scoreAndForfeitKinds.ts:171 (score\_facedown\_agenda\_from\_archives\_if\_clean): decline label; offers one more card from the zone; option labels
- effects/turnAndActions/scoreAndForfeitKinds.ts:310 (may\_forfeit\_return\_stolen): decline label; option labels
- effects/turnAndActions/scoreAndForfeitKinds.ts:417 (resolve\_when\_scored\_on\_scored\_agenda): option labels
- effects/turnAndActions/scoreAndForfeitKinds.ts:429 (gain\_text\_of\_runner\_scored\_agenda): option labels; who chooses
- effects/turnAndActions/scoreAndForfeitKinds.ts:456 (score\_another\_installed\_copy\_of\_self): may decline; option labels; who chooses
- effects/turnAndActions/scoreAndForfeitKinds.ts:508 (may\_score\_bifrost\_trigger\_scored\_agenda\_on): decline label; may not decline; offers all but the last option; offers one more card from the zone; option labels; who chooses
- effects/turnAndActions/scoreAndForfeitKinds.ts:546 (score\_bifrost\_fire\_scored\_agenda\_on): may decline; option labels; who chooses
- effects/turnAndActions/turnAndActionKinds.ts:180 (turn\_begin\_continue): decline label; may not decline; offers all but the last option; place\_adv\_on\_ice.mustPick; place\_adv\_on\_ice.remaining; turn\_begin\_continue.mustPick; turn\_begin\_continue.remaining; option labels; who chooses
- effects/turnAndActions/turnAndActionKinds.ts:280 (accelerated\_diagnostics): decline label
- effects/turnAndActions/turnAndActionKinds.ts:345 (trace\_troll\_success): may decline; option labels; who chooses
- effects/turnAndActions/turnAndActionKinds.ts:482 (cotc\_white\_hat): gain\_credits.amount; gain\_credits.side; trace.strength; option labels
- effects/turnAndActions/turnAndActionKinds.ts:514 (trace\_kuwinda): may decline; core\_damage.amount; trace.strength; option labels; who chooses
- effects/turnAndActions/turnAndActionKinds.ts:551 (play\_current\_from\_hq\_or\_archives): may decline; option labels
- effects/turnAndActions/turnAndActionKinds.ts:633 (play\_archives\_transaction): offers all but the last option; offers one more card from the zone
- effects/turnAndActions/turnAndActionKinds.ts:742 (play\_ops\_from\_hq): offers all but the last option
- effects/turnAndActions/turnAndActionKinds.ts:837 (trace\_snatch\_and\_grab\_success): may decline; option labels
- effects/turnAndActions/turnAndActionKinds.ts:861 (psi\_differ\_redirect): may decline; option labels; who chooses
- effects/turnAndActions/turnAndActionKinds.ts:996 (play\_resolve): may decline; offers all but the first option; draw.amount; draw.side; gain\_credits.amount; gain\_credits.side; option labels; who chooses
- legality/checkpointRules.ts:209 (checkCardRestrictions): gain\_credits.amount; gain\_credits.side
- legality/checkpointRules.ts:380 (offerRootEntry): decline label; gain\_credits.amount; gain\_credits.side; option labels

No test opens:

- effects/turnAndActions/scoreAndForfeitKinds.ts:594 (may\_corp\_forfeit\_liberated\_chela\_or\_score)
- effects/turnAndActions/scoreAndForfeitKinds.ts:629 (corp\_forfeit\_rfg)
- effects/turnAndActions/turnAndActionKinds.ts:430 (play\_event\_from\_heap)

## 10 Card flags

- state/cardFlags/cardDeclarations.ts:61 (offer): **flag** hiddenFromOpponent; **flag** optionCountHidden; prompt

## 1 Hosting and trash

- effects/hostingAndTrash/corpHandAndDeckTrashKinds.ts:107 (power\_shutdown): may decline; option labels
- effects/hostingAndTrash/corpHandAndDeckTrashKinds.ts:222 (trash\_any\_number\_from\_hq): decline label; offers all but the last option; option labels; who chooses
- effects/hostingAndTrash/corpHandAndDeckTrashKinds.ts:324 (may\_trash\_hq\_then): decline label; may not decline; draw.amount; draw.side; gain\_credits.amount; gain\_credits.side; option labels
- effects/hostingAndTrash/corpHandAndDeckTrashKinds.ts:401 (trash\_hq\_reencounter\_passed\_ice): may decline; option labels; who chooses
- effects/hostingAndTrash/corpHandAndDeckTrashKinds.ts:459 (trash\_whampoa\_hq\_archives\_to\_rd\_bottom): may decline; option labels
- effects/hostingAndTrash/corpHandAndDeckTrashKinds.ts:490 (choose\_syn\_attack\_discard): may decline; choose\_syn\_attack\_discard.remaining; option labels; who chooses
- effects/hostingAndTrash/corpHandAndDeckTrashKinds.ts:530 (trash\_distract\_hq\_shuffle\_archives): may decline; shuffle\_distract\_archives.remaining; trash\_distract\_hq\_one.remainingAfter; option labels; who chooses
- effects/hostingAndTrash/corpHandAndDeckTrashKinds.ts:567 (trash\_distract\_hq\_one): decline label; trash\_distract\_hq\_one.remainingAfter; option labels; who chooses
- effects/hostingAndTrash/corpHandAndDeckTrashKinds.ts:593 (trash\_twins\_hq\_copy\_reencounter): offers one more card from the zone
- effects/hostingAndTrash/corpHandAndDeckTrashKinds.ts:659 (trash\_sadaka\_hq\_resolve): offers one more card from the zone; option labels; who chooses
- effects/hostingAndTrash/corpHandAndDeckTrashKinds.ts:70 (applyTrashAnyHqThenGainPerCard): decline label; option labels; who chooses
- effects/hostingAndTrash/corpInstalledTrashKinds.ts:1148 (may\_trash\_other\_installed\_gain\_printed\_install\_and\_draw): decline label; option labels
- effects/hostingAndTrash/corpInstalledTrashKinds.ts:1252 (trash\_top\_n\_may\_install\_discount): decline label; may not decline; offers all but the last option; install\_runner\_card.discount; option labels; who chooses
- effects/hostingAndTrash/corpInstalledTrashKinds.ts:1268 (trash\_type\_may\_pay\_3\_prevent): option labels
- effects/hostingAndTrash/corpInstalledTrashKinds.ts:1395 (trash\_emergent\_continue): decline label; option labels
- effects/hostingAndTrash/corpInstalledTrashKinds.ts:1455 (trash\_rezzed\_paying\_trash\_cost): decline label; may not decline; offers one more card from the zone
- effects/hostingAndTrash/corpInstalledTrashKinds.ts:1562 (trash\_installed\_prevent\_damage): may decline; option labels; who chooses
- effects/hostingAndTrash/corpInstalledTrashKinds.ts:1595 (win\_embezzle): option labels
- effects/hostingAndTrash/corpInstalledTrashKinds.ts:1738 (trash\_any\_rezzed\_gain\_3\_each): decline label; option labels
- effects/hostingAndTrash/corpInstalledTrashKinds.ts:1864 (trash\_aginfusion\_approached\_unrezzed\_redirect): option labels
- effects/hostingAndTrash/corpInstalledTrashKinds.ts:1890 (trash\_rezzed\_ice\_additional\_cost): offers one more card from the zone; option labels; who chooses
- effects/hostingAndTrash/corpInstalledTrashKinds.ts:1926 (trash\_remote\_root): option labels
- effects/hostingAndTrash/corpInstalledTrashKinds.ts:359 (game\_over\_process\_card): option labels
- effects/hostingAndTrash/corpInstalledTrashKinds.ts:482 (corp\_trash\_ice\_protecting\_server): option labels
- effects/hostingAndTrash/corpInstalledTrashKinds.ts:562 (trash\_any\_rezzed\_give\_tags): decline label; option labels
- effects/hostingAndTrash/corpInstalledTrashKinds.ts:595 (trash\_project\_ares\_next): may decline; offers all but the first option; offers all but the last option; option labels; who chooses
- effects/hostingAndTrash/corpInstalledTrashKinds.ts:662 (trash\_next): decline label; option labels
- effects/hostingAndTrash/corpInstalledTrashKinds.ts:731 (may\_corp\_trash\_climactic\_ice): decline label; option labels
- effects/hostingAndTrash/corpInstalledTrashKinds.ts:760 (may\_trash\_name\_agenda\_steal\_ignore\_costs): decline label; offers all but the first option; offers all but the last option
- effects/hostingAndTrash/corpInstalledTrashKinds.ts:912 (may\_trash\_installed): decline label; offers one more card from the zone; option labels
- effects/hostingAndTrash/corpInstalledTrashKinds.ts:944 (trash\_rezzed\_accessed): decline label
- effects/hostingAndTrash/hostKinds.ts:199 (may\_host\_one\_program\_or\_hardware\_from\_grip\_faceup): decline label
- effects/hostingAndTrash/hostKinds.ts:342 (host\_gmod\_identity\_from\_outside\_game): host\_gmod\_identity.requireFactionMismatchWithRunnerIdentity
- effects/hostingAndTrash/hostKinds.ts:532 (host\_installed\_trojan\_on\_attacked\_ice): decline label; may not decline
- effects/hostingAndTrash/hostedCardKinds.ts:1011 (host\_continue): decline label; option labels
- effects/hostingAndTrash/hostedCardKinds.ts:1033 (host\_on\_connection): may decline; option labels
- effects/hostingAndTrash/hostedCardKinds.ts:168 (caissa\_pawn\_host\_outermost\_central): may decline; offers all but the last option; offers one more card from the zone; option labels; who chooses
- effects/hostingAndTrash/hostedCardKinds.ts:242 (caissa\_rook\_host): option labels; who chooses
- effects/hostingAndTrash/hostedCardKinds.ts:303 (caissa\_bishop\_host): option labels
- effects/hostingAndTrash/hostedCardKinds.ts:363 (advance\_caissa\_host\_inward\_or\_install): may decline; offers all but the last option; offers one more card from the zone
- effects/hostingAndTrash/hostedCardKinds.ts:432 (gamedragon\_may\_host\_on\_icebreaker): decline label; option labels; who chooses
- effects/hostingAndTrash/hostedCardKinds.ts:461 (rehost\_on\_other\_ice): may decline; offers all but the first option; option labels; who chooses
- effects/hostingAndTrash/hostedCardKinds.ts:51 (offerBookmarkHostChoice): decline label; option labels
- effects/hostingAndTrash/hostedCardKinds.ts:572 (host\_on\_agenda): may decline
- effects/hostingAndTrash/hostedCardKinds.ts:625 (host\_on\_rezzed\_ice\_as\_condition): may decline; option labels; who chooses
- effects/hostingAndTrash/hostedCardKinds.ts:653 (glenn\_host\_from\_hq): may decline; offers all but the last option; option labels
- effects/hostingAndTrash/hostedCardKinds.ts:686 (glenn\_retrieve\_to\_hq): may decline; option labels; who chooses
- effects/hostingAndTrash/hostedCardKinds.ts:730 (host\_on\_scored\_agenda): may decline; offers all but the first option; offers all but the last option; option labels; who chooses
- effects/hostingAndTrash/hostedCardKinds.ts:785 (host\_on\_rezzed\_bioroid\_ice\_as\_condition): may decline; option labels; who chooses
- effects/hostingAndTrash/hostedCardKinds.ts:820 (host\_non\_virus\_program\_ignore\_cost): decline label
- effects/hostingAndTrash/hostedCardKinds.ts:867 (add\_hosted\_program\_to\_grip): decline label; may not decline; option labels; who chooses
- effects/hostingAndTrash/hostedCardKinds.ts:914 (win\_gebrselassie\_host): may decline; offers all but the first option; offers one more card from the zone; option labels; who chooses
- effects/hostingAndTrash/hostedCardKinds.ts:944 (host\_on\_installed\_resource\_as\_condition): may decline; option labels; who chooses
- effects/hostingAndTrash/runnerHandAndDeckTrashKinds.ts:135 (choose\_heap\_cards\_corp\_removes\_one): may decline; option labels; prompt
- effects/hostingAndTrash/runnerHandAndDeckTrashKinds.ts:222 (may\_trash\_from\_grip\_to\_draw): decline label; may not decline; option labels
- effects/hostingAndTrash/runnerHandAndDeckTrashKinds.ts:348 (trash\_up\_to\_grip\_cards\_gain\_credits\_each): decline label; offers all but the last option
- effects/hostingAndTrash/runnerHandAndDeckTrashKinds.ts:367 (may\_trash\_one\_from\_grip): decline label; option labels
- effects/hostingAndTrash/runnerHandAndDeckTrashKinds.ts:413 (may\_trash\_hardware\_from\_grip\_place\_hosted\_credits): decline label; offers all but the first option; offers one more card from the zone; trash\_grip\_hardware\_place\_hosted\_credits.amount; option labels
- effects/hostingAndTrash/runnerHandAndDeckTrashKinds.ts:545 (may\_trash\_other\_installed\_search\_stack\_same\_type\_install): decline label; offers one more card from the zone; option labels; who chooses
- effects/hostingAndTrash/runnerHandAndDeckTrashKinds.ts:655 (trash\_program\_or\_top\_2\_stack): may decline; offers all but the last option; offers one more card from the zone; option labels
- effects/hostingAndTrash/runnerHandAndDeckTrashKinds.ts:683 (rfg\_heap\_gain\_credits): may decline; option labels; who chooses
- effects/hostingAndTrash/runnerHandAndDeckTrashKinds.ts:806 (rfg\_virus\_from\_heap): may decline; offers all but the last option; option labels; who chooses
- effects/hostingAndTrash/runnerHandAndDeckTrashKinds.ts:842 (name\_and\_rfg\_heap\_copies): may decline; offers all but the first option; offers all but the last option; option labels; who chooses
- effects/hostingAndTrash/runnerHandAndDeckTrashKinds.ts:892 (trash\_severnius\_grip\_run\_hq\_or\_rd): may decline; choose\_severnius\_grip\_cards.trashed; option labels; who chooses
- effects/hostingAndTrash/runnerHandAndDeckTrashKinds.ts:934 (trash\_null\_grip\_lower\_encountered\_ice\_strength): may decline; offers all but the first option; trash\_null\_grip\_card\_resolve.amount; option labels; who chooses
- effects/hostingAndTrash/runnerHandAndDeckTrashKinds.ts:992 (may\_trash\_stack\_top\_then\_trash\_rd\_per\_resolved): decline label; who chooses
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1002 (resolve\_wake\_up\_call): may decline; offers one more card from the zone; meat\_damage.amount; option labels; who chooses
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1043 (runner\_trashes\_one\_installed): may decline; offers all but the first option; option labels; who chooses
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1066 (trash\_one\_installed\_runner\_program): option labels
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1123 (warroid\_runner\_trashes\_installed): may decline; gain\_credits.amount; gain\_credits.side; option labels; who chooses
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1161 (trash\_loop): decline label; who chooses
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1190 (runner\_trash\_standoff\_after): decline label; may not decline; who chooses
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1204 (trash\_installed\_icebreaker): may decline; option labels; who chooses
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1274 (runner\_trash\_continue): decline label; option labels; who chooses
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1308 (trash\_chop\_bot\_installed\_then\_draw\_or\_remove\_tag): may decline; offers one more card from the zone; option labels; who chooses
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1323 (trash\_chop\_bot\_then\_choose): may decline; offers all but the first option; offers all but the last option; draw.amount; draw.side; remove\_tags.amount; option labels; who chooses
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1358 (trash\_installed\_with\_install\_cost\_lte\_tags): option labels; who chooses
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1381 (trash\_trojan\_horse): option labels; who chooses
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1419 (trash\_all\_resources\_unless\_remove\_bad\_publicity): remove\_bad\_publicity\_instead.amount; option labels; who chooses
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1460 (trash\_installed\_virus): option labels
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1492 (trash\_hardware\_additional\_cost): option labels; who chooses
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1517 (trash\_hellion\_beta\_two\_installed\_non\_program): may decline; option labels
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1551 (trash\_hellion\_beta\_pick): may decline; option labels; who chooses
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1572 (trash\_sadaka\_hq\_then\_resource): offers all but the last option; option labels
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1615 (trash\_own\_resource\_with\_subtype): option labels
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1661 (trash\_programs): option labels
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1699 (trash\_program\_pick): option labels
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1732 (trash\_per\_tag\_continue): may decline; trash\_per\_tag\_continue.remaining; option labels; who chooses
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1747 (trash\_will\_o\_wisp\_breaker\_used): decline label; option labels; who chooses
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1797 (trash\_one\_program\_used\_this\_run\_cannot\_prevent): option labels
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1846 (trash\_installed\_not\_matching\_runner\_identity\_faction): offers all but the last option; option labels
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:292 (trash\_own\_resource): option labels
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:329 (trash\_own\_program): option labels
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:366 (trash\_data\_hound\_looked): may decline; offers all but the first option; offers all but the last option; option labels; who chooses
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:568 (trash\_up\_to\_n\_resources): decline label; offers one more card from the zone; trash\_up\_to\_n\_resources.n; option labels
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:793 (trash\_installed): option labels
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:835 (trash\_must\_installed): option labels; who chooses
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:851 (trash\_aesop\_for\_credits): may decline; option labels; who chooses
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:954 (trash\_runner\_install\_lte): option labels
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:987 (ss\_wake\_up\_call): may decline; option labels; who chooses
- state/hostingAndTrash/trash.ts:490 (trashCorpCard): gain\_credits.amount; gain\_credits.side
- state/hostingAndTrash/trashHooks.ts:175 (openSkorpiosChoice): gain\_credits.amount; gain\_credits.side

No test opens:

- effects/hostingAndTrash/corpInstalledTrashKinds.ts:1799 (trash\_rezzed\_copy)
- effects/hostingAndTrash/runnerHandAndDeckTrashKinds.ts:90 (rfg\_heap\_card)
- effects/hostingAndTrash/runnerHandAndDeckTrashKinds.ts:665 (trash\_one\_from\_grip)
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:925 (trash\_must\_own\_installed)
- effects/hostingAndTrash/runnerInstalledTrashKinds.ts:1924 (trash\_hardware\_with\_subtype)

## 2 Uninstall, ice removal, run position, rearrange

- effects/uninstallAndPosition/moveKinds.ts:134 (move\_advancements): option labels
- effects/uninstallAndPosition/moveKinds.ts:157 (move\_advancements): move\_advancements.amount; option labels
- effects/uninstallAndPosition/moveKinds.ts:228 (may\_move\_source\_upgrade\_to\_another\_server\_root): decline label; option labels
- effects/uninstallAndPosition/moveKinds.ts:294 (may\_move\_rezzed\_upgrade\_to\_another\_server\_root): option labels
- effects/uninstallAndPosition/moveKinds.ts:339 (may\_move\_picked\_rezzed\_upgrade): option labels
- effects/uninstallAndPosition/returnKinds.ts:126 (return\_installed\_corp\_to\_hq): option labels
- effects/uninstallAndPosition/returnKinds.ts:200 (may\_return\_self\_to\_grip): decline label; option labels
- effects/uninstallAndPosition/returnKinds.ts:249 (return\_two\_hosted\_may\_access): decline label; option labels
- effects/uninstallAndPosition/returnKinds.ts:353 (may\_return\_non\_virus\_trojan\_to\_grip\_place\_hosted): decline label; option labels
- effects/uninstallAndPosition/returnKinds.ts:59 (may\_return\_rezzed\_to\_hq\_gain\_rez\_cost): decline label; option labels
- effects/uninstallAndPosition/uninstallAndPositionKinds.ts:246 (rearrange\_ice): may decline; rearrange\_ice.chooser
- effects/uninstallAndPosition/uninstallAndPositionKinds.ts:287 (add\_n\_installed\_runner\_to\_grip): may decline; add\_n\_installed\_runner\_to\_grip\_pick.remaining; option labels; who chooses
- effects/uninstallAndPosition/uninstallAndPositionKinds.ts:338 (may\_move\_miraju\_archives\_jack\_out\_derez): gain\_credits.side; option labels; who chooses
- effects/uninstallAndPosition/uninstallAndPositionKinds.ts:403 (choose\_jua\_two\_bounce\_one): may decline; offers all but the last option; option labels; who chooses
- effects/uninstallAndPosition/uninstallAndPositionKinds.ts:419 (dtwn\_jua\_runner\_pick\_bounce): may decline; offers one more card from the zone; option labels
- effects/uninstallAndPosition/uninstallAndPositionKinds.ts:447 (dtwn\_threat\_assessment): may decline; option labels; who chooses
- effects/uninstallAndPosition/uninstallAndPositionKinds.ts:460 (resolve\_threat\_assessment): may decline; offers all but the first option; give\_tags.amount; option labels
- effects/uninstallAndPosition/uninstallAndPositionKinds.ts:484 (move\_to\_outermost): may decline; offers all but the first option; offers all but the last option; option labels; who chooses
- effects/uninstallAndPosition/uninstallAndPositionKinds.ts:517 (uninstall\_program\_or\_hardware\_to\_grip): may decline; offers one more card from the zone; option labels; who chooses
- effects/uninstallAndPosition/uninstallAndPositionKinds.ts:653 (win\_slipstream): move\_slipstream.serverId; option labels; who chooses
- effects/uninstallAndPosition/uninstallAndPositionKinds.ts:694 (win\_intake\_bounce): option labels; who chooses
- effects/uninstallAndPosition/uninstallAndPositionKinds.ts:755 (resolve\_will\_o\_wisp): may decline; option labels
- effects/uninstallAndPosition/uninstallAndPositionKinds.ts:828 (add\_installed\_non\_virtual\_runner\_to\_grip): may decline; option labels
- effects/uninstallAndPosition/uninstallAndPositionKinds.ts:931 (move\_source\_upgrade\_to\_another\_server\_root): option labels; who chooses

No test opens:

- effects/uninstallAndPosition/uninstallAndPositionKinds.ts:140 (copycat\_jump\_to\_rezzed\_copy)
- effects/uninstallAndPosition/uninstallAndPositionKinds.ts:314 (add\_n\_installed\_runner\_to\_grip\_pick)
- effects/uninstallAndPosition/uninstallAndPositionKinds.ts:380 (choose\_jua\_two\_bounce\_one)

## 3 Swap

- effects/swap/swapKinds.ts:1010 (may\_swap\_passed\_ice): decline label; swap\_cards.chooser; option labels; who chooses
- effects/swap/swapKinds.ts:1057 (swap\_encounter\_barrier\_adjacent): swap\_cards.chooser; option labels; who chooses
- effects/swap/swapKinds.ts:1124 (swap\_hq\_card\_with\_archives\_card): option labels; who chooses
- effects/swap/swapKinds.ts:146 (offerRamanRaiSwapWhileSetAside): decline label; offers one more card from the zone; option labels
- effects/swap/swapKinds.ts:241 (may\_swap\_approached\_ice\_with\_hq): decline label; offers all but the last option; offers one more card from the zone; option labels
- effects/swap/swapKinds.ts:383 (swap\_this\_root\_with\_other\_root\_or\_hq): offers one more card from the zone
- effects/swap/swapKinds.ts:420 (swap\_ice\_with\_hq): offers one more card from the zone
- effects/swap/swapKinds.ts:486 (swap\_source\_ice\_with\_other): swap\_cards.chooser
- effects/swap/swapKinds.ts:516 (may\_swap\_ice\_with\_other\_installed): decline label; swap\_cards.chooser; option labels
- effects/swap/swapKinds.ts:551 (may\_swap\_protecting\_attacked\_ice\_with\_other\_installed): decline label; may not decline; option labels
- effects/swap/swapKinds.ts:583 (swap\_protecting\_attacked\_ice\_pick\_other): may decline; swap\_cards.chooser; option labels; who chooses
- effects/swap/swapKinds.ts:610 (mitra\_aman\_approach\_ice): decline label; offers one more card from the zone; option labels
- effects/swap/swapKinds.ts:632 (swap\_2\_other\_ice\_or\_2\_non\_ice): may decline; option labels; who chooses
- effects/swap/swapKinds.ts:693 (swap\_2\_non\_ice): may decline
- effects/swap/swapKinds.ts:870 (may\_swap\_two\_installed\_ice): decline label; **flag** hiddenFromOpponent; option labels
- effects/swap/swapKinds.ts:909 (swap\_stolen\_with\_corp\_scored): option labels; who chooses
- effects/swap/swapKinds.ts:943 (may\_swap\_with\_hq): decline label; option labels
- effects/swap/swapKinds.ts:995 (swap\_scored\_agendas): may decline; option labels; who chooses

## 4 Visibility

- effects/visibility/exposeAndReveal.ts:64 (openExposeUpTo): expose\_one\_of\_up\_to.max
- effects/visibility/lookKinds.ts:155 (look\_top\_n\_rd\_may\_install\_and\_rez\_ignore\_costs): decline label; option labels
- effects/visibility/lookKinds.ts:301 (look\_class\_act\_top\_draw\_amount\_plus\_one\_bottom\_one): option labels; who chooses
- effects/visibility/lookKinds.ts:341 (look\_top\_rd\_may\_trash\_if\_do\_archives\_to\_hq): gain\_credits.amount; gain\_credits.side
- effects/visibility/lookKinds.ts:389 (look\_top\_stack\_may\_reveal\_breaker\_or\_run\_event): decline label; **flag** optionCountHidden; reveal\_runner\_stack\_top\_to\_grip.cardId; option labels
- effects/visibility/lookKinds.ts:42 (look\_top\_last\_trace\_excess\_stack\_trash\_one\_arrange\_rest): may decline; offers all but the first option; offers all but the last option; option labels; who chooses
- effects/visibility/lookKinds.ts:497 (look\_top\_rd\_may\_trash): gain\_credits.amount; gain\_credits.side
- effects/visibility/lookKinds.ts:531 (look\_top\_rd\_may\_bottom): may decline; offers all but the last option; gain\_credits.amount; gain\_credits.side
- effects/visibility/lookKinds.ts:93 (look\_top\_n\_rd\_may\_install\_one): decline label; offers all but the last option; option labels
- effects/visibility/revealKinds.ts:289 (reveal\_top\_n\_rd\_trash\_one): option labels
- effects/visibility/revealKinds.ts:411 (reveal\_hq\_forbid\_steal\_trash\_copies\_this\_run): may decline; option labels
- effects/visibility/revealKinds.ts:532 (reveal\_top\_n): may decline; offers all but the first option; offers all but the last option; option labels; who chooses
- effects/visibility/revealKinds.ts:590 (reveal\_grip\_may\_trash\_chosen\_encounter\_type): decline label
- effects/visibility/revealKinds.ts:61 (reveal\_install\_or\_trash): install\_runner\_card.discount
- effects/visibility/visibilityKinds.ts:1024 (expose\_419\_or\_pay): may decline; offers all but the first option; offers all but the last option; pay\_419.credits; option labels
- effects/visibility/visibilityKinds.ts:105 (fireTdatd419OnFirstCorpInstall): decline label; may not decline; expose\_419\_or\_pay.credits; option labels
- effects/visibility/visibilityKinds.ts:1058 (tdatd\_falsified\_credentials): may decline; offers all but the first option; offers all but the last option; option labels; who chooses
- effects/visibility/visibilityKinds.ts:1086 (tdatd\_falsified\_set\_type): may decline; offers all but the last option; option labels; who chooses
- effects/visibility/visibilityKinds.ts:1145 (look\_sadaka\_top\_3): option labels
- effects/visibility/visibilityKinds.ts:1255 (name\_card): decline label; may not decline; offers all but the first option; offers all but the last option; option labels; who chooses
- effects/visibility/visibilityKinds.ts:1285 (may\_reveal\_force\_draw): decline label; may not decline; who chooses
- effects/visibility/visibilityKinds.ts:1310 (reveal\_then\_may\_force\_draw): decline label; may not decline; draw.amount; option labels; who chooses
- effects/visibility/visibilityKinds.ts:1342 (may\_look\_nihongai\_top5\_swap\_hq): decline label; may not decline; offers one more card from the zone; option labels
- effects/visibility/visibilityKinds.ts:1389 (look\_nihongai\_swap\_continue): decline label; may not decline; offers all but the last option; offers one more card from the zone; option labels; who chooses
- effects/visibility/visibilityKinds.ts:1410 (look\_top\_n\_stack\_add\_one\_to\_grip\_shuffle): may decline; offers all but the first option; offers all but the last option; option labels; who chooses
- effects/visibility/visibilityKinds.ts:1430 (may\_pay\_reveal\_top): decline label; may not decline; option labels
- effects/visibility/visibilityKinds.ts:1514 (may\_reveal\_score\_from\_hq): decline label
- effects/visibility/visibilityKinds.ts:1577 (expose\_then\_run): option labels; who chooses
- effects/visibility/visibilityKinds.ts:1618 (reveal\_top\_3): option labels
- effects/visibility/visibilityKinds.ts:163 (offerSubroutineInsertChoice): gain\_credits.amount; gain\_credits.side; option labels
- effects/visibility/visibilityKinds.ts:1643 (may\_reveal\_aeneas\_gain\_one): decline label; offers one more card from the zone; option labels
- effects/visibility/visibilityKinds.ts:1786 (expose\_and\_trash\_remote\_root): offers one more card from the zone
- effects/visibility/visibilityKinds.ts:452 (expose): may decline; offers one more card from the zone
- effects/visibility/visibilityKinds.ts:519 (ayla\_set\_aside\_to\_grip): may decline; offers all but the first option; option labels; who chooses
- effects/visibility/visibilityKinds.ts:567 (focus\_group\_after\_type): may\_pay\_place.amount
- effects/visibility/visibilityKinds.ts:588 (ss\_assimilator\_turn\_facedown\_faceup): may decline; offers all but the last option; offers one more card from the zone; option labels; who chooses
- effects/visibility/visibilityKinds.ts:633 (reveal\_levy\_advanced\_research\_lab): decline label; may not decline; offers all but the last option; option labels; who chooses
- effects/visibility/visibilityKinds.ts:668 (expose\_non\_ice\_then\_run): option labels
- effects/visibility/visibilityKinds.ts:699 (reveal\_top\_rd\_to\_hq\_then\_hq\_to\_rd\_top): may decline; option labels
- effects/visibility/visibilityKinds.ts:715 (dtwn\_wari): may decline; offers all but the first option; offers all but the last option; option labels; who chooses
- effects/visibility/visibilityKinds.ts:738 (dtwn\_wari\_name\_subtype): option labels; who chooses
- effects/visibility/visibilityKinds.ts:829 (look\_top\_install): decline label; offers all but the last option; offers one more card from the zone; option labels
- effects/visibility/visibilityKinds.ts:861 (name\_reveal\_trash\_grip\_copies): may decline; offers all but the first option; offers all but the last option; option labels
- effects/visibility/visibilityKinds.ts:934 (look\_top5\_may\_install\_remote): decline label; offers all but the last option; option labels
- effects/visibility/visibilityKinds.ts:996 (reveal\_top\_may\_bottom): may decline; offers one more card from the zone; gain\_credits.amount; gain\_credits.side; option labels; who chooses
- state/visibility/expose.ts:130 (beginExpose): decline label; offers one more card from the zone; option labels
- state/visibility/expose.ts:231 (completeExpose): decline label; may not decline; option labels; who chooses
- state/visibility/hiddenZoneChoice.ts:100 (openHiddenZoneChoice): swap\_cards.chooser

No test opens:

- effects/visibility/visibilityKinds.ts:252 (may\_turn\_facedown\_archives\_faceup\_then)
- effects/visibility/visibilityKinds.ts:898 (reveal\_white\_hat)

## 5 Corp install

- effects/install/corpAbilityInstall.ts:1020 (chooseDestination): decline label; install\_corp\_card.differentServers; install\_corp\_card.excludeServerId; install\_corp\_card.inRoot; install\_corp\_card.newRemote; install\_corp\_card.required; install\_corp\_card.rezIfAble; install\_corp\_card.thenHostSourceAsCondition; prompt
- effects/install/corpAbilityInstall.ts:739 (afterInstall): decline label; may not decline; remove\_tags.amount; option labels; who chooses
- effects/install/corpAbilityInstall.ts:796 (choosePosition): install\_corp\_card.anyPosition; install\_corp\_card.required; option labels; prompt; who chooses
- effects/install/corpAbilityInstall.ts:845 (chooseSplit): may decline; offers one more card from the zone; install\_corp\_card.required; install\_corp\_card.trashFirst; option labels; prompt; who chooses
- effects/install/corpIceInstallKinds.ts:81 (install\_gachapon\_after\_choice): may decline; offers all but the first option; offers all but the last option; shuffle\_pick\_continue.need; option labels; who chooses
- effects/install/corpInstallFromArchivesAndRdKinds.ts:251 (accelerated\_beta\_test): decline label; option labels
- effects/install/corpInstallFromArchivesAndRdKinds.ts:318 (accelerated\_beta\_test\_continue): decline label; **flag** hiddenFromOpponent; offers one more card from the zone; install\_corp\_card.required; install\_corp\_card.rezIgnoringAllCosts; option labels; prompt
- effects/install/corpInstallFromHqKinds.ts:290 (win\_remote\_enforcement): decline label; **flag** hiddenFromOpponent; offers all but the last option; option labels
- effects/install/corpInstallThenRezOrAdvanceKinds.ts:159 (may\_install\_drawn\_agenda): decline label; option labels; who chooses
- effects/install/corpInstallThenRezOrAdvanceKinds.ts:238 (install\_asset\_from\_hq\_rez\_discount): decline label; **flag** hiddenFromOpponent; **flag** optionCountHidden; offers one more card from the zone; prompt
- state/install/installCorp.ts:1244 (offerAmazonIndustrialZoneRez): decline label; option labels

No test opens:

- effects/install/corpInstallFromHqKinds.ts:166 (install\_from\_runner\_score)

## 6 Runner install

- effects/install/runnerEffectInstall.ts:409 (applyInstallRunnerCard): offers one more card from the zone; prompt; who chooses
- effects/install/runnerEffectInstall.ts:511 (applyInstallRunnerCard): may decline; offers all but the first option; install\_runner\_card.discount; install\_runner\_card.from; install\_runner\_card.installCostX; meat\_damage.amount; option labels; who chooses
- effects/install/runnerEffectInstall.ts:540 (applyInstallRunnerCard): decline label; **flag** hiddenFromOpponent; option labels; prompt
- effects/install/runnerInstallFromGripKinds.ts:121 (may\_install\_from\_grip): decline label
- effects/install/runnerInstallFromGripKinds.ts:222 (may\_install\_program\_hardware\_from\_last\_runner\_discarded): decline label; option labels; who chooses
- effects/install/runnerInstallFromGripKinds.ts:250 (install\_up\_to\_n\_programs\_from\_grip\_discount): decline label; offers all but the last option; install\_runner\_card.discount; install\_up\_to\_n\_programs\_from\_grip\_discount.remaining; option labels
- effects/install/runnerInstallFromGripKinds.ts:317 (install\_rejig\_bounce): may decline; install\_from\_grip\_discount.discount; option labels; who chooses
- effects/install/runnerInstallFromGripKinds.ts:376 (dtwn\_emergent\_creativity): option labels
- effects/install/runnerInstallFromGripKinds.ts:399 (may\_install\_diana\_program\_from\_grip\_ignoring\_costs): decline label; option labels
- effects/install/runnerInstallFromGripKinds.ts:446 (install\_from\_grip\_facedown): may decline
- effects/install/runnerInstallFromGripKinds.ts:483 (install\_hayley\_same\_type\_from\_grip): decline label; offers all but the last option; option labels
- effects/install/runnerInstallFromGripKinds.ts:561 (install\_compile\_program): may decline; option labels; who chooses
- effects/install/runnerInstallFromGripKinds.ts:709 (openGripInstallChoice): decline label; meat\_damage.amount; option labels
- effects/install/runnerInstallFromOtherZonesKinds.ts:106 (may\_install\_one\_hosted\_program): may decline; option labels
- effects/install/runnerInstallFromOtherZonesKinds.ts:156 (may\_install\_one\_hosted\_card): may decline; offers all but the last option; option labels; who chooses
- effects/install/runnerInstallFromOtherZonesKinds.ts:220 (install\_program\_from\_stack\_or\_heap\_free): option labels; who chooses
- effects/install/runnerInstallFromOtherZonesKinds.ts:329 (may\_install\_from\_heap): decline label; may not decline; offers all but the last option; option labels; who chooses
- effects/install/runnerInstallFromOtherZonesKinds.ts:416 (install\_from\_heap): install\_runner\_card.discount; option labels; who chooses
- effects/install/runnerInstallFromOtherZonesKinds.ts:518 (install\_up\_to\_from\_heap\_facedown\_continue): decline label; option labels; who chooses
- effects/install/runnerInstallFromOtherZonesKinds.ts:662 (install\_reclaim\_from\_heap): offers all but the last option; option labels; who chooses
- effects/install/runnerInstallFromOtherZonesKinds.ts:688 (install\_supplier\_turn\_begin): decline label; option labels; who chooses
- effects/install/runnerInstallFromOtherZonesKinds.ts:758 (may\_install\_crowdfunding\_from\_heap\_ignore\_costs): decline label; may not decline; option labels; who chooses
- effects/install/runnerInstallFromOtherZonesKinds.ts:799 (install\_customized\_secretary\_hosted\_program): may decline; option labels
- effects/install/runnerInstallFromOtherZonesKinds.ts:844 (install\_hosted): decline label; option labels; prompt
- effects/install/runnerStackSearchInstall.ts:104 (searchStackToInstall): **flag** look
- state/install/installRunner.ts:1046 (chooseInstallCostX): may decline; offers all but the first option; gain\_credits.amount; gain\_credits.side; option labels; who chooses
- state/install/installRunner.ts:1388 (openChoicesOnInstall): gain\_credits.amount; gain\_credits.side; option labels; who chooses
- state/install/installRunner.ts:1405 (openChoicesOnInstall): gain\_credits.amount; gain\_credits.side; option labels
- state/install/installRunner.ts:1425 (openChoicesOnInstall): may decline; gain\_credits.amount; gain\_credits.side

No test opens:

- effects/install/runnerInstallFromOtherZonesKinds.ts:636 (wizard\_chest\_for\_type)

## 7 Rez and derez

- effects/rez/derezKinds.ts:168 (derez\_installed): decline label; option labels
- effects/rez/derezKinds.ts:199 (may\_derez\_protecting\_attacked\_ice): may decline; offers all but the first option; offers all but the last option
- effects/rez/derezKinds.ts:241 (derez\_unless\_protecting\_attacked): may decline; offers all but the first option; offers all but the last option; give\_bad\_publicity.amount; option labels; who chooses
- effects/rez/derezKinds.ts:292 (derez\_up\_to\_ice\_protecting\_server): offers one more card from the zone; option labels; who chooses
- effects/rez/derezKinds.ts:338 (derez\_one\_protecting\_server): offers all but the first option; offers one more card from the zone; derez\_one\_protecting\_server.required; derez\_one\_protecting\_server.serverId; option labels; who chooses
- effects/rez/derezKinds.ts:444 (derez\_any\_number\_continue): decline label; offers one more card from the zone; option labels; who chooses
- effects/rez/derezKinds.ts:68 (derez\_ice): may decline; offers all but the first option; option labels; who chooses
- effects/rez/rezDuringRunHooks.ts:109 (fireIceRezDuringRunHooks): decline label; offers all but the first option; offers one more card from the zone; option labels; who chooses
- effects/rez/rezKinds.ts:1084 (derez\_ice\_rez\_cost\_lte\_x): option labels; who chooses
- effects/rez/rezKinds.ts:1104 (derez\_remote\_ice): may decline; option labels; who chooses
- effects/rez/rezKinds.ts:1128 (choose\_remote\_card\_cannot\_rez\_this\_turn): may decline; option labels; who chooses
- effects/rez/rezKinds.ts:1189 (derez\_up\_to\_ice\_continue): decline label; may not decline; offers all but the last option; derez\_up\_to\_ice\_continue.remaining; option labels; who chooses
- effects/rez/rezKinds.ts:1250 (rez\_continue): decline label; rez\_one.remaining; option labels
- effects/rez/rezKinds.ts:1313 (may\_derez\_rezzed): decline label; option labels
- effects/rez/rezKinds.ts:1362 (may\_rez\_surat\_discount): decline label; offers one more card from the zone; rez\_card\_resolve.less; option labels
- effects/rez/rezKinds.ts:1398 (rez\_sensor\_net\_bioroid\_ignoring\_costs\_derez\_turn\_end): decline label; option labels
- effects/rez/rezKinds.ts:1493 (derez\_rezzed\_this\_turn): may decline; option labels; who chooses
- effects/rez/rezKinds.ts:1528 (social\_engineering): may decline; option labels; who chooses
- effects/rez/rezKinds.ts:1612 (corp\_derez\_a\_card): may decline; offers all but the first option; derez\_card.by; option labels; who chooses
- effects/rez/rezKinds.ts:1654 (may\_corp\_rez\_ignoring\_cost): decline label; rez\_card\_resolve.less; option labels
- effects/rez/rezKinds.ts:1682 (derez\_per\_advancement\_on\_self): may decline; derez\_n\_from\_list.remaining; option labels; who chooses
- effects/rez/rezKinds.ts:311 (rez\_and\_host): may decline; option labels; who chooses
- effects/rez/rezKinds.ts:349 (rez\_bioroid\_and\_host): decline label
- effects/rez/rezKinds.ts:409 (rez\_may\_resolve\_sub): may decline; option labels; who chooses
- effects/rez/rezKinds.ts:480 (rez\_ice\_then\_may\_resolve\_sub): decline label; may not decline; lose\_clicks.amount; lose\_clicks.side; lose\_credits.amount; lose\_credits.side; option labels; who chooses
- effects/rez/rezKinds.ts:565 (rez\_card\_ignoring\_costs): decline label; may decline; rez\_card\_resolve.less; option labels
- effects/rez/rezKinds.ts:601 (rez\_ice\_ignoring\_costs): decline label; may not decline; offers all but the last option; rez\_card\_resolve.less; option labels; who chooses
- effects/rez/rezKinds.ts:63 (applyShootTheMoonPick): decline label; option labels
- effects/rez/rezKinds.ts:674 (may\_rez\_installed\_ice\_discount): decline label; offers all but the first option; offers one more card from the zone; rez\_card\_resolve.less; option labels
- effects/rez/rezKinds.ts:762 (may\_rez\_event\_derezzed\_ice\_ignore\_costs): decline label; may not decline; rez\_card\_resolve.less; option labels; who chooses
- effects/rez/rezKinds.ts:800 (rez\_up\_to\_ice\_protecting\_attacked\_ignore\_costs): offers all but the first option; offers one more card from the zone; option labels; who chooses
- effects/rez/rezKinds.ts:865 (may\_rez\_card\_with\_discount): decline label; option labels
- effects/rez/rezKinds.ts:922 (pick\_second): may decline; option labels; who chooses
- effects/rez/rezKinds.ts:960 (offer\_forged\_activation\_orders\_rez): option labels
- effects/rez/rezKinds.ts:983 (realloc\_two\_rezzed\_ice): may decline; offers all but the last option; option labels; who chooses
- state/rez/rez.ts:1100 (openAdditionalCostChoice): decline label; rez\_card\_resolve.ifAble
- state/rez/rez.ts:1198 (openRezPaymentChoice): rez\_card\_resolve.additionalPaid; rez\_card\_resolve.byAction; option labels
- state/rez/rez.ts:1558 (chooseRezPowerCounters): may decline; offers all but the first option; offers all but the last option; option labels

No test opens:

- effects/rez/rezKinds.ts:1721 (derez\_n\_from\_list)

## 8 Access

- actions/accessActions.ts:97 (access\_card): **flag** optionCountHidden
- effects/access/accessKinds.ts:1046 (may\_corp\_pay\_credits\_else\_breach): decline label; option labels
- effects/access/accessKinds.ts:1153 (may\_breach\_instead\_analog\_dreamers): may decline; offers all but the first option; gain\_credits.amount; gain\_credits.side
- effects/access/accessKinds.ts:1282 (choose\_turning\_wheel\_central\_bonus\_access): turning\_wheel\_set\_bonus\_access.server; option labels; who chooses
- effects/access/accessKinds.ts:1346 (may\_install\_instead\_of\_breach): gain\_credits.side
- effects/access/accessKinds.ts:143 (offerCbiRaidHqToRd): may decline; option labels
- effects/access/accessKinds.ts:168 (offerInfoSiftAssign): may decline; option labels
- effects/access/accessKinds.ts:293 (hangeki\_runner\_may\_access): gain\_credits.amount; gain\_credits.side; option labels
- effects/access/accessKinds.ts:376 (access\_one\_root\_other\_server): option labels; who chooses
- effects/access/accessKinds.ts:576 (may\_breach\_instead\_code\_siphon): decline label; option labels; who chooses
- effects/access/accessKinds.ts:678 (may\_breach\_instead\_diversion\_funds\_ka): may decline; gain\_credits.amount; gain\_credits.side; option labels
- effects/access/accessKinds.ts:703 (breach\_hq): decline label; option labels
- effects/access/accessKinds.ts:745 (shattered\_remains\_access): decline label; may not decline; option labels; who chooses
- effects/access/accessKinds.ts:854 (dtwn\_rng\_key): may decline; offers all but the first option; offers all but the last option; option labels; who chooses
- effects/access/accessKinds.ts:876 (dtwn\_rng\_key\_reward): may decline; offers all but the last option; draw.amount; draw.side; option labels; who chooses
- effects/access/accessKinds.ts:920 (breach\_instead\_wanton\_destruction): decline label; offers all but the first option; option labels; who chooses
- effects/access/accessKinds.ts:954 (top\_hat\_may\_instead\_of\_breach): decline label; may not decline; offers all but the first option; offers all but the last option; offers one more card from the zone
- effects/access/accessKinds.ts:96 (accessOneInstalledNonIce): gain\_credits.side
- effects/access/breachKinds.ts:143 (breach\_instead\_record\_reconstructor\_archives): gain\_credits.amount; gain\_credits.side
- effects/access/breachKinds.ts:203 (may\_breach\_instead\_account\_siphon): may decline; gain\_credits.side
- effects/access/breachKinds.ts:253 (may\_breach\_instead\_exploratory\_romp): may decline; choose\_exploratory\_romp\_card.amount; gain\_credits.amount; gain\_credits.side; option labels; who chooses
- effects/access/breachKinds.ts:322 (may\_breach\_instead\_vamp): may decline; offers all but the first option; offers all but the last option; gain\_credits.amount; gain\_credits.side; option labels; who chooses
- effects/access/breachKinds.ts:376 (may\_breach\_instead\_expert\_schedule\_analyzer): gain\_credits.amount; gain\_credits.side; option labels; who chooses
- effects/access/breachKinds.ts:75 (may\_install\_heap\_program\_instead\_of\_breach): gain\_credits.amount; gain\_credits.side; who chooses
- effects/access/breachKinds.ts:93 (may\_breach\_instead\_indexing): may decline; offers all but the first option; gain\_credits.amount; gain\_credits.side; option labels; who chooses
- state/access/access.ts:107 (offerMercuryBreachBonusAccess): decline label; option labels; who chooses
- state/access/access.ts:177 (offerMediumBreachBonusAccess): may decline; offers all but the first option; offers all but the last option; bonus\_access.amount; option labels; who chooses
- state/access/access.ts:321 (offerPrettyMaryBreachBonusAccess): decline label; may not decline; option labels; who chooses
- state/access/access.ts:391 (offerWakeImplantBonusAccess): decline label; may not decline; option labels
- state/access/access.ts:73 (offerTwinningBonusAccess): decline label; option labels; who chooses
- state/access/preAccess.ts:104 (openChoice): decline label; gain\_credits.amount; gain\_credits.side; option labels

No test opens:

- state/access/access.ts:206 (offerRotaryBreachBonusAccess)

## 9 Damage and prevention

- effects/damageAndPrevention/damageAndPreventionKinds.ts:254 (brain\_rewiring\_spend\_credits\_force\_bottom\_draw): may decline; option labels; who chooses
- effects/damageAndPrevention/damageAndPreventionKinds.ts:284 (core\_or\_jack\_out): option labels; who chooses
- effects/damageAndPrevention/damageAndPreventionKinds.ts:385 (trace\_to\_prevent\_tags\_or\_net\_damage): may decline; gain\_credits.amount; gain\_credits.side; option labels; who chooses
- effects/damageAndPrevention/damageAndPreventionKinds.ts:482 (resolve\_tempus): core\_damage.amount; option labels
- effects/damageAndPrevention/damageAndPreventionKinds.ts:520 (offer\_prevent): may decline; offers one more card from the zone; option labels; who chooses
- effects/damageAndPrevention/damageAndPreventionKinds.ts:599 (prevent\_tags\_or\_damage): may decline; prevent\_pending\_damage.amount; prevent\_pending\_tags.amount; option labels; who chooses
- effects/damageAndPrevention/damageAndPreventionKinds.ts:639 (spend\_shi\_kyu\_for\_net\_damage): may decline; offers all but the first option; offers all but the last option; gain\_credits.amount; gain\_credits.side; option labels; who chooses
- effects/damageAndPrevention/damageAndPreventionKinds.ts:98 (name\_net\_damage\_loop): may decline; offers all but the first option; offers all but the last option; who chooses
- effects/damageAndPrevention/damagePrimitives.ts:193 (may\_pay\_credits\_for\_core\_damage): decline label; may not decline; option labels
- effects/damageAndPrevention/damagePrimitives.ts:241 (may\_pay\_credits\_for\_core\_damage\_per\_advancement): decline label; may not decline; who chooses
- effects/damageAndPrevention/damagePrimitives.ts:287 (may\_pay\_credits\_for\_net\_damage\_per\_advancement): decline label; may not decline; lose\_credits.amount; lose\_credits.side; option labels
- effects/damageAndPrevention/damagePrimitives.ts:365 (may\_pay\_credits\_for\_core\_damage\_per\_ice\_protecting\_this\_server): decline label; option labels; who chooses
- state/damageAndPrevention/damage.ts:526 (resolveDamage): decline label; may decline
- state/damageAndPrevention/damage.ts:638 (openRibsPick): **flag** hiddenFromOpponent; suffer\_chosen\_damage.beforeCore; option labels; prompt
- state/damageAndPrevention/damage.ts:773 (sufferPickedDamage): decline label; may not decline; option labels; who chooses
- state/damageAndPrevention/damage.ts:941 (preventAllPendingNetOrMeat): may decline; offers all but the first option; offers all but the last option; lose\_credits.amount; lose\_credits.side; option labels; who chooses

No test opens:

- effects/damageAndPrevention/damageAndPreventionKinds.ts:208 (leverage)
- effects/damageAndPrevention/damageAndPreventionKinds.ts:644 (pay\_or\_net)
- effects/damageAndPrevention/damagePrimitives.ts:138 (may\_remove\_power\_counters\_then\_net\_damage)

## 14 Run flow

- effects/run/runKinds.ts:1009 (offer\_central\_chosen): decline label; run\_server.cannotJackOut; run\_server.serverId; option labels
- effects/run/runKinds.ts:304 (may\_jack\_out): gain\_credits.side
- effects/run/runKinds.ts:339 (backup\_plan\_may\_rerun\_ignore\_additional\_costs\_bypass\_last\_ice): decline label; offers one more card from the zone; run\_server.ignoreAdditionalCosts; option labels; who chooses
- effects/run/runKinds.ts:423 (may\_flip\_archives\_ice\_resolve\_subroutine): decline label; offers all but the last option; option labels
- effects/run/runKinds.ts:555 (choose\_patron\_server): decline label; may not decline; offers all but the last option; option labels; who chooses
- effects/run/runKinds.ts:628 (rigged\_results\_corp\_guessed\_wrong): may decline; offers all but the last option; who chooses
- effects/run/runKinds.ts:706 (choose\_severnius\_grip\_cards): may decline; offers all but the last option; option labels; who chooses
- effects/run/runKinds.ts:725 (choose\_severnius\_grip\_cards): may decline; offers all but the first option; option labels; who chooses
- effects/run/runKinds.ts:774 (counter\_surveillance\_on\_success): may decline; offers all but the first option; option labels; who chooses
- effects/run/runKinds.ts:791 (mobius\_on\_run\_end): decline label; option labels; who chooses
- effects/run/runKinds.ts:838 (choose\_breaker\_run): may decline; option labels
- effects/run/runKinds.ts:883 (cyber\_threat): may decline; option labels; who chooses
- effects/run/runKinds.ts:914 (cyber\_threat\_server): decline label; option labels
- effects/run/runKinds.ts:95 (runServer): decline label; run\_server.bypassFirstEncounterForClicks; option labels
- effects/run/runKinds.ts:971 (resolve\_subroutine\_on\_rezzed\_ice\_protecting\_this\_server): option labels
- effects/run/runKinds.ts:989 (an\_offer\_you\_cant\_refuse): may decline; offers all but the first option; offers all but the last option; offer\_central\_chosen.serverId; option labels; who chooses
- effects/run/runPrimitives.ts:382 (endTheRun): decline label
- effects/run/runPrimitives.ts:69 (offerNestedUnless): allotted\_clicks\_next\_turn.delta; allotted\_clicks\_next\_turn.side; give\_bad\_publicity.amount; net\_damage.amount; runner\_pay\_credits.amount
- effects/run/setKinds.ts:47 (set\_aside\_access\_shuffle): option labels
- state/run/jackOutCosts.ts:193 (payJackOutCosts): gain\_credits.amount; gain\_credits.side; option labels
- state/run/run.ts:363 (initiateRun): option labels; who chooses

## 16 Setup and end

- effects/setupAndEnd/setupAndEndKinds.ts:130 (jinteki\_biotech\_flip): option labels
- effects/setupAndEnd/setupAndEndKinds.ts:66 (melies\_secretly\_set\_face): option labels
- state/setupAndEnd/setupGame.ts:276 (setAsideBeforeStartingHand): **flag** hiddenFromOpponent; **flag** look; may decline; offers all but the first option; offers all but the last option; option labels; prompt

## RA-1 Timing and triggers

- effects/eval.ts:180 (offerMayChargeCard): decline label; option labels
- effects/eval.ts:248 (offerNextExclusiveChoice): gain\_clicks.amount; gain\_clicks.side; install\_corp\_card.required; place\_advancements.amount; place\_hosted\_credits.amount; remove\_tags.amount; shuffle\_hq\_to\_rd.amount
- effects/eval.ts:450 (finishPlaceAdvancementsOnTarget): decline label; option labels; who chooses
- effects/eval.ts:988 (choose): gain\_clicks.amount; gain\_clicks.side; give\_tags.cannotBeAvoided; install\_corp\_card.required; install\_from\_grip\_discount.discount; install\_heap\_paying\_click.clickCost; install\_jinja\_drawn\_ice.discount; look\_top\_n\_rd\_arrange.thenMayDrawIfUnprotected; look\_top\_n\_rd\_peek.n; look\_top\_n\_stack\_may\_bottom\_one.n; look\_top\_n\_stack\_peek.amount; lose\_clicks.amount; lose\_clicks.side; may\_derez\_installed.excludeSelf; may\_install\_from\_grip.discount; move\_advancements.amount; net\_damage\_up\_to\_tags.max; pay\_credits\_reencounter\_passed\_ice.credits; place\_hosted\_credits.amount; remove\_advancements.amount; remove\_agenda\_counters.amount; remove\_bad\_publicity.amount; search\_rd\_non\_agenda.reveal; search\_rd\_to\_hq.amount; shuffle\_archives\_to\_rd.amount; shuffle\_hq\_to\_rd.amount; take\_hosted\_credits.amount; trace.strength; trash\_null\_grip\_lower\_encountered\_ice\_strength.amount; trash\_random\_from\_grip.amount; trash\_resource.cannotPrevent
- effects/triggers/chooseCard.ts:155 (applyChooseCard): decline label; gain\_credits.amount; gain\_credits.side
- effects/triggers/chooseCards.ts:344 (applyChooseCards): decline label; **flag** shownToOpponent; choose\_cards.label; choose\_cards.open; install\_corp\_card.advancementsIfRunnerTagged; install\_corp\_card.ignoreCreditCosts; install\_corp\_card.inRoot; install\_corp\_card.required; install\_corp\_card.trashFirst; install\_from\_hq\_or\_archives.excludeAgenda; install\_from\_hq\_or\_archives.required; install\_runner\_card.onIce; meat\_damage.amount; resolve\_moon\_pool.revealArchivesMax; resolve\_moon\_pool.trashHqMax; resolve\_simulation\_reset.trashHqMax; reveal\_grail\_gain\_subroutines.maxReveal; reveal\_hq\_gain\_credits.maxCards; search\_rd\_any\_card\_to\_hq.amount; search\_rd\_any\_card\_to\_hq.n; search\_rd\_any\_card\_to\_hq.x; search\_rd\_copies\_to\_hq.amount; search\_rd\_copies\_to\_hq.n; search\_rd\_copies\_to\_hq.x; search\_rd\_install\_and\_rez\_ice.amount; search\_rd\_install\_and\_rez\_ice.n; search\_rd\_install\_and\_rez\_ice.x; search\_rd\_to\_hq.amount; search\_rd\_to\_hq.n; search\_rd\_to\_hq.upTo; search\_rd\_to\_hq.x; search\_rd\_type\_to\_hq.shuffleIfNone; search\_stack\_host\_virus\_or\_weapon.max; shuffle\_n\_installed\_runner\_remaining.remaining
- effects/triggers/chooseKinds.ts:147 (choose\_installed\_runner\_may\_access): gain\_credits.amount; gain\_credits.side; option labels
- effects/triggers/chooseKinds.ts:197 (choose\_rezzed\_bioroid\_forbid\_runner\_break): gain\_credits.amount; gain\_credits.side; option labels
- effects/triggers/chooseKinds.ts:230 (may\_corp\_choose\_climactic\_server\_trash\_ice\_else\_bonus\_access): option labels
- effects/triggers/chooseKinds.ts:350 (choose\_type\_shuffle\_grip): decline label; may not decline
- effects/triggers/chooseKinds.ts:365 (may\_choose\_server): offers all but the last option; option labels
- effects/triggers/chooseKinds.ts:39 (choose\_server\_corp\_trash\_ice\_protecting): option labels
- effects/triggers/chooseKinds.ts:401 (choose\_server): may decline; offers all but the last option; option labels
- effects/triggers/chooseKinds.ts:423 (choose\_server\_runner): option labels
- effects/triggers/chooseKinds.ts:445 (choose\_grant\_encounter\_ice\_subtype): may decline; option labels
- effects/triggers/chooseKinds.ts:498 (choose\_icebreaker\_gain\_strength\_this\_turn): offers one more card from the zone; option labels
- effects/triggers/chooseKinds.ts:539 (choose\_ice\_additional\_rez\_cost\_this\_turn): option labels
- effects/triggers/chooseKinds.ts:591 (choose\_lycian\_subtypes): option labels
- effects/triggers/chooseKinds.ts:619 (choose\_server\_rearrange\_ice): may decline; option labels
- effects/triggers/chooseKinds.ts:648 (choose\_ice\_gain\_credits\_per\_advancement): option labels
- effects/triggers/chooseKinds.ts:673 (choose\_one\_subtype\_until\_derez): option labels
- effects/triggers/chooseKinds.ts:708 (may\_choose\_other\_rezzed\_ice\_encounter\_then\_resume\_source): decline label; offers all but the last option; offers one more card from the zone; option labels
- effects/triggers/chooseKinds.ts:81 (choose\_forfeit\_runner\_scored\_agenda): option labels
- effects/triggers/resolveKinds.ts:217 (resolve\_moon\_pool): decline label; resolve\_moon\_pool.revealArchivesMax; resolve\_moon\_pool.trashHqMax; prompt
- effects/triggers/resolveKinds.ts:375 (access\_set\_aside\_pick): option labels; who chooses
- effects/triggers/resolveKinds.ts:565 (resolve\_subroutine\_on\_rezzed\_ice): may decline; gain\_credits.amount; gain\_credits.side; option labels
- effects/triggers/resolveKinds.ts:600 (resolve\_subroutine\_on\_rezzed\_ice): option labels
- effects/triggers/resolveKinds.ts:646 (resolve\_spark\_of\_inspiration): decline label; option labels; who chooses
- effects/triggers/resolveKinds.ts:74 (resolve\_gachapon): decline label; offers all but the last option; install\_set\_aside.discount; option labels; who chooses
- effects/triggers/resolveKinds.ts:827 (offerDeepDivePick): option labels
- timing/graph/corpTurnSteps.ts:144 (module): may decline; option labels
- timing/graph/encounterIceSteps.ts:1015 (module): decline label
- timing/graph/encounterIceSteps.ts:1032 (module): may decline; option labels; who chooses
- timing/graph/encounterIceSteps.ts:1054 (module): decline label; option labels; who chooses
- timing/graph/encounterIceSteps.ts:1112 (module): decline label; option labels; who chooses
- timing/graph/movementSteps.ts:409 (module): decline label; may not decline; option labels; who chooses
- timing/graph/movementSteps.ts:625 (module): may decline; offers all but the last option; option labels; who chooses
- timing/graph/movementSteps.ts:674 (module): may decline; option labels; who chooses
- timing/graph/runEndsSteps.ts:752 (module): decline label; gain\_credits.amount; gain\_credits.side; option labels; who chooses
- timing/graph/runInitiationSteps.ts:85 (module): may not decline; option labels; who chooses
- timing/graph/runnerTurnSteps.ts:130 (module): decline label; gain\_credits.amount; gain\_credits.side; who chooses
- timing/graph/stepHelpers.ts:428 (meetPassAllIceConditions): decline label; offers all but the last option; option labels
- timing/graph/stepHelpers.ts:626 (offerDelayedRunEndOrder): gain\_credits.amount; gain\_credits.side
- timing/graph/successSteps.ts:110 (module): may decline; offers all but the first option; option labels; who chooses
- timing/subroutineOrder.ts:38 (openNextPick): gain\_credits.amount; gain\_credits.side; option labels; who chooses

No test opens:

- effects/triggers/chooseKinds.ts:302 (choose\_exploratory\_romp\_card)
- effects/triggers/resolveKinds.ts:782 (resolve\_wizard\_chest)
- timing/graph/encounterIceSteps.ts:808 (module)
- timing/graph/encounterIceSteps.ts:858 (module)
- timing/graph/runInitiationSteps.ts:235 (module)

## RA-2 Continuous effects

- effects/continuous/continuousKinds.ts:1005 (spend\_x\_pump): decline label; may not decline; offers all but the first option; spend\_x\_pump\_resolve.amount; option labels; who chooses
- effects/continuous/continuousKinds.ts:1083 (choose\_subtype\_for\_encounter): decline label; may not decline; offers all but the first option; offers all but the last option; option labels; who chooses
- effects/continuous/continuousKinds.ts:1140 (grant\_kusanagi\_net\_subroutine\_this\_run): may decline; offers all but the last option; option labels; who chooses
- effects/continuous/continuousKinds.ts:1198 (choose\_malia\_resource): may decline; option labels
- effects/continuous/continuousKinds.ts:1248 (cannot\_steal\_copies\_of\_revealed\_agenda): offers one more card from the zone
- effects/continuous/continuousKinds.ts:1342 (net\_ready\_eyes\_choose\_icebreaker\_strength): may decline; offers all but the first option; offers one more card from the zone; option labels; who chooses
- effects/continuous/continuousKinds.ts:1402 (choose\_ice\_gain\_subtype): option labels; who chooses
- effects/continuous/continuousKinds.ts:1424 (paintbrush\_apply\_subtype): option labels; who chooses
- effects/continuous/continuousKinds.ts:429 (blank\_installed\_resource\_until\_corp\_turn\_end): may decline; offers all but the first option; offers one more card from the zone; option labels; who chooses
- effects/continuous/continuousKinds.ts:541 (troubleshooter\_fortify): may decline; offers all but the first option; offers all but the last option; option labels; who chooses
- effects/continuous/continuousKinds.ts:557 (boost\_ice): may decline; boost\_it\_department\_apply.amount; who chooses
- effects/continuous/continuousKinds.ts:592 (wendigo\_ban\_program): may decline; option labels
- effects/continuous/continuousKinds.ts:638 (choose\_rezzed\_ice\_gain\_subs\_subtypes\_for\_run): may decline; offers one more card from the zone; option labels; who chooses
- effects/continuous/continuousKinds.ts:721 (boost\_icebreaker): may decline
- effects/continuous/continuousKinds.ts:815 (pump\_takobi\_breaker): may decline; option labels
- effects/continuous/continuousKinds.ts:882 (blank\_installed\_abilities): may decline; option labels; who chooses
- effects/continuous/continuousKinds.ts:927 (boost\_breakers\_per\_link): may decline; offers all but the last option; offers one more card from the zone; choose\_cards.chooser; choose\_cards.count; choose\_cards.label; choose\_cards.upTo; who chooses
- effects/continuous/forbidKinds.ts:84 (forbid\_installed\_runner\_break\_for\_run): may decline; offers all but the last option; option labels
