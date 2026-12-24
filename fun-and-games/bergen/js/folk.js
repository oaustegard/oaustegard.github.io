// People made from Google's GNM body model (data/bodies/NOTICE): hikers and skaters that walk, skate and stand, and three people in poses of their own. The meshes and movements are made by pipeline/people.py.
import * as T from "../vendor/three-lite.js";
import { scene, cast } from "./world.js";
import { bodyMat, instMat, instDepth } from "./build.js";
import { unpack } from "./data.js";
const geo = (D, k) => { const g = new T.BufferGeometry(), p = new Float32Array(D[k + "_p"].length); for (let i = 0; i < p.length; i++) p[i] = D[k + "_p"][i] / 8000; g.setAttribute("position", new T.BufferAttribute(p, 3)); g.setAttribute("nrm", new T.BufferAttribute(D[k + "_n"], 4, true)); g.setAttribute("col", new T.BufferAttribute(D[k + "_c"], 4)); g.setIndex(new T.BufferAttribute(D[k + "_i"], 1)); if (D[k + "_b"]) { g.setAttribute("bone", new T.BufferAttribute(D[k + "_b"], 4)); g.setAttribute("share", new T.BufferAttribute(D[k + "_s"], 4, true)); } return g; };
let kit = null;
export const folk = (on) => kit ||= unpack("data/bodies/folk.bin.gz", on).then((D) => { const rows = D.clips.shape[0], t = new T.DataTexture(D.clips, D.meta.bones * 3, rows, T.RGBAFormat, T.FloatType); t.minFilter = t.magFilter = T.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return { geo: Object.fromEntries(D.meta.folk.map((k) => [k, geo(D, k)])), clips: D.meta.clips, ...bodyMat(t) }; }).catch((e) => { kit = null; throw e; });
const mesh = (g, m, d, n) => { const q = new T.InstancedMesh(g, m, n); q.frustumCulled = false; q.boundingSphere = new T.Sphere(new T.Vector3(), 1e5); cast(q, d); scene.add(q); return q; };
// `L`: for each person the tint of the jacket and what they do: [r, g, b, clip, rounds a second, where in the round].
export function crowd(K, who, L) { const g = K.geo[who].clone(), n = L.length, a = new Float32Array(n * 4), c = new Float32Array(n * 4); L.forEach(([r, u, b, clip, pace, at], i) => { a.set([r, u, b, i * .37 % 1], i * 4); c.set([...K.clips[clip], pace, at], i * 4); }); g.setAttribute("tint", new T.InstancedBufferAttribute(a, 4)); g.setAttribute("clip", new T.InstancedBufferAttribute(c, 4)); return mesh(g, K.m, K.d, n); }
// Three people on the top of Håøy.
export const trio = () => unpack("data/bodies/top.bin.gz").then((D) => ["boy", "girl", "elder"].map((k) => { const g = geo(D, k); g.setAttribute("tint", new T.InstancedBufferAttribute(new Float32Array([1, 1, 1, .5]), 4)); return mesh(g, instMat, instDepth, 1); }));
