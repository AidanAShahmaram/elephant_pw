import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';

// --- Scene Setup ---
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xd2ebff); // Sky blue
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

// --- Lighting ---
const ambientLight = new THREE.AmbientLight(0xffffff, 0.9);
scene.add(ambientLight);
const dirLight = new THREE.DirectionalLight(0xffffff, 1);
dirLight.position.set(5, 10, 5);
scene.add(dirLight);
scene.fog = new THREE.Fog(0xd2ebff, 45, 250);

// --- Ground ---
const textureLoader = new THREE.TextureLoader();

const colorMap = textureLoader.load('/surface_textures/grass_path/grass_path_diff.jpg');
const normalMap = textureLoader.load('/surface_textures/grass_path/grass_path_disp.jpg');
const roughnessMap = textureLoader.load('/surface_textures/grass_path/grass_path_rough.jpg');
const displacementMap = textureLoader.load('/surface_textures/grass_path/grass_path_disp.jpg');

// --- Ground Texture Scaling ---
const textureScale = 5; // Lower = Larger texture, Higher = More tiling

[colorMap, normalMap, roughnessMap, displacementMap].forEach((tex) => {
    // Allows the texture to repeat beyond the 0 to 1 range
    tex.wrapS = THREE.MirroredRepeatWrapping;
    tex.wrapT = THREE.MirroredRepeatWrapping;

    // This is the actual scaling part
    tex.repeat.set(textureScale, textureScale);
    
    // Fixes blurriness at sharp angles (highly recommended for ground)
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
});

const groundMaterial = new THREE.MeshStandardMaterial({
    map: colorMap,
    normalMap: normalMap,
    roughnessMap: roughnessMap,
    normalScale: new THREE.Vector2(2.5, 2.5), 
    roughness: 0.8,
    metalness: 0.1
});

groundMaterial.needsUpdate = true; // Ensure the material updates with the new textures

const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(500, 500),
    groundMaterial
);

ground.rotation.x = -Math.PI / 2;
scene.add(ground);

// --- Function to Generate Text Sprites ---
function createTextSprite(text, fontSize = 64, color = 'white') {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    // 1. IMPORTANT: Set the canvas resolution high for sharpness.
    // The visual size is managed later by `sprite.scale`.
    canvas.width = 1024; // Width of the texture
    canvas.height = 256; // Height of the texture

    // 2. Clear background (must be transparent)
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // 3. Define font styles
    // Font format: "weight size family"
    ctx.font = `Bold ${fontSize}px 'Courier New', Courier, monospace`;
    ctx.fillStyle = color;       // Text color
    ctx.textAlign = 'center';   // Center align horizontally
    ctx.textBaseline = 'middle'; // Center align vertically

    // 4. Add a subtle shadow for better readability
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetX = 4;
    ctx.shadowOffsetY = 4;

    // 5. Draw the text onto the canvas at the center point
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);

    // 6. Create the THREE.js Texture from the canvas
    const texture = new THREE.CanvasTexture(canvas);
    
    // 7. This prevents blurring when the texture is scaled or viewed at sharp angles
    texture.minFilter = THREE.LinearFilter;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;

    // 8. Create the Material and the Sprite
    const spriteMaterial = new THREE.SpriteMaterial({ map: texture, transparent: true });
    const sprite = new THREE.Sprite(spriteMaterial);

    // 9. Initial Scale: Adjust this to set the visual size in your scene.
    // The aspect ratio should match the canvas (1024x256 = 4:1)
    sprite.scale.set(16, 4, 1); 

    return sprite;
}

// --- State & Variables ---
let elephant, mixer;
let gh_logo, li_logo;
let statue_labels = [];
let walkAction, idleAction, sprintAction, currentAction;
const clock = new THREE.Clock();
const keys = { w: false, a: false, s: false, d: false, shift: false };
const CONTAINMENT_RADIUS = 100;
const STATUE_SIZE = 10;

function loadGLTF(url) {
    return new Promise((resolve, reject) => {
        loader.load(url, resolve, undefined, reject);
    });
}

//create sprites
const spriteTexts = ['ABOUT ME', 'RESUME']
spriteTexts.forEach((text, index) => {
    const sprite = createTextSprite(text, 128, 'black');
    scene.add(sprite);
    sprite.position.set(0, 5, 0); // Initial position, will be updated later
    statue_labels.push(sprite);
});


