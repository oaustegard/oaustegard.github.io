// Static scene: ground, quays, water, buildings, the photographed Bryggen gables.
import * as T from "../vendor/three-lite.js";
import { U, mat, depthMat } from "./glsl.js";
import { KERBS } from "../../shared/kerbs.js";
import { EDGES } from "../../shared/edges.js";
import { RISE } from "../../shared/raised.js";
import { join16, join32, cumsum } from "./data.js";

export const scene = new T.Scene(), shadowScene = new T.Scene(); scene.matrixWorldAutoUpdate = true; shadowScene.matrixWorldAutoUpdate = false;
// Every caster gets a twin in the shadow scene that shares its geometry and world matrix.
export function cast(mesh, dm) { const m = mesh.isInstancedMesh ? new T.InstancedMesh(mesh.geometry, dm, 0) : new T.Mesh(mesh.geometry, dm); if (mesh.isInstancedMesh) { m.instanceMatrix = mesh.instanceMatrix; m.count = mesh.count; m.boundingSphere = mesh.boundingSphere; } m.matrixWorld = mesh.matrixWorld; m.matrixAutoUpdate = false; m.frustumCulled = mesh.frustumCulled; mesh.twin = m; shadowScene.add(m); return mesh; }
const fixed = (m, o, s = 1) => { m.position.set(...o); m.scale.setScalar(s); m.updateMatrixWorld(true); m.matrixAutoUpdate = false; return m; };
const attr = (a, n, norm = false) => new T.BufferAttribute(a, n, norm);
export function texture(img, { mip = true, wrap = T.ClampToEdgeWrapping, aniso = 8 } = {}) { const t = new T.Texture(img); t.colorSpace = T.NoColorSpace; t.flipY = false; t.generateMipmaps = mip; t.minFilter = mip ? T.LinearMipmapLinearFilter : T.LinearFilter; t.magFilter = T.LinearFilter; t.wrapS = t.wrapT = wrap; t.anisotropy = aniso; t.needsUpdate = true; return shed(t); }
// Once a picture is on the graphics card its decoded copy in memory is let go. Only its size is kept.
export function shed(t) { t.onUpdate = () => { const i = t.image; if (i?.close) { t.image = { width: i.width, height: i.height }; i.close(); } else if (i?.getContext) { t.image = { width: i.width, height: i.height }; i.width = i.height = 0; } }; return t; }

// ---- ground ---------------------------------------------------------------------------------------------------------
const GVS = /* glsl */`in vec3 position; in vec2 nrm; out vec3 vR; out vec3 vN; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vR = w.xyz - cameraPosition; vN = vec3(nrm, sqrt(max(1. - dot(nrm, nrm), .02))); gl_Position = project(vR); }`;
// The strips of raised kerbs (shared/raised.js, strips.js) are drawn with the ground's own shader, so that they look the same as the land they stand on. vK: the direction away from the
// road, metres from its edge, and how far up the face. Kerbs sink into the ground between the two distances in uRise, where they are a pixel high.
const KVS = /* glsl */`in vec4 position, nrm; in vec2 up; uniform vec2 uRise; uniform float uUp; out vec3 vR; out vec3 vN; out vec4 vK; void main(){ vec4 w = modelMatrix * vec4(position.xyz, 1.); float k = uUp * (1. - smoothstep(uRise.x, uRise.y, distance(w.xyz, cameraPosition)));
  w.z += (up.x * .255 - .05) * k - .05 * (1. - k); vR = w.xyz - cameraPosition; vN = vec3(nrm.xy, sqrt(max(1. - dot(nrm.xy, nrm.xy), .02))); vK = vec4(nrm.zw, position.w * .001, up.y); gl_Position = project(vR); }`;
