# Suggestion rules (defaults)

The defaults the suggestion engine uses. The machine-readable version lives in [`rules/`](../rules/); this page
explains it. Confidence marks: ✅ confirmed · 🟡 Swedish practice · ❓ verify against SS 437 01 02
(see [swedish-standards.md](swedish-standards.md)). Every value can be changed per project and per object.

## 1. Per room type

"Outlet" = one earthed double outlet (*jordat 2-vägsuttag*) unless stated otherwise. Data = RJ45 outlets (one
cable each).

| Room (Swedish) | Outlets | Lighting | Data | Special | Conf. |
|---|---|---|---|---|---|
| Living room (*vardagsrum*) | 6 at the TV place (3 doubles) + 1 per other furnishable wall | 1 ceiling point (2 if > 25 m²) | 2 at TV + 1 | Window outlets | ✅ TV place / ❓ rest |
| Bedroom (*sovrum*, *rum*) | 1 each side of the bed + 1 at desk/dresser | 1 ceiling point | 2 | Window outlets | ❓ |
| Kitchen (*kök*) | Worktop: 1 per started 1.0 m of free worktop, min. 3; island: 1 | Ceiling + under-cabinet lighting | 1 | Hob 5G2.5 3×16 A; dishwasher, fridge/freezer, oven, microwave, hood: own point; window outlets | ❓ counts / 🟡 appliances |
| Dining (*matsal*) | 1 per furnishable wall, min. 2 | 1 ceiling point above the table | 1 | Window outlets | ❓ |
| Hall (*hall*) | 1 per furnishable wall | 1 ceiling point per 4 m of hall length | 1 (AP in ceiling) | Two-way switches at the ends | 🟡 |
| Entrance (*entré*, *groventré*) | **3** (charging place) | 1 ceiling point | – | Exterior light + outdoor outlet, switch for all window outlets | ✅ 3 outlets |
| WC | 1 beside the mirror, outside zones | 1 ceiling or mirror light | – | Fan if no window | 🟡 |
| Bathroom / shower (*bad*, *dusch*) | 1 beside the mirror, outside zones 0–2 | Ceiling IP44 + mirror light | – | Zones, floor heating thermostat, fan | ✅ zones / 🟡 rest |
| Laundry (*tvätt*, *tvättstuga*) | Washing machine, dryer (own circuits), 1 general at worktop | 1 ceiling point | – | Water heater (VVB) fixed connection | 🟡 |
| Office (*kontor*, *arbetsrum*) | 2 at the desk + 1 per other wall | 1 ceiling point | 2 at the desk | | 🟡 |
| Storage (*förråd*, *klädkammare*) | 1 | 1 ceiling point | – | | 🟡 |
| Stairs (*trappa*) | – | Light at each level | – | Two-way switch top and bottom | 🟡 |
| Garage / outbuilding | 2 + 1 per 4 m of wall, 1 three-phase outlet (16 A CEE) optional | Ceiling lights IP44 | 1 | Sub-panel, EV charger, outdoor light | 🟡 |
| Outdoors | 1 IP44 outlet at each entrance and terrace | Wall light at each exterior door | AP/camera optional | Switch inside the door | 🟡 |

## 2. Heights (centre of the box from the finished floor)

| Point | Default | Range | Conf. |
|---|---|---|---|
| Switch | 1000 mm | 800–1100 | 🟡 |
| Wall outlet | 250 mm | 200–400 | 🟡 |
| Worktop outlet | 1150 mm | 1050–1250 | 🟡 |
| Window outlet | sill − 100 mm | | 🟡 |
| Data outlet | as wall outlet | | 🟡 |
| Bedside outlet | 700 mm, above the bedside table (250 mm also common) | | 🟡 |
| TV place | 250 mm + 1 at 1100–1300 mm for wall-mounted TV | | 🟡 |
| Mirror outlet (bathroom) | 1100 mm, beside the mirror | | 🟡 |
| Hob connection | 300 mm, beside or behind the plinth | | 🟡 |
| Washing machine | 1100–1300 mm, outside zone 2 | | 🟡 |
| Outdoor outlet | 1000 mm | | 🟡 |

## 3. Placement on walls

- Not behind an opening door leaf; not in the swing of a door; ≥ 100 mm from inside corners; ≥ 150 mm from
  door and window frames (switches 150–200 mm from the door frame on the latch side).
- Prefer inner walls over outer walls (fewer penetrations of the vapour barrier, *plastfolie/ångspärr*); on outer
  walls use airtight boxes.
- Spread evenly: minimum distance between suggested outlets 0.6 m; at least one outlet on every wall section
  ≥ 1.2 m between openings in living spaces (🟡).
- Window outlets: beside the window on the side away from the door swing, all on one control (switch near the
  entrance, timer, or smart relay) 🟡.
