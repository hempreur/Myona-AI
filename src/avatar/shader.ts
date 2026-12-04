// Shader de déformation d'image : anime une photo unique sans changer le visage.
// Tous les calculs se font par « cartographie inverse » : pour chaque pixel affiché,
// on cherche quel pixel de la photo d'origine il doit montrer.

export const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const fragmentShader = /* glsl */ `
precision highp float;
varying vec2 vUv;

uniform sampler2D uTex;
uniform float uImgAspect;     // largeur / hauteur de l'image
uniform vec2  uVisible;       // taille de la fenêtre visible (en uv image)
uniform vec2  uCenter;        // centre de la fenêtre visible (uv image)
uniform vec2  uSway;          // léger balancement global de la « caméra »

uniform vec2  uHeadC;  uniform vec2 uHeadR;  uniform vec2 uHeadPivot;
uniform vec2  uHeadOffset;    uniform float uHeadRot;

uniform vec2  uChestC; uniform vec2 uChestR; uniform float uBreath;

uniform vec2  uEyeL; uniform vec2 uEyeR; uniform vec2 uEyeSize; uniform float uEyeAngle;
uniform float uBlinkL; uniform float uBlinkR;
uniform vec2  uGaze;

uniform vec2  uMouthC; uniform vec2 uMouthSize; uniform float uMouthAngle;
uniform float uOpen; uniform float uSmile; uniform float uMouthCurve;

uniform float uVignette;

vec2 rot(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
float ellW(vec2 p, vec2 c, vec2 r, float inner) { return 1.0 - smoothstep(inner, 1.0, length((p - c) / r)); }

// Œil : paupière supérieure qui descend (clignement) + petit déplacement du regard.
vec2 eyeWarp(vec2 P, vec2 C, float blink, inout float shade) {
  vec2 d = rot(P - C, -uEyeAngle) / uEyeSize;
  if (abs(d.x) > 1.35 || d.y < -4.0 || d.y > 1.6) return P;
  float hx = 1.0 - smoothstep(0.78, 1.18, abs(d.x));
  float e = sqrt(max(1.0 - d.x * d.x, 0.0));
  float lid = mix(-e, e * 0.92, blink);
  vec2 s = d;
  if (d.y < lid) {
    // La paupière = bande de peau juste au-dessus de l'œil (pli -> cils), étirée vers le bas.
    // Les cils restent à l'échelle 1:1 au bord de la paupière ; rien ne bouge au-dessus du pli.
    float a = -e - 0.75;          // pli de la paupière (fixe)
    float lash = 0.3;             // épaisseur de la ligne de cils
    float full;
    if (d.y >= lid - lash) full = -e - (lid - d.y);
    else full = a + (d.y - a) * ((-e - lash) - a) / max((lid - lash) - a, 1e-3);
    if (d.y >= a) s.y = mix(d.y, full, hx);
  } else {
    // regard : l'intérieur visible de l'œil glisse légèrement
    float wi = 1.0 - smoothstep(0.45, 0.95, length(d));
    s -= uGaze * wi;
    // ombre portée par les cils sous la paupière
    float inside = 1.0 - smoothstep(0.9, 1.05, length(d));
    shade *= 1.0 - 0.45 * blink * inside * exp(-(d.y - lid) * 5.0);
  }
  return C + rot(s * uEyeSize, uEyeAngle);
}

void main() {
  vec2 uv = uCenter + (vec2(vUv.x, 1.0 - vUv.y) - 0.5) * uVisible + uSway;
  vec2 k = vec2(1.0, 1.0 / uImgAspect);       // espace isotrope : x en [0,1], y en [0, H/W]
  vec2 P = uv / k;

  // 1) respiration : la poitrine et les épaules gonflent et montent doucement
  float wc = ellW(P, uChestC, uChestR, 0.2);
  P = uChestC + (P - uChestC) / (1.0 + uBreath * 0.014 * wc);
  P.y += uBreath * 0.0045 * wc;

  // 2) tête : rotation autour du cou + translation, avec atténuation douce
  float wh = ellW(P, uHeadC, uHeadR, 0.35);
  P = uHeadPivot + rot(P - uHeadPivot - uHeadOffset * wh, -uHeadRot * wh);

  // 3) yeux
  float shade = 1.0;
  P = eyeWarp(P, uEyeL, uBlinkL, shade);
  P = eyeWarp(P, uEyeR, uBlinkR, shade);

  // 4) bouche : ouverture (lip-sync) + sourire
  vec2 m = rot(P - uMouthC, -uMouthAngle) / uMouthSize;
  float bend = uMouthCurve * m.x * m.x;   // la ligne des lèvres est courbe (sourire)
  m.y += bend;
  bool interior = false;
  float tIn = 0.0;
  if (abs(m.x) < 1.6 && m.y > -3.0 && m.y < 4.0) {
    float hx = 1.0 - smoothstep(0.5, 1.0, abs(m.x));
    float curve = hx * (1.0 - 0.35 * m.x * m.x);
    float oD = uOpen * 0.62 * curve;            // lèvre inférieure + mâchoire
    float oU = uOpen * 0.14 * curve;            // lèvre supérieure
    vec2 s = m;
    // sourire : coins relevés et bouche légèrement élargie
    float vf = 1.0 - smoothstep(0.8, 2.6, abs(m.y));
    float cw = smoothstep(0.0, 1.0, abs(m.x)) * (1.0 - smoothstep(1.05, 1.55, abs(m.x)));
    s.y += uSmile * 0.42 * cw * vf;
    s.x /= 1.0 + uSmile * 0.05 * vf * (1.0 - smoothstep(1.0, 1.5, abs(m.x)));
    if (s.y >= 0.0) {
      float fade = 1.0 - smoothstep(1.2, 3.8, s.y);
      if (s.y < oD) { interior = true; tIn = (s.y + oU) / (oD + oU + 1e-4); }
      else s.y = s.y - oD * fade;
    } else {
      float fadeU = 1.0 - smoothstep(0.9, 2.4, -s.y);
      if (s.y > -oU) { interior = true; tIn = (s.y + oU) / (oD + oU + 1e-4); }
      else s.y = s.y + oU * fadeU;
    }
    if (interior) s.y = mix(-0.08, 0.1, clamp(tIn / 0.42, 0.0, 1.0)); // rangée de dents du haut, puis fond de bouche
    s.y -= uMouthCurve * s.x * s.x;
    P = uMouthC + rot(s * uMouthSize, uMouthAngle);
  }

  vec2 suv = clamp(P * k, vec2(0.001), vec2(0.999));
  vec3 col = texture2D(uTex, suv).rgb;
  if (interior) {
    float dark = smoothstep(0.32, 0.75, tIn);
    vec3 inside = mix(vec3(0.2, 0.06, 0.07), vec3(0.42, 0.14, 0.16), smoothstep(0.7, 1.0, tIn)); // fond + langue
    col = mix(col * 0.96, inside, dark);
  }
  col *= shade;

  // vignettage violet discret pour l'ambiance
  float v = length(vUv - 0.5);
  col = mix(col, col * vec3(0.55, 0.42, 0.75), smoothstep(0.55, 0.95, v) * uVignette);
  gl_FragColor = vec4(col, 1.0);
}
`;
