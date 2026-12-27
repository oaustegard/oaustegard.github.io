// The scenes, textures, and the materials of ground, walls and roofs.
import * as T from "../vendor/three-lite.js";
import { U, mat, depthMat } from "./glsl.js";
import { KERBS } from "../../shared/kerbs.js";
import { EDGES } from "../../shared/edges.js";
import { RISE } from "../../shared/raised.js";

export const scene = new T.Scene(), shadowScene = new T.Scene(); scene.matrixWorldAutoUpdate = true; shadowScene.matrixWorldAutoUpdate = false;
// Every caster gets a twin in the shadow scene that shares its geometry and world matrix.
export function cast(mesh, dm) { const m = mesh.isInstancedMesh ? new T.InstancedMesh(mesh.geometry, dm, 0) : new T.Mesh(mesh.geometry, dm); if (mesh.isInstancedMesh) { m.instanceMatrix = mesh.instanceMatrix; m.count = mesh.count; m.boundingSphere = mesh.boundingSphere; } m.matrixWorld = mesh.matrixWorld; m.matrixAutoUpdate = false; m.frustumCulled = mesh.frustumCulled; mesh.twin = m; shadowScene.add(m); return mesh; }
export function texture(img, { mip = true, wrap = T.ClampToEdgeWrapping, aniso = 8 } = {}) { const t = new T.Texture(img); t.colorSpace = T.NoColorSpace; t.flipY = false; t.generateMipmaps = mip; t.minFilter = mip ? T.LinearMipmapLinearFilter : T.LinearFilter; t.magFilter = T.LinearFilter; t.wrapS = t.wrapT = wrap; t.anisotropy = aniso; t.needsUpdate = true; return shed(t); }
// Once a picture is on the graphics card its decoded copy in memory is let go. Only its size is kept.
export function shed(t) { t.onUpdate = () => { const i = t.image; if (i?.close) { t.image = { width: i.width, height: i.height }; i.close(); } else if (i?.getContext) { t.image = { width: i.width, height: i.height }; i.width = i.height = 0; } }; return t; }

// ---- ground ---------------------------------------------------------------------------------------------------------
const GVS = /* glsl */`in vec3 position; in vec2 nrm; out vec3 vR; out vec3 vN; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vR = w.xyz - cameraPosition; vN = vec3(nrm, sqrt(max(1. - dot(nrm, nrm), .02))); gl_Position = project(vR); }`;
// The strips of raised kerbs (raised.js) are drawn with the ground's own shader, so that they look the same as the land they stand on. vK: the direction away from the road, metres from
// its edge, and how far up the face. Kerbs sink into the ground between the two distances in uRise, where they are a pixel high; uUp is 1 for a block that has its strips.
const KVS = /* glsl */`in vec4 position, nrm; in vec2 up; uniform vec2 uRise; uniform float uUp, uBake; out vec3 vR; out vec3 vN; out vec4 vK; void main(){ vec4 w = modelMatrix * vec4(position.xyz, 1.); float k = uUp * (1. - smoothstep(uRise.x, uRise.y, distance(w.xyz, cameraPosition))); if (uBake > .5) k = uUp;
  w.z += (up.x * .255 - .05) * k - .05 * (1. - k); vR = w.xyz - cameraPosition; vN = vec3(nrm.xy, sqrt(max(1. - dot(nrm.xy, nrm.xy), .02))); vK = vec4(nrm.zw, position.w * .001, up.y); gl_Position = project(vR); }`;