- Data next to a power outlet (same double box or the box beside it).

## 4. Circuits

| Rule | Default | Conf. |
|---|---|---|
| General circuits | 10 A, 1.5 mm² (förtrådat rör 3G1.5), lighting + outlets per room/zone | 🟡 |
| Max points per general circuit | 12 boxes / est. 2.3 kW | 🟡 (engine setting) |
| Worktop outlets | 2 circuits of 10 A (or 16 A, 2.5 mm²) | 🟡 |
| Own circuit | hob (3×16 A), oven and dryer (16 A, 2.5 mm²), dishwasher, fridge/freezer, washing machine, water heater, heat pump, EV charger, each outbuilding, outdoor | 🟡 |
| RCD | everything behind 30 mA; ≥ 2 RCDs for general circuits; RCBO for EV, outdoors, outbuildings | ✅ (≤ 32 A outlets) / 🟡 split |
| EV | type B RCD or type A + 6 mA DC detection (often in the charger) | ✅ |
| Phase balance | assign circuits so phase loads differ ≤ 25 % | 🟡 |
| Spare | ≥ 30 % spare modules in the panel, 2 spare circuits | 🟡 |
| Voltage drop | ≤ 4 % including the feed to a sub-panel | 🟡 SS 436 40 00 ed. 2 § 525 via Voltimum; ed. 4: verify |
| SPD | type 2 surge protection in the main panel and in a sub-panel of another building; type 1+2 in the main panel with a lightning rod or an overhead supply line | 🟡 |
| AFDD | only when chosen in the settings: an RCBO with arc-fault detection for every 1-phase group with a bedroom | 🟡 recommended, not required |

## 4b. Sensors, smart control and blinds

Never suggested; the user places them. A motion sensor, a smart relay behind a switch and an up/down switch get a leg with
five wires (5G1.5), since they need neutral or a second switched phase 🟡 (manuals of Malmbergs and Plejd). A motor of a
blind hangs on the group of its room, and outdoors on the outdoor group. Floor heating asks for a thermostat with a
conduit for the sensor in the floor.

## 5. Runs

- Power: from the panel up into the ceiling/attic, along the ceiling to a ceiling box per room, down in the wall
  to the points. Max 3 × 90° bends between draw points 🟡; a junction box where branches meet.
- Prefer förtrådat rör 16 mm 3G1.5 (5G1.5 where a two-way switch or window outlets need an extra switched
  conductor) 🟡.
- Data: separate 20 mm conduit per outlet (or 25 mm for 2 cables) straight to the media cabinet; keep ≥ 50 mm from
  power runs where parallel (verify against SS-EN 50174-2).
- Length = route + drops + 0.3 m per box + 10 % waste, rounded up to rolls (25/50/100 m).

## 6. How the engine handles awkward rooms

Found while running the engine over hundreds of generated houses (`npm run check`); all 🟡 engine choices.

- **Worktop outlets** go on the worktop wall; when window, sink, hob and fridge leave no free stretch, the engine
  puts them on the side wall at the worktop corner (`outlet.worktop_side`).
- **Switches** sit on the latch side of the door; when the door is tight in a corner, the engine uses the wall
  around the corner. For wet rooms the switch may go outside the door, but only when no place inside is free.
- **Room edges** are split where walls meet, so every edge has one wall and one neighbour (needed to find the door
  side of each room).
- **Bathroom zones** count the showers and baths of the same room, whatever its type; a zone does not reach through a
  wall. A bathroom without a drawn shower or bath gives a warning: nothing was checked.
- **Voltage drop** uses the distance to the farthest point of the circuit at the breaker's rating with a warm
  conductor (0.0225 Ω mm²/m), halved when the load is spread over several points, plus the drop in the feed of the
  sub-panel.
- **Load estimate** multiplies the summed group demand by a simultaneity factor of 0.7 (verify; the electrician
  calculates the real demand per SS 437 01 02 § 8). Heating (radiators, floor heating, heat pumps) keeps its own
  diversity in any group and is left out of that factor: on a cold day it is on together.
- **A hob** on a 3-phase connection takes two phases and neutral (2 × 16 A): it is counted on the two least loaded ones, and
  a message names them.
- **A group of your own** gets the poles, breaker and cable of its heaviest appliance, and the RCD type of an EV charger or
  inverter; sharing the group with one of those gives a warning.
- **Renovation**: an existing consumer unit keeps its devices; the shopping list has only the breakers and RCDs of groups
  with a new point.

- **Smoke alarms** stand at least 0.5 m from the walls (rule) and, where the room allows it, 1.5 m from the lamps and other
  ceiling points (manuals; the one of the chosen alarm decides).
