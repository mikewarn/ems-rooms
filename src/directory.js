// The directory board by the start (user, 2026-12-08: "a directory board on the wall where the player spawns that
// says the room number for the EMS room, as well as locations to other random doors, like electrical, and boiler
// room"). make_level.py puts it on hallway A's wall (layout.directory) and the player starts facing it. Its face is a
// canvas, redrawn each run (the break room moves): the break room's number, a few of the basement's rooms (electrical
// and the boiler room always, then others at random, one door each), and a map of Level 0 split into the wings the
// numbers' first digit names, with YOU ARE HERE. Lit from behind, so it reads in the dark.
import * as THREE from 'three';

const W = 1024;                 // canvas px across (its height follows the board's shape)
const GLOW = 9;                 // the face's emissive intensity (lower and it's lost in the dark hallway)
const ALWAYS = ['ELECTRICAL', 'BOILER ROOM'];
const OTHERS = 4;               // more of the basement's rooms, at random
const FONT = 'Helvetica, Arial, sans-serif';
// a door number's floor, by its first letter: the board's line under the break room's number, the legend's entry
// (user, 2026-12-09: the floor upstairs is a psych ward)
const FLOORS = { U: ['PSYCH WARD  ·  UPSTAIRS', 'U- psych ward'], H: ['THIS FLOOR', 'H- this floor'],
  B: ['BASEMENT', 'B- basement'] };
const C = {
  bg: '#0c1a2c', band: '#1d4f91', text: '#e9edf2', dim: '#8796a8', amber: '#ffc23d', rule: '#30455f',
  hall: '#5d6f86', wingLine: '#7c8ea5', stairs: '#3fbf6a', here: '#ff4a3d',
};

