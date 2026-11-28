# The Lost Atlas

A dungeon crawl for Wesley, at wesley.felixflor.es. A gray fog called the Hush has made the
world forget, and dragged the pages of the Atlas down into the Deep. He fights down through
it with a sword and a bow, and every locked door on the way is a piece of how the world
works, to be worked out with his hands before it is ever written down: angles of reflection,
speeds that add up to a distance, numbers, color, history. Underneath runs one question, a
lens grinder's: is anything good or bad all by itself?

It runs in a browser, installs as an app, plays with no connection, and lets the people his
family invites join him with video, voice and text.

    npm install
    npm run dev        # the server on :3440 and the client on :3441, both on loopback
    npm test           # the rules: world, questions, every challenge played through a room
    npm run build
    npm run proof      # a throwaway copy, played start to finish in a muted browser
    sh ship.sh         # from main, on mac2019: test, build, prove, release, check from outside

Who may play is decided on the box that serves it:

    wesley-admin invite "Cousin Max"     # prints a link for one person
    wesley-admin list
    wesley-admin revoke "Cousin Max"     # turns the link off and signs its devices out
    wesley-admin progress "Wesley"       # what he has been practicing, and how it is going

New quests are written ahead of time by Claude and checked before they enter the game:

    npx tsx scripts/write-quests.ts core-3 --echoes 6 --picks 18 --about "volcanoes, the Silk Road"

How it is built, and why: `docs/HANDOFF.md`.