const GFS = KERBS + EDGES + /* glsl */`
#ifdef STRIP
in vec4 vK;
#endif
uniform vec2 uRise, uTurf; uniform float uUp, uBake, uLawn;
in vec3 vR; in vec3 vN; uniform sampler2D uGA, uMid, uFar; uniform float uLevel, uPlain; uniform vec4 uMidB, uFarB;
vec3 img(sampler2D t, vec2 u){ vec3 c = texture(t, u).rgb; return c * c * .25; }
// A lawn: lush and dry parts some twenty metres wide, patches of a few metres, and tufts, round a colour from the satellite picture. "look" is 0 for the plain colour that the blades of turf.js take.
float soil(vec3 alb){ return smoothstep(.86, .98, alb.g / max(alb.r, .002)); }     // 0 where the picture shows bare earth
vec3 lawn(vec2 p, vec3 alb, float lush, float look, float up){
  float big = texture(uNoise, p * .0113 + .37).r, mid = texture(uNoise, mat2(.8, .6, -.6, .8) * p * .0473 + .11).r * .5 + texture(uNoise, mat2(.28, -.96, .96, .28) * p * .0291 + .53).r * .5, tuft = mix(texture(uNoise, mat2(.6, .8, -.8, .6) * p * .37 + .2).r, texture(uNoise, mat2(.96, .28, -.28, .96) * p * .213 + .6).r, .5), weed = texture(uNoise, p * .043 + .7).r, l = dot(alb, vec3(.3, .6, .1));
  vec3 g = mix(vec3(.052, .098, .024), vec3(.112, .142, .040), smoothstep(.3, .7, big * .6 + mid * .4)); g = mix(g, vec3(.185, .165, .075), .55 * smoothstep(.54, .72, big * .45 + mid * .55)); g = mix(g, vec3(.040, .088, .030), .5 * smoothstep(.58, .66, weed));
  g = mix(alb, mix(g * clamp(l / .095, .6, 1.5), alb, .42), lush); if (look < .5) return g; return g * (.3 + 1.4 * tuft) * mix(.98, 1.2, (1. - up) * (1. - up));
}
void main(){
  vec3 w = vR + cameraPosition; clipLow(w.z); vec3 N = normalize(vN), V = -normalize(vR); float d = length(vR), ao = 1., gl = 0.;
  vec2 fu = vec2(w.x - uFarB.x, uFarB.y - w.y) / uFarB.zw, mu = vec2(w.x - uMidB.x, uMidB.y - w.y) / uMidB.zw, cu = coreUV(w.xy);
  float g1 = texture(uNoise, w.xy * .43).g, g2 = texture(uNoise, w.xy * .037).r, g3 = texture(uNoise, w.xy * .0061).r;
  vec3 far = img(uFar, fu), alb = far; float em = 0.;
  if (uLevel < 1.5) { vec2 e = min(mu, 1. - mu); alb = mix(far, img(uMid, mu), smoothstep(0., .02, min(e.x, e.y))); }
  float veg = smoothstep(.0, .035, alb.g - alb.r * .92), ploughed = 0.; vec4 baked = vec4(0.);
  alb *= mix(1., .55 + .9 * g2, .5) * mix(1., .75 + .5 * g1, exp(-d / 400.));
  vec3 land = alb;     // before autumn colours it
  if (uFall > .5) { float bright = smoothstep(.035, .085, alb.g); alb = mix(alb, alb.g * mix(vec3(1.75, 1.12, .30), vec3(1.75, .62, .24), smoothstep(.42, .6, g2)), veg * (.25 + .5 * bright) * smoothstep(.25, .6, g3 + .35 * g2)); }
  float rock = smoothstep(.80, .62, N.z) ; alb = mix(alb, vec3(.16, .155, .145) * (.5 + g2 + .4 * g1), rock * .8);
  vec2 ce = min(cu, 1. - cu); float core = step(-.0005, min(ce.x, ce.y));
  if (core > 0.) {
    vec3 a = (texture(uGA, cu).rgb - .50196) * 10.625, b = texture(uGB, cu).rgb; float wide = max(fwidth(w.x) + fwidth(w.y), .02), px = min(wide, 4.);   // the maps only know the first five metres from an edge
    float curb, sure = surveyed(w.xy, a.r, a.g, a.b, curb); if (sure <= 0. && uPlain < .5) curb = roadEdge(w.xy, a.r, a.g, a.b);
    float up = uUp * (1. - smoothstep(uRise.x, uRise.y, d)), face = 0.;
    #ifdef STRIP
    if (vK.z < .3) a.r = -vK.z; face = step(vK.z, .002);
    #endif
    #define M(v) smoothstep(-px - .12, px + .12, v)
    float road = smoothstep(-px * .5 - .02, px * .5 + .02, a.r), paved = mix(M(a.g), smoothstep(-px * .5 - .02, px * .5 + .02, a.g), sure), green = M(a.b), sett = smoothstep(.35, .65, b.r), forest = smoothstep(.35, .65, b.g); ao = b.b * b.b * .15 + b.b * .85;
    float near = exp(-d / 90.);
    vec3 grit = vec3(.165, .16, .15) * (.72 + .5 * g2 + .25 * g1 * near);
    vec3 c = mix(grit, alb * 1.05, 1.);
    // joints between slabs and setts
    vec2 q = w.xy * mat2(.8, .6, -.6, .8); vec2 sl = q / vec2(.62, .42); sl.x += .5 * floor(mod(sl.y, 2.)); vec2 sf = abs(fract(sl) - .5); float fs = fwidth(q.x) + fwidth(q.y), joint = smoothstep(.46, .5, max(sf.x, sf.y)) * (1. - smoothstep(.05, .25, fs));
    vec3 pave = vec3(.27, .262, .25) * (.75 + .28 * hash(floor(sl)) * near + .4 * g2) * (1. - .45 * joint);
    if (uPlain > .5) { vec2 e = abs(fract(q / 1.5) - .5); pave = vec3(.29, .275, .25) * (.72 + .4 * g2 + .3 * (g1 - .5) * near) * (1. - .3 * smoothstep(.485, .498, max(e.x, e.y)) * (1. - smoothstep(.03, .15, fs))); }     // poured concrete, where the paving is known
    vec2 st = q / vec2(.2, .125); st.x += .5 * floor(mod(st.y, 2.)); vec2 tf = abs(fract(st) - .5); float sj = smoothstep(.34, .5, max(tf.x, tf.y)) * (1. - smoothstep(.03, .12, fs));
    vec3 cob = vec3(.215, .205, .195) * (.62 + .5 * mix(.5, hash(floor(st)), 1. - smoothstep(.03, .16, fs)) + .32 * g2) * (1. - .6 * sj);
    vec3 grass = mix(vec3(.075, .115, .028), vec3(.12, .14, .045), g2) * (.65 + .7 * mix(.5, g1, near)); grass = mix(grass, alb, .68); if (uLawn > .5) grass = lawn(w.xy, mix(land, alb, .4), soil(land), 1. - uBake, V.z) * (1. - .34 * uTurf.y * (1. - uBake) * (1. - smoothstep(uTurf.x * .45, uTurf.x, d))) * mix(1., .72 + .56 * g1, near); if (uWinter > .5) grass *= vec3(1.02, .84, .8);
    vec3 litter = mix(vec3(.05, .055, .025), vec3(.09, .075, .04), g1) * (.6 + g2); if (uFall > .5) { vec2 lp = w.xy * 6.; float lh = hash(floor(lp)), ls = step(length(fract(lp) - .5), .36); vec3 lc = lh > .965 ? vec3(.25, .13, .02) : lh > .93 ? vec3(.2, .055, .015) : vec3(.1, .05, .02); grass = mix(grass, lc, step(.9, lh) * ls * near * smoothstep(.4, .62, g2)); litter = mix(litter, mix(vec3(.15, .07, .02), vec3(.09, .045, .02), g1), .6); }
    baked = vec4(sqrt(clamp(uWinter > .5 ? mix(grass, grass * vec3(1.12, .88, .68), .7) : grass, 0., 1.)), green * smoothstep(.2, .8, soil(land)) * (1. - road) * (1. - paved) * (1. - rock) * (1. - .85 * forest) * mix(1., smoothstep(.2, .36, -a.r), step(.3, curb)));
    vec3 asph = vec3(.062, .063, .067) * (.9 + .2 * g2 + .5 * (g1 - .5) * near); 
    c = mix(c, grass, green); c = mix(c, litter, forest * (1. - paved) * (1. - road)); c = mix(c, pave, paved); c = mix(c, asph, road);
    c = mix(c, cob, sett * max(road, paved));
    // The edge of the road: a kerb with its gutter where there is a pavement within three metres, else a worn strip between the asphalt and the grass.
    if (d < 260. && a.r > -1. && a.r < 2.5) {
      vec2 wx = dFdx(w.xy), wy = dFdy(w.xy); float rx = dFdx(a.r), ry = dFdy(a.r), dt = wx.x * wy.y - wx.y * wy.x; vec2 o = -vec2(rx * wy.y - ry * wx.y, ry * wx.x - rx * wy.x) / (abs(dt) < 1e-7 ? 1e-7 : dt); o /= max(length(o), .5);
      #ifdef STRIP
      o = normalize(vK.xy); curb = 1.;
      #endif
      float e = -a.r, aa = px * .5 + .008;
      float g0 = (textureLod(uGA, coreUV(w.xy + o * (.9 - e)), 0.).g - .50196) * 10.625, g1b = (textureLod(uGA, coreUV(w.xy + o * (2.8 - e)), 0.).g - .50196) * 10.625, town = max(curb, smoothstep(-.5, .1, max(g0, g1b)) * (1. - sure)) * exp(-d / 200.);
      float kb = smoothstep(-aa, aa, e) * smoothstep(.17 + aa, .17 - aa, e), pan = smoothstep(-.42 - aa, -.42 + aa, e) * smoothstep(aa, -aa, e), lip = smoothstep(.035 + aa, .02, abs(e + .02)) * min(1., .05 / max(px, .02));
      c = mix(c, vec3(.2, .197, .19) * (.8 + .35 * g2), pan * town * .75); c = mix(c, vec3(.33, .325, .31) * (.85 + .25 * g2), kb * town); c *= 1. - mix(.55, .3, up) * lip * town * (1. - face);
      #ifndef STRIP
      // the shadow a raised kerb throws on the road
      float reach = uSun.z > .02 ? min(2.3, ${RISE} * dot(o, uSun.xy) / uSun.z) : 0.; if (a.r > -.02) inSun = 1. - up * step(.01, reach) * smoothstep(.3, .7, curb) * smoothstep(reach + aa + .01, reach - aa - .01, a.r);
      #endif
      float worn = smoothstep(-aa, aa, e) * smoothstep(.55, .2, e + (g1 - .5) * .35) * green * (1. - town); c = mix(c, vec3(.15, .135, .105) * (.7 + .5 * g1), worn * .7);
    }
    float hard = max(road, paved); c = mix(c, vec3(.16, .155, .145) * (.5 + g2 + .4 * g1), rock * (1. - hard)); alb = mix(c, alb, .85 * smoothstep(3., 16., wide));
    // Roads are ploughed and salted, bare from kerb to kerb in all weather; pavements and yards keep some of the snow.
    ploughed = max(road, smoothstep(-px - .2, px + .2, a.r)); noSnow = max(ploughed, paved * (.55 + .3 * smoothstep(.4, .6, g2)));
    gl = max(uWet * hard, uSnow * ploughed * .5) * (.18 + .55 * smoothstep(.42, .62, g2)); alb *= 1. - max(.5 * uWet * hard, .25 * uSnow * ploughed);
    // streets the lamp map does not reach are still drivable at night: a faint glow along carriageways
    em = uNight * road * .012;
    N = normalize(N + vec3(texture(uNoise, w.xy * .21).ba - .5, 0.) * (green * .5 + .08) * near);
    #ifdef STRIP
    // the face of the kerb: concrete, darker towards the gutter, with a rounded nose
    if (face > .5) { ploughed = 1.; alb = vec3(.33, .325, .31) * (.8 + .3 * g2 + .3 * (texture(uNoise, (w.xy - vK.xy * vK.w * .5) * .43).g - .5) * near) * mix(.62, 1., smoothstep(0., .6, vK.w)); N = normalize(vec3(-normalize(vK.xy), .1 + 1.2 * smoothstep(.75, 1., vK.w))); ao = .85; gl = .2 * uWet; alb *= 1. - .4 * uWet; noSnow = 1.; em = 0.; }
    #endif
  } else ao = .92;
  if (uBake > .5) { outC = baked; return; }
  if (uWinter > .5) alb = mix(alb, alb * vec3(1.12, .88, .68), .7 * (1. - ploughed));
  alb = max(alb, vec3(.022, .024, .018)); float wet = uLevel > 1.5 ? smoothstep(.2, .8, (1. - texture(uFar, fu).a) * 2.) : 0.; noSnow = max(noSnow, wet); vec3 c = lit(alb, N, w, V, ao, gl, 0.) + em * vec3(1., .7, .4);
  if (wet > 0.) { vec2 s = (texture(uNoise, w.xy / 61. + uTime * .004).ba - .5) * .06; vec3 W = normalize(vec3(-s, 1.)), R = reflect(-V, W); R.z = abs(R.z) + .01; float F = .02 + .6 * pow(1. - max(dot(W, V), 0.), 5.); c = mix(c, mix(vec3(.03, .036, .026) * (uAmbU * 1.5 + uSunC * max(uSun.z, 0.) * .7), sky(R), F), wet); }
  outC = finish(c, vR); }`;
