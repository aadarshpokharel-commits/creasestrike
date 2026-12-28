import * as THREE from 'three';

/** Live world-space kinematic state shared between characters, the bat and CricketBall */
export const liveRigState = {
  bowlerHandWorld: new THREE.Vector3(0.35, 2.08, -8.9),
  batHandleWorld: new THREE.Vector3(-0.2, 1.0, 8.6),
  batToeWorld: new THREE.Vector3(0.1, 0.25, 8.6),
  batFaceNormal: new THREE.Vector3(0, 0, -1),
  batSwingProgress: 0,
  batSwingActive: false,
  bonesFound: false,
};