// A graphics card may allow no more than 16 pictures in one shader, and this one has 16 in both of its forms: the land around Flatøy (HILL) has a map of its own and does without the outlines.
const GFS = KERBS + /* glsl */`
#ifndef HILL
${EDGES}
#endif
#ifdef STRIP
in vec4 vK; uniform float uUp;
#endif
uniform vec2 uRise, uUpB; uniform float uUps[9];
in vec3 vR; in vec3 vN; uniform sampler2D uGA, uMid, uFar; uniform float uLevel, uWild, uGravel; uniform vec4 uPort[6], uMidB, uHole, uHill, uFarB; uniform float uPortW[6], uMouths; uniform vec4 uMouth[4]; uniform sampler2D uShore, uRelief, uRough; uniform float uShoreOn, uCrag, uRoughOn;
#ifdef HILL
uniform sampler2D uGP;
#endif
// How far the kerbs of the block of 1 km at a place have risen; uUps holds the nine blocks around the camera.
float risen(vec2 p){ vec2 q = floor(p * .001) - uUpB; return min(q.x, q.y) < 0. || max(q.x, q.y) > 2. ? 0. : uUps[int(q.x) * 3 + int(q.y)]; }
vec3 img(sampler2D t, vec2 u){ vec3 c = texture(t, u).rgb; return c * c * .25; }
// Ground that nobody mows: patches of grass, moss, heather and last year's straw, a few metres across, with bare peat between them. Under trees there are bilberry, moss and dead leaves.
vec3 heath(vec2 p, float under, float wet, float near){
  vec2 q = mat2(.8, .6, -.6, .8) * p; float a = texture(uNoise, p * .083 + texture(uNoise, q * .021).ba * .3).r, b = texture(uNoise, q * .23).r, c = texture(uNoise, p * .61).g, f = mix(.5, texture(uNoise, q * 1.9).g, near), g = texture(uNoise, p * .013).r;
  float dry = uWinter > .5 ? .86 : uFall > .5 ? .72 : uSpring > .5 ? .58 : .34, v = a * .5 + b * .3 + c * .2 + (g - .5) * .4;
  vec3 straw = mix(vec3(.155, .118, .056), vec3(.225, .185, .105), c), green = mix(vec3(.052, .078, .018), vec3(.098, .118, .032), b), moss = vec3(.078, .092, .02), ling = mix(vec3(.052, .036, .026), vec3(.085, .055, .046), c), peat = vec3(.032, .025, .018);
  if (uFall > .5) { green = mix(green, vec3(.115, .098, .03), .5); ling = mix(ling, vec3(.12, .05, .022), .35); } if (uWinter > .5) green *= vec3(.85, .72, .7);
  vec3 o = mix(green, straw, smoothstep(dry + .1, dry - .1, v)); o = mix(o, ling, .7 * smoothstep(.50, .64, b * .55 + a * .45 + (g - .5) * .3) * (1. - under * .6)); o = mix(o, moss, smoothstep(.56, .64, texture(uNoise, q * .117 + .4).r));
  vec3 floor1 = mix(uFall > .5 ? vec3(.135, .065, .022) : vec3(.075, .052, .03), mix(moss, green, b), smoothstep(.42, .58, a * .6 + c * .4)); o = mix(o, floor1, under * .8);
  o = mix(o, peat, smoothstep(.62, .72, texture(uNoise, p * .171 + .7).r) * (.2 + .5 * wet)); return o * (.55 + .5 * f + .42 * c);
}
void main(){
  vec3 w = vR + cameraPosition; clipLow(w.z); if (uPisteB.z > 0. && piste(w.xy).x > .5) discard; vec3 N = normalize(vN), V = -normalize(vR); float d = length(vR), ao = 1., gl = 0.; if (uCrag > .5) { N = normalize(cross(dFdx(vR), dFdy(vR))); if (N.z < 0.) N = -N; }
  if (uLevel > 1.5 && all(greaterThan(w.xy, uHole.xy)) && all(lessThan(w.xy, uHole.zw))) discard;
  // where a race goes into a road tunnel: x, y and height of the road at the mouth, and the way in
  if (uMouths > .5) for (int i = 0; i < 4; i++) { if (float(i) >= uMouths) break; vec2 r = w.xy - uMouth[i].xy, e = vec2(cos(uMouth[i].w), sin(uMouth[i].w)); float al = dot(r, e), ac = dot(r, vec2(-e.y, e.x)) / 4.7, up = w.z - uMouth[i].z; if (al > -2. && al < 12. && abs(ac) < 1. && up > -.3 && (up < 2.2 || length(vec2(ac, (up - 2.2) / 3.7)) < 1.)) discard; }
  if (uLevel < .5) for (int i = 0; i < 6; i++) { vec2 r = w.xy - uPort[i].xy, e = vec2(cos(uPort[i].w), sin(uPort[i].w)); float al = dot(r, e), ac = max(abs(dot(r, vec2(-e.y, e.x))) - uPortW[i], 0.), up = w.z - uPort[i].z - al * .36 * sign(cos(uPort[i].w)); if (al > -3. && al < 14. && abs(ac) < 2.68 && up > -1.2 && length(vec2(ac, max(up - 1.7, 0.))) < 2.85) discard; }
  vec2 fu = vec2(w.x - uFarB.x, uFarB.y - w.y) / uFarB.zw, mu = vec2(w.x - uMidB.x, uMidB.y - w.y) / uMidB.zw, cu = coreUV(w.xy);
  float g1 = texture(uNoise, w.xy * .43).g, g2 = texture(uNoise, w.xy * .037).r, g3 = texture(uNoise, w.xy * .0061).r;
  vec3 far = img(uFar, fu), alb = far; float em = 0.;
  if (uLevel < 1.5) { vec2 e = min(mu, 1. - mu); alb = mix(far, img(uMid, mu), smoothstep(0., .02, min(e.x, e.y))); }
  float veg = smoothstep(.0, .035, alb.g - alb.r * .92), ploughed = 0.;
  alb *= mix(1., .55 + .9 * g2, .5) * mix(1., .75 + .5 * g1, exp(-d / 400.));
  if (uFall > .5) { float bright = smoothstep(.035, .085, alb.g); alb = mix(alb, alb.g * mix(vec3(1.75, 1.12, .30), vec3(1.75, .62, .24), smoothstep(.42, .6, g2)), veg * (.25 + .5 * bright) * smoothstep(.25, .6, g3 + .35 * g2)); }
  float rock = smoothstep(.80, .62, N.z) ; alb = mix(alb, vec3(.16, .155, .145) * (.5 + g2 + .4 * g1), rock * .8); if (uWild > .5) alb = mix(alb, vec3(.03, .032, .022) * (.6 + g1), smoothstep(2.4, .5, w.z + (g2 - .5) * 2.) * rock);
  // Håøy: footpaths, bare rock with lichen, moss and heather in its cracks, and the brown floor under the trees
  #ifdef HILL
  if (uHill.z > 0. && uLevel > .5 && uLevel < 1.5) { vec2 hu = vec2(w.x - uHill.x, uHill.y - w.y) / uHill.zw; if (all(greaterThan(hu, vec2(0.))) && all(lessThan(hu, vec2(1.)))) {
    vec3 q = texture(uGP, hu).rgb; float near = exp(-d / 90.), px = max(fwidth(w.x) + fwidth(w.y), .02), steep = smoothstep(.86, .6, N.z); vec2 sd = vec2(dot(w.xy, normalize(vec2(-N.y, N.x) + 1e-4)), w.z);
    #define RK(f, ch) mix(texture(uNoise, w.xy * f).ch, texture(uNoise, sd * f).ch, steep)
    float n1 = RK(.071, r), n2 = RK(.29, r), n3 = RK(.62, g), n4 = RK(.19, r);
    alb = mix(alb, mix(vec3(.055, .052, .022), vec3(.1, .078, .04), g1) * (.6 + g2) * (uFall > .5 ? vec3(1.35, .95, .7) : vec3(1.)), smoothstep(.3, .8, q.b) * .75);
    vec3 heath = mix(vec3(.105, .078, .048), vec3(.062, .072, .026), smoothstep(.4, .6, n1 * .5 + g2 * .5)) * (.62 + .5 * n3 + .3 * g2); if (uSpring > .5) heath *= vec3(1.12, 1., .95); alb = mix(alb, heath, smoothstep(85., 130., w.z) * (1. - smoothstep(.2, .6, q.b)) * .8);
    float rk = smoothstep(.34, .62, q.g + (n1 - .5) * .7 + (g1 - .5) * .12 * near); vec3 rc = mix(vec3(.105, .104, .094), vec3(.185, .182, .166), smoothstep(.3, .7, n1)) * (.74 + .34 * n2 + .3 * n3 * near);
    rc = mix(rc, vec3(.25, .255, .225), smoothstep(.5, .72, n2) * smoothstep(.3, .7, n3) * .4); rc = mix(rc, vec3(.05, .05, .044), smoothstep(.56, .7, texture(uNoise, vec2(sd.x * .5, w.z * .06)).r) * steep * .7);
    rc *= 1. - .5 * (1. - smoothstep(.0, .02 + px * .05, abs(n4 - .5))) * smoothstep(.5, .62, n1) * exp(-d / 60.); rc = mix(rc, mix(vec3(.045, .058, .016), vec3(.12, .10, .05), n3), smoothstep(.57, .66, RK(.047, r)) * smoothstep(.8, .95, N.z) * smoothstep(.35, .6, n2) * .85);
    alb = mix(alb, rc, rk); float path = smoothstep(-px - .25, px + .25, (q.r - .50196) * 10.625 + (g1 - .5) * .5); alb = mix(alb, vec3(.17, .135, .095) * (.6 + .5 * g2 + .4 * g1), path * (1. - .8 * rk) * .85); noSnow = max(noSnow, path * (.45 + .35 * g2));     // walked on: the snow on a footpath is thin and patchy

    N = normalize(N + vec3(texture(uNoise, w.xy * .37).ba - .5, 0.) * (.12 + .5 * rk) * near + vec3(texture(uNoise, w.xy * .09).ba - .5, 0.) * .5 * rk * near); } }
  #endif
  vec2 ce = min(cu, 1. - cu); float core = step(-.0005, min(ce.x, ce.y));
  if (core > 0.) {
    vec3 a = (texture(uGA, cu).rgb - .50196) * 10.625, b = texture(uGB, cu).rgb; float wide = max(fwidth(w.x) + fwidth(w.y), .02), px = min(wide, 4.);   // the maps only know the first five metres from an edge
    float curb = roadEdge(w.xy, a.r, a.g, a.b), up = risen(w.xy) * (1. - smoothstep(uRise.x, uRise.y, d)), face = 0.;
    // The outlines of the roads, with the surveyed kerbs in them, decide where they are known. Where the road draws back from a pavement, or comes within a metre of one, the ground between them is paved.
    #ifndef HILL
    { vec3 o = a; float kerb, sure = surveyed(w.xy, a.r, a.g, a.b, kerb); curb = curb * (1. - sure) + kerb; if (sure > 0. && a.r < 0.) { float q = min(o.r, o.g + max(o.r, 0.)) + 1.2 - 3. * (1. - smoothstep(.3, .9, o.r - a.r)); if (curb > .3) q = max(q, 1. + a.r + o.g); q = min(q, .2 - a.r); a.g = max(a.g, mix(a.g, q, sure)); } }
    #endif
    #ifdef STRIP
    if (vK.z < .3) a.r = -vK.z; face = step(vK.z, .002); if (uWild < .5) a.g = max(a.g, -max(a.b, a.r));     // what lies behind a kerb in town and is not grass is paved
    #endif
    #define M(v) smoothstep(-px - .12, px + .12, v)
    float road = smoothstep(-px * .5 - .02, px * .5 + .02, a.r), paved = M(a.g), green = M(a.b), sett = smoothstep(.35, .65, b.r), forest = smoothstep(.35, .65, b.g); ao = b.b * b.b * .15 + b.b * .85;
    float near = exp(-d / 90.), grav = uGravel > .75 ? 1. : uGravel > .25 ? sett : uGravel > .1 ? smoothstep(.1, .17, b.r) * (1. - smoothstep(.3, .38, b.r)) : 0.; if (uGravel > .25) sett = 0.;     // before there was asphalt; in 1984 and 1996 the third channel says where, and at Flatøy today a quarter in it does
    vec3 grit = vec3(.165, .16, .15) * (.72 + .5 * g2 + .25 * g1 * near);
    vec3 c = mix(grit, alb * 1.05, mix(.35, 1., uWild));
    // joints between slabs and setts
    vec2 q = w.xy * mat2(.8, .6, -.6, .8); vec2 sl = q / vec2(.62, .42); sl.x += .5 * floor(mod(sl.y, 2.)); vec2 sf = abs(fract(sl) - .5); float fs = fwidth(q.x) + fwidth(q.y), joint = smoothstep(.46, .5, max(sf.x, sf.y)) * (1. - smoothstep(.05, .25, fs));
    vec3 pave = vec3(.27, .262, .25) * (.75 + .28 * hash(floor(sl)) * near + .4 * g2) * (1. - .45 * joint);
    vec2 st = q / vec2(.2, .125); st.x += .5 * floor(mod(st.y, 2.)); vec2 tf = abs(fract(st) - .5); float sj = smoothstep(.34, .5, max(tf.x, tf.y)) * (1. - smoothstep(.03, .12, fs));
    vec3 cob = vec3(.215, .205, .195) * (.62 + .5 * mix(.5, hash(floor(st)), 1. - smoothstep(.03, .16, fs)) + .32 * g2) * (1. - .6 * sj);
    vec3 grass = mix(vec3(.075, .115, .028), vec3(.12, .14, .045), g2) * (.65 + .7 * mix(.5, g1, near)); grass = mix(grass, alb, .3 + .38 * uWild); if (uWinter > .5) grass *= vec3(1.02, .84, .8);
    vec3 litter = mix(vec3(.05, .055, .025), vec3(.09, .075, .04), g1) * (.6 + g2); if (uFall > .5) { vec2 lp = w.xy * 6.; float lh = hash(floor(lp)), ls = step(length(fract(lp) - .5), .36); vec3 lc = lh > .965 ? vec3(.25, .13, .02) : lh > .93 ? vec3(.2, .055, .015) : vec3(.1, .05, .02); grass = mix(grass, lc, step(.9, lh) * ls * near * smoothstep(.4, .62, g2)); litter = mix(litter, mix(vec3(.15, .07, .02), vec3(.09, .045, .02), g1), .6); }
    vec3 asph = vec3(.062, .063, .067) * (.9 + .2 * g2 + .5 * (g1 - .5) * near); vec3 gravel = mix(vec3(.2, .175, .135), vec3(.15, .15, .06), smoothstep(.45, .6, g2) * .5) * (.7 + .5 * g1); asph = mix(asph, gravel, grav); pave = mix(pave, gravel, grav);
    c = mix(c, grass, green); c = mix(c, litter, forest * (1. - paved) * (1. - road)); c = mix(c, pave, paved); c = mix(c, asph, road);
    c = mix(c, cob, sett * max(road, paved));
    // The edge of the road: a kerb with its gutter where there is a pavement within three metres, else a worn strip between the asphalt and the grass.
    if (d < 260. && a.r > -1. && a.r < 2.5) {
      vec2 wx = dFdx(w.xy), wy = dFdy(w.xy); float rx = dFdx(a.r), ry = dFdy(a.r), dt = wx.x * wy.y - wx.y * wy.x; vec2 o = -vec2(rx * wy.y - ry * wx.y, ry * wx.x - rx * wy.x) / (abs(dt) < 1e-7 ? 1e-7 : dt); o /= max(length(o), .5);
      #ifdef STRIP
      o = normalize(vK.xy); curb = 1.;
      #endif
      float e = -a.r, aa = px * .5 + .008;
      float g0 = (textureLod(uGA, coreUV(w.xy + o * (.9 - e)), 0.).g - .50196) * 10.625, g3b = (textureLod(uGA, coreUV(w.xy + o * (2.8 - e)), 0.).g - .50196) * 10.625, town = max(curb, smoothstep(-.5, .1, max(g0, g3b))) * exp(-d / 200.) * (1. - grav);
      float kb = smoothstep(-aa, aa, e) * smoothstep(.17 + aa, .17 - aa, e), pan = smoothstep(-.42 - aa, -.42 + aa, e) * smoothstep(aa, -aa, e), lip = smoothstep(.035 + aa, .02, abs(e + .02)) * min(1., .05 / max(px, .02));
      c = mix(c, vec3(.2, .197, .19) * (.8 + .35 * g2), pan * town * .5 * (1. - sett)); c = mix(c, vec3(.33, .325, .31) * (.85 + .25 * g2), kb * town); c *= 1. - mix(.55, .3, up * curb) * lip * town * (1. - face);
      #ifndef STRIP
      // the shadow a raised kerb throws on the road
      float reach = uSun.z > .02 ? min(2.3, ${RISE} * dot(o, uSun.xy) / uSun.z) : 0.; if (a.r > -.02) inSun = 1. - up * step(.01, reach) * smoothstep(.3, .7, curb) * smoothstep(reach + aa + .01, reach - aa - .01, a.r);
      #endif
      float worn = smoothstep(-aa, aa, e) * smoothstep(.55, .2, e + (g1 - .5) * .35) * green * (1. - town) * (1. - grav); c = mix(c, vec3(.15, .135, .105) * (.7 + .5 * g1), worn * .7);
    }
    float hard = max(road, paved);
    // Flatøy: slopes, rock and undergrowth as in the laser survey, wherever nobody has built or mown
    if (uRoughOn > .5) {
      vec3 rq = texture(uRough, cu).rgb, rl = texture(uRelief, cu).rgb; vec2 sl = (rl.xy * 255. - 128.) / 100.; sl *= abs(sl); float keep = smoothstep(.3, .7, rq.b) * (1. - hard), wl = rq.r * (1. - hard);
      vec3 Ns = normalize(vec3(-sl, 1.)); if (uGravel > .25) keep *= smoothstep(.7, .92, dot(N, Ns));     // in earlier years, not where the ground has been dug or built up since
      if (uCrag < .5) N = normalize(mix(N, Ns, keep)); float steep = smoothstep(.86, .6, N.z), under = max(forest, smoothstep(.45, .8, rq.g) * .5); rock = smoothstep(.80, .62, N.z);
      float dens = smoothstep(.12, .55, rq.g + (texture(uNoise, w.xy * .29).r - .5) * .5); vec3 hv = heath(w.xy, under, smoothstep(.995, .97, N.z), near); hv = mix(hv, hv * vec3(.62, .7, .55), dens * .7); c = mix(c, mix(hv, alb, .18), smoothstep(.1, .45, wl + (g1 - .5) * .3 * near) * (1. - uCrag));
      vec2 lay = vec2(dot(w.xy, vec2(.707)) + w.z * .45, dot(w.xy, vec2(-.707, .707)) * .22); float n1 = texture(uNoise, w.xy * .071).r, n2 = texture(uNoise, lay * .33).r, n3 = texture(uNoise, lay * vec2(1.1, .9)).g;
      float rk = smoothstep(.3, .52, max(rl.b * keep, rock * .75) + (n1 - .5) * .5 + (g1 - .5) * .2 * near) * (1. - hard) * (1. - uCrag); vec3 rc = mix(vec3(.105, .102, .094), vec3(.23, .222, .205), smoothstep(.3, .7, n1 * .5 + n2 * .5)) * (.62 + .36 * n2 + .42 * n3);
      rc = mix(rc, vec3(.27, .275, .24), smoothstep(.52, .7, n3) * smoothstep(.4, .7, n2) * .35); rc = mix(rc, vec3(.045, .045, .04), smoothstep(.55, .7, texture(uNoise, vec2(dot(w.xy, normalize(vec2(-N.y, N.x) + 1e-4)) * .5, w.z * .06)).r) * steep * .75);
      rc *= 1. - .6 * (1. - smoothstep(.0, .02 + px * .05, abs(n2 - .5))) * exp(-d / 80.); rc = mix(rc, mix(vec3(.05, .064, .014), vec3(.1, .098, .03), n3), smoothstep(.5, .62, texture(uNoise, w.xy * .13 + w.z * .1).r) * smoothstep(.55, .85, N.z) * .9); c = mix(c, rc, rk);
      N = normalize(N + vec3(texture(uNoise, w.xy * .37 + w.z * .2).ba - .5, 0.) * (wl * .55 + rk * .5) * near + vec3(texture(uNoise, w.xy * .11).ba - .5, 0.) * wl * .3 * exp(-d / 300.)); ao *= 1. - .25 * dens * wl; rock *= 1. - rk;
    }
    c = mix(c, vec3(.16, .155, .145) * (.5 + g2 + .4 * g1), rock * (1. - hard));
    // The natural shore: bare gneiss from the sea up to where the scrub begins, and loose stones in the coves. Colours from aerial photographs of 1996.
    if (uShoreOn > .5) {
      vec4 sh = texture(uShore, cu); float sd = sh.r * 40., n1 = texture(uNoise, w.xy * .071).r, n2 = texture(uNoise, mat2(.8, .6, -.6, .8) * w.xy * .037 + n1 * .06).g * .6 + texture(uNoise, mat2(.6, -.8, .8, .6) * w.xy * .19).r * .4, steep = smoothstep(.95, .82, N.z);
      float rk = max(1. - smoothstep(5., 15., sd + (n1 - .5) * 16.), steep * (1. - smoothstep(20., 39., sd + (n1 - .5) * 14.)) * smoothstep(.3, .5, n2 + steep * .3)); rk *= 1. - smoothstep(.52, .62, n2) * smoothstep(.8, .92, N.z) * smoothstep(1.8, 3.2, w.z) * .9; rk = max(rk, smoothstep(1.7, 1.1, w.z) * step(sd, 14.)); rk *= 1. - hard;
      // layers that run north-west and dip steeply
      vec2 lay = vec2(dot(w.xy, vec2(.707)) + w.z * .45, dot(w.xy, vec2(-.707, .707)) * .16); float l1 = texture(uNoise, lay * .21).r, l2 = texture(uNoise, lay * vec2(.9, .7)).g, blot = texture(uNoise, w.xy * .047 + w.z * .02).r, fine = mix(.5, texture(uNoise, w.xy * 1.3 + w.z * .7).g, near);
      vec3 rc = mix(vec3(.125, .115, .104), vec3(.33, .298, .262), smoothstep(.3, .68, l1 * .6 + blot * .4)) * (.66 + .4 * l2 + .3 * fine); rc = mix(rc, vec3(.075, .07, .062), smoothstep(.54, .68, blot) * .6);
      float ck = 1. - smoothstep(.0, .018 + px * .05, abs(texture(uNoise, lay * vec2(.33, 1.1) + .3).r - .5)); rc *= 1. - .55 * ck * exp(-d / 110.);
      rc = mix(rc, vec3(.33, .23, .05), smoothstep(.63, .72, texture(uNoise, w.xy * .31 + .5).r) * smoothstep(1., 1.5, w.z) * smoothstep(3.4, 2., w.z) * .5);
      vec3 stone = vec3(.1); if (sh.g > .3) { vec2 cq = w.xy / .7 + (texture(uNoise, w.xy * .19).ba - .5) * .8, ci = floor(cq); float d1 = 9., d2 = 9., ch = 0.; for (int j = -1; j < 2; j++) for (int i = -1; i < 2; i++) { vec2 o = ci + vec2(i, j), q = o + .1 + .8 * vec2(hash(o), hash(o + 17.3)) - cq; float e = max(abs(q.x + q.y * .4), abs(q.y - q.x * .3)); if (e < d1) { d2 = d1; d1 = e; ch = hash(o + 5.1); } else d2 = min(d2, e); } stone = mix(vec3(.03), vec3(.2, .19, .178) * (.5 + .9 * ch), mix(.7, smoothstep(.02, .16, d2 - d1), exp(-d / 45.))); }
      rc = mix(rc, stone, smoothstep(.35, .65, sh.g) * smoothstep(.86, .95, N.z + uCrag * .1));
      rc = mix(rc, mix(vec3(.022, .024, .017), vec3(.05, .042, .014), step(.5, l2) * smoothstep(.5, .2, w.z)), smoothstep(1.05, .55, w.z + (n2 - .5) * .7) * .88);
      c = mix(c, rc, rk);
      vec3 scrub = mix(vec3(.07, .085, .026), vec3(.115, .088, .045), smoothstep(.4, .62, n2)) * (.6 + .7 * g2) * (uWinter > .5 ? vec3(1.1, .85, .7) : vec3(1.)); c = mix(c, scrub, (1. - rk) * (1. - hard) * (1. - smoothstep(14., 38., sd + (n1 - .5) * 10.)) * .85);
      N = normalize(N + vec3(texture(uNoise, w.xy * .5 + w.z * .3).ba - .5, 0.) * rk * near * .7); }
    alb = mix(c, alb, uWild * .85 * smoothstep(3., 16., wide));
    // Roads are ploughed and salted, bare from kerb to kerb in all weather; pavements and yards keep some of the snow.
    ploughed = max(road, smoothstep(-px - .2, px + .2, a.r)); noSnow = max(ploughed, paved * (.55 + .3 * smoothstep(.4, .6, g2)));
    gl = max(uWet * hard, uSnow * ploughed * .5) * (.18 + .55 * smoothstep(.42, .62, g2)); alb *= 1. - max(.5 * uWet * hard, .25 * uSnow * ploughed);
    // streets the lamp map does not reach are still drivable at night: a faint glow along carriageways
    em = uNight * road * .012 * (1. - grav);
    N = normalize(N + vec3(texture(uNoise, w.xy * .21).ba - .5, 0.) * (green * .5 + .08) * near);
    #ifdef STRIP
    // the face of the kerb: granite, darker towards the gutter, with a rounded nose
    if (face > .5) { ploughed = 1.; alb = vec3(.33, .325, .31) * (.8 + .3 * g2 + .3 * (texture(uNoise, (w.xy - vK.xy * vK.w * .5) * .43).g - .5) * near) * mix(.62, 1., smoothstep(0., .6, vK.w)); N = normalize(vec3(-normalize(vK.xy), .1 + 1.2 * smoothstep(.75, 1., vK.w))); ao = .85; gl = .2 * uWet; alb *= 1. - .4 * uWet; noSnow = 1.; em = 0.; }
    #endif
  } else ao = .92;
  if (uWinter > .5) { float sn = smoothstep(210., 420., w.z + (g3 - .5) * 260. + (g2 - .5) * 90.) * smoothstep(.55, .8, N.z); alb = mix(alb, mix(alb * vec3(1.05, .85, .7), vec3(.72, .75, .8), sn), (.55 + .45 * sn) * (1. - ploughed)); }
  alb = max(alb, vec3(.022, .024, .018)); noSnow = max(noSnow, step(w.z, .5)); vec3 c = lit(alb, N, w, V, ao, gl, 0.) + em * vec3(1., .7, .4);
  outC = finish(c, vR); }`;
