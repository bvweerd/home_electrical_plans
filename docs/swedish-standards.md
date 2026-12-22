# Swedish rules and standards for home electrical installations

A summary for planning. The standards themselves are paid documents (SIS / SEK Svensk Elstandard); this file
collects what is publicly confirmed, plus common Swedish practice, **with the confidence of each item**:

- ✅ **confirmed**: from the standard's own text, the authority (Elsäkerhetsverket) or the standard's publisher.
- 🟡 **practice**: common Swedish practice or a secondary source (trade press, manufacturers, forums). Good default,
  but the electrician or the standard has the final word.
- ❓ **to verify**: not found in a reliable source; we need the standard text before relying on it.

Research date: 2026-12-14; checked again against online sources 2026-12-22. Sources are listed at the end of each section.

---

## 1. Who may do what

- ✅ Fixed electrical installation work must be done by a **registered electrical installation company**
  (*registrerat elinstallationsföretag*). Elsäkerhetslagen (2016:732) §§ 25 and 27; doing it without registration is a
  crime **even if the work is done correctly**, with fines or up to one year in prison (§ 48).
- ✅ Elsäkerhetsverket runs **Koppla säkert** (on elsakerhetsverket.se), a search tool that tells you whether a given job
  may be done by a private person.
- 🟡 A private person may, with enough knowledge: replace switches and wall outlets up to 16 A, fit plugs and
  extension cords, and connect light fittings in dry rooms. **Not**: bathrooms, laundry rooms, outdoors, new fixed
  installation, changing an unearthed outlet into an earthed one, burying cable in the ground, 230 V floor heating.
- 🟡 In practice the homeowner can do preparatory work in consultation with the electrician: fix flush boxes
  (*apparatdosor*), lay **empty** conduit (*tomrör*) and sometimes pre-wired conduit that the electrician then
  checks and connects. Many electricians work with homeowners under their own **egenkontrollprogram**
  (self-inspection programme). Agree on this **before** starting.

**What this means for the app:** it is a planning and preparation tool. Every output says "Planning basis: to
be checked and carried out by a registered electrical installation company." The app shows per task whether it
is typically DIY prep, or electrician work.