export class Directory {
  // spec: layout.directory; u2t / axis: world.js's (Unreal cm -> three.js m; an Unreal direction -> three.js); floors:
  // the door numbers' first letters (U, H, B: the storeys with doors; the legends list those)
  constructor(spec, { u2t, axis, anisotropy = 4, floors = new Set(['H', 'B']) }) {
    this.spec = spec;
    this.floors = Object.keys(FLOORS).filter((f) => floors.has(f));
    const [wcm, hcm] = spec.size_cm;
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = Math.round(W * hcm / wcm);
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = anisotropy;

    const w = wcm / 100;
    const h = hcm / 100;
    const xa = axis(spec.x_axis);
    const ya = axis(spec.y_axis);
    this.group = new THREE.Group();
    this.group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xa, new THREE.Vector3(0, 1, 0), ya));
    this.group.position.copy(u2t(spec.center_cm));
    const back = new THREE.Mesh(new THREE.BoxGeometry(w + 0.05, h + 0.05, 0.025),     // a brushed aluminium frame
      new THREE.MeshStandardMaterial({ color: 0x3a3d42, metalness: 0.6, roughness: 0.45 }));
    back.position.z = 0.0125;
    back.receiveShadow = true;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({
      color: 0x050608, roughness: 0.25, emissive: 0xffffff, emissiveMap: this.tex, emissiveIntensity: GLOW }));
    face.position.z = 0.0255;
    this.group.add(back, face);
  }

  // this run's board: the break room behind `chosen` (a room_doors entry), the rest of doors to list from
  draw(chosen, doors) {
    const g = this.canvas.getContext('2d');
    const H = this.canvas.height;
    g.fillStyle = C.bg;
    g.fillRect(0, 0, W, H);
    g.fillStyle = C.band;                                   // the header band
    g.fillRect(0, 0, W, 92);
    g.textBaseline = 'middle';
    g.fillStyle = C.text;
    g.font = `bold 50px ${FONT}`;
    g.textAlign = 'left';
    g.fillText('DIRECTORY', 40, 47);
    g.font = `500 26px ${FONT}`;
    g.textAlign = 'right';
    g.fillText('LEVEL H  ·  HOSPITAL WING', W - 40, 47);

    // the break room, first and large
    const L = 40;
    const R = 560;
    g.textAlign = 'left';
    g.fillStyle = C.amber;
    g.font = `bold 34px ${FONT}`;
    g.fillText('EMS BREAK ROOM', L, 140);
    g.font = `bold 104px ${FONT}`;
    g.fillText(chosen ? chosen.number : '—', L - 4, 222);
    g.fillStyle = C.dim;
    g.font = `500 24px ${FONT}`;
    if (chosen) g.fillText(`${(FLOORS[chosen.number[0]] || FLOORS.H)[0]}  ·  WING ${chosen.wing}`, L, 292, R - L);
    g.fillStyle = C.rule;
    g.fillRect(L, 322, R - L, 3);

    // the basement's rooms: electrical and the boiler room, then a few others, one door of each at random
    const labelled = doors.filter((d) => d.label && d !== chosen && d.number?.[0] === 'B');
    const kinds = [...new Set(labelled.map((d) => d.label))].filter((k) => !ALWAYS.includes(k));
    for (let i = kinds.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
    }
    const rows = [...ALWAYS, ...kinds.slice(0, OTHERS)].map((k) => {
      const of = labelled.filter((d) => d.label === k);
      return of.length ? [k, of[Math.floor(Math.random() * of.length)].number] : null;
    }).filter(Boolean).sort((a, b) => a[0].localeCompare(b[0]));
    g.fillStyle = C.dim;
    g.font = `bold 22px ${FONT}`;
    g.fillText('BASEMENT', L, 356);
    let y = 400;
    for (const [k, n] of rows) {
      g.fillStyle = C.text;
      g.font = `500 ${k.length > 16 ? 24 : 28}px ${FONT}`;
      g.textAlign = 'left';
      g.fillText(k, L, y, R - L - 120);     // (squeezed, never into its number: ELEVATOR MACHINE ROOM)
      g.textAlign = 'right';
      g.font = `bold 30px ${FONT}`;
      g.fillText(n, R, y);
      y += 46;
    }
    g.textAlign = 'left';
    g.fillStyle = C.dim;
    g.font = `500 20px ${FONT}`;
    g.fillText(`${this.floors.map((f) => FLOORS[f][1]).join('   ')}   first digit: the wing`, L, H - 30, W - 2 * L);

    this.map(g, 610, 120, 374, H);
    this.tex.needsUpdate = true;
  }

  // Level 0's map: its hallways, the wings (a basement wing lies under the one with its number), the stairs, you
  map(g, x0, y0, size, H) {
    const m = this.spec.map;
    const px = (u) => x0 + u * size;
    const py = (v) => y0 + (1 - v) * size;
    const rect = (b) => [px(b[0]), py(b[3]), (b[2] - b[0]) * size, (b[3] - b[1]) * size];
    g.fillStyle = '#132640';
    g.fillRect(x0, y0, size, size);
    g.fillStyle = C.hall;
    for (const b of m.halls) g.fillRect(...rect(b));
    g.strokeStyle = C.wingLine;
    g.lineWidth = 2;
    g.setLineDash([8, 6]);
    for (const w of m.wings) g.strokeRect(...rect(w.box));
    g.setLineDash([]);
    g.fillStyle = 'rgba(233, 237, 242, 0.55)';
    g.font = `bold 40px ${FONT}`;
    g.textAlign = 'left';
    g.textBaseline = 'top';
    for (const w of m.wings) g.fillText(String(w.wing), px(w.box[0]) + 8, py(w.box[3]) + 6);
    g.fillStyle = C.stairs;
    for (const b of m.stairs) {
      const [x, y, w, h] = rect(b);
      g.fillRect(x - 3, y - 3, w + 6, h + 6);
    }
    const [hx, hy] = [px(m.here[0]), py(m.here[1])];         // you, and which way the board faces you
    g.fillStyle = C.here;
    g.beginPath();
    g.arc(hx, hy, 11, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = C.bg;
    g.lineWidth = 3;
    g.stroke();
    g.textBaseline = 'middle';
    g.font = `bold 22px ${FONT}`;
    g.fillStyle = C.here;
    g.fillText('YOU ARE HERE', x0, y0 + size + 30);
    g.fillStyle = C.stairs;
    // (up as well as down, when there's a floor upstairs)
    g.fillText(this.floors.includes('U') ? 'STAIRS ↑↓' : 'STAIRS', x0 + 200, y0 + size + 30, W - x0 - 216);
    g.fillStyle = C.dim;
    g.font = `500 20px ${FONT}`;
    g.fillText(`${this.floors.map((f) => `${f}-7xx`).join(' / ')}: wing 7`, x0, Math.min(H - 30, y0 + size + 66), W - x0 - 16);
  }
}