const DVS = /* glsl */`in vec3 position; void main(){ gl_Position = project((modelMatrix * vec4(position, 1.)).xyz - cameraPosition); }`;
export const plainDepth = depthMat(DVS);
// The ground casts no shadow where a ski run is cut into it.
export const groundDepth = depthMat(`in vec3 position; out vec2 vP; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vP = w.xy; gl_Position = project(w.xyz - cameraPosition); }`, {}, "in vec2 vP; void main(){ if (uPisteB.z > 0. && piste(vP).x > .5) discard; }");
export const grounds = [];      // the detailed ground of the two squares as drawn: vertices, triangles, place, scale and outline of each tile

// The ground's material. Level 0 and 1 are detailed ground, 2 the coarse hills; `box` is what tex.mid covers, `more` replaces uniforms.
export const kerbU = { uKerb: { value: null }, uKerbB: { value: new T.Vector4() } };     // filled in by main.js
export const edgeU = { uEdge: { value: null }, uEdgeB: { value: new T.Vector4() } };     // also filled in by main.js: the outlines of the roads
export const riseU = { uRise: { value: new T.Vector2(90, 150) }, uUps: { value: new Array(9).fill(0) }, uUpB: { value: new T.Vector2() } };     // the raised kerbs come down between these distances from the camera; strips.js keeps the rest
// The material for the strips on a ground: that ground's own, with a uUp for each strip.
export const stripMat = (land) => mat(KVS, "#define STRIP\n" + GFS, { ...land.uniforms, uUp: { value: 0 } });
export const groundMat = (tex, level, box, more = {}, hill = false) => mat(GVS, (hill ? "#define HILL\n" : "") + GFS, { ...kerbU, ...edgeU, ...riseU, uGA: { value: tex.ga }, uMid: { value: tex.mid }, uFar: { value: tex.far }, uLevel: { value: level }, uWild: { value: 1 }, uGravel: { value: 0 }, uHole: { value: new T.Vector4(0, 0, 0, 0) }, uMidB: { value: new T.Vector4(box[0], box[3], box[2] - box[0], box[3] - box[1]) }, uGP: { value: tex.mid }, uHill: { value: new T.Vector4(0, 0, 0, 0) }, uPort: { value: NOPORT }, uPortW: { value: [0, 0, 0, 0, 0, 0] }, ...more });
const NOPORT = Array.from({ length: 6 }, () => new T.Vector4(1e6, 1e6, 0, 0));
// `box` is what tex.mid covers, `own` the uniforms that belong to this area, `hill` the box of an extra ground map, tex.hill.
export function terrain(D, tex, ports, track, box, own = {}, hill) {
  // The railway lies in a shallow cutting: ground near the open track is held below the rails.
  const near = new Map(); for (const q of track) if (q[3] < .5) for (let a = -8; a <= 8; a += 4) for (let b = -8; b <= 8; b += 4) { const k = Math.round((q[0] + a) / 8) * 4096 + Math.round((q[1] + b) / 8); (near.get(k) || near.set(k, new Set()).get(k)).add(q); }
  const cut = (x, y, z, l, raw, s, oz) => { if (l) return raw; const S = near.get(Math.round(x / 8) * 4096 + Math.round(y / 8)); if (!S) return raw; let m = z; for (const q of S) { const d = Math.hypot(q[0] - x, q[1] - y); if (d < 9) m = Math.min(m, q[2] - .3 + Math.max(0, d - 4.6) * 1.1); } return m < z ? (m - oz) / s : raw; };
  const P = D.P || join16(D.p), nv = P.length / 3, I = D.I || join32(D.i), mats = [0, 1].map((l) => groundMat(tex, l, box, { uWild: { value: 0 }, uGP: { value: tex.hill || tex.mid }, uHill: { value: hill ? new T.Vector4(hill[0], hill[3], hill[2] - hill[0], hill[3] - hill[1]) : new T.Vector4(0, 0, 0, 0) }, uPort: { value: Array.from({ length: 6 }, (_, i) => new T.Vector4(...(ports[i] || [1e6, 1e6, 0, 0]).slice(0, 4))) }, uPortW: { value: Array.from({ length: 6 }, (_, i) => ports[i]?.[4] || 0) }, ...own }, !!(l && hill)));
  for (const [l, ox, oy, oz, s, v0, vc, i0, ic, z0, z1] of D.meta.tiles) {
    const p = new Int16Array(vc * 4), n = new Int8Array(vc * 4); for (let i = 0; i < vc; i++) { p[i * 4] = P[v0 + i]; p[i * 4 + 1] = P[v0 + nv + i]; p[i * 4 + 2] = cut(P[v0 + i] * s + ox, P[v0 + nv + i] * s + oy, P[v0 + 2 * nv + i] * s + oz, l, P[v0 + 2 * nv + i], s, oz); n[i * 4] = D.n[v0 + i]; n[i * 4 + 1] = D.n[v0 + nv + i]; }
    const g = new T.BufferGeometry(); g.setAttribute("position", attr(p, 4)); g.setAttribute("nrm", attr(n, 4, true)); const ix = cumsum(I.slice(i0, i0 + ic)); g.setIndex(attr(vc < 65536 ? new Uint16Array(ix) : new Uint32Array(ix), 1)); let r = 0; for (let i = 0; i < vc; i++) r = Math.max(r, Math.hypot(p[i * 4], p[i * 4 + 1], p[i * 4 + 2])); g.boundingSphere = new T.Sphere(new T.Vector3(), r);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < vc; i++) { x0 = Math.min(x0, p[i * 4]); x1 = Math.max(x1, p[i * 4]); y0 = Math.min(y0, p[i * 4 + 1]); y1 = Math.max(y1, p[i * 4 + 1]); } grounds.push({ get p() { return g.attributes.position.array; }, get ix() { return g.index.array; }, x: ox, y: oy, z: oz, s, box: [x0 * s + ox, y0 * s + oy, x1 * s + ox, y1 * s + oy], m: mats[l], fine: !l, get n() { return g.attributes.nrm.array; } });
    const m = fixed(new T.Mesh(g, mats[l]), [ox, oy, oz], s); scene.add(cast(m, groundDepth));
  }
  quays(D.coast, own);
}
// Quay faces under every stretch of shore, with the painted timber beam along harbour edges.
function quays(C, own) {
  const p = [], uv = [], n = [], ix = [], q = (a, b, c, d, nx, ny, nz, k) => { const i = p.length / 3; p.push(...a, ...b, ...c, ...d); for (let j = 0; j < 4; j++) { n.push(nx, ny, nz); uv.push(k); } ix.push(i, i + 1, i + 2, i, i + 2, i + 3); };
  for (let i = 0; i < C.length; i += 6) {
    const [x0, y0, z0, x1, y1, z1] = C.subarray(i, i + 6), L = Math.hypot(x1 - x0, y1 - y0); if (L < .01) continue; const nx = (y1 - y0) / L, ny = -(x1 - x0) / L; q([x0, y0, -4], [x1, y1, -4], [x1, y1, z1], [x0, y0, z0], nx, ny, 0, 0);
    if (Math.abs(x0) < 900 && y0 > -200 && y0 < 1000 && z0 > .7 && z0 < 2.6 && z1 > .7 && z1 < 2.6 && L > .4) { const w = .32, h = .28, a = (x, y, z, o, u) => [x + nx * o, y + ny * o, z + u]; q(a(x0, y0, z0, .05, -.1), a(x1, y1, z1, .05, -.1), a(x1, y1, z1, .05, h), a(x0, y0, z0, .05, h), nx, ny, 0, 1); q(a(x0, y0, z0, .05, h), a(x1, y1, z1, .05, h), a(x1, y1, z1, -w, h), a(x0, y0, z0, -w, h), 0, 0, 1, 1); q(a(x1, y1, z1, -w, -.1), a(x0, y0, z0, -w, -.1), a(x0, y0, z0, -w, h), a(x1, y1, z1, -w, h), -nx, -ny, 0, 1); }
  }
  const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(p, 3)); g.setAttribute("nrm", new T.Float32BufferAttribute(n, 3)); g.setAttribute("kind", new T.Float32BufferAttribute(uv, 1)); g.setIndex(ix);
  scene.add(cast(new T.Mesh(g, mat(/* glsl */`in vec3 position, nrm; in float kind; out vec3 vR, vN; out float vK; void main(){ vR = position - cameraPosition; vN = nrm; vK = kind; gl_Position = project(vR); }`, /* glsl */`
in vec3 vR, vN; in float vK;
void main(){ vec3 w = vR + cameraPosition; clipLow(w.z); vec3 N = normalize(vN), V = -normalize(vR); vec2 u = vec2(dot(w.xy, vec2(-N.y, N.x)), w.z); float f = fwidth(u.x) + fwidth(u.y);
  vec2 b = u / vec2(1.3, .5); b.x += .5 * floor(mod(b.y, 2.)); vec2 bf = abs(fract(b) - .5); float j = smoothstep(.44, .5, max(bf.x, bf.y)) * (1. - smoothstep(.05, .3, f)), g = texture(uNoise, u * .13).r;
  vec3 a = vec3(.24, .23, .21) * (.55 + .5 * hash(floor(b)) + .4 * g) * (1. - .5 * j); a = mix(a, vec3(.03, .035, .02), smoothstep(.75, .1, w.z + g * .5)); if (vK > .5) a = vec3(.62, .4, .03) * (.55 + .7 * g);
  outC = finish(lit(a, N, w, V, .75, 0., 1.), vR); }`, own, { side: T.DoubleSide })), plainDepth));
}

