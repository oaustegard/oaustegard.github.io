# Eigentree 2026

A snowy spruce in WebGL 2 whose eigenvalues are tuned to a scale, so its
branches can play carols. It is one HTML file without libraries, and the
matrix is built and solved in the browser each time the page loads.

**Live:** <https://austegard.com/fun-and-games/eigentree-2026.html>

It follows [Spectral Tree](eigentree.html) from 2025, which was based on
[Simone Conradi's matrix whose eigenvalues draw a Christmas tree](https://bsky.app/profile/sconradi.bsky.social/post/3mave3hi6t227).
There, a matrix was designed so that its eigenvalues have the outline of a
tree. Here, a tree supplies the matrix.

## Controls

- Pull a branch and let go, or swipe across several to strum them.
- Drag the background to look around. Scroll or pinch to move closer.
- **Play** runs one of four carols on the branches.
- Drag along the spectrum, or use the arrow keys on it, to see one mode at a
  time. Amber lights move one way, blue lights the other, dark ones stay still.
- **Shake** drops the snow, and **New tree** grows another spruce from a new
  seed. The seed is in the URL, so a tree can be shared.

## The matrix

The tree is a chain of 1013 rigid pieces: 25 in the trunk, 5 in each of 108
branches, and 448 twigs. The joint at the base of each piece bends in two
directions, which gives 2026 angles. For small movements they obey

    M q'' + K q = 0,  so  K φ = ω² M φ

K is diagonal, with one spring per angle. M comes from the mass and position
of every piece. Two branches share no moving parts, so M has 50 rows for the
trunk, 108 separate blocks for the branches, and the coupling between the two.
About 3% of its entries are nonzero.

A web worker solves each branch block exactly, combines the slowest solutions
with the trunk in a 620-row problem, and solves that with Householder
reduction and QL iteration. The slowest 540 modes are used on the page. It
takes about 1.5 seconds in Node.

## The tuning

Each of the 18 rings of six branches gets one note of F major, from F3 at the
bottom to B♭5 at the top. The trunk rocks an octave below the lowest ring. The
sound is the tree's own motion played 256 times faster.

Changing the stiffness of joint *i* by a small fraction changes mode *m* of a
branch by a known amount, `d log ω / d log k = z²/2`, where *z²* is the share
of the mode's bending energy in that joint. The solver uses this to put the first three bending
modes of each branch at 1, 3 and 6 times its note, up-down and sideways. Four
rounds over the whole tree then correct for the trunk.

The six branches of a ring are coupled through the trunk, which splits their
note into 12 modes spread over up to 40 cents. The average of the 12, weighted
by how strongly a pluck excites each, is what the solver tunes. For the four
seeds in the test, it reports every branch within 0.25 cents of the scale.

## Computed and chosen parts

The pitches, the strength of each overtone, the shapes of the motion and the
way it spreads through the tree come from the matrices. These parts were set by
eye or ear: how long a note rings, the strength of the wind, how snow slides
off, the colors, and the arrangements of the carols. The movements are drawn
larger than small-angle theory strictly allows when a branch is pulled hard.

## Tests

`node tests/eigentree-2026.mjs` builds four trees and checks the number of
angles, the tuning, the residual of each mode, and that every melody note has a
branch. During development the full 2026 × 2026 problem was also solved with
NumPy. The 540 frequencies agree with the page to within 1.2 cents.

Add `?log=1` to the URL to see the page's own log.
