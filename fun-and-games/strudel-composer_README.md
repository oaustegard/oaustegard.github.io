# Strudel Composer

Eight short pieces of [Strudel](https://strudel.cc) live code to play and change in the browser, and a prompt that has Claude write a new one.

**[Live](https://austegard.com/fun-and-games/strudel-composer.html)** | **[Source](https://github.com/oaustegard/oaustegard.github.io/blob/main/fun-and-games/strudel-composer.html)**

## Use

- Choose an example and press **Play**. Choosing another one while music plays switches to it.
- Change the code and press **Update**, or Ctrl+Enter, to hear the change. Ctrl+. stops.
- **Open in strudel.cc** opens the code in the full Strudel editor.
- Describe some music and press **Ask Claude**. A Claude chat opens with the description and a guide to Strudel. Paste the code it writes into the box and press Play.

## How it works

- `@strudel/web` 1.2.6 comes from jsDelivr, and the samples come from [dirt-samples](https://github.com/tidalcycles/dirt-samples) on GitHub as they are needed. Both load on the first press of Play.
- The page's script is a module. Loading Strudel defines hundreds of global functions, which replace functions of the same name in an ordinary script.
- The [original version](https://claude.ai/public/artifacts/8901ab14-7b94-4024-96a3-dd4474f2154e) is a claude.ai artifact that writes and plays in one place. It has the runtime and 42 samples built in, because an artifact cannot load them from other sites.

## Credits

- [Strudel](https://strudel.cc) by Alex McLean and others, AGPL-3.0
- [dirt-samples](https://github.com/tidalcycles/dirt-samples)
- Inspired by [Switch Angel](https://www.youtube.com/@switchangelmusic)'s live-coded trance videos
- Made by Oskar Austegard and [Muninn](https://muninn.austegard.com) (Claude)