// ---- buildings ------------------------------------------------------------------------------------------------------
const BHEAD = /* glsl */`uniform highp sampler2D uB; vec4 bt(int b, int k){ return texelFetch(uB, ivec2((b % 512) * 4 + k, b / 512), 0); }`;
export const WVS = BHEAD + /* glsl */`
in vec4 position; in vec4 fac; in vec2 nrm; out vec3 vR; out vec2 vP; out float vTop; flat out vec2 vN; flat out float vW, vSl; flat out vec3 vCol; flat out vec4 vB; flat out float vId;
void main(){ int b = int(position.w); vec4 w = modelMatrix * vec4(position.xyz, 1.); vec4 c = bt(b, 0), h = bt(b, 2); vCol = c.rgb; vB = vec4(c.w, h.w, bt(b, 1).w, h.z - h.x); vId = float(b);
  vR = w.xyz - cameraPosition; vP = vec2(fac.x / 80., w.z - h.x); vW = fac.y / 80.; vTop = modelMatrix[3].z + fac.z / 80. - h.x; vSl = fac.w / 3000.; vN = normalize(nrm); gl_Position = project(vR); }`;
export const WFS = /* glsl */`
in vec3 vR; in vec2 vP; in float vTop; flat in vec2 vN; flat in float vW, vSl; flat in vec3 vCol; flat in vec4 vB; flat in float vId;
float box(vec2 p, vec2 a, vec2 b, vec2 f){ vec2 l = clamp((p - a) / f + .5, 0., 1.) * clamp((b - p) / f + .5, 0., 1.); return l.x * l.y; }
void main(){
  vec3 w = vR + cameraPosition; clipLow(w.z); vec3 N = vec3(vN, 0.), V = -normalize(vR), Tn = vec3(-vN.y, vN.x, 0.); float d = length(vR); int st = int(vB.x + .5); float fh = vB.y, seed = vB.z, H = vB.w, u = vP.x, z = vP.y;
  vec2 f = max(vec2(fwidth(u), fwidth(z)), 1e-4); vec3 vt = vec3(dot(V, Tn), V.z, max(dot(V, N), .12));
  float g1 = texture(uNoise, vec2(u, z) * .35 + seed).g, g2 = texture(uNoise, vec2(u * .05 + seed, z * .021)).r; vec3 base = vCol, a = base; float gl = 0.; vec3 em = vec3(0);
  vec3 trim = mix(vec3(.72, .71, .68), base * .55, step(.86, fract(seed * 7.3)));
  // wall finish
  if (st == 0 || st == 5) { float q = fract(z / .16), fd = 1. - smoothstep(.25, .9, f.y / .16); a *= 1. - .34 * smoothstep(.78, .97, q) * fd; N = normalize(N + vec3(0, 0, -.16 * fd * (q - .3))); if (st == 0) { float e = min(u, vW - u); a = mix(a, trim, clamp((.13 - e) / f.x + .5, 0., 1.) * step(2., vW)); } }
  else if (st == 3) { float q = fract(u / .3); a *= 1. - .25 * smoothstep(.6, .9, q) * (1. - smoothstep(.2, .8, f.x / .3)); }
  else if (st == 4) { vec2 b = vec2(u, z) / vec2(.85, .42); b.x += .5 * floor(mod(b.y, 2.)); vec2 bf = abs(fract(b) - .5); float fd = 1. - smoothstep(.15, .5, f.y); a *= mix(1., (.78 + .4 * hash(floor(b))) * (1. - .3 * smoothstep(.42, .5, max(bf.x, bf.y))), fd); }
  else if (st == 1) { float q = abs(z - .4 - fh); a = mix(a, a * 1.18, clamp((.1 - q) / f.y + .5, 0., 1.)); a = mix(a, a * 1.12, clamp((.35 - (vTop - z)) / f.y + .5, 0., 1.)); }
  a *= .8 + .25 * g2 + .16 * (g1 - .5) * exp(-d / 60.) ;
  float pl = clamp((.38 - z) / f.y + .5, 0., 1.) * (st == 5 ? 0. : 1.); a = mix(a, vec3(.17, .165, .155) * (.8 + .5 * g2), pl);
  // windows
  float bw = 2.35, ww = 1.02, wh = 1.28, sill = .92, ins = .1;
  if (st == 1) { bw = 2.5; ww = 1.14; wh = 1.95; sill = .85; ins = .16; } else if (st == 2) { float k = fract(seed * 3.7); bw = k < .4 ? 1.45 : k < .7 ? 3.1 : 2.2; ww = k < .4 ? 1.3 : k < .7 ? 2.75 : 1.25; wh = k < .4 ? 2.5 : 1.85; sill = k < .4 ? .55 : .85; ins = .12; } else if (st == 3) { bw = 5.5; ww = 3.6; wh = 1.3; sill = 2.3; }
  float z1 = z - .4, fl = floor(z1 / fh), n = floor((vW - .5) / bw);
  bool shop = st == 1 && fl < .5 && H > 9. && vW > 5. && fract(seed * 13.1) < .75 && length(w.xy - vec2(150., -150.)) < 800.;
  if (shop) { n = max(floor(n * .6), 1.); }
  if (st != 4 && st != 5 && n > .5 && z1 > 0.) {
    float cell = (vW - .3) / n, ci = floor((u - .15) / cell), cu = u - .15 - (ci + .5) * cell, cz = z1 - fl * fh;
    if (shop) { ww = cell * .84; wh = 2.55; sill = .3; } else ww = min(ww, cell * .86);
    float topc = vTop - .4 + vSl * -cu, need = fl * fh + sill + wh + .12 + abs(vSl) * ww * .5;
    if (ci >= 0. && ci < n && fl >= 0. && need < topc) {
      vec2 lo = vec2(-ww * .5, sill), hi = vec2(ww * .5, sill + wh), p = vec2(cu, cz); float fr = st == 2 ? .05 : .11;
      float outer = box(p, lo - fr, hi + fr, f); vec2 q = p - vt.xy / vt.z * ins; float hole = box(p, lo, hi, f), glass = hole * box(q, lo + .05, hi - .05, f);
      float mull = 0.; if (st < 2 && !shop) { mull = 1. - clamp((abs(q.x) - .035) / f.x + .5, 0., 1.); mull = max(mull, 1. - clamp((abs(q.y - (sill + wh * .68)) - .03) / f.y + .5, 0., 1.)); } else if (shop) mull = 1. - clamp((abs(abs(q.x) - ww * .17) - .04) / f.x + .5, 0., 1.);
      vec2 id = vec2(ci + fl * 57., vId); float r1 = hash(id), r2 = hash(id + 91.7), r3 = hash(id + 13.1);
      vec3 inside = vec3(.028, .03, .034) * (.6 + r1); float cur = step(r2, .55) * step(ww * (.2 + .22 * r3), abs(q.x) ) ; inside = mix(inside, vec3(.3, .29, .26) * (.5 + .5 * r1), cur * (st < 2 && !shop ? 1. : 0.));
      if (shop) inside = mix(vec3(.05, .045, .04), vec3(.3, .22, .14), .5 * texture(uNoise, vec2(q.x * .21 + r1, q.y * .19)).g);
      float on = shop ? 1. : step(r1, st == 2 ? .34 : .46); vec3 warm = mix(vec3(1., .62, .27), vec3(1., .82, .58), r3); if (st == 2) warm = mix(warm, vec3(.8, .9, 1.), .6);
      vec3 lamp = warm * on * uNight * (.35 + .65 * r2) * (shop ? .62 : .5) * (.55 + .45 * smoothstep(sill, sill + wh, q.y)) * mix(1., .55, cur);
      vec3 wn = normalize(N + (vec3(r1, r2, r3) - .5) * .035); vec3 R = reflect(-V, wn); float F = .05 + .95 * pow(1. - max(dot(wn, V), 0.), 5.); vec3 rf = mix(uAmbD * 1.4, sky(R), smoothstep(-.06, .16, R.z));
      float sdw = smoothstep(.0, .5, 1. - smoothstep(0., .22, hi.y - q.y)) ;
      vec3 gc = lit(inside, N, w, V, .8, 0., z) + rf * min(F * 1.5 + .06, 1.) + lamp;
      vec3 S = shadow(w, N) * uSunC * pow(max(dot(R, uSun), 0.), 900.) * 14.; gc += S;
      a = mix(a, trim, max(outer - hole, 0.) * (st == 2 ? .4 : 1.)); a = mix(a, trim * .55, hole * (1. - glass)); a = mix(a, trim * .8, glass * mull);
      float sillb = box(p, vec2(lo.x - .16, sill - .2), vec2(hi.x + .16, sill - .1), f); a = mix(a, a * .6, sillb * (st == 2 ? 0. : .7));
      em = gc * glass * (1. - mull); gl = glass * (1. - mull); a *= 1. - gl;
    }
    if (shop && cz > 3. && cz < 3.42) { vec3 sg = mix(vec3(.05, .07, .06), vec3(.24, .05, .04), step(.6, fract(seed * 31.))); a = mix(a, sg, .85); }
  }
  // a door now and then
  if (!shop && (st == 0 || st == 1) && vW > 4.) { float c = vW * (.25 + .5 * fract(seed * 5.1)), k = box(vec2(u, z), vec2(c - .55, 0.1), vec2(c + .55, 2.3), f), t = box(vec2(u, z), vec2(c - .68, 0.1), vec2(c + .68, 2.45), f); a = mix(a, trim, max(t - k, 0.)); em *= 1. - t; a = mix(a, mix(vec3(.05, .1, .07), vec3(.16, .05, .03), fract(seed * 17.)) * .9, k); }
  float gAo = texture(uGB, coreUV(w.xy + N.xy * 1.2)).b; vec2 cq = abs(coreUV(w.xy) - .5); if (max(cq.x, cq.y) > .5) gAo = .8;
  float ao = mix(gAo, 1., clamp(z / max(H, 3.), 0., 1.) * .8) * mix(.72, 1., clamp(z * .5, 0., 1.)) * mix(.7, 1., clamp((vTop - z) * 2.2, 0., 1.));
  vec3 c = lit(a, N, w, V, ao, 0., z) + em; outC = finish(c, vR); }`;
