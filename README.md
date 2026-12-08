# Backrooms Web

A browser version of the Backrooms level (Three.js), kept apart from the Unreal project in `../Backrooms`. Nothing here
writes to that project; `tools/export_level.py` only reads its source meshes, textures and sounds.

## Run it

```
npm install
npm run dev          # http://localhost:5173 ; add ?debug to play without the mouse lock (scripted tests)
```

Controls: WASD move, mouse look, Shift walk, Space jump, Esc to release the mouse.

## Rebuild the assets (after the Unreal project's meshes change)

```
npm run export       # Blender headless, ~30 s -> public/assets/
```

- `level.glb` (Draco): Level 0's hospital wing, the stairwells, the basement and the pool wing (make_level0.py's FBXs).
  Materials only carry their slot names; `src/materials.js` rebuilds them from setup_backrooms.py's table.
- `fixtures.glb`: the light fittings, the exit doors, the water, placed from `layout.json` in `src/world.js`.
- `pager.glb`, `layout.json`, the textures (web sizes) and the sounds (AAC). The basement's concrete is generated
  here: the Poly Haven scans the Unreal level uses aren't on this Mac or on anubis any more.

## What it does, against the Unreal level

- The same set and layout; Unreal's frame (x, y, z) cm is three.js's (x, z, y) / 100 m.
- Lights: every fixture is drawn (instanced); the 6 lit fixtures nearest the player get real shadowed lights (shadows
  re-rendered only when a light moves to another fixture). Flicker is Unreal's `flicker()`. Physical units, exposure 0.02.
- The player: a capsule against the set (three-mesh-bvh), 5.2 m/s run, eyes 1.70 m, stairs, jumping, swimming in the
  deep pools, wading the flooded ones; the two exit doors swing both ways when pushed, 88 deg stop, a closer.
- Sound: the pager's page / alert crossfade by distance (16 m range), muffled through walls and floors; footsteps,
  landing, breathing (the running breath gets heavier the longer you run, and stays heavy for a while after);
  hallway / basement / pool reverb.
- A slow machine drops its render resolution in steps while under 40 fps.

Not in it yet: the player's visible body (Unreal's template mannequin isn't exported), the pager chasing you, any goal
or ending, touch controls for phones.

## Publish

`npm run build` writes `dist/` (~18 MB, relative paths, so it runs from any folder). Zip `dist/`'s contents and upload
it to itch.io as an HTML5 game ("This file will be played in the browser"), then embed the itch.io page on the
Squarespace site (a Code block with itch.io's embed iframe), or host `dist/` on Netlify / Cloudflare Pages / GitHub Pages
and embed that URL.
