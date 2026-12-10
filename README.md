# The EMS Rooms

A first-person walk through a dark, abandoned hospital, in the browser (Three.js): the Backrooms level of the Unreal
project in `../Backrooms`, kept apart from it. Nothing here writes to that project; `tools/export_level.py` only reads its
source meshes, textures and sounds.

## Run it

```
npm install
npm run dev          # http://localhost:5173 ; add ?debug to play without the mouse lock (scripted tests)
```

`?propstest[=N[,K]]` swaps layout.json's props for a synthetic set (`src/propstest.js`, loaded only then): fixture meshes
re-exposed as 16 (K) test kinds on every hallway wall (every 0.6 m) and ceiling the rays find, ~15,000 on the current level
(or N; the rays add ~2 s to the load), and a kind with no mesh (it warns); `__game.world.props.visible` toggles them, to compare draw calls and frame time.

Controls: WASD move, mouse look, Shift walk, Space jump, left click or F to throw a REFUSAL, R restart (a new run), Esc
to release the mouse. On a phone or tablet (a coarse pointer with touch; `?touch` forces it anywhere): a stick where the
left thumb lands (a little push walks, past 60 % of its reach runs), drag on the right half to look, JUMP, THROW (while
you carry a REFUSAL), ↻ to restart, II to pause, stand at a door to try it (below); the first tap starts the sound (iOS needs it) and asks for fullscreen where the browser allows
(Android). Held either way up: the view and the controls follow the screen as it turns.

## Rebuild the assets (after the Unreal project's meshes change)

```
npm run export       # Blender headless: the level ~5 s, then the assets ~5 s -> public/assets/
```

- `level.glb` (Draco): Level 0's hospital wing, the stairwells, the basement and the pool wing, each mesh in tiles
  (`SM_Walls__2_3`; three.js culls them one by one). The player collides with `SM_Walls`, `SM_Floor`, `SM_Ceiling`,
  `SM_Stairs`, `SM_Basement`, `SM_PoolWing` and `SM_Rails` (trim, details and pipes are only drawn). Materials only carry
  their slot names; `src/materials.js` rebuilds them (from setup_backrooms.py's table, plus the web version's own
  slots); a slot it doesn't know warns once in the console and renders grey.
- `fixtures.glb`: the light fittings, the exit doors, the rooms' closed leaves (`SM_PatientLeaf` upstairs,
  `SM_UtilityLeaf` in the basement, instanced at `room_doors` by their `kind`), the props (`SM_Prop_<kind>`, the small fittings that repeat: instanced at `layout.json`'s `props`, in
  their frames as `room_doors`', one InstancedMesh per kind and material slot for the whole level, holding only the
  instances within 30 m of the camera (16-18 m for the small kinds: outlets, plaques, sprinklers, corner guards,
  detectors; `PROP_REACH`, `PROP_SMALL`), gathered again each time it has moved 2 m; a frame that isn't level,
  right-angled and right-handed warns; drawn only, no collision, no shadows of their own; a kind with no mesh warns
  once), the EMS break room (`SM_BreakShell`, `SM_BreakRoom`, `SM_BreakDetails`, in the room's own frame; its sign
  `SM_BreakSign` over the plaque upstairs or `SM_BreakSignB` over the label sign in the basement) and its swinging door
  (`SM_RoomLeaf` + `SM_RoomHandle` upstairs, `SM_UtilityRoomLeaf` in the basement), the water; placed from `layout.json` in `src/world.js` (lights by
  `at` and `yaw`; doors by `exit_doors` / `room_doors`; `locked_doors` are only faces to rattle; `wing_cm` is the pool
  wing, for the reverb). An older `layout.json` with one fixed `break_door` (the room in `level.glb`) still works.
- `pager.glb`, `layout.json`, the textures (web sizes) and the sounds (AAC). The basement's concrete is generated
  here: the Poly Haven scans the Unreal level uses aren't on this Mac or on anubis any more.
- `stretcher.glb`: `npm run stretcher` (`tools/export_stretcher.py`, ~2 s), apart from `npm run export`: the Unreal
  project's `Asset Drop/Models/Stretcher/Stretcher.glb` (read only), welded, then collapse-decimated to 10 % (80 k
  triangles to 8 k; welding first keeps thin parts that an unwelded collapse cracks below ~16 %), its shading split
  again at 40 deg and its UVs box-mapped again (10 cm), the grain normal map at 256 px, Draco: 0.27 MB. Checked
  rendered beside the source from the player's eye at 1.5, 3 and 6 m: alike; closer than ~1 m the tyres and the side
  rails' top bars are a little faceted and the rails' shallow panel lines are gone (`RATIO = 0.12` if that matters).

## What it does, against the Unreal level

- The same set and layout; Unreal's frame (x, y, z) cm is three.js's (x, z, y) / 100 m.
- Lights: every fixture is drawn (instanced); 8 real shadowed lights go to the nearest lit fixtures the player can see
  (rays from the eye to the fixture and to the floor under it, a few fixtures a frame; one out of sight, or on the other
  storey, ranks far down), and a light stays on its fixture while it's still chosen: a shadow is re-rendered only when a
  light moves, or a door near it swings. A faint hemisphere fill stands in for Lumen's bounce, so the walls between the
  working lights stay just readable. Flicker is Unreal's `flicker()`. Physical units, exposure 0.02.