export const RVS = BHEAD + /* glsl */`
in vec4 position; in vec4 nrm; out vec3 vR; out vec3 vNs; flat out vec3 vCol, vWall; flat out vec2 vB; out float vZ;
void main(){ int b = int(position.w); vec4 w = modelMatrix * vec4(position.xyz, 1.); vec4 c = bt(b, 1), a = bt(b, 0); vCol = c.rgb; vWall = a.rgb; vB = vec2(a.w, c.w); vZ = w.z - bt(b, 2).x; vNs = nrm.xyz; vR = w.xyz - cameraPosition; gl_Position = project(vR); }`;
export const RFS = /* glsl */`
in vec3 vR; in vec3 vNs; flat in vec3 vCol, vWall; flat in vec2 vB; in float vZ;
void main(){
  vec3 w = vR + cameraPosition; clipLow(w.z); vec3 V = -normalize(vR), Nf = normalize(cross(dFdx(vR), dFdy(vR))); if (dot(Nf, V) < 0.) Nf = -Nf; float d = length(vR); vec3 N = normalize(mix(Nf, normalize(vNs), smoothstep(200., 700., d)));
  float g2 = texture(uNoise, w.xy * .05).r, g1 = texture(uNoise, w.xy * .6).g; vec3 a; float gl = 0.;
  if (N.z < .34) { a = vWall * .82 * (.8 + .4 * g2); }
  else { a = vCol; float pitch = length(N.xy);
    if (pitch > .2) { vec2 dn = N.xy / pitch; float s = dot(w.xy, dn) / max(N.z, .3), t = dot(w.xy, vec2(-dn.y, dn.x)); float fs = fwidth(s) + fwidth(t), fd = 1. - smoothstep(.12, .42, fs); vec2 q = vec2(t / .27, s / .34); q.x += .5 * floor(mod(q.y, 2.)); vec2 r = fract(q);
      bool tile = a.r > a.b * 1.6; a *= mix(1., (.74 + .42 * hash(floor(q))) * (1. - .4 * smoothstep(.8, 1., r.y)), fd); if (tile) { N = normalize(N + vec3(-dn.y, dn.x, 0.) * (r.x - .5) * .5 * fd); } gl = tile ? 0. : .12 + .4 * uWet; }
    else { a *= .8 + .35 * g2; gl = uWet * .7; }
    a *= .78 + .42 * g2 + .15 * (g1 - .5) * exp(-d / 80.); a = mix(a, vec3(.05, .06, .025), smoothstep(.58, .78, g2) * .35 * step(pitch, .8)); }
  outC = finish(lit(a, N, w, V, .93, gl, vZ), vR); }`;
