# three.js (vendored)

- Version: 0.162.0, from the `three` package on npm (https://threejs.org).
- Licence: MIT, see `LICENSE` in this folder.
- Files: `build/three.module.min.js`, and `examples/jsm/controls/OrbitControls.js` and `examples/jsm/environments/RoomEnvironment.js` with their `from 'three'` import changed to `./three.module.min.js`.
- Used only by `public/mock3d.js` for the 3D product mockups in the shop, loaded when a mockup comes into view. 0.162 still runs on WebGL 1 as well as WebGL 2.

The poster and phone shapes are made in code in `public/mock3d.js`. The shirt, mug and tote bag use models made with Meshy AI (CC BY 4.0), stored in `public/models/` after `scripts/pack-model.js` shrank them. `public/mock3d.js` reads these files itself, so no extra three.js loader is vendored. No external textures are used.
