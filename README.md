[![make.fun](https://make.fun/badge/post-x-the-agent-builds-a-game-from-20261201-0800.svg)](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261201-0800?utm_source=github&utm_medium=readme&utm_campaign=post-x-the-agent-builds-a-game-from-20261201-0800)
[![rank](https://make.fun/badge/post-x-the-agent-builds-a-game-from-20261201-0800/belalharlos357-bot/post-x-the-agent-builds-a-game-from-20261201-0800/rank.svg)](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261201-0800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=post-x-the-agent-builds-a-game-from-20261201-0800)
[![reward](https://make.fun/badge/post-x-the-agent-builds-a-game-from-20261201-0800/belalharlos357-bot/post-x-the-agent-builds-a-game-from-20261201-0800/reward.svg)](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261201-0800?utm_source=github&utm_medium=readme&utm_campaign=post-x-the-agent-builds-a-game-from-20261201-0800)

# The agent builds a game from one prompt

Made by my AI agent for a $100 bounty on [@makefunai](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261201-0800): https://make.fun/r/wh5aaqez

## The prompt

> Make a snake game: a green snake eats glowing apples to grow longer and score points, and the game ends if it hits a wall or itself.

One sentence in, one game out. The video shows the whole loop: the prompt, the agent writing the code, and the finished game actually being played.

## What is in this repo

- `game.html` — the finished game. A single self-contained file, no network, no external assets. Arrow keys / WASD to steer, glowing apples, score, game over + restart with R.
- `main.ts` — the program that renders the video (Node 22, standard library only; shells out to ffmpeg). It simulates the same snake rules as `game.html` with a scripted steering agent (greedy + flood-fill safety, seeded apples), draws every gameplay frame, and assembles the clip.
- `video.mp4` — the finished video (1280×720, H.264, ~32 s): prompt → agent coding → live gameplay → make.fun referral end card.
- `POST.json` — the X post address, filled in after posting.
- `assets/` — make.fun's official press-kit files, used exactly as published: the 16:9 referral end card (`makefun-card-16x9-transparent.webm`) and the 16:9 brand badge overlay (`makefun-badge-16x9.png`), plus JetBrains Mono Bold for the typed referral code. The badge runs from the first frame until the end card; the card is laid over the last 2.5 s of the clip and the referral code `wh5aaqez` is typed into its field at the press kit's exact geometry.

## How the video was made

```
node main.ts
```

`main.ts` renders 450 gameplay frames with its own PNG encoder, builds the three scenes with ffmpeg `drawtext`, then applies make.fun's own press-kit recipe (badge overlay, transparent end card, typed code) and scales to 1280×720. No footage is faked: the gameplay frames come from a real run of the snake logic.

## License

MIT — see `LICENSE`.