// --- Load Elephant ---
const loader = new GLTFLoader();
loader.load(
    '/models/elephant.glb',
    (gltf) => {
        elephant = gltf.scene;
        scene.add(elephant);

        // Compute bounding box
        const box = new THREE.Box3().setFromObject(elephant);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        console.log('Box size:', size);
        console.log('Box center:', center);

        // Re-center model at origin
        elephant.position.sub(center);

        // Optional: scale to a reasonable size
        const maxDim = Math.max(size.x, size.y, size.z);
        const scale = 10 / maxDim; // target size ~10 units
        elephant.scale.setScalar(scale);

        // Recompute after scaling
        const newBox = new THREE.Box3().setFromObject(elephant);
        const newCenter = new THREE.Vector3();
        newBox.getCenter(newCenter);

        // Put it on the ground
        const newSize = new THREE.Vector3();
        newBox.getSize(newSize);
        elephant.position.y -= newBox.min.y;

        // Frame camera
        camera.position.set(0, newSize.y * 1.5, newSize.z * 2.5 + 10);
        camera.lookAt(0, newSize.y / 2, 0);
        // Animation
        mixer = new THREE.AnimationMixer(elephant);

        const runClip = THREE.AnimationClip.findByName(gltf.animations, 'Loco_Run');
        const idleClip = THREE.AnimationClip.findByName(gltf.animations, 'Stand_00');
        const sprintClip = THREE.AnimationClip.findByName(gltf.animations, 'Loco_Sprint');

        if (runClip) {
            walkAction = mixer.clipAction(runClip);
        }

        if (idleClip) {
            idleAction = mixer.clipAction(idleClip);
            idleAction.play(); // start in idle
        }

        if (sprintClip) {
            sprintAction = mixer.clipAction(sprintClip);
            sprintAction.setEffectiveTimeScale(1.5);
        }
    },
    undefined,
    (error) => {
        console.error('Error loading elephant:', error);
    }
);

//load logos
function wrapAndCenterModel(model, targetSize = 6) {
    const wrapper = new THREE.Group();
    wrapper.add(model);

    let box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    box.getSize(size);

    const maxDim = Math.max(size.x, size.y, size.z);
    const scale = targetSize / maxDim;
    model.scale.setScalar(scale);

    box = new THREE.Box3().setFromObject(model);
    const center = new THREE.Vector3();
    box.getCenter(center);

    model.position.x -= center.x;
    model.position.z -= center.z;
    model.position.y -= box.min.y;

    return wrapper;
}

async function loadLogos() {
    try {
        const [ghGltf, liGltf] = await Promise.all([
            loadGLTF('/models/github.glb'),
            loadGLTF('/models/linkedin.glb')
        ]);

        gh_logo = wrapAndCenterModel(ghGltf.scene, 5);
        li_logo = wrapAndCenterModel(liGltf.scene, 5);

        gh_logo.rotation.y = Math.PI; // Rotate GitHub logo to face forward
        li_logo.rotation.y = Math.PI; // Rotate LinkedIn logo to face forward

        statue_labels.push(gh_logo, li_logo);
        scene.add(gh_logo, li_logo);
    } catch (error) {
        console.error('Error loading logos:', error);
    }
}

await loadLogos();

const STATUE_COUNT = statue_labels.length; 
console.log(statue_labels);

//load statues
loader.load(
    '/models/elephant_statue-v1.glb',
    (gltf) => {
        const statueModel = gltf.scene;
        
        for (let i = 0; i < STATUE_COUNT; i++) {
            const statue = statueModel.clone();
            const angle = i * 2 * Math.PI / STATUE_COUNT;
            const radius = CONTAINMENT_RADIUS - 40; // Place them just inside the circle
            
            const x = Math.cos(angle) * radius;
            const z = Math.sin(angle) * radius;

            statue_labels[i].position.set(x, 20, z); // Position label above the statue
            statue_labels[i].lookAt(0, 20, 0); // Make label face the center

            statue.position.set(x, 0, z);
            statue.rotation.y = -angle + 3*Math.PI/2; // Face towards center
            statue.scale.set(STATUE_SIZE, STATUE_SIZE, STATUE_SIZE);
            scene.add(statue);
        }
    }
);