const DVS = /* glsl */`in vec3 position; void main(){ gl_Position = project((modelMatrix * vec4(position, 1.)).xyz - cameraPosition); }`;
export const plainDepth = depthMat(DVS);
// The ground's material. Level 1 is the detailed ground of a block, 2 the coarse land around; `box` is what tex.mid covers, `more` replaces uniforms.
export const kerbU = { uKerb: { value: null }, uKerbB: { value: new T.Vector4() } };     // filled in by main.js
export const edgeU = { uEdge: { value: null }, uEdgeB: { value: new T.Vector4() } };     // also filled in by main.js, where surveyed outlines exist
export const TOPS = 3;     // the layer of what turf.js draws into its map of the ground
export const turfU = { uTurf: { value: new T.Vector2(1, 0) }, uBake: { value: 0 }, uLawn: { value: 0 } };     // turf.js: how far the blades of grass reach and whether there are any; whether the ground is being drawn for their map; whether lawns are varied
export const riseU = { uRise: { value: new T.Vector2(90, 150) } };     // between these distances from the camera the raised kerbs come down
export const stripMat = (tex, box, more) => mat(KVS, "#define STRIP\n" + GFS, { ...groundU(tex, 1, box), ...more });
export const groundMat = (tex, level, box, more = {}) => mat(GVS, GFS, { ...groundU(tex, level, box), ...more });
const groundU = (tex, level, box) => ({ ...kerbU, ...edgeU, ...riseU, ...turfU, uUp: { value: 0 }, uGA: { value: tex.ga }, uMid: { value: tex.mid }, uFar: { value: tex.far }, uLevel: { value: level }, uPlain: { value: 0 }, uMidB: { value: new T.Vector4(box[0], box[3], box[2] - box[0], box[3] - box[1]) } });