// `fronts` are the photographed gables: anything surveyed that pokes out in front of one is pushed back behind it. `track` points cut openings.
// `D.drop` are the numbers of buildings that did not stand yet, `gone` points inside buildings that a hand-built model replaces, `paint` recolours a few whose roofs told us little about their walls.
export function buildings(D, fronts, track, gone = [], paint = [], mid = [0, 0], area = {}) {
  const FR = fronts.map((f) => { const dx = f.b[0] - f.a[0], dy = f.b[1] - f.a[1], L = Math.hypot(dx, dy); return { x: f.a[0], y: f.a[1], tx: dx / L, ty: dy / L, nx: dy / L, ny: -dx / L, L }; }), back = (q, ox, oy, k) => { const x = q[k] / 80 + ox, y = q[k + 1] / 80 + oy; for (const f of FR) { const t = (x - f.x) * f.tx + (y - f.y) * f.ty, n = (x - f.x) * f.nx + (y - f.y) * f.ny; if (t > -.3 && t < f.L + .3 && n > -.05 && n < 3.5) { q[k] -= (n + .05) * f.nx * 80; q[k + 1] -= (n + .05) * f.ny * 80; return; } } };
  const opens = (x0, y0, x1, y1) => { const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, L = Math.hypot(x1 - x0, y1 - y0) || 1; for (const [x, y] of track) { if (Math.abs(x - mx) > 20 || Math.abs(y - my) > 20) continue; const t = ((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / L, n = Math.abs((x - x0) * (y1 - y0) - (y - y0) * (x1 - x0)) / L; if (t > -1.6 && t < L + 1.6 && n < 2.2) return true; } return false; };
  const nb = D.zb.length, bt = new Float32Array(2048 * Math.ceil(nb / 512) * 4), sq = (v) => (v / 255) ** 2;
  for (let b = 0; b < nb; b++) { const o = (Math.floor(b / 512) * 512 + b % 512) * 16; for (let k = 0; k < 3; k++) { bt[o + k] = sq(D.wall[k * nb + b]); bt[o + 4 + k] = sq(D.roof[k * nb + b]); } bt[o + 3] = D.style[b]; bt[o + 7] = (b * .61803399) % 1; bt[o + 8] = D.zb[b] / 20; bt[o + 9] = D.zmin[b] / 20; bt[o + 10] = D.zt[b] / 20; bt[o + 11] = D.fh[b] / 40; }
  const P = join16(D.p), nv = P.length / 3, I = join32(D.i), Bi = cumsum(join32(D.b)), Wl = join16(D.w), nw = Wl.length / 8, Wb = cumsum(join32(D.wb));
  // the buildings whose roofs cover a point
  const under = (pts) => { const hit = pts.map(() => new Set()); for (const [ox, oy, , v0, , i0, ic] of D.meta.tiles) { const L = pts.map((p, i) => [(p[0] - ox) * 80, (p[1] - oy) * 80, i]).filter((q) => Math.abs(q[0]) < 32767 && Math.abs(q[1]) < 32767); if (!L.length || !ic) continue; const ix = cumsum(I.slice(i0, i0 + ic)); for (let i = 0; i < ic; i += 3) { const a = v0 + ix[i], b = v0 + ix[i + 1], c = v0 + ix[i + 2], x = P[a], y = P[nv + a], x1 = P[b], y1 = P[nv + b], x2 = P[c], y2 = P[nv + c]; for (const [u, v, j] of L) { const s = (x1 - x) * (v - y) - (y1 - y) * (u - x), t = (x2 - x1) * (v - y1) - (y2 - y1) * (u - x1), w = (x - x2) * (v - y2) - (y - y2) * (u - x2); if ((s >= 0 && t >= 0 && w >= 0) || (s <= 0 && t <= 0 && w <= 0)) hit[j].add(Bi[a]); } } } return hit; };
  const drop = D.drop || new Set(), lost = new Set([...drop, ...under(gone).flatMap((s) => [...s])]); under(paint.map((q) => q.at)).forEach((s, i) => { for (const b of s) { const o = (Math.floor(b / 512) * 512 + b % 512) * 16, q = paint[i]; for (let k = 0; k < 3; k++) { if (q.wall) bt[o + k] = q.wall[k]; if (q.roof) bt[o + 4 + k] = q.roof[k]; } if (q.style !== undefined) bt[o + 3] = q.style; } });
  const tall = new Float32Array(1000 * 1000), mark = (x, y, z) => { const c = Math.floor((x - mid[0]) / 8) + 500, r = Math.floor((y - mid[1]) / 8) + 500, i = r * 1000 + c; if (c >= 0 && r >= 0 && c < 1000 && r < 1000 && tall[i] < z) tall[i] = z; };
  const t = new T.DataTexture(bt, 2048, Math.ceil(nb / 512), T.RGBAFormat, T.FloatType); t.needsUpdate = true; const own = { ...area, uB: { value: t } };
  const wm = mat(WVS, WFS, own, { side: T.DoubleSide }), rm = mat(RVS, RFS, own, { side: T.DoubleSide });
  for (const [ox, oy, oz, v0, vc, i0, ic, w0, wc, z0, z1] of D.meta.tiles) {
    const bs = new T.Sphere(new T.Vector3(0, 0, ((z0 + z1) / 2 - oz) * 80), Math.hypot(260 * 1.15, 260 * 1.15, (z1 - z0) / 2) * 80);
    const near = ox > -120 && ox < 420 && oy > -60 && oy < 460;
    if (ic) {
      const p = new Int16Array(vc * 4); for (let i = 0; i < vc; i++) { p[i * 4] = P[v0 + i]; p[i * 4 + 1] = P[v0 + nv + i]; p[i * 4 + 2] = P[v0 + 2 * nv + i]; p[i * 4 + 3] = Bi[v0 + i]; if (!drop.has(Bi[v0 + i])) mark(ox + p[i * 4] / 80, oy + p[i * 4 + 1] / 80, oz + p[i * 4 + 2] / 80); if (near) back(p, ox, oy, i * 4); }
      const ix = cumsum(I.slice(i0, i0 + ic)), n = new Float32Array(vc * 3); for (let i = 0; i < ic; i += 3) { const a = ix[i] * 4, b = ix[i + 1] * 4, c = ix[i + 2] * 4, x1 = p[b] - p[a], y1 = p[b + 1] - p[a + 1], z_1 = p[b + 2] - p[a + 2], x2 = p[c] - p[a], y2 = p[c + 1] - p[a + 1], z2 = p[c + 2] - p[a + 2]; let nx = y1 * z2 - z_1 * y2, ny = z_1 * x2 - x1 * z2, nz = x1 * y2 - y1 * x2; if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; } if (lost.has(p[a + 3])) { ix[i + 1] = ix[i + 2] = ix[i]; continue; } for (const k of [ix[i], ix[i + 1], ix[i + 2]]) { n[k * 3] += nx; n[k * 3 + 1] += ny; n[k * 3 + 2] += nz; } }
      const n8 = new Int8Array(vc * 4); for (let i = 0; i < vc; i++) { const l = Math.hypot(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]) || 1; for (let k = 0; k < 3; k++) n8[i * 4 + k] = n[i * 3 + k] / l * 127; }
      const g = new T.BufferGeometry(); g.setAttribute("position", attr(p, 4)); g.setAttribute("nrm", attr(n8, 4, true)); g.setIndex(attr(vc < 65536 ? new Uint16Array(ix) : new Uint32Array(ix), 1)); g.boundingSphere = bs; scene.add(cast(fixed(new T.Mesh(g, rm), [ox, oy, oz], 1 / 80), plainDepth));
    }
    const p = new Int16Array(wc * 16), fa = new Int16Array(wc * 16), nr = new Int8Array(wc * 16), ix = new Uint32Array(wc * 6);
    for (let i = 0; i < wc; i++) {
      const k = w0 + i, x0 = Wl[k], y0 = Wl[k + nw], x1 = Wl[k + 2 * nw], y1 = Wl[k + 3 * nw], t0 = Wl[k + 4 * nw], t1 = Wl[k + 5 * nw], u0 = Wl[k + 6 * nw], W = Wl[k + 7 * nw], b = Wb[k], L = Math.hypot(x1 - x0, y1 - y0), bot = Math.max(-32000, (D.zmin[b] / 20 - oz) * 80), nx = (y1 - y0) / (L || 1) * 127, ny = -(x1 - x0) / (L || 1) * 127, sl = Math.max(-8, Math.min(8, (t1 - t0) / (L || 1))) * 3000;
      const put = (j, x, y, z, u, top) => { const o = (i * 4 + j) * 4; p[o] = x; p[o + 1] = y; p[o + 2] = z; p[o + 3] = b; fa[o] = Math.min(32000, u); fa[o + 1] = W; fa[o + 2] = top; fa[o + 3] = sl; nr[o] = nx; nr[o + 1] = ny; };
      if (lost.has(b)) continue; const e = [x0, y0, x1, y1]; if (near) { back(e, ox, oy, 0); back(e, ox, oy, 2); } if (opens(e[0] / 80 + ox, e[1] / 80 + oy, e[2] / 80 + ox, e[3] / 80 + oy)) continue; put(0, e[0], e[1], bot, u0, t0); put(1, e[2], e[3], bot, u0 + L, t1); put(2, e[2], e[3], t1, u0 + L, t1); put(3, e[0], e[1], t0, u0, t0); ix.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    }
    const g = new T.BufferGeometry(); g.setAttribute("position", attr(p, 4)); g.setAttribute("fac", attr(fa, 4)); g.setAttribute("nrm", attr(nr, 4, true)); g.setIndex(attr(ix, 1)); g.boundingSphere = bs; scene.add(cast(fixed(new T.Mesh(g, wm), [ox, oy, oz], 1 / 80), plainDepth));
  }
  return tall;
}
// Five-cornered panels carrying the photographed gables, a hand's breadth in front of the surveyed walls.
export function facades(F, img) {
  const p = [], n = [], uv = [], h = [], ix = [], pic = texture(img);
  for (const f of F) {
    const [x0, y0] = f.a, [x1, y1] = f.b, L = Math.hypot(x1 - x0, y1 - y0), nx = (y1 - y0) / L, ny = -(x1 - x0) / L, o = .22, i = p.length / 3, [u, v, du, dv] = f.uv;
    const S = nx * -1 + ny * -1 > 0 ? 1 : -1; // Bryggen looks south-west
    const add = (t, z) => { p.push(x0 + (x1 - x0) * t + nx * S * o, y0 + (y1 - y0) * t + ny * S * o, f.z + z); n.push(nx * S, ny * S, 0); uv.push(u + du * t, v + dv * (1 - z / f.h)); h.push(z); };
    add(0, 0); add(1, 0); add(1, f.er); add(f.t, f.h); add(0, f.el); ix.push(i, i + 1, i + 2, i, i + 2, i + 3, i, i + 3, i + 4);
    // returns from the panel edge back into the wall, so the gap never shows
    const side = (t, z, t2, z2) => { const j = p.length / 3, e = (a, b, k) => { p.push(x0 + (x1 - x0) * a + nx * S * k, y0 + (y1 - y0) * a + ny * S * k, f.z + b); n.push(nx * S, ny * S, 0); uv.push(u + du * Math.min(.985, Math.max(.015, a)), v + dv * (1 - Math.min(b, f.h * .97) / f.h)); h.push(b); }; e(t, z, o); e(t2, z2, o); e(t2, z2, -.5); e(t, z, -.5); ix.push(j, j + 1, j + 2, j, j + 2, j + 3); };
    side(0, 0, 0, f.el); side(1, 0, 1, f.er); side(0, f.el, f.t, f.h); side(1, f.er, f.t, f.h);
  }
  const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(p, 3)); g.setAttribute("nrm", new T.Float32BufferAttribute(n, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2)); g.setAttribute("hh", new T.Float32BufferAttribute(h, 1)); g.setIndex(ix);
  scene.add(cast(new T.Mesh(g, mat(/* glsl */`in vec3 position, nrm; in vec2 uv; in float hh; out vec3 vR, vN; out vec2 vU; out float vH; void main(){ vR = position - cameraPosition; vN = nrm; vU = uv; vH = hh; gl_Position = project(vR); }`, /* glsl */`
in vec3 vR, vN; in vec2 vU; in float vH; uniform sampler2D uImg;
void main(){ vec3 w = vR + cameraPosition; clipLow(w.z); vec3 N = normalize(vN), V = -normalize(vR), t = lin(texture(uImg, vU).rgb), a = clamp(t * 1.25, 0., .82); float l = dot(t, vec3(.3, .6, .1)), sat = max(t.r, max(t.g, t.b)) - min(t.r, min(t.g, t.b));
  float win = smoothstep(.075, .03, l) * smoothstep(.09, .03, sat), sh = smoothstep(3.6, 2.6, vH); vec3 R = reflect(-V, N);
  vec3 c = lit(a, N, w, V, mix(.72, 1., clamp(vH * .25, 0., 1.)), 0., vH) + win * sky(R) * (.06 + .94 * pow(1. - max(dot(N, V), 0.), 5.)) * .8 + uNight * t * vec3(1., .68, .36) * (.16 + .34 * exp(-vH * .3) + .3 * sh * smoothstep(.1, .5, l));
  outC = finish(c, vR); }`, { uImg: { value: pic } }, { side: T.DoubleSide })), plainDepth)); return pic;
}