- The player: a capsule against the set (three-mesh-bvh), 5.2 m/s run, eyes 1.70 m, stairs, jumping, swimming in the
  deep pools, wading the flooded ones; the exit doors and the break room's door swing both ways when pushed, 88 deg
  stop, a closer. Walking into a locked door rattles its handle (synthesised: a patient room's latch, or a utility
  room's heavy steel door).
- Runs: each run (the load, a death, R) puts the break room behind a random `candidate` door, never the last run's
  (kept in `localStorage` `emsrooms.breakDoor`): 166 patient rooms' doors upstairs and 66 utility doors in the basement
  (user, 2026-12-08: "lets add the basement"), the doors with room for it behind them. Its closed leaf hides, the
  swinging one (a patient room's or a steel utility door, by floor) hangs 2.25 cm back in the doorway, the room, its
  sign and its two lit domes move there, and a small second collider (the room's shell and furniture, boxes filling the
  other candidates' doorways) is rebuilt; the player and the light checks use both.
- Door numbers (user, 2026-12-08: H-### upstairs, B-### in the basement, "some logical sequence"): H- or B-, the
  wing, two digits. Each floor is split into a 3 x 3 grid of wings over Level 0's square (the basement's the same, so
  B-4xx is under H-4xx), numbered like a keypad as you face the directory board at the start: 7 8 9 the far third,
  1 2 3 the near one, you start in 5. In a wing, the numbers rise along each hallway, odd on one wall and even on the
  other (`number_doors()` in make_level.py; a wing that would pass 99 that way is numbered straight through, none
  does: the most is 60). Upstairs the number is on the plaque by the latch; in the basement it's on a black plate on
  the wall by the latch (not on the leaf, which can swing), with the room's label on the sign over the door (sized to
  fit it, `fit_text` in meshkit.py: smaller, or on two lines, ELEVATOR / MACHINE ROOM).
- The directory board (user, 2026-12-08: "a directory board on the wall where the player spawns that says the room
  number for the EMS room, as well as locations to other random doors, like electrical, and boiler room";
  `src/directory.js`, placed by `layout.directory`): on hallway A's wall at the start, and you start facing it
  (`layout.start`). A canvas, redrawn each run, lit from behind: the break room's number (and which floor and wing),
  the basement's electrical room and boiler room plus four other labelled rooms at random (one door of each), and a map
  of Level 0 (its hallways, the wings, the stairs, YOU ARE HERE).
- The pager hunts you (`src/pager.js`, user 2026-12-08: the player 1.5 x faster than it). Each run it appears at a
  random spot in a hallway, 35-110 m from the start by the hallways and never within 18 m in a straight line, and
  heads for you at once at 3.47 m/s (the run's 5.2 / 1.5; walking, 1.9, or swimming, 2.6, it gains on you). It finds
  its way on `layout.json`'s `nav_cm` (from make_level.py's `nav_rects()`: every hallway, the basement's and the pool
  wing's, and each stairwell as its landing, a ramp down the flight and the foot), rectangles joined where they share
  0.6 m or more at the same height, by the shortest path through those joins (recomputed every 0.35 s, cutting the
  corner when it can); it glides through doors and hovers over water. If you're somewhere off its map (a patient room,
  the break room, a pool), it goes to the nearest hallway spot and waits there. It faces you within 9 m, else the way
  it's going. Touching it (within 0.7 m of its axis) kills you: the controls stop, the picture drains to dark red,
  "YOU'VE BEEN DISPATCHED." over its alert tone, and 3.5 s later you're back at the start in a new run, it somewhere
  new.
- Signs' lettering (`src/signs.js`, user 2026-12-10, a quality check on the signs: "ELOPEMENT RISK" read
  "ELOPEMEN  R SK", whole letters missing, the rest in dashes). It was font-curve geometry from Blender; with no
  antialiasing, any stroke thinner than a pixel fell between pixel centres and vanished, which happens a metre or two
  off at the 50-60 % resolution the game drops to on a slow machine or a phone. Now `text_raw` into a builder with a
  `texts` list records the lettering instead (text, slot, the middle of its face, facing, size, Blender's width and
  height): the static signs in layout.json's `texts` (1,214: room numbers, wall and hanging signs, labels, the
  stairwells' signs, depth marks, EMERGENCY EXIT), the moving fixtures' in `part_texts`, in their own frames (EXIT on
  the exit leaves, EMS CREW ONLY on the break room's leaves, its two signs). The game draws every character used (42)
  once into a 1024 px atlas (bold sans, white on black; its mipmaps and anisotropy smooth it at any size), lays each
  text out as Blender did (lines 0.9 x size apart, caps 0.7 x size, shrunk to its width if the font runs wider) as a
  quad a character over its plate (alpha-blended, a polygon offset), one mesh per storey and ink: 10 draw calls, ~16k
  triangles for all of it; a fixture's ride on it (world.js `meshes()`). level.glb lost ~1 MB of letter geometry.
  Checked at 60 % and 50 % resolution: that sign, room numbers, hanging, stairwell, basement, ward and SECURE UNIT
  signs, the depth marks, EXIT, the break room's sign and its door's paper (swinging with it).
  The same day (user: upstairs, by the stairwell nearest the start, the signs were "hanging a bit off the wall into
  the hallway"): the warnings either side of each lane-U doorway were put 1.5 m along the side wall whatever its
  length; by A's stairwell a side hallway opens 1.85 m along, so the 0.92 m plate ran ~0.1 m past the corner into the
  air. `doorway_signs` keeps them on their stretch of wall now (0.3 m off the doorway's corner, 0.15 m off the far
  end, narrower if it's short). Checked in the game: rays just past both ends of every one of the 1,204 wall-mounted
  texts find the wall behind them.
- Running speed (user 2026-12-10: "the player isn't running at full speed when I use the keyboard"), two causes:
  - the main loop capped a frame at 1/20 s, so under 20 fps the whole game ran slow (at 12 fps the player covered
    3.15 m/s). Now (main.js) a frame's real time, to 0.25 s, is played out in steps of 1/30 s at most for what moves
    and collides (the player, the pager, the doors, the clipboards); the rest once a frame. Checked with a stall
    added to every frame: 5.2 m/s at 60, 21 and 12 fps.
  - walking was Shift's keydown without its keyup: a Shift let go while the browser wasn't listening (a Cmd+Shift+4
    screenshot) left the player walking. Shift is now each key or mouse event's `shiftKey`; held keys are let go on
    blur, a hidden page, and Cmd's keyup (a Mac sends no keyup for keys released while Cmd is down).
  The Browser pane, hidden, throttles any page that works hard to 1 fps: speed tests need it showing.
- The start screen (index.html `#overlay`; user 2026-12-10, before pushing: the tagline under the title, the controls
  last, "a color pallet and style that compliments" the Burnout Badge Co logo, then "a little more dark and creepy,
  keep the same colors"): the logo's navy #142040, slate #455d88, red #b14b4b and white (sampled from it) over a
  near-black navy, film grain, scan lines, a vignette. Its title is an SVG (`tools/make_title.py` prints it and the
  stars): block stencil letters drawn by hand (7 glyphs, cut like the logo's lettering, the same on every device,
  no font to fetch), outlined like the logo's (a fill, a clear line, an outline: an SVG mask), the paint chipped,
  rough-edged and stained (an SVG filter), flickering now and then like the hallways' lights. Under it the tagline
  in a banner like the logo's "BURNOUT IN STYLE" ribbon with its wings, a red LED blinking before "CALLS ARE
  PENDING."; the objective, the coffee line, a red button with a breathing glow; the controls as key caps. Reduced
  motion stops the grain, flicker, LED and glow. Checked on a desktop, a phone upright (375 x 812) and sideways
  (740 x 360: the stars and the coffee line drop out under 440 px tall), tapping in.
- Pushed 2026-12-10, the day's second push (user: "lower the volume of the breathing to about half volume. give
  the menu just a little more of a dark, ominous and eerie vibe. We can even make the background transparent and show
  the pager hovering in the distance"):
  - The breathing at half (`BREATH` 0.285 in audio.js; the calm breath follows it).
  - The start screen see-through, over a shot of the pager hovering far down hallway A (`src/menushot.js`, while the
    start screen's up until the game first runs; paused, the menu shows the game as it is). world.js finds the shot
    from the layout (`world.menuShot`): along the hero camera's hallway, the pager under the first steadily lit dome
    past the hero spot (A's x 22.2: the lit end behind it, the flickering dome at 15 between), the room behind for the
    camera. The camera's level, its lens shifted (`setViewOffset`) to put the pager in the menu's gap (`.stage`, between
    the banner and the objective); its field of view and distance fit the pager to the gap (18 m back on a computer;
    a phone held upright, 9 m and wider, not a slit); a slow hand-held drift. The game's pager isn't moved: its model
    and glow are re-posed after world.update (the glow 18 but reaching 1.35 m, its face and not the floor: further,
    the glossy floor drew it as a streak), the glow stuttering like the lights, creeping up to 3 m nearer the longer
    the menu's up. The REFUSAL clipboards are hidden meanwhile (the first floats near the start, in this hallway: edge
    on, a thin line in front of the pager). The menu: dark only behind the words and at the edges, the edges closing in
    and easing off (9 s), a navy cast; out of black once the level's loaded (`.veil`). Checked on a desktop, a phone
    upright and sideways (a small gap even there), tapping in (the player's view, the lens, the clipboards, the glow
    all back), pausing (the game's own view behind), no console errors.
- Door check, on every device (`src/doorcheck.js`, user 2026-12-08; computers too since the user's "bring that back
  and make it last one second"): stand in front of a door (within 1.2 m of it, facing it or not) and a bar fills for
  1 s under "CHECKING" and the door's number. The break room's door: "UNLOCKED", a click, and it swings open into the
  room. Any other: "LOCKED / keep looking" (up 2.2 s) and the handle rattles. Step away to try the same door again.
  The break room's door stays shut until checked, on a computer too. (The bar counts game time, which runs slow under
  20 fps: in the browser pane, at ~13 fps, 1 s took ~1.5 s.)
- REFUSAL clipboards (`src/refusals.js`, user 2026-12-09: "a clipboard with text that says 'refusal' on the top...
  no more than 3... randomly distributed across the map that float in the middle of the hallway for the player to pick
  up, and they can use a throw button to throw it at the pager" to stun it "for a brief amount of time"). Each run, 3
  of them over the middle of hallways (the pager's nav rectangles, not in a pool): one near the start (user
  2026-12-10: "Have a refusal form spawn somewhere near the player when the game starts": one of the three, to keep
  "no more than 3"; `nearSpot`: 3-6 m from it over hallway A, in sight of your eyes there, a turn left or right, since
  the start faces the directory board across A), the other two at least 12 m from the start and 22 m apart, on any
  storey, 1.15 m up, bobbing and turned to face you, the form glowing a little so it
  shows in the dark. A letter-size hardboard clipboard with a steel clip, drawn in three.js (no Blender mesh), the form
  a canvas: REFUSAL / OF TREATMENT AND / OR TRANSPORT, the fields, the small print, the signature lines. Walk into one
  to pick it up (a tip the first time); you can carry all three, one shows in your right hand, the count under the
  crosshair (THROW ×2 on a phone). Thrown, it flies where you look at 18 m/s, flat and spinning, with a little lift
  (3.5 m/s² of gravity until it hits something). Into the pager: stunned for 4 s (`STUN` in pager.js): it stops, sags
  back and down, shakes, its glow and its tones stutter, sparks fly, and it can't catch you; the clipboard is spent.
  Into a wall: it drops, lies on the floor still glowing, and can be picked up again.
- Winning (user 2026-12-09: "if the player finds the break room and enters it, the pager explodes and a message pops
  up saying they won the game, with an option to restart it"): well inside the break room (past its doorway), the
  pager blows up wherever it is (`src/effects.js`: a flash from its own glow light, a soft fireball, embers, shards of
  its housing bouncing on the floor, smoke; a boom duller with distance, the floor shaking under you); 1.7 s later
  YOU WON plays over the view (user 2026-12-10: "let them be able to walk around in it, and they can restart the game
  by returning to the hallway. There should still be some kind of You Won animation"; `showWon` in main.js): the
  title lands from big and blurred, glowing and pulsing, "You made it to the EMS break room. The pager won't be paging
  anyone tonight.", the run's time and "look around. Step back into the hallway to play again" rise in after it;
  after 6 s it fades into a banner at the top (`#wonbar`: YOU WON, the time, back to the hallway to play again). The
  card never takes the mouse or the touch controls: you walk round the room the whole time. Back out of its door
  into the hallway (`world.leftBreakRoom`: your middle 0.4 m past the door's line), black and a new run; R (or ↻)
  any time. There's no PLAY AGAIN button any more. As you enter the room, with the boom, the user's cheering (user
  2026-12-10: "Have this sound effect play when the player enters the EMS room as well": their "Kids Cheering -
  Sound Effect (HD) 4.mp3", kept in `source/sfx/`; `public/assets/audio/SW_Cheer.m4a` its AAC copy, 160 kb/s, made
  with `afconvert -f m4af -d aac@44100 -b 160000` from a WAV decode; `sound.cheer()`): in your ears, -3 dB (the
  file peaks at -0.6 dBFS), the music ducked under it for 4.3 s; leave the room before it's done and it fades out
  with the new run (`sound.stopCheer()`).
- Sound: the pager's page / alert crossfade by distance (25 m range: user 2026-12-08, it was the Unreal level's 16),
  muffled through walls and floors; footsteps, landing, breathing (the running breath gets heavier the longer you run,
  and stays heavy for a while after; 3 dB down since the user's "lower the breathing volume a little bit");
  hallway / basement / pool reverb.
- Music (`src/music.js`, user 2026-12-09: "add those two songs as background music"): their two tracks, Fear in the
  Cemetery and House of Spirits (`public/assets/audio/music/*.m4a`, from the WAVs in `source/music/`), one after the
  other for ever from a random one, crossfaded over 4 s, streamed (`<audio>` into Web Audio, not decoded whole). Ducked
  under the pager's tones as they get loud and under the death card. M, or the ♪ button on a touch screen, turns it
  off and on (kept in `localStorage` `emsrooms.music`).
- Stretchers to jump over (user 2026-12-10: "a stretcher model that i would like to use as an obstacle the player has
  to jump over ... spawn in random locations in the hallway ... The pager will just hover over it";
  `src/stretchers.js`). Each run, 14-16 on each storey, at random (user: "We dont need a crazy amount of
  stretchers", "we can have like two or three per hallway": read as per floor; then "Lets add some more
  stretchers": 4 or 5; then "closer to 15 stretchers per floor. Make sure they spawn in different locations each
  game": `PER_STOREY`), and none within 3 m of the last game's while the storey can fit them that way (`PREV`; the
  last game's are kept in localStorage `emsrooms.stretchers`, so a reload's differ too), each laid across a
  hallway 2.2-2.65 m wide (it's 2.02 m long, so there's no way round it): on a straight stretch (no junction within
  1.6 m, walls both sides by rays), never blocking a door (user: "make sure it wont block any doors": floor clear
  along the hallway between it and the edge of every door on either wall or the end wall: 1.2 m at the exit doors,
  whose leaves swing out (`FROM_DOOR`), 0.3 m at the rooms' (`FROM_ROOM_DOOR`: you can still stand right in front
  of one to check it; 1.2 there left too few places for ~15 a storey: most of a hallway is near a door)), lit (a
  lit fixture within 12 m that sees it), 14 m or more from the start and 14 m from each other (less where a storey
  can't fit them), with
  room overhead (layout.json's `low_cm`: soffits, hanging signs, pipes, strip lights: 2.4 m for the pager over it,
  2.75 m clear over its middle for your jump). Its shape is measured from the model on load (its highest surface
  over each 5 cm square): the player collides with a box per 10 cm slice to that slice's height (in the run
  collider; head end 0.47 m, backrest 0.93, the middle 0.71, foot section 0.6, U-bar 0.93); thrown REFUSALs hit
  them too, and none floats over one. The jump is higher for them (player.js `JUMP` 6.2 m/s: 0.96 m, it was 0.68).
  The pager goes over them (`obstacles` in world.js, refilled each run; `overhead` / `lift` / `damp` in pager.js):
  its route and facing don't change, its height does, eased: it starts rising ~3.7 m before one, is up ~1.2 m
  before (its bottom ~1.05 m off the floor, 10-15 cm over the stretcher whichever way it's turned) and settles over
  ~4-5 m after; it sinks under what hangs from the ceilings (`layout.low_cm`), squeezing to 0.7 where the room is
  tight; stunned over one, its sagging box stays clear of it. The placement keeps 2.4 m of headroom over a
  stretcher's footprint grown 0.7 m across the hallway and 2.5 m along it (`LOW_ALONG`), so it always fits.
  Drawn as a group of meshes each (one per material, sharing geometry and materials; a group per storey), not
  instanced: an InstancedMesh spans its whole storey, so it's never culled, and each point light re-rendering its
  shadow drew all ~15 of the storey six times (+6 M triangles when all the lights redrew); apart, each is culled by
  the camera and by each light (+65 draw calls and +40 k triangles in a view with 5 in sight, +140 k triangles when
  all the lights redraw their shadows). Every light's shadow is redrawn at a new run (`world.newRun`), since the
  stretchers have moved.
- A third storey, the psych ward (user 2026-12-09: "add another level on top of the existing ones", then "theme the new
  floor ... to look like a psych ward"): Level 1, its floor 3.6 m over Level 0's, its own maze of hallways
  (`L1_HALLS`), reached up the stairwells. Each stairwell has two lanes now, side by side behind the one exit door:
  down to the basement on the left, up to the ward on the right, a divider between them from the first step. Two-tone
  sea-green and cream walls, checkerboard vinyl, steel ward doors with observation windows (U-### numbers; 287, 149 of
  them can hold the break room), flat wall signs, caged lights, convex mirrors, CCTV domes, no crash rails. Each
  storey's meshes are drawn only while the camera can see that storey (`showStoreys` in world.js; every storey within
  12 m of a stairwell).
- A slow machine drops its render resolution in steps while under 40 fps. Phones and tablets start lower: 1 x pixel
  ratio, 4 real lights with 256 px shadow maps, no bloom. The view is 80 deg tall (95 across at 16:9); a phone held
  sideways (wider than 16:9) keeps 95 across, and a screen held upright opens up (at most 100 deg tall) to keep ~65
  across.

Not in it yet: the player's visible body (Unreal's template mannequin isn't exported), any goal or ending other than
dying (reaching the break room is only a place the pager can't follow into).

## Status and handoff

Kept current for whoever picks this up next (another agent or a person). Last updated 2026-12-10. Everything here
is committed and pushed to https://github.com/mikewarn/ems-rooms (`main`), which publishes it (see Publish), up to
the 2026-12-10 pushes (the psych ward, the music, the stretchers, the signs' lettering, the running speed, the start
screen in the logo's colours; then the start screen see-through over the pager, the breathing at half); anything
newer says so.

Done (2026-12-09 and 2026-12-10; committed and pushed 2026-12-10):
- The psych ward upstairs and the music (see What it does), by an agent session that ended before writing this up.
  Its state when picked up: the code built, `npm run level` + `npm run assets` reproduced `public/assets/` byte for
  byte, the ward loaded with no console errors. `source/` (the user's source audio: the
  two music WAVs, 37 MB, and the cheering's MP3) is in `.gitignore`: the game loads the m4a copies
  (`public/assets/audio/music/`, `SW_Cheer.m4a`).
- Fixed: the player couldn't get from Level 0's landing into the up lane (user: "i cant walk my player through the
  opening to go upstairs"; both stairwells). Through the exit door you're in the down lane's line and turn right
  across the landing; the landing was 0.9 m deep and the two handrails on the divider's side ran 0.3 m out over it at
  hip height, leaving 0.59 m for a 0.7 m capsule. Now `LANDING` is 1.2 m (the far landings, at the basement doorway
  and at the ward's, are 0.68 m) and those two rails start at the first step and turn into the divider (the outer
  rails still run on 0.3 m). Checked in both stairwells, the player stepped in code: through the door, right, up to
  the ward's hallway; down to the basement and back; from the ward down, left across the landing and out the door.
- Fixed: the pager's edges clipping through walls (user: "if we can fix the pagers edges clipping through walls").
  It's 1.17 m across its face, 0.64 m deep, 2 m tall, no collision, and it steered between the middles of `nav_cm`'s
  rectangles: it cut corners and couldn't fit face-on through the 1 m doorways or the 1.2 m stair lanes. Now
  `src/pager.js` keeps its whole box inside the rectangles with a margin off the walls, goes straight through
  openings and turns edge-on in them, faces only along the flights in a stairwell, backs off for room when it has
  to turn, rises over the steps and sinks under door heads (floor and ceiling measured along every narrow rectangle
  on load, ~0.2 s), and goes round the pool hall's ladder (see its header). `world.js` passes it the collider. The
  up flights' signs hang at 3.05 m now (make_level.py; at 2.46 the pager had to shrink under them). Measured with
  `tools/pager_harness.js` (120 simulated chases, every storey and stairwell): before, 39 % of frames had its box in
  a wall, up to 30 cm, and up to ~1 m into steps and door heads; now 120/120 arrive (~3 % slower: no wall corners
  cut), its whole box at most 3.5 mm into anything, it never shrinks; one chase the test started inside the ladder
  (spawn() never does) got out through it. ~0.05 ms a frame. Still: its glow light shines through walls.
- The exit doors swing open for the pager (user: "Yes, add that"; it used to pass through their shut leaves):
  `pager.pushDoors(world.doors)` each frame before the closer (main.js; the exit doors carry `exit`, world.js). A leaf
  in its way turns out of it, away from the side it came in from (decided when it first reaches the leaf, so the leaf
  doesn't flip mid-doorway): into the stairwell going in, into the hallway coming out; the closer brings it back after.
  Checked through both stairwells' doors both ways, and A's into the down lane: the leaf's middle line kept 5.8 cm or
  more off its outline (the leaf is 4.5 cm thick), opening to 81-86 deg, never at its 88 deg stop. The break room's
  door doesn't swing for it (it never goes in).
- Fixed (2026-12-10, user: "some weird lines on the doors that extend from the bottom to the top of the doors with
  windows"): the windowed leaves (SM_PatientLeaf, SM_RoomLeaf, SM_WardLeaf, SM_WardRoomLeaf) were each four bevelled
  boxes round the window, and each box's 3 mm bevel left a groove the leaf's whole height either side of it. Now one
  slab with a real opening, on one grid of corners (`holed_slab` in make_level.py; `slab()` in build() for the ones
  built on a wall run). Checked in the game, lit close up: a patient door, a ward door, and the break room's
  swinging leaf behind each kind (H-105, U-824): no lines, the window's edges clean, the room showing through.
- Done (2026-12-10): the stretchers (see What it does). Checked: the web copy; the placement (at
  14-16 a storey, 40 runs: every storey got 14-16, 45 a run, a new run ~40 ms, none within 3 m of the last run's,
  12 m apart at least, every door's clearance kept over ~35,000 door checks (exit 1.2 m, rooms 0.3 m); earlier
  counts likewise); the collision (every one of a run blocks
  its hallway: running or sliding along one, anywhere across, you stop against it); the jump (with the 8 k model,
  22 stretchers over 3 runs, 20 trials each, both ways, at the middle, 0.6 m either side and against each wall:
  every jump over, nothing past without one; at a run anything from 0.8 to 2.3 m before works; a walking jump lands
  on it, and you walk off); the decimated model's look (a helper agent, see `stretcher.glb` above); the pager over
  them (a helper agent: 120 random chases and 1,326 crossings in `tools/pager_harness.js` (`pt.cross`, `batch2` /
  `summary2`): 0 into a stretcher, 0 into what hangs overhead (before: 0.64 m into stretchers, 0.105 m into the 2.3 m
  signs), walls 1.2 mm at most, every chase arrives, its plan position frame for frame the same as without
  stretchers; then checked apart from the harness: 60 crossings over 4 runs, the drawn mesh (turned, tilted,
  squeezed) against every cell: 0 hits, all arrived (3.1 s at most), height change 1.5 cm a frame at most; again at
  4 or 5 a storey: 54 crossings, 0 hits against any stretcher near it, all arrived; at 14-16: one run's 42
  stretchers, 504 jump / block trials all right, 76 pager crossings, 0 hits). The win (2026-12-10): in the room the
  title plays and settles into the banner, you walk round the room (2.9 m in a test), out of the door black and a
  new run (back at the start, a new break room, the pager back, none of the 43 new stretchers within 3 m of the
  old); R from the room likewise; on a 375 x 812 phone the controls stay, the banner under the top buttons in two
  lines. The start's REFUSAL: 100 runs,
  always found, 3.1-5.9 m from the start, never out of sight; running at it from the start picks it up in 0.7 s.
  Known, old: the pager's height pops 0.13-0.23 m in one frame under the stairwell doors' heads (the door-head
  clamp in `vertical()`; could be fed into the same eased lift). Testing gotcha: `pager.stun(huge)` makes `pose()`'s
  sag formula blow up (it assumes s <= STUN): `pager.center` goes kilometres up; the game only stuns for STUN.
- Testing tip: the browser pane throttles a hidden page to 1-3 fps, so timed key holds barely move the player. Step it
  in code instead: `const { updateDoors } = await import('/src/player.js')`, then per step `__game.player.update(1/60)`
  and `updateDoors(__game.world.doors, 1/60)` with `player.keys.KeyW = true` and `player.yaw` set (-π/2 faces +x).
  `__game.world.pager.stun(99999)` keeps the pager from ending the run.

Done (2026-12-08):
- The level is built here, in Blender (`tools/make_level.py`, `meshkit.py`, `break_room.py`), forked from the Unreal
  project's make_level0.py. Each storey is about twice as wide each way (user: "make the entire thing larger with more
  hallways to run through"): the upstairs is 96 m square, the basement is a grid of hallways with locked utility rooms,
  and the pool wing is bigger. Counts: 180 wall runs upstairs and 217 in the basement; 318 patient rooms' doors (166 with
  space behind them) and 267 basement doors (66 with space): 232 places for the break room; 586 light fixtures (120
  on, 36 flickering).
- The break room goes behind a random candidate door each run (the load, a death, R), never the last run's.
- Touch controls (`src/touch.js`), on phones and tablets or with `?touch`.
- The desktop copy and the cross-platform Blender launcher (see the next section).
- The build ran out of memory (17 GB, swapping onto the Mac's internal disk). The cause was the loop that places the
  basement's utility doors: at a dead end it walked backwards for ever. That's fixed. The fittings that repeat hundreds
  of times are now props (below), and per-door lettering is flat. `npm run level` takes ~5 s with a ~1.6 GB peak,
  `npm run assets` ~5 s.
- `tools/meshkit.py` (the mesh builder) was rewritten for speed and memory: flat typed arrays instead of lists of
  tuples, faces re-wound in numpy batches, bevelled boxes from a cached unit, text through `Object.to_mesh()` with a
  capped cache (no scene or depsgraph). 5-20 x faster per call, ~1/6 the memory per face; its output is the same (bit
  for bit, but for bevels off by float32 rounding; `meshkit.BEVEL_CACHE = False` gives the exact bmesh path). New:
  `append`, `clear`, `remap_materials`, `prune_materials`, `nverts` / `nfaces`; `mb.verts` / `mb.faces` are gone.
  The build's peak is now `smooth_build("SM_Trim")`'s weld (~0.8 KB a face): keep SM_Trim small, or split it.
- The glTFs carry no vertex colours (the game never used them): fixtures.glb 3.7 -> 2.8 MB.
- Props: door frames, plaques and switches, outlets, sanitisers, sconces, prints, ceiling grilles, smoke detectors,
  sprinklers, corner guards, utility doors, sign plates and electrical panels are each built once (`SM_Prop_<kind>`,
  16 kinds) and placed 2,493 times from `layout.json`'s `props`. The game draws them as one InstancedMesh per kind
  and slot for the whole level, holding the ones within ~30 m (see `fixtures.glb` above): +31 draw calls and
  0.4-0.8 ms a frame on the M4 at every view tried (drawn per 24 m tile they had cost ~+270 calls and ~+5 ms).
  - To add a kind: write a `@prop()` builder `fn(run, t, z)` in make_level.py that draws it at `t` on a wall run with
    the `trim` / `flat` builders (it's called once, on the run `PR`, at t 0, floor z 0). Place it with
    `put(kind, run, t, z)` on a wall, or `put_at(kind, origin, quarter_turns)` on the ceiling or at a corner.
  - Text that differs per door (room numbers, labels) stays in `SM_Details`.

Fixed (2026-12-09, the user's first win on the live site: "The pager exploded but there was no 'you won' title"): the
  sound effects' distance helper was named `near()`, the same as the pager's alert loop (`this.near`), so with the sound
  started (it never was in the scripted tests) the explosion's sound threw before the card was scheduled, and a
  clipboard hitting the pager or a wall would have thrown inside the frame loop and frozen the game. It's `falloff()`
  now; main.js plays every new effect through `sfx()` (a failing sound is logged, never stops the game) and schedules the
  card before the explosion. Checked with the sound started, through the game's own loop: a pickup, a throw stunning the
  pager, the door check unlocking B-130, walking in, the explosion, the card; every new sound played without an error.

Done (2026-12-09):
- The REFUSAL clipboards and the win (see What it does).
- Checked (?debug in the browser pane; it ran at 1-3 fps this time, throttled, so the flights were also stepped in
  code): three placed per run (one upstairs, two in the basement, say); one floating in a dark hallway, REFUSAL
  readable at 1-3 m; picked up (the tip, REFUSAL under the crosshair, the clipboard in hand); thrown down hallway A
  into the pager 7 m off: stunned 4 s, standing still, then chasing again; a throw into a wall landed and was picked
  up again; the explosion seen from 5 m (flash, fireball, shards, shake); walking into the break room (H-911) blew it up
  and brought up the card; PLAY AGAIN gave a new run (another break room, the pager back, three new clipboards). On
  a 375 x 812 phone (`?touch`): THROW ×2 over JUMP, a press threw one, the card over hidden controls, PLAY AGAIN. (That card and its button were replaced 2026-12-10: see Winning.)
  No console errors; `npm run build` passes. Not heard here: the new sounds.

Done (2026-12-08, after the board):
- Breathing 3 dB quieter; the pager heard to 25 m (half level at 10 m, 18 % at 17 m); the door check on computers too,
  1 s long; the basement's numbers on black plates by the latch; the labels over the basement's doors fitted to their
  signs (ELEVATOR MACHINE ROOM and PHARMACY STORES ran off them). Fixed on the way: the black signs had lost their
  material (an edit had commented `SignBlack` out of materials.js), so they were plain grey.
- Checked (?debug, a computer): B-132 (ELEVATOR / MACHINE ROOM on two lines, inside its sign; its number plate
  readable from 3.5 m down the hallway in the game's own light); standing at it, CHECKING then LOCKED · B-132 · keep
  looking; at this run's break room (H-529), UNLOCKED · H-529 · EMS break room and the door swung open. No console
  errors or missing materials; `npm run build` passes. The sound changes weren't listened to here.

Done (2026-12-08, last):
- The break room can be in the basement (66 of the 267 utility doors have room behind it), every door has an H- / B-
  number by wing, and the directory board stands at the start (see What it does). The basement's doors are 1.1 m wide
  now (they were 1.0) so the room's doorway fits either floor, and their leaves are instanced like upstairs.
- Checked (?debug, ?debug&touch): the board at the start on a computer and on a 375 x 812 phone (the number reads;
  the rows are small but legible); a basement break room (B-409) under a light: its steel door, the EMS BREAK ROOM
  plate over the label, B-409 on the wall, pushed open and walked into, the room lit; the phone check on a basement
  door next to it (LOCKED · B-109 · keep looking) and on the right one (UNLOCKED · B-110 · EMS break room, open 77 deg);
  an upstairs plaque (H-514). No console errors.

Done (2026-12-08, later):
- The pager chases (see What it does). Checked: 42 of 42 simulated chases to random hallway spots arrived (12-30 s),
  none leaving its map; live, it came up the stairwell behind A's end, through the exit door and down A, and from 4 m
  it caught a standing player in ~1 s and the card showed; a new run respawned it.
- The phones' door check. Checked (`?touch`, 375 x 812): a wrong door shows CHECKING with the bar at 20 / 47 / 80 % at
  0.3 / 0.7 / 1.2 s, then LOCKED; the right one stays shut against walking into it until checked, then UNLOCKED, swings
  77 deg into the room within 2 s, and the player walks 2 m in.
- Either way up on phones: the landscape lock and the "turn sideways" hints are gone, the view opens up when upright.
  The full-screen embed for Squarespace (see Publish), checked on a mock page with a transformed section: the game
  covers the whole screen upright and sideways, the page underneath can't scroll.
- Test note: the browser pane's screenshots hide the page for a moment, which pauses a touch game (it pauses when the
  tab is hidden); block `visibilitychange` in the test page to screenshot it playing.

Quality pass (2026-12-08, a helper in the browser pane, then the fixes):
- Passed: every prop on its wall or ceiling (ray-checked), frames round all 318 doors; the break room moved on each of
  seven restarts, never twice in a row, the room lit and walkable, the other candidates' doorways plugged and rattling;
  death drains to red, shows the card and starts a new run; touch controls on a 375 x 812 phone emulation (stick, look,
  JUMP, restart) with no console errors; the `?propstest` set (~15,000) still runs.
- Fixed in the level: dark stretches (108 of 433 hallway spots too dark to read; 86 with no lit fixture within 40 m).
  The random lit fixtures used to be spread out in a straight line, which left whole hallways dark (the light doesn't
  turn corners); `light_states` now picks them so every fixture has a lit one within `REACH` (10.8 m upstairs, 12 m in
  the basement) down its own hallway: 74 of 299 domes lit, 56 of 132 strips (it was 34 and 40). Two grilles crossed at
  each junction (two hallways' domes had the same midpoint) and grilles between two hallways' domes: one per spot, in a
  hallway. A sprinkler hung outside the building past a hallway's end. Dotted cracks in the ceiling at junctions
  (T-junctions moved by Draco's 14-bit quantisation): the floors' and ceilings' strips overlap 4 mm (`PAD_SEAM`) and
  positions are quantised to 16 bits (level.glb 1.6 -> 1.9 MB).
- Fixed in `src/materials.js`: stainless (kick plates, corner guards, handles, chrome) read near-black between the
  lights, since three.js lights a fully metallic surface only by reflection and there's no environment map; metalness is
  capped at 0.7.
- Not checked: a real phone. The emulation drew 160-210 calls and ~1.6 M triangles; a phone's GPU is much slower, and
  the triangles are the number to watch (the hidden pane gave no real frame rate).

Watch out:
- Measure Blender's memory with `top -l 1 -pid PID -stats mem`. That counts compressed memory; `ps`'s RSS showed
  2-3 GB while the real figure was 17. If a build grows past a few GB, stop it: the swap goes to the Mac's internal
  disk, not to EDIT DRIVE.
- `make_level.py` writes only `build/level/`, and `export_level.py` only `public/assets/`. Nothing here writes to
  `../Backrooms`.

Next (not started): the items under "Not in it yet" above; trying it on a real phone (frame rate, the embed on
iPhone Safari). The desktop's copy is older than this (see the next
section for bringing it up to date from GitHub).

## On the Windows desktop (anubis)

The drive this folder lives on (EDIT DRIVE) is APFS, which Windows can't read, so the desktop has its own copy:
`C:\Render\BackroomsWeb` (copied 2026-12-08 with `.git`, `build/` and the uncommitted work, without `node_modules/` and
`dist/`). Node.js LTS is installed there (winget, `C:\Program Files\nodejs`); `npm install` and `npm run build` work.
`npm run level` / `assets` / `export` go through `tools/blender.mjs`, which finds Blender on either system
(`$BLENDER`, else `/Applications/Blender.app` on the Mac, else the newest `C:\Program Files\Blender Foundation\*`),
and `export_level.py` resizes textures with `sips` on the Mac and with Blender elsewhere (checked the same: sizes
equal, colours within 0.2 %; Blender's JPEGs are ~40 % smaller at the same "85", 40-50 dB PSNR against the source
where sips's are 43-54, no visible difference). The desktop has Blender 5.3.1 (the Mac 5.1.1); `npm run assets` there,
checked 2026-12-08 against the Mac's run of the same scripts: the same meshes, vertices, node and material names, and
the same fixtures.glb / layout.json; level.glb is 4 % smaller (the newer Draco). The project needs nothing from
`../Backrooms` there.

The two copies don't sync themselves: work in one place at a time and carry the changes across, e.g. from the Mac
`tar -cf - --exclude node_modules --exclude dist -C .. BackroomsWeb | ssh anubis "tar -xf - -C C:/Render"` (it
overwrites the desktop's files), or through GitHub now that there's a remote: the desktop's copy (made before it, with
no remote and nothing changed there since) is brought up with `git remote add origin
https://github.com/mikewarn/ems-rooms.git`, `git fetch origin` and `git reset --hard origin/main` (which discards
anything uncommitted on the desktop), then `git pull` on either machine after the other pushes. `build/` isn't in
git: `npm run level` remakes it.

## Publish

The game is live at **https://mikewarn.github.io/ems-rooms/** (GitHub Pages, from the public repository
https://github.com/mikewarn/ems-rooms, set up 2026-12-08). Every push to `main` republishes it:
`.github/workflows/pages.yml` runs `npm ci` and `npm run build` on GitHub's runner and deploys `dist/` (~25 MB; relative
paths, so it runs from any folder). The runner has no Blender: run `npm run export` here (or on the desktop) and commit
`public/assets/` with the change. The run's progress is in the repository's Actions tab, or `gh run list`.

On the website (Squarespace), either link to the game's page (a "Play" button) or embed it. Full screen (user,
2026-12-08: the game fills the device's screen when they visit the page, either way up): on its own page (say
/play), one Code block holding this, in place of an inline iframe:

```
<script>
(function () {
  if (window.top !== window.self) return;   // not in Squarespace's editor preview
  var f = document.createElement('iframe');
  f.src = 'https://mikewarn.github.io/ems-rooms/';
  f.title = 'The EMS Rooms';
  f.allow = 'fullscreen; autoplay';
  f.setAttribute('allowfullscreen', '');
  f.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;height:100dvh;border:0;margin:0;padding:0;z-index:2147483647;background:#000';
  document.body.appendChild(f);
  document.documentElement.style.overflow = document.body.style.overflow = 'hidden';
})();
</script>
```

It adds the iframe to the page's body itself, over everything (the site's header too: visitors leave with Back),
because Squarespace's sections are often transformed, and a fixed element inside a transformed one only covers that
section. If the plan doesn't run scripts in Code blocks, the same iframe written out
(`<iframe src="..." allow="fullscreen; autoplay" allowfullscreen style="position:fixed;top:0;left:0;width:100vw;height:100dvh;border:0;z-index:2147483647;background:#000"></iframe>`)
works unless a section is transformed (site animations). The old inline embed, a 16:9 box in the page:
`<iframe src="https://mikewarn.github.io/ems-rooms/" style="width:100%;aspect-ratio:16/9;border:0" allow="fullscreen; autoplay"></iframe>`.

`allow="fullscreen"` lets the first tap take the screen on Android (browser bars gone); iPhone Safari has no fullscreen
for a page, so there it fills the space between Safari's bars (the game's own page, added to the Home Screen, opens
without them). The mouse lock works in an iframe without anything more. A subdomain of the
site (e.g. play.yourdomain.com) can point at it later: a CNAME record to mikewarn.github.io and the domain in the
repository's Settings -> Pages. GitHub Pages' soft limit is 100 GB of traffic a month (each visit downloads ~20 MB, so
about 5,000 plays); itch.io (zip `dist/`'s contents, an HTML5 game) is the fallback if it outgrows that.