// ---- buildings ------------------------------------------------------------------------------------------------------
const BHEAD = /* glsl */`uniform highp sampler2D uB; vec4 bt(int b, int k){ return texelFetch(uB, ivec2((b % 512) * 4 + k, b / 512), 0); }`;
export const WVS = BHEAD + /* glsl */`
in vec4 position; in vec4 fac; in vec2 nrm; out vec3 vR; out vec2 vP; out float vTop; flat out vec2 vN; flat out float vW, vSl; flat out vec3 vCol; flat out vec4 vB; flat out float vId; flat out vec4 vO; flat out vec3 vTwo;
void main(){ int b = int(position.w); vec4 w = modelMatrix * vec4(position.xyz, 1.); vec4 c = bt(b, 0), h = bt(b, 2); vO = bt(b, 3); vec3 two = mod(floor(vec3(vO.y / 65536., vO.y / 256., vO.y)), 256.) / 255.; vTwo = two * two; vCol = c.rgb; vB = vec4(c.w, h.w, bt(b, 1).w, h.z - h.x); vId = float(b);
  vR = w.xyz - cameraPosition; vP = vec2(fac.x / 80., w.z - h.x); vW = fac.y / 80.; vTop = modelMatrix[3].z + fac.z / 80. - h.x; vSl = fac.w / 3000.; vN = normalize(nrm); gl_Position = project(vR); }`;