- **One room** (*Suggest for this room*, in the list of the floor and in the panel of the room) replaces the unpinned
  furniture and points of that room only, with the switch of a wet room outside its door. A new suggestion takes the
  id and the place in the list of the nearest old one of its kind, so links and routes from other rooms still fit; only a
  link to a point that is gone is taken out.
  What is placed once for the home (panels, meter, EV charger, heat pump, inverter, battery, smoke alarms, access
  points, the switch for the window outlets) waits for a full run.

## 7. Construction and wiring method

Set per project (Settings); they change the boxes and cables in the shopping list, not the points.

| Construction | Boxes | Cables |
|---|---|---|
| Timber frame (*regelstomme*) | hollow-wall boxes; airtight boxes in exterior walls (vapour barrier) | förtrådat rör |
| Masonry / aerated concrete | flush boxes, chased | förtrådat rör in chases |
| Concrete | cast-in boxes | förtrådat rör cast in |
| Surface-mounted (renovation) | surface boxes | EKK cable in cable channel |

| Wiring | What it means | Effect |
|---|---|---|
| Loop (*genomgående*) | the cable runs box to box; connections in the device boxes | deeper boxes, connectors per box |
| Junction box (*kopplingsdosa*) | one junction box per room in the ceiling, a drop to every point | one junction box per room, more cable |

## 8. Supply: one or three phases