Sources: [Elsäkerhetsverket FAQ](https://www.elsakerhetsverket.se/fragor-och-svar/?query=tt-),
[Elsäkerhetsverket PM "Olagligt elinstallationsarbete"](https://www.elsakerhetsverket.se/contentassets/e7287f5baae34003b16db9f2fa3c69b7/elsak-pm-olagligt-elinstallationsarbete-en-regelbeskrivning-2017.pdf),
[SVT: Experten – detta gäller för elfix hemma](https://www.svt.se/nyheter/inrikes/experten-detta-galler-for-elfix-hemma),
[Hornbach: El i hemmet](https://www.hornbach.se/projekt/el-i-hemmet),
[Kjell: Elarbeten du får göra själv](https://www.kjell.com/se/kunskap/hur-funkar-det/elelektronik/starkstrom/elarbeten-du-far-gora-sjalv).

---

## 2. The standards that matter

| Standard | What it covers | Status |
|---|---|---|
| **SS 436 40 00** *Elinstallationsreglerna* | The wiring rules (Swedish version of IEC/HD 60364): protection, RCDs, cable sizing, bathrooms (§ 701), EV charging (§ 722), outdoors, voltage drop | ✅ **Edition 4:2023** (approved 2023-05-08, correction R1:2024). Edition 3:2017 no longer valid from 2024-05-08 |
| **SEK Handbok 444** *Elinstallationsreglerna* | SS 436 40 00 with guidance and comments; what electricians actually use | ✅ |
| **SEK Handbok 436** *Elbasen* | Simplified rules for low-voltage installations in homes | ✅ |
| **SS 437 01 02** | Guidance for service connection, metering, **number and placement of outlets and switches** per room (§ 7), load calculation (§ 8), voltage drop (§ 9), conduits (§ 11), optional extras (Annex B) | ✅ **Edition 2:2018** (edition 1:2014 invalid from 2019-06-13). A revision is in progress. **Not mandatory: must be agreed in the contract** |
| **SS-EN 50173-4** | Generic cabling for homes (copper and fibre, incl. TV) | ✅ |
| **SS-EN 50174-2** | Installation of IT cabling inside buildings (separation from power, bending radius) | ✅ |
| **SS 424 14 37 / SS 424 14 38** | Cable laying in the ground / in buildings | ✅ (referenced by SS 437 01 02) |
| **SS-EN 60445** | Marking of terminals and conductors (colours) | ✅ |
| **IEC 60617 / SS-EN 60617** | Graphical symbols for diagrams (online database at IEC) | ✅ |
| **SS-ISO 14617-15** | Graphical symbols for installation diagrams and network maps | ✅ (being replaced by SS-ISO 14617-2:2025) |
| **BFS 2024:7** (Boverket; replaces the fire part of BBR) | Smoke alarms (ch. 2 § 34–35), home batteries above 20 kWh | ✅ in force from 2025-07-01 |
| **ELSÄK-FS 2022:1** (Elsäkerhetsverket) | Installations must follow good practice; SS 436 40 00 is one way to show it | ✅ in force from 2022-12-01, replaces 2008:1 |
| **ELSÄK-FS 2017:3** (Elsäkerhetsverket) | Installation work and the installer's self-inspection programme | ✅ |

Sources: [SIS: SS 436 40 00 utg 4:2023](https://www.sis.se/en/produkter/electrical-engineering/electricians--electrical-installations/ss-436-40-00-utg-42023/),
[SIS: R1:2024](https://isi.sis.se/en/produkter/construction-materials-and-building/installations-in-buildings/electricity-supply-systems/ss-436-40-00-utg-42023r12024),
[SEK: SS 437 01 02 utg 2:2018](https://elstandard.se/standard/1984901) (free preview: table of contents and scope),
[SEK press release on edition 2](https://nyheter.elstandard.se/posts/pressreleases/standarden-ss-437-01-02-med-vagledning-for-an),
[SIS: SS 437 01 02](https://www.sis.se/en/produkter/electrical-engineering/electricians--electrical-installations/ss4370102),
[SIS: SS-EN 50173-4](https://www.sis.se/en/produkter/telecommunications-audio-and-video-engineering/telecommunication-systems/lines-connections-and-circuits/ss-en-50173-4/),
[SIS: SS-EN 50174-2](https://www.sis.se/en/produkter/electrical-engineering/electricians--telephone-signalling-and-datacommuniation-installations/ss-en-50174-2/),
[SIS: SS-ISO 14617-15](https://sis.se/produkter/terminologi-och-dokumentation/grafiska-symboler/ritningar-scheman-och-kartor/ssiso1461715).

### 2.1 Structure of SS 437 01 02 (edition 2), section 7

The free preview confirms the outline we model the suggestion engine on:

- 7.1 General (applies to all rooms unless 7.2–7.9 says otherwise)
- 7.2 Special rooms in dwellings
- 7.3 Detached houses (*villor*) · 7.4 Apartment buildings · **7.5 Holiday homes (*fritidshus*)**
- 8 Load calculation and diversity (*sammanlagring*): 8.2 dwellings without electric heating, 8.4 with electric
  heating
- 9 Voltage drop · 11 Conduits (*kanalisation*), wiring systems, distribution in the dwelling
- **Annex B: optional extras** (*tillval*) on top of section 7

Other confirmed statements from the preview: heights are measured **from the finished floor to the centre of the
point**; the number of lighting points assumes rooms with light, matte surfaces and must give good light for
cleaning and changing activities.

---

## 3. Number and placement of outlets (SS 437 01 02 § 7)

Edition 2 raised the recommended number of outlets per room somewhat, and split recommendations (main text) from
options (Annex B). The exact counts per room were **not** publicly available; the app therefore keeps them in
`rules/` with `verify: true` until someone checks them against the standard.

| Item | Value | Confidence |
|---|---|---|
| Living room: TV/media place | **6 outlets** at the TV place | 🟡 (one source: Voltimum on the 2014 edition) |
| Hall / entrance | **3 outlets** (charging place; e.g. 1 always live + 2 on a timer) | 🟡 (one source: Voltimum on the 2014 edition) |
| Edition 2 vs edition 1 | Somewhat more outlets per room; old 200 mm height limit for ordinary wall outlets removed | ✅ (SEK) |
| Every furnishable wall | At least one outlet on each wall section between doors/openings | 🟡 |
| Rule of thumb | About one outlet per 4 m of wall | 🟡 (older practice) |
| Bedroom | One double outlet on each side of the bed + one more | ❓ |
| Kitchen worktop | Several double outlets above the worktop, plus a dedicated point per built-in appliance | ❓ count |
| Outdoors | Earthed outlet IP44 at entrances / patio | 🟡 |
| Window outlets (*fönsteruttag*) | Switched outlet at each window in living rooms, for window lamps; one switch (or timer) at the entrance turns them all on | 🟡 strong Swedish tradition; check Annex B |
| Ceiling point (*takuttag / DCL*) | At least one ceiling lighting point per room, switched at the door | 🟡 |

Mounting heights (centre of the box, from the finished floor):

| Point | Default | Confidence |
|---|---|---|
| Light switch | 1.0 m (range 0.8–1.1 m for reachability) | 🟡 (BBR accessibility: verify) |
| Wall outlet | 0.2–0.3 m | 🟡 (the 200 mm limit was removed in ed. 2) |
| Above kitchen worktop | 1.1–1.2 m (worktop 0.9 m + backsplash) | 🟡 |
| Window outlet | beside the window, ~0.1 m below sill height | 🟡 |
| Data outlet | same height as wall outlets, next to them | 🟡 |
| Switch from door frame | 0.15–0.2 m, latch side | 🟡 |

Sources: [Voltimum: Placering av eluttag och strömställare (2014)](https://content.voltimum.com/se/17738/placering_av_eluttag_och_stromstallare.pdf),
[Voltimum: Ny standard elinstallationer](https://www.voltimum.se/articles/ny-standard-elinstallationer-1),
[SEK: Månadens standard – eluttag](https://nyheter.elstandard.se/posts/pressreleases/manadens-standard-standard-for-eluttag),
[IN Förlag: "Placering av el- och kommunikationsuttag i bostadshus" (2016, 38 p.)](https://www.sis.se/en/bcker/placeringavelochkommunikationsuttagibostadshus),
[Byggahus: antal uttag i olika rum](https://www.byggahus.se/forum/threads/antal-uttag-i-olika-rum.128699/),
[Byggahus: el-standarder 2017](https://www.byggahus.se/forum/threads/el-standarder-2017.295910/).

**To do:** buy SS 437 01 02 ed. 2 (or the IN Förlag booklet) and fill in the ❓ rows; then set `verify: false`.

---

## 4. Protection, circuits and cables (SS 436 40 00)

### 4.1 RCDs (*jordfelsbrytare*, JFB)

- ✅ Outlets up to **32 A** used by lay people must be protected by an RCD (≤ 30 mA) (general requirement in
  SS 436 40 00 ed. 4, per Elsäkerhetsverket). Elsäkerhetsverket recommends adding RCDs in existing installations
  too.
- 🟡 Practice in new builds: **everything** behind 30 mA RCDs, split over at least two RCDs so one fault does not
  darken the whole house; or an RCBO (*personskyddsautomat*, JFB + MCB in one) per circuit. The app defaults to RCBOs
  for the EV charger and outdoor circuits, and to grouped RCDs elsewhere (configurable).

### 4.2 Circuits and cable sizes (copper, typical installation in wall/conduit)

| Use | Protection | Cable | Confidence |
|---|---|---|---|
| Lighting + outlets per room/zone | 10 A (B or C curve) | 1.5 mm² (3G1.5) | 🟡 Swedish standard practice |
| Heavier outlet circuits (kitchen worktop, workshop) | 16 A | 2.5 mm² | 🟡 |
| Cooker/hob (*spis*) | 3×16 A, one group number | 5G2.5 | 🟡 |
| Dishwasher, washing machine | 10 A each (16 A if the appliance asks) | 1.5 (2.5) mm² | 🟡 |
| Oven, tumble dryer | 16 A each (2500 W = 10.9 A) | 2.5 mm² | 🟡 |
| Water heater (*varmvattenberedare*, VVB) 3 kW | 3×10 A or 1×16 A, depending on the heater | 5G1.5 / 3G2.5 | 🟡 |
| EV charger 11 kW | 3×16 A, own circuit | 5G2.5–5G6 depending on length (voltage drop) | 🟡 |
| Sub-panel in outbuilding | 3×16–25 A | 5G4–5G10 depending on length and load | 🟡 |

Swedish homes commonly mix lighting and outlets on the same 10 A circuit, grouped by room or zone (unlike e.g. the
Netherlands). The app follows that, with separate circuits for large appliances.

Conductor colours (SS-EN 60445) ✅: phases brown, black, grey; neutral blue; protective earth green-yellow.

Voltage drop 🟡: plan for ≤ 4 % from the main panel to the farthest point. SS 436 40 00 ed. 2 § 525 recommended 4 %
(3 % for lighting) including the main feed ([Voltimum 2011](https://content.voltimum.com/se/12814/Voltimum_Elseminarium_ht_2011_fordelningsteknik.pdf));
edition 4 not verified.

Surge protection (*överspänningsskydd*) 🟡: SS 436 40 00 § 443 requires a risk assessment; a type 2 SPD in the
consumer unit is common in new installations. Default: on.

### 4.3 Bathrooms and showers (§ 701)

- ✅ Zone 0: inside the bath or shower tray; for a shower without a tray, 1.2 m from the centre of the shower head.
  Zone 1: above zone 0 up to 2.25 m. Zone 2: 0.6 m beyond zone 1 (verify for showers without a tray).
- ✅ IPX7 in zone 0, IPX4 in zones 1 and 2; IPX5 where exposed to water jets.
- 🟡 No outlets in zones 0 and 1. A washing machine in zone 2 may plug into an outlet **outside** zone 2 (machine
  IP44). Fixed connection is needed in zone 1.
- 🟡 All bathroom work is electrician work.

Sources: [Voltimum: SEK Handbok 444 om badrum](https://www.voltimum.se/content/sek-badrum),
[Byggahus: våtzoner i badrum](https://www.byggahus.se/forum/threads/vatzoner-i-badrum.289188/),
[Jung: installation zones](https://www.jung-group.com/en-DE/Products/Applications/Stories/Installation-zones/).

### 4.4 EV chargers (§ 722)

- ✅ SS 436 40 00 § 722.531.2.3.4: protection against DC fault current is required, unless the charger has it
  built in: **either a type B RCD, or a type A RCD plus a device that disconnects at DC fault currents above 6 mA**
  (RDC-DD, IEC 62955; many chargers, e.g. Easee, have it built in).
- ✅ Each charging point individually protected by an RCD (type A or B, ≤ 30 mA).
- 🟡 Own circuit, 3×16 A for 11 kW; load balancing against the main fuse (common main fuses 16/20/25 A).
- 🟡 Electrician work. Check the grid operator's rules and possible grants.

Sources: [Elsäkerhetsverket FAQ (laddbox)](https://elsakerhetsverket.se/fragor-och-svar/?query=2019),
[Elsäkerhetsverket: Ladda elbilen](https://elsakerhetsverket.se/globalassets/publikationer/broschyrer/ladda-elbilen-ger-du-rad-om-elbilsladdning-2018.pdf),
[Hager: normprodukter för laddboxen](https://hager.com/se/losningar/normkomponenter/sakerhetsprodukter-elbilsladdning),
[Easee: RDC-DD functional description](https://download.easee.com/m/1d8f991e310510d4/original/A2h_RDC-DD_F0unctional_Description_SV.pdf).

### 4.5 Outbuildings and buried cable

- 🟡 Feed the outbuilding (garage, *friggebod*, *attefallshus*, sauna) from the main consumer unit with a
  5-core cable to a **sub-panel** (*undercentral*) with its own RCDs.
- 🟡 Ground cable (e.g. **N1XE-U** or **EKKJ**, ground-rated): at least **0.35 m** deep on private land (some grid
  operators say 0.35–0.70 m, new lines often 0.6–0.65 m), with cable protection (*kabelskydd*) or warning tape
  about 0.1 m above it. Laying it in a ground conduit (*markslang*, 50 mm) makes it replaceable. SS 424 14 37 is the
  standard for cable laying in the ground.
- 🟡 Burying cable is electrician work; digging the trench is DIY.
- 🟡 Lay a separate conduit for **Ethernet or fibre** to the outbuilding in the same trench (power and data
  separated).

Sources: [Byggahus: hur djupt ska en elkabel grävas ner](https://www.byggahus.se/forum/threads/hur-djupt-ska-en-elkabel-gravas-ner.196296/),
[Ystad Energi: grävinstruktion](https://epi.ystad.se/globalassets/dokument/bolag/yeab/elnat/yeab_gravinstruktion_241128.pdf),
[C4 Energi: riktlinjer för kabelanvisning](https://www.c4energi.se/globalassets/dokument/elnat/privat/rik-3898-v.4.0-riktlinjer-for-kabelanvisning-mark--och-schaktarbeten.pdf).

---

## 5. Consumer unit, meter and documentation

- 🟡 Typical detached house: **meter cabinet** (*mätarskåp*) on the façade or inside near the entrance, with the
  main fuses (*huvudsäkringar*); **consumer unit** (*elcentral / gruppcentral*) inside, centrally placed to keep
  runs short, in a dry room with free space in front. SS 437 01 02 § 5 covers the space requirements, § 6 the
  metering.
- 🟡 Common ready-made units: Hager, Schneider, ABB, Eaton; 12–54 DIN modules (*moduler*), pre-wired with main
  switch + RCDs. Plan **30 % spare modules**.
- ✅ A **group schedule** (*gruppförteckning*) must make clear which circuit feeds what. The format is free. A
  common layout numbers the module positions ("3–6 JFB, 7–9 Spis, 10 Hall, 11 Sovrum").
- 🟡 After the job, the electrician hands over the **as-built drawings** (*relationshandlingar*) and the
  installation certificate (*egenkontroll / installationsintyg*).

Sources: [Byggahus: gruppförteckning](https://www.byggahus.se/forum/threads/gruppforteckning.245511/),
[Byggahus: måste elritning uppdateras](https://www.byggahus.se/forum/threads/maste-elritning-vid-proppskap-uppdateras-om-forandring-endast-mot-10a-sakring.157423/),
[KTH: Elinstallationer (course material)](https://kth.se/social/files/5501458bf276545f85a543e2/Elinstallationer.pdf).

---

## 6. Wiring methods and materials (what Swedish stores sell)

- **Pre-wired conduit** (*förtrådat rör / förtrådad flexslang*): flexible PVC-free conduit 16 mm with FQ wires, e.g.
  **3G1.5 in 16 mm** (lighting/outlets, 10 A) or 5G1.5 / 3G2.5 / 5G2.5. Sold in 25/50/100 m rolls (Hornbach:
  *Profiflex*, *Pmflex*; electrical wholesalers: NKT, Prysmian, Pipelife). The standard Swedish method in timber
  frame houses.
- **Empty conduit** (*VP-rör / flexrör / tomrör*) 16/20/25 mm with single wires (**FK**, H07V) pulled in later; use
  20–25 mm for data.
- **Installation cable** (**EKK-light** 3G1.5, 3G2.5, 5G2.5…) for surface mounting or where conduit is not needed;
  **EXQ** halogen-free variants.
- **Ground cable**: **N1XE-U** / **EKKJ**, in *markslang* if possible.
- **Boxes**: flush wall box (*apparatdosa*, 1- or 2-gang, c/c 60 mm), ceiling box (*takdosa*) with ceiling socket
  (*takuttag*) or **DCL**, junction box (*kopplingsdosa*), hollow-wall boxes (*håldosa*) for plasterboard.
- **Switches and outlets**: Schneider **Exxact**, ELKO One, Gira, ABB; earthed double outlets (*jordat
  2-vägsuttag*) are standard, flush in an *apparatdosa*.
- **Ethernet**: Cat6 U/UTP solid installation cable (LSZH) in its own conduit, keystone or Hager/Schneider RJ45
  outlets, patch panel in a **media cabinet** (*mediacentral / medieskåp*).

Prices are in [`catalog/materials_se.yaml`](../catalog/materials_se.yaml), each with source and date.

Sources: [Hornbach: Profiflex 16/FQ 3G1,5 25 m](https://www.hornbach.se/p/flexror-profiflex-16-fq-3g1-5-25m/12597663/),
[Hornbach: Pmflex FQ 3G1,5 16 mm 50 m](https://www.hornbach.se/p/flexror-pmflex-fq-3g1-5-16mm-50m/12597653/),
[Ahlsell: förtrådade flexrör](https://ahlsell.se/en/products/electric/installation-equipment-11-18/14-pipe-laying-materials/flexible-pipes-with-preinstalled-wirescable/1414377),
[Bauhaus: Exxact primo 2-vägs jordat](https://www.bauhaus.se/vagguttag-schneider-electric-wde008285-exxact-primo),
[Hornbach: Hager elcentraler](https://www.hornbach.se/c/el-belysning/elinstallation/elcentraler-sakringar/S17652/f/Varum%C3%A4rke=Hager).

---

## 7. Ethernet and media

- ✅ SS 437 01 02 refers to **SS-EN 50173** (generic cabling) and **SS-EN 50174** (installation); SS-EN 50173-4 is the
  home cabling part (copper, fibre, TV). Fibre entry: SEK Handbok 434.
- 🟡 Older SS 437 01 46 (merged into SS 437 01 02) placed **two data connection points per room**, next to power
  outlets. Good default.
- 🟡 Star topology: every outlet with its own cable to the media cabinet. Cat6 (Cat6A for PoE-heavy or 10 Gbit),
  max 90 m permanent link.
- 🟡 Separate data conduit from power conduit (SS-EN 50174-2 separation); 20–25 mm conduit with a draw wire, one
  spare conduit per floor.
- 🟡 Ceiling points for Wi-Fi access points (PoE) in central places, outdoors for cameras; one conduit to the TV
  place and the fibre entry.

Sources: [SIS: SS-EN 50173-4](https://www.sis.se/en/produkter/telecommunications-audio-and-video-engineering/telecommunication-systems/lines-connections-and-circuits/ss-en-50173-4/),
[Byggahus: standard för nätverksuttag](https://www.byggahus.se/forum/threads/finns-standard-for-natverksuttag-vid-nybyggnation.406514/),
[Hager: multimedia products (SE)](https://assets1.sc.hager.com/sweden/files/17SE0017IMC_LEAF_H_MULTIMEDIAPRODUKTER_WEB.PDF).

---

## 8. Drawings and symbols

- ✅ Symbols: **IEC 60617** (SS-EN 60617), online database; installation plans: **SS-ISO 14617-15**.
- 🟡 A Swedish plan set for a house usually holds:
  1. **Installation drawing** (*installationsritning / elritning*): floor plan with points (symbols), switch
     connections and conduit runs, circuit numbers at each point, heights in a legend.
  2. **Single-line diagram** (*enlinjeschema / principschema*) of the consumer unit.
  3. **Group schedule** (*gruppförteckning*).
  4. Optional: data/media plan, outdoor plan with ground cables.
- 🟡 Drawing conventions the app follows: A3 landscape, scale 1:50 (1:100 for overview), legend with symbols and
  mounting heights, title block (project, address, revision, date, drawn by, "planning basis").

Sources: [IEC 60617 database (via TC 3)](https://tc3.iec.ch/?p=3021),
[Byggahus: elschema exempel](https://www.byggahus.se/forum/threads/elschema-exempel.431011/).

---

## 9. Open questions (fill in from the standards)

1. Exact counts per room type in SS 437 01 02 ed. 2 § 7.2–7.5 and Annex B (window outlets, outdoor, garage).
2. Recommended heights in § 7.1 (switches, outlets, worktop).
3. Load calculation and diversity factors in § 8 (for sizing the main fuse).
4. Voltage drop limits in § 9 / SS 436 40 00 § 525.
5. Bathroom zone 2 for showers without a tray in ed. 4 (figures differ between editions).
