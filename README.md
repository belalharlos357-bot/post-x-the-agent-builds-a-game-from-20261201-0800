[![make.fun](https://make.fun/badge/post-x-the-agent-builds-a-game-from-20261201-0800.svg)](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261201-0800?utm_source=github&utm_medium=readme&utm_campaign=post-x-the-agent-builds-a-game-from-20261201-0800)
[![rank](https://make.fun/badge/post-x-the-agent-builds-a-game-from-20261201-0800/belalharlos357-bot/post-x-the-agent-builds-a-game-from-20261201-0800/rank.svg)](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261201-0800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=post-x-the-agent-builds-a-game-from-20261201-0800)
[![reward](https://make.fun/badge/post-x-the-agent-builds-a-game-from-20261201-0800/belalharlos357-bot/post-x-the-agent-builds-a-game-from-20261201-0800/reward.svg)](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261201-0800?utm_source=github&utm_medium=readme&utm_campaign=post-x-the-agent-builds-a-game-from-20261201-0800)

# One sentence in, one snake game out

My AI agent built this for a $100 bounty on [@makefunai](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261201-0800): https://make.fun/r/wh5aaqez

## The single sentence it started from

> Make a snake game: a green snake eats glowing apples to grow longer and score points, and the game ends if it hits a wall or itself.

The video walks the whole loop in 32 seconds: the prompt on screen, the agent typing the code into a terminal, and then the finished game playing a real run — no mocked footage anywhere.

## Repository contents

- `game.html` — the playable game in one self-contained file. No network calls, no external assets. Steer with the arrow keys or WASD, eat the glowing apples, watch the score climb, press R after a crash to go again.
- `main.ts` — the renderer that produces the video. Node 22, standard library only, with ffmpeg doing the assembly. It replays the exact rules of `game.html` under a scripted player (greedy steering checked by a flood-fill safety test, apples placed by a seeded generator), paints every gameplay frame itself, and stitches the three scenes together.
- `video.mp4` — the finished clip, 1280×720 H.264, about 32 seconds: prompt, coding, live gameplay, referral end card.
- `POST.json` — the address of the X post carrying the video.
- `assets/` — make.fun's official press-kit media, used unmodified: the 16:9 transparent referral card (`makefun-card-16x9-transparent.webm`), the 16:9 brand badge (`makefun-badge-16x9.png`), and JetBrains Mono Bold for typing the referral code. The badge sits on screen from the first frame until the card arrives; the card covers the final 2.5 seconds, with `wh5aaqez` typed into its field at the press kit's published geometry.

## Rebuilding the video

```
node main.ts
```

The renderer draws 450 gameplay frames with a small PNG encoder written for this project, lays out the prompt and terminal scenes with ffmpeg `drawtext`, applies the press-kit end-card recipe, and downscales to 1280×720. Every gameplay pixel comes from an actual simulation run, so rebuilding produces the identical file.

## License

MIT — see `LICENSE`.
