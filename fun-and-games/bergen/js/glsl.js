// Shader code and uniforms shared by every material: sky, sun, three shadow maps, street light, haze, tone mapping.
import * as T from "../vendor/three-lite.js";
const v3 = (x = 0, y = 0, z = 0) => ({ value: new T.Vector3(x, y, z) }), f = (v = 0) => ({ value: v }), tex = () => ({ value: null });
export const U = {
  uTime: f(), uNight: f(), uWet: f(), uExp: f(1), uClip: f(-1e4), uCloud: f(.4), uFog: f(4e-5), uSun: v3(0, 0, 1), uSunC: v3(1, 1, 1), uAmbU: v3(), uAmbD: v3(), uHaze: v3(),
  uSky: tex(), uNoise: tex(), uLamp: tex(), uGB: tex(), uShore: tex(), uShoreOn: f(0), uCrag: f(0), uRelief: tex(), uRough: tex(), uRoughOn: f(0), uCore: v3(-1500, 1500, 3200), uS0: tex(), uS1: tex(), uS2: tex(), uM0: { value: new T.Matrix4() }, uM1: { value: new T.Matrix4() }, uM2: { value: new T.Matrix4() }, uShadowOn: f(1), uRaw: f(0), uWinter: f(0), uFall: f(0), uSpring: f(0), uAA: f(1), uFlag: f(1), uSnow: f(), uBare: f(0), uPiste: tex(), uMouths: f(0), uMouth: { value: [0, 1, 2, 3].map(() => new T.Vector4()) }, uPisteB: { value: new T.Vector4() }, uFarB: { value: new T.Vector4(-36000, 60000, 68000, 80000) },
};
export const HEAD = /* glsl */`
precision highp float; precision highp int; precision highp sampler2DShadow;
uniform mat4 viewMatrix, projectionMatrix, modelMatrix; uniform vec3 cameraPosition;
uniform float uTime, uNight, uWet, uExp, uClip, uCloud, uFog, uShadowOn, uRaw, uWinter, uFall, uSpring, uAA, uFlag, uSnow; uniform vec3 uSun, uSunC, uAmbU, uAmbD, uHaze;
#define PI 3.14159265
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// Metres inside the outer edge of a ski run and inside its groomed part; negative outside, and everywhere while nobody rides.
uniform sampler2D uPiste; uniform float uBare; uniform vec4 uPisteB; vec2 piste(vec2 p){ vec2 u = vec2(p.x - uPisteB.x, uPisteB.y - p.y) * uPisteB.zw; if (uPisteB.z <= 0. || any(lessThan(u, vec2(0.))) || any(greaterThan(u, vec2(1.)))) return vec2(-16.); return (textureLod(uPiste, u, 0.).rg * 255. - 128.) / 8.; }
float hash3(vec3 p){ return hash(p.xy + p.z * 17.17); }
`;
export const VERT = HEAD + /* glsl */`
vec4 project(vec3 rel){ return projectionMatrix * vec4(mat3(viewMatrix) * rel, 1.); }
`;
export const FRAG = HEAD + /* glsl */`
uniform sampler2D uSky, uNoise, uLamp, uGB; uniform vec3 uCore; uniform sampler2DShadow uS0, uS1, uS2; uniform mat4 uM0, uM1, uM2;
out vec4 outC;
vec3 sky(vec3 d){
  float e = clamp(d.z, 0., 1.), a = acos(clamp(dot(normalize(d.xy + 1e-5), normalize(uSun.xy + 1e-5)), -1., 1.)) / PI;
  return texture(uSky, vec2(sqrt(a), sqrt(asin(e) / 1.5708)) * vec2(63. / 64., 47. / 48.) + vec2(.5 / 64., .5 / 48.)).rgb;
}
float pcf(sampler2DShadow s, vec3 q, float t){
  return (texture(s, q + vec3(-t, -.4 * t, 0)) + texture(s, q + vec3(.4 * t, -t, 0)) + texture(s, q + vec3(t, .4 * t, 0)) + texture(s, q + vec3(-.4 * t, t, 0))) * .25;
}
float shadow(vec3 w, vec3 N){
  if (uShadowOn < .5) return 1.;
  vec3 q = (uM0 * vec4(w + N * .06, 1.)).xyz; vec2 c = abs(q.xy - .5);
  if (max(c.x, c.y) < .49) return pcf(uS0, q, .8 / float(textureSize(uS0, 0).x));
  q = (uM1 * vec4(w + N * .4, 1.)).xyz; c = abs(q.xy - .5);
  if (max(c.x, c.y) < .49) return pcf(uS1, q, .8 / float(textureSize(uS1, 0).x));
  q = (uM2 * vec4(w + N * 1.6, 1.)).xyz; c = abs(q.xy - .5);
  if (max(c.x, c.y) < .49) return pcf(uS2, q, .8 / min(float(textureSize(uS2, 0).x), 2048.));
  return 1.;
}
float cloudShade(vec3 w){ vec2 p = w.xy + uSun.xy / max(uSun.z, .18) * 900.; return 1. - uCloud * .8 * smoothstep(.42, .66, texture(uNoise, p / 3100. + uTime * .0012).r); }
// Place in the detailed square of the area the camera is in: its west edge, north edge and size.
vec2 coreUV(vec2 p){ return vec2(p.x - uCore.x, uCore.y - p.y) / uCore.z; }
vec3 lamps(vec2 p, float h){ if (uNight < .01) return vec3(0); vec2 u = coreUV(p); if (any(greaterThan(abs(u - .5), vec2(.5)))) return vec3(0); return texture(uLamp, u).r * vec3(1., .62, .3) * uNight * .42 * exp(-max(h, 0.) * .16); }
// albedo, normal, world position, direction to the eye, sky visibility, gloss 0..1, height above the ground
float noSnow = 0., inSun = 1.;     // where snow does not stay, and how much sun gets past something too low for the shadow maps; both are set before lit() is called
vec3 lit(vec3 alb, vec3 N, vec3 w, vec3 V, float ao, float gloss, float h){
  if (uSnow > .5) { float k = smoothstep(.4, .78, N.z) * (1. - noSnow) * (.8 + .2 * smoothstep(.35, .6, texture(uNoise, w.xy * .09).r)); alb = mix(alb, vec3(.62, .65, .70), k * .92); gloss *= 1. - k; }
  float nl = max(dot(N, uSun), 0.), s = nl > 0. ? shadow(w, N) * cloudShade(w) * inSun : 0.;
  vec3 c = alb * (uSunC * nl * s + mix(uAmbD, uAmbU, N.z * .5 + .5) * ao + lamps(w.xy, h));
  if (gloss > 0.) { vec3 H = normalize(V + uSun); float p = exp2(2. + 8. * gloss), F = .04 + .96 * pow(1. - max(dot(N, V), 0.), 5.); c += uSunC * s * nl * pow(max(dot(N, H), 0.), p) * (p + 2.) * .02 * gloss; vec3 R = reflect(-V, N); c += sky(R) * F * gloss * ao * smoothstep(-.2, .3, R.z); }
  return c;
}
vec4 finish(vec3 c, vec3 rel){
  float d = length(rel); vec3 v = rel / max(d, 1e-3);
  float hz = max(cameraPosition.z + rel.z * .5, 0.); float a = 1. - exp(-d * uFog * exp(-hz / 900.));
  c = mix(c, uHaze * .55 + sky(vec3(v.xy, .04)) * .45, a);
  if (uRaw > .5) return vec4(sqrt(clamp(c * .25, 0., 1.)), 1.);   // mirror pass: linear light, encoded for 8 bits
  c *= uExp; c = c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14);
  c = pow(clamp(c, 0., 1.), vec3(1. / 2.2)) + (hash(gl_FragCoord.xy) - .5) / 255.;
  return vec4(c, 1.);
}
void clipLow(float z){ if (z < uClip) discard; }
vec3 lin(vec3 c){ return c * c * (.305306 * c + .682171) + .012523 * c; }
`;
export function mat(vs, fs, uniforms = {}, o = {}) {
  return new T.RawShaderMaterial({ glslVersion: T.GLSL3, vertexShader: VERT + vs, fragmentShader: FRAG + fs, uniforms: { ...U, ...uniforms }, ...o });
}
// Depth-only version of a material: same vertex shader, optional discard code.
export function depthMat(vs, uniforms = {}, fs = "void main(){ }", o = {}) {
  return new T.RawShaderMaterial({ glslVersion: T.GLSL3, vertexShader: VERT + vs, fragmentShader: HEAD + fs, uniforms: { ...U, ...uniforms }, side: T.DoubleSide, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2, ...o });
}