Swedish villas are almost always three-phase (3 × 16–25 A). Older cottages (*fritidshus*) may be single-phase;
the grid operator knows. With **Phases = 1** the engine uses the single-phase variant of three-phase appliances
(🟡 practice, [Byggahus](https://www.byggahus.se/forum/threads/1-fas-spis-vilken-kabel.117255/)):

| Appliance | 3-phase | 1-phase |
|---|---|---|
| Hob | 3 × 16 A, 5G2.5 | 1 × 20 A, 3G6 (power management in the hob) |
| Water heater | 3 × 10 A, 5G1.5 | 1 × 16 A, 3G2.5 |
| EV charger | 11 kW, 3 × 16 A, 5G6 | 3.7 kW, 1 × 16 A, 3G6 |
| Air-to-water heat pump | 3 × 16 A, 5G2.5 | 1 × 16 A, 3G2.5 |
| Sauna heater | 6 kW, 3 × 16 A | 3.6 kW, 1 × 16 A |
| Three-phase outlet (CEE) | 3 × 16 A | not possible: error |

## 9. Feed to a sub-panel (garage, outbuilding)

Set per building in the Panel tab. Defaults (🟡 practice):

- **Phases:** automatic: three-phase when the sub-panel has three-phase groups or more than 3 kW demand, else
  single-phase.
- **Breaker in the main panel:** the largest rating *below* the main fuse (so a fault does not blow the main fuse),
  at most 20 A (3-phase) or 16 A (1-phase). Cable 5G10 / 3G6; ground cable N1XE-U / N1XV-U in conduit.
- **RCD in the main panel:** none by default in a TN system, 300 mA type S by default in a TT system (there a
  breaker does not trip on an earth fault; none is an error). In TN the breaker gives fault protection (the electrician
  measures the loop impedance) and the sub-panel has its own main switch and 30 mA RCDs. A **300 mA type S**
  (selective, delayed) RCD may be added as fire/installation protection; it is selective against the 30 mA RCDs
  downstream and does not replace them
  ([Hager](https://assets.hager.com/step-content/P/HA_22844867/Document/std.lang.all/SE_TECHAPP_28-04-2015_33_JFB.pdf),
  [Siemens](https://assets.new.siemens.com/siemens/assets/api/uuid:7135f225-3055-4424-a332-6cd6f792c702/presentation-normapparater-2021-02-19-johan-kareback.pdf)).
  A 30 mA RCD in the main panel is allowed but not selective (warning).

## 10. RCBOs and heat pumps

- **RCBO (*personskyddsautomat*) per group** for EV charger, outdoor, fridge/freezer, water heater and heat pumps;
  the other groups share 2+ RCDs (🟡 [Hager PSA](https://assets1.sc.hager.com/sweden/files/PSA_folder_digital.pdf)).
  Everything can be rearranged in the Panel tab: RCD per group, own RCBO, phase, rating, order, number of RCDs and
  panel size.
- **Heat pump outdoor unit** (Settings: air-to-air, air-to-water or none): on the façade of the living room
  (air-to-air) or the technical room/laundry (air-to-water), not on the wall with the front door and not in front
  of a window; its own group, a lockable **safety switch** (*säkerhetsbrytare*, IP65) beside the unit
  (🟡 [Byggahus](https://www.byggahus.se/forum/threads/luftvarmepump-sakerhetsbrytare.251749/); check the
  manufacturer's instructions). The indoor unit of an air-to-air pump is fed from the outdoor unit.

## 11. Conduit routes (route drawing)

Not usual on Swedish drawings, which show points and group numbers; the app draws them as a separate sheet.

- **In the wall at box height** between low boxes in the same room, along the walls and around a corner, but never
  across a doorway or a window down to the floor.
- **Via the ceiling** otherwise: up in the wall from the box (▲), across the ceiling (installation layer or attic),
  down to the next box; drawn as a dashed arc.
- **Junction boxes** (*kopplingsdosa*) in the ceiling of each room with the junction-box wiring method.
- **Your own route**: in the routes mode, drag a conduit route or a switch wire of the shown group, or a data cable
  when no group is shown, to add a corner point and move it (it snaps to 5 cm and
  in line with its neighbours); double-click a corner point to remove it. The length follows the drawn line (plus
  the drops into the ceiling for a ceiling run). Stored per floor in `floor.routes`, keyed by the two boxes (`from>to`, `s:from>to` for a switch wire,
  `d:point` for a data cable); a new
  suggestion run keeps it as long as the two boxes stay neighbours in the group. A route between two floors of the
  same building is stored as `{riser, via, via2}`: the riser position (where the conduit goes up or down), the corner
  points on the floor of the first box and those on the floor of the second. Both floors show the riser as a ⇅
  handle; its length is the drawn line on each floor plus the drops and the storey height.
- The **pull list** gives every stretch from box to box with route and length; lengths in the shopping list add
  0.3 m per box and 10 % waste.

## 12. Installer checks, earthing and generation

- **Cable capacity** (`rules/placement.yaml` → `protection`): IEC 60364-5-52 tables for the installation method
  (A1 timber, B1 masonry/concrete, B2 cable in a channel, D1 ground; C when set by hand: clipped cable without a channel) × the grouping factor of the groups that leave the panel
  in the same direction. Groups loaded at most 30 % of their grouped
  capacity do not count (IEC rule); the load of a group with outlets is an estimate, and the app says so. An error when the
  cable alone is too small for the breaker; a warning when only the bunching makes it too small (how far the
  conduits really run together is for the electrician to judge). A feed in the ground takes the lower value of the
  ground and the walls at its ends.
- **Design current**: a single appliance counts at its rated power, a feed at the busiest phase of its sub-panel with
  the EV charger in full. Socket outlets are 16 A: a larger breaker is an error.
- **RCD and main feed**: RCDs of 40 A, or 63 A with a main fuse above 40 A; main feed 10 mm² to 25 A, 16 mm² to 50 A,
  25 mm² to 63 A.
- **Loop impedance**: Zs at the meter (setting, default 0.35 Ω, ask the grid operator) + 2·L·ρ/A of the group (and
  of the feed to a sub-panel); compared with 0.95 × U0 / (trip multiple × In).
  The largest short-circuit current at a panel counts a three-phase fault (2 × 1.1 × U0 / Zs). With an RCD: a warning; without: an error.
- **Measured values** (*egenkontroll*; entered in the Groups tab, printed on the protocol; ❓ all limits to verify):
  insulation resistance at least 1 MΩ at 500 V DC ([RS](https://uk.rs-online.com/web/content/discovery/ideas-and-advice/insulation-resistance-testing), IEC 60364-6);
  RCD trip time at most 300 ms at IΔn and 40 ms at 5 × IΔn, type S 500 and 150 ms
  ([ABB, 2015](https://library.e.abb.com/public/9f0e99de3bc740288bc41ab95667f72f/RCD%20Technical%20Guide%20EN.pdf));
  Zs at most 2/3 × U0 / Ia, because wires are cold while measuring
  ([EN 60204-1 A.4.3](https://dnaop.com/html/61446_14.html), after IEC 60364-6). Between that and the Zs max above: a warning, the
  electrician judges. In a TT system with an RCD: 50 V / IΔn. The continuity of the protective conductor has no limit in the app.
- **Main protective bonding** (*skyddsutjämning*): half the protective conductor of the main feed, at least 6 mm²; 10 m + 2 pipe clamps
  in the shopping list with a new main panel (SS 436 40 00 § 411.3.1.2, § 544.1).
- **TT system**: an earth rod and 5 m of 16 mm² per building with a panel; an error for a group or a feed without an RCD.
- **Solar PV and home battery** (settings in kW/kWh): a fixed connection beside the consumer unit for the inverter
  (practice); the battery goes to a technical room, garage, storage or laundry if there is one. Own group, breaker and
  cable from the power, own type B RCD. Warnings: more than 3 kW on a single-phase supply, more than the main fuse, a
  battery in a living space or escape route, a battery above 20 kWh. Both are listed in the grid notification.
- **Smoke alarms** (BFS 2024:7): one per floor, one per 60 m², in or just outside every bedroom, 0.5 m from walls, above
  a stair to another floor.
- **Low-voltage points**: doorbell push button, alarm point and fibre entry get an empty conduit to the media
  cabinet like data outlets, without Cat 6 cable.