// ---- water ----------------------------------------------------------------------------------------------------------
export function water() {
  const p = [0, 0, 0], ix = [], S = 72; let r = 4; const rings = []; while (r < 76000) { rings.push(r); r *= 1.32; } rings.forEach((q, j) => { for (let i = 0; i < S; i++) { const a = i / S * Math.PI * 2; p.push(Math.cos(a) * q, Math.sin(a) * q, 0); const k = 1 + j * S + i, k2 = 1 + j * S + (i + 1) % S; if (j === 0) ix.push(0, k, k2); else ix.push(k - S, k, k2, k - S, k2, k2 - S); } });
  const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(p, 3)); g.setIndex(ix);
  const u = { uRefl: { value: null }, uRM: { value: new T.Matrix4() }, uHasR: { value: 0 }, uC: { value: new T.Vector3() } };
  const m = new T.Mesh(g, mat(/* glsl */`in vec3 position; uniform vec3 uC; out vec3 vR; void main(){ vR = position + uC - cameraPosition; gl_Position = project(vR); }`, /* glsl */`
in vec3 vR; uniform sampler2D uRefl; uniform mat4 uRM; uniform float uHasR;
void main(){
  vec3 w = vR + cameraPosition, V = -normalize(vR); float d = length(vR), t = uTime; vec2 p = w.xy;
  vec2 s = (texture(uNoise, p / 7.3 + vec2(t * .021, t * .013)).ba + texture(uNoise, p.yx / 11.7 - vec2(t * .015, -t * .018)).ba - 1.) * .55 + (texture(uNoise, p / 61. + t * .004).ba - .5) * .5 + (texture(uNoise, p / 2.1 - t * .05).ba - .5) * .35 * exp(-d / 40.);
  float calm = texture(uNoise, p / 420. + .2).r; float amp = mix(.10, .26, smoothstep(.35, .62, calm)) * (1. + .8 * smoothstep(-300., -900., p.x + p.y * .3) ) * (1. + uWet * .4); s *= amp * mix(1., .6, smoothstep(300., 4000., d));
  vec3 N = normalize(vec3(-s, 1.)); float nv = max(dot(N, V), .02), F = .02 + .98 * pow(1. - nv, 5.); F = mix(F, min(F, .62), smoothstep(200., 3000., d));
  vec3 R = reflect(-V, N); R.z = abs(R.z) + .01; vec3 rf = sky(R);
  if (uHasR > .5) { vec4 q = uRM * vec4(w, 1.); vec2 uv = q.xy / q.w + s * vec2(.274, .536) * min(1., 30. / d + .12); vec2 dv = vec2(0., .012 + .02 * min(1., 60. / d)); vec3 r = texture(uRefl, uv, 1.).rgb, r1 = texture(uRefl, uv + dv, 1.5).rgb, r2 = texture(uRefl, uv - dv, 1.5).rgb; r = (r * r * 2. + r1 * r1 + r2 * r2); vec2 e = min(uv, 1. - uv); rf = mix(rf, r, smoothstep(0., .03, min(e.x, e.y))); }
  float sh = shadow(w, vec3(0, 0, 1)) * cloudShade(w); vec3 body = vec3(.012, .032, .036) * (uAmbU * 1.6 + uSunC * max(uSun.z, 0.) * sh * .9);
  vec3 c = mix(body, rf, F); vec3 H = normalize(V + uSun); float sp = mix(260., 70., smoothstep(50., 2500., d)); c += uSunC * sh * pow(max(dot(N, H), 0.), sp) * (sp + 2.) * min(.035, .6 * pow(.04 + .96 * pow(1. - max(dot(V, H), 0.), 5.), 2.)) * step(.001, uSun.z);
  c += lamps(p, 1.) * .03; if (uWet > .5) { vec2 rq = p * 2.4; vec2 id = floor(rq); float k = fract(t * 1.3 + hash(id)), rr = length(fract(rq) - .5); c += .05 * uAmbU * (1. - smoothstep(0., .06, abs(rr - k * .45))) * (1. - k) * exp(-d / 25.); }
  outC = finish(c, vR); }`, u, {}));
  m.frustumCulled = false; m.renderOrder = 5; scene.add(m); m.u = u; return m;
}