//load tree
// --- Load Trees ---
// --- Load Containment Circle ---
loader.load(
    '/models/tree_1-v1.glb',
    (gltf) => {
        const treeModel = gltf.scene;

        // --- PART A: The Containment Circle ---
        const numberOfCircleTrees = 60; 
        for (let i = 0; i < numberOfCircleTrees; i++) {
            const tree = treeModel.clone();
            const angle = (i / numberOfCircleTrees) * Math.PI * 2;
            
            // Exact placement on the ring
            const x = Math.cos(angle) * CONTAINMENT_RADIUS;
            const z = Math.sin(angle) * CONTAINMENT_RADIUS;
            
            tree.position.set(x, 0, z);
            tree.rotation.y = Math.random() * Math.PI * 2;
            const randomScale = 0.7 + Math.random() * 0.8;
            tree.scale.setScalar(randomScale);
            scene.add(tree);
        }

        // --- PART B: The External Random Forest ---
        const numberOfRandomTrees = 100;
        let spawned = 0;

        while (spawned < numberOfRandomTrees) {
            const x = (Math.random() - 0.5) * 400;
            const z = (Math.random() - 0.5) * 400;

            // Calculate distance from center (0,0) using Pythagorean theorem
            // Distance = sqrt(x^2 + z^2)
            const distanceFromCenter = Math.sqrt(x * x + z * z);

            // ONLY spawn if it is OUTSIDE the circle (plus a small buffer)
            if (distanceFromCenter > CONTAINMENT_RADIUS + 5) {
                const tree = treeModel.clone();
                tree.position.set(x, 0, z);
                
                const s = 0.8 + Math.random() * 0.5;
                tree.scale.set(s, s, s);
                tree.rotation.y = Math.PI * Math.random();
                
                scene.add(tree);
                spawned++;
            }
        }
    }
);

//load grass
loader.load(
    '/models/grass_patches-v1.glb',
    (gltf) => {
        const grassModel = gltf.scene;
        // Quick logic to scatter small grass tufts
        const grass_count = CONTAINMENT_RADIUS ** 2 / 16;
        for (let i = 0; i < grass_count; i++) {
          const grass = grassModel.clone();
          const r = Math.random() * (CONTAINMENT_RADIUS + 10); // Stay inside your radius
          const theta = Math.random() * Math.PI * 2;
          
          grass.position.set(r * Math.cos(theta), 0, r * Math.sin(theta));
          grass.rotation.y = Math.random() * Math.PI;
          grass.scale.setScalar(0.003 + Math.random() * 0.004);
          scene.add(grass);
        }
    }
);
        


camera.position.set(0, 8, 20);
camera.lookAt(0, 0, 0);

// --- Controls ---
window.addEventListener('keydown', (e) => {
  if (e.key === 'Shift') keys.shift = true;
  keys[e.key.toLowerCase()] = true; 
});
window.addEventListener('keyup', (e) => {
  if (e.key === 'Shift') keys.shift = false;
  keys[e.key.toLowerCase()] = false;
});

// --- Game Loop ---
function animate() {
    requestAnimationFrame(animate);
    const delta = clock.getDelta();

    if (elephant) {
        // Increase speed if shift is held
        const currentSpeed = keys.shift ? 20 : 10; 
        const moveSpeed = currentSpeed * delta;
        const rotateSpeed = 2.5 * delta;
        let isMoving = false;

        // Movement Logic
        if (keys.w) { elephant.translateZ(moveSpeed); isMoving = true; }
        if (keys.s) { elephant.translateZ(-moveSpeed); isMoving = true; }
        if (keys.a) { elephant.rotation.y += rotateSpeed; isMoving = true; }
        if (keys.d) { elephant.rotation.y -= rotateSpeed; isMoving = true; }

        // --- Animation Logic Fix ---
        if (mixer && walkAction && idleAction && sprintAction) {
            let nextAction = idleAction;

            if (isMoving) {
                nextAction = keys.shift ? sprintAction : walkAction;
            }

            if (currentAction !== nextAction) {
                if (currentAction) currentAction.fadeOut(0.2);
                nextAction.reset().fadeIn(0.2).play();
                currentAction = nextAction;
            }
        }

        // --- Boundary Check Fix ---
        const elephantXZ = new THREE.Vector2(elephant.position.x, elephant.position.z);
        const dist = elephantXZ.length();

        if (dist > CONTAINMENT_RADIUS - 5) {
            // Push him back to the edge instead of teleporting to (0,0)
            elephantXZ.divideScalar(dist).multiplyScalar(CONTAINMENT_RADIUS - 5);
            elephant.position.x = elephantXZ.x;
            elephant.position.z = elephantXZ.y;
        }

        // --- Camera Follow ---
        const targetOffset = new THREE.Vector3(0, 10, -15);
        const elephantWorldPos = new THREE.Vector3();
        elephant.getWorldPosition(elephantWorldPos);

        const rotatedOffset = targetOffset.clone().applyQuaternion(elephant.quaternion);
        const desiredCameraPos = elephantWorldPos.clone().add(rotatedOffset);

        camera.position.lerp(desiredCameraPos, 0.1);
        const lookAtTarget = elephantWorldPos.clone().add(new THREE.Vector3(0, 3, 0));
        camera.lookAt(lookAtTarget);
    }

    if (mixer) mixer.update(delta);
    renderer.render(scene, camera);
}
// Handle Resize
window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

animate();