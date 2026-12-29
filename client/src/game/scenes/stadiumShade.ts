import * as THREE from 'three';
import layout from './stadiumLayout.json';

const f = (n: number) => n.toFixed(3);
const roofHeight = (layout.roof.inner[1] + layout.roof.outer[1]) / 2;

/**
 * Shade cast by the stadium, worked out from its shape: the roof and the upper deck are flat rings, so a point is in
 * shade when the line from it to the sun passes through one of them. No shadow map could cover the whole ground.
 */
export const STADIUM_SHADE_GLSL = /* glsl */ `
float csRing(vec3 p, vec3 sun, float h, float inner, float outer) {
  if (p.y > h - 0.1 || sun.y < 0.05) return 0.0;
  float up = (h - p.y) / sun.y;
  float r = length(p.xz + sun.xz * up);
  float soft = 0.05 + up * 0.006;
  return smoothstep(inner - soft, inner + soft, r) * (1.0 - smoothstep(outer - soft, outer + soft, r));
}
float csStadiumSun(vec3 p, vec3 sun) {
  return (1.0 - csRing(p, sun, ${f(roofHeight)}, ${f(layout.roof.inner[0])}, ${f(layout.roof.outer[0])}))
       * (1.0 - csRing(p, sun, ${f(layout.deck.height)}, ${f(layout.deck.inner)}, ${f(layout.deck.outer)}));
}
`;

const CALL = 'getDirectionalLightInfo( directionalLight, directLight );';

/** Applies the shade to the sun (the first directional light) in every lit material, so players darken with the grass they stand on. */
export function installStadiumShade(): void {
  const chunk = THREE.ShaderChunk as Record<string, string>;
  if (chunk.lights_pars_begin.includes('csStadiumSun')) return;
  if (!chunk.lights_fragment_begin.includes(CALL)) return;
  chunk.lights_pars_begin += STADIUM_SHADE_GLSL;
  chunk.lights_fragment_begin = chunk.lights_fragment_begin.replace(
    CALL,
    `${CALL}
		#if UNROLLED_LOOP_INDEX == 0
		{
			vec3 csPos = cameraPosition + geometryPosition * mat3( viewMatrix );
			directLight.color *= csStadiumSun( csPos, normalize( directLight.direction * mat3( viewMatrix ) ) );
		}
		#endif`,
  );
}
