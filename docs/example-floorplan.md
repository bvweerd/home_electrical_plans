# Worked example: one-storey house (broker plan, no dimensions)

![Example floor plan](img/example-floorplan.png)

This is the kind of plan the app must read: a broker drawing (*mäklarritning*) with thick walls, window symbols,
Swedish room names, appliance abbreviations and **no dimensions**. Below is what the suggestion engine should
produce for it, by hand, as the target for phases 2–4. The app will also use this as a test case.

## 1. What the import must recognise

| On the plan | Meaning | Model |
|---|---|---|
| Rum | Room → bedroom (default; user can change to office/living) | room `bedroom` |
| WC | toilet with washbasin | room `wc` |
| Dusch/Tvätt, VVB, TM | shower + laundry, water heater, washing machine | room `bathroom_laundry`, fixtures `water_heater`, `washing_machine`, shower |
| Hall | central hall with an exterior door (gap in the south wall) | room `hall` |
| Kök, K, DM, köksö, sink unit | kitchen: fridge, hob (symbol between K and DM), dishwasher, sink, island | room `kitchen`, fixtures `fridge`, `hob`, `dishwasher`, `kitchen_island` |
| Vedspis | wood stove (no electrics; keep outlets ≥ 0.5 m away from the hot surfaces) | fixture `wood_stove` |
| Matsal | dining room (open to the kitchen) | room `dining` |
| Entré + stairs | entrance with the front door and a staircase (loft or basement: ask the user) | room `entrance`, stairs |

**Scale.** No dimensions, so calibrate on a door: both exterior doors are about 75–80 px wide; at 0.9 m that is
≈ 85 px/m. The house then measures about **13.6 × 4.3 m** (≈ 58 m² plus the entrance). The app shows this
assumption and asks the user to confirm one real dimension.

**Windows (8):** Rum 2 (west, south) · WC 1 · Dusch/Tvätt 1 · Kök 2 (north above the worktop, south) · Matsal 2
(north, south).

## 2. Suggested points

| Room | Power | Lighting | Window outlets | Data | Notes |
|---|---|---|---|---|---|
| Rum | 2 bedside (bed against the north wall), 1 on the east wall | ceiling point, switch at the door (hall side, 1.0 m) | 2 (west, south) | 2 | |
| WC | mirror outlet outside the basin zone | ceiling/mirror light | – | – | fan (window present: optional) |
| Dusch/Tvätt | washing machine outlet **outside zone 2**, 1.2 m; VVB fixed connection; mirror outlet if room allows | ceiling light IP44 | – | – | all bathroom work = electrician |
| Hall | 1 per free wall (2) | 2 ceiling points (≈ 3 m long hall), two-way switches at the hall door and at the kitchen side | – | AP in ceiling | **consumer unit + media cabinet here**, see §3 |
| Kök | worktop: 3 doubles at 1.15 m (not above hob/sink), island 1, dedicated: fridge, dishwasher, hob 5G2.5, hood, oven (if separate) | ceiling point above the island, under-cabinet LED | 1 (south) | 1 | |
| Matsal | 2 (east wall, west of the stove ≥ 0.5 m from the stove) | ceiling point above the table, switch at the passage from the entrance | 2 (north, south) | 2 (TV/sofa corner) | |
| Entré | **3** (charging place) | ceiling point + stairs light with two-way switch top/bottom | master switch for all window outlets | – | outdoor light + IP44 outlet at the front door |
| Outdoors | IP44 outlet at the front door and at the hall door | wall light at both exterior doors | – | camera (optional) | |
| Every floor | – | – | – | – | smoke detectors (*brandvarnare*) at least in the hall near the bedroom and in the entrance/stairs |

## 3. Consumer unit position

Candidates scored on total run length, dry room, inner wall, near wet room and entrance:

1. **Hall, on the wall of Dusch/Tvätt (hall side), east of the bathroom door** ← suggested. Central in the
   house (≈ 6–7 m to both ends), next to the VVB and washing machine, dry inner wall, close to both exterior doors.
2. Entrance, on the wall to the kitchen: close to the front door/meter, but the runs to Rum become ≈ 10 m.

The **meter cabinet** (*mätarskåp*) usually sits on the façade near the entrance; the feed runs to the consumer
unit in the hall. The **media cabinet** goes beside the consumer unit (fibre entry along the same route).

## 4. Suggested group schedule (*gruppförteckning*)

Assumption: main fuse 3×20 A, TN-C-S, everything behind 30 mA RCDs, split over two RCDs (JFB 1, JFB 2) plus RCBOs.

| Circuit | Protection | Cable | Feeds | RCD |
|---|---|---|---|---|
| 1 | C10 | 3G1.5 | Rum: lighting + outlets; WC | JFB 1 |
| 2 | C10 | 3G1.5 | Hall + Entré lighting/outlets, stairs | JFB 2 |
| 3 | C10 | 5G1.5 | Window outlets (all), switched from the entrance | JFB 1 |
| 4 | C10 | 3G1.5 | Kök worktop 1 | JFB 1 |
| 5 | C10 | 3G1.5 | Kök worktop 2 + island | JFB 2 |
| 6 | C10 | 3G1.5 | Kök + Matsal lighting, Matsal outlets | JFB 2 |
| 7–9 | C16 3-pole | 5G2.5 | Hob (*spis*) | JFB 1 |
| 10 | C10 | 3G1.5 | Dishwasher | JFB 2 |
| 11 | C10 | 3G1.5 | Fridge | JFB 1 |
| 12 | C10 | 3G1.5 | Washing machine | JFB 2 |
| 13 | C10 | 3G1.5 | Dusch/Tvätt: light, mirror outlet, fan | JFB 1 |
| 14–16 | C10 3-pole | 5G1.5 | Water heater (VVB), per manufacturer | JFB 2 |
| 17 | RCBO C10 | 3G1.5 | Outdoor outlets and lights | own |
| 18 | C10 | 3G1.5 | Media cabinet / network | JFB 2 |
| 19–21 | *option*: RCBO/C16 3-pole + 6 mA DC | 5G6 | EV charger 11 kW (load balancing on the 20 A main fuse) | own |
| 22–24 | *option*: C20 3-pole | 5G10 ground cable | Sub-panel in garage/outbuilding | own RCD in sub-panel |
| – | – | – | Spare: 2 circuits, ≥ 30 % free modules; SPD type 2 | |

## 5. Expected shopping list (order of magnitude, to be computed by the app)

- Förtrådat rör 16 mm 3G1.5: ≈ 150–200 m (2 × 100 m roll) · 5G1.5: ≈ 50 m (window outlets, two-way switches)
- 5G2.5 for the hob, 5G1.5 for the VVB
- Empty conduit 20 mm for data: ≈ 60 m · Cat6: 1 roll of 100 m
- ≈ 35 flush boxes, ≈ 10 ceiling boxes, ≈ 25 double outlets, ≈ 10 switches (of which 4 two-way), 5 data outlets,
  3 outdoor IP44 outlets
- Consumer unit 36–48 modules (pre-wired, 2 RCDs), ≈ 14 MCBs, 2 RCBOs, SPD