export const WFS = /* glsl */`
in vec3 vR; in vec2 vP; in float vTop; flat in vec2 vN; flat in float vW, vSl; flat in vec3 vCol; flat in vec4 vB; flat in float vId; flat in vec4 vO; flat in vec3 vTwo;
float box(vec2 p, vec2 a, vec2 b, vec2 f){ vec2 l = clamp((p - a) / f + .5, 0., 1.) * clamp((b - p) / f + .5, 0., 1.); return l.x * l.y; }
void main(){
  vec3 w = vR + cameraPosition; clipLow(w.z); vec3 N = vec3(vN, 0.), V = -normalize(vR), Tn = vec3(-vN.y, vN.x, 0.); float d = length(vR); int st = int(vB.x + .5); float fh = vB.y, seed = vB.z, H = vB.w, u = vP.x, z = vP.y;
  vec2 f = max(vec2(fwidth(u), fwidth(z)), 1e-4); vec3 vt = vec3(dot(V, Tn), V.z, max(dot(V, N), .12));
  float g1 = texture(uNoise, vec2(u, z) * .35 + seed).g, g2 = texture(uNoise, vec2(u * .05 + seed, z * .021)).r; vec3 base = vCol, a = base; float gl = 0.; vec3 em = vec3(0);
  vec3 trim = mix(vec3(.72, .71, .68), base * .55, step(.86, fract(seed * 7.3)));
  // wall finish. Where the records tell the material: 1 brick, 2 boards, 3 brick below and boards above, 4 stucco, 5 stone, 6 boards in one colour below and another above, 7 boards with the gables in a second colour
  int mk = int(vO.x + .5), mt = mk & 7; bool own = mt > 0; float eaves = fh * floor((H - .4) / fh + .25) + .4, split = H > fh * 1.75 + .4 ? fh + .4 : 1.25;
  if (own) {
    if (mt == 3 || mt == 6) { base = z < split ? vCol : vTwo; a = base; trim = vec3(.72, .71, .68); } if (mt == 7 && abs(vSl) > .15 && z > vTop - (vSl > 0. ? vSl * u : -vSl * (vW - u)) - .1) { base = vTwo; a = base; trim = vec3(.72, .71, .68); } if (mt == 1 || mt == 5) { trim = vec3(.72, .71, .68); if (z > min(eaves, split * 2.2) + .15 && fract(seed * 23.) < .55) { base = vTwo; a = base; } }
    bool boards = mt == 2 || mt >= 6 || base != vCol;
    if (boards) { float q = fract(z / .18), fd = 1. - smoothstep(.25, .9, f.y / .18); a *= 1. - .3 * smoothstep(.8, .97, q) * fd; N = normalize(N + vec3(0, 0, -.14 * fd * (q - .3))); float e = min(u, vW - u); a = mix(a, trim, clamp((.1 - e) / f.x + .5, 0., 1.) * step(2., vW)); }
    else if (mt == 1 || mt == 3) { vec2 q = vec2(u, z) / vec2(.215, .075); q.x += .5 * floor(mod(q.y, 2.)); vec2 e = abs(fract(q) - .5); float fd = 1. - smoothstep(.02, .1, f.y), pale = smoothstep(.35, .55, base.g); a *= mix(1., (.72 + .5 * hash(floor(q))) , fd * (1. - .8 * pale)); a = mix(a, mix(vec3(.38, .33, .29), a * .82, pale), fd * .6 * smoothstep(.40, .47, max(e.x * 1.02, e.y * .92))); a = mix(a, mix(a, vec3(.33, .28, .25), .13 * (1. - pale)), 1. - fd); a *= .82 + .34 * g1; }
    else if (mt == 5) { vec2 b = vec2(u, z) / vec2(.62, .27); b.x += .5 * floor(mod(b.y, 2.)); vec2 bf = abs(fract(b) - .5); float fd = 1. - smoothstep(.1, .4, f.y); a *= mix(1., (.68 + .6 * hash(floor(b))) * (1. - .35 * smoothstep(.41, .5, max(bf.x, bf.y))), fd); }
    if (mt == 3 || mt == 6) a = mix(a, trim, clamp((.07 - abs(z - split)) / f.y + .5, 0., 1.)); a = mix(a, trim, clamp((.2 - (vTop - z)) / f.y + .5, 0., 1.));
  }
  else if (st == 0 || st == 5) { float q = fract(z / .16), fd = 1. - smoothstep(.25, .9, f.y / .16); a *= 1. - .34 * smoothstep(.78, .97, q) * fd; N = normalize(N + vec3(0, 0, -.16 * fd * (q - .3))); if (st == 0) { float e = min(u, vW - u); a = mix(a, trim, clamp((.13 - e) / f.x + .5, 0., 1.) * step(2., vW)); } }
  else if (st == 3) { float q = fract(u / .3); a *= 1. - .25 * smoothstep(.6, .9, q) * (1. - smoothstep(.2, .8, f.x / .3)); }
  else if (st == 4) { vec2 b = vec2(u, z) / vec2(.85, .42); b.x += .5 * floor(mod(b.y, 2.)); vec2 bf = abs(fract(b) - .5); float fd = 1. - smoothstep(.15, .5, f.y); a *= mix(1., (.78 + .4 * hash(floor(b))) * (1. - .3 * smoothstep(.42, .5, max(bf.x, bf.y))), fd); }
  else if (st == 1) { float q = abs(z - .4 - fh); a = mix(a, a * 1.18, clamp((.1 - q) / f.y + .5, 0., 1.)); a = mix(a, a * 1.12, clamp((.35 - (vTop - z)) / f.y + .5, 0., 1.)); }
  a *= .8 + .25 * g2 + .16 * (g1 - .5) * exp(-d / 60.) ;
  float pl = own && mt != 2 && mt != 4 ? 0. : clamp((.38 - z) / f.y + .5, 0., 1.) * (st == 5 ? 0. : 1.); a = mix(a, vec3(.17, .165, .155) * (.8 + .5 * g2), pl);
  // windows
  float bw = 2.35, ww = 1.02, wh = 1.28, sill = .92, ins = .1;
  if (st == 1) { bw = 2.5; ww = 1.14; wh = 1.95; sill = .85; ins = .16; } else if (st == 2) { float k = fract(seed * 3.7); bw = k < .4 ? 1.45 : k < .7 ? 3.1 : 2.2; ww = k < .4 ? 1.3 : k < .7 ? 2.75 : 1.25; wh = k < .4 ? 2.5 : 1.85; sill = k < .4 ? .55 : .85; ins = .12; } else if (st == 3) { bw = 5.5; ww = 3.6; wh = 1.3; sill = 2.3; }
  float z1 = z - .4, fl = floor(z1 / fh), n = floor((vW - .5) / bw);
  bool shop = st == 1 && fl < .5 && H > 9. && vW > 5. && fract(seed * 13.1) < .5;
  if (shop) { n = max(floor(n * .6), 1.); }
  float doorAt = -1., gateAt = -1.; if (own && dot(vN, vec2(-sin(vO.z), cos(vO.z))) > .97 && abs(vW - mod(vO.w, 256.) * .15) < .16) { float q = floor(vO.w / 256.); doorAt = mod(q, 16.); gateAt = floor(q / 16.); }
  if (st != 4 && st != 5 && n > .5 && z1 > 0.) {
    float cell = (vW - .3) / n, ci = floor((u - .15) / cell), cu = u - .15 - (ci + .5) * cell, cz = z1 - fl * fh;
    if (shop) { ww = cell * .84; wh = 2.55; sill = .3; } else ww = min(ww, cell * .86);
    float topc = vTop - .4 + vSl * -cu, need = fl * fh + sill + wh + .12 + abs(vSl) * ww * .5;
    if (ci >= 0. && ci < n && fl >= 0. && need < topc && !(fl < .5 && (ci == doorAt || ci == gateAt))) {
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
      if (mk > 7) { vec2 sp = vec2(abs(p.x) - ww * .5 - .13, p.y); float sh = box(sp, vec2(0., sill), vec2(.36, sill + wh), f) * step(ww + 1.2, cell + .15); vec3 sc = fract(seed * 5.7) < .4 ? vec3(.02) : fract(seed * 5.7) < .7 ? vec3(.03, .06, .045) : fract(seed * 5.7) < .85 ? vec3(.03, .05, .1) : vec3(.13, .025, .02); a = mix(a, sc * (1. - .3 * step(.5, fract(z / .07)) * (1. - smoothstep(.02, .06, f.y))), sh); }
      em = gc * glass * (1. - mull); gl = glass * (1. - mull); a *= 1. - gl;
    }
    if (shop && cz > 3. && cz < 3.42) { vec3 sg = mix(vec3(.05, .07, .06), vec3(.24, .05, .04), step(.6, fract(seed * 31.))); a = mix(a, sg, .85); }
  }
  // a door now and then
  if (!shop && !own && (st == 0 || st == 1) && vW > 4.) { float c = vW * (.25 + .5 * fract(seed * 5.1)), k = box(vec2(u, z), vec2(c - .55, 0.1), vec2(c + .55, 2.3), f), t = box(vec2(u, z), vec2(c - .68, 0.1), vec2(c + .68, 2.45), f); a = mix(a, trim, max(t - k, 0.)); em *= 1. - t; a = mix(a, mix(vec3(.05, .1, .07), vec3(.16, .05, .03), fract(seed * 17.)) * .9, k); }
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
