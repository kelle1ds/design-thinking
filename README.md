# Design thinking studio

A web app that walks a design team through six phases: empathize, define, ideate, prototype, test and implement. It is aimed at engineering senior design students, and can also be used in other courses and in industry.

**Status:** early prototype.

## Tools in each phase

| Phase | Tools |
|---|---|
| Empathize | Interview notes, empathy map |
| Define | Needs, measurable requirements |
| Ideate | Idea wall with voting, weighted Pugh matrix |
| Prototype | Prototype plan, build log |
| Test | Test results, feedback grid, log of going back a phase |
| Implement | Action plan, risk scoring (short FMEA) |

The Trace page links each user quote to a need, a requirement and a test result. The Report page turns a team's entries into a draft report.

## Run it

Open `index.html` in a browser. There is nothing to install or build. The fonts load from Google Fonts; without a connection, the app uses system fonts.

## Where work is saved

By default, work is saved only in the browser it was entered in. Use the project menu to back up a project or open a backup on another computer.

With accounts turned on, people sign in, join a team with a code, and edit shared projects together. Changes appear on teammates' screens as they are made, and if two people change the same card, the app asks which version to keep. This needs a free or paid [Supabase](https://supabase.com) project. See [SETUP.md](SETUP.md).

The sample project, including its people, quotes and measurements, is made up.

## Files

- `index.html`: the app
- `config.js`: the address of the database, empty by default
- `cloud.js`: accounts, teams and syncing
- `supabase/schema.sql`: database tables and access rules
- `tests/`: browser tests

## Planned next

- Photos in the build log
- Instructor view with comments
- Custom templates for other courses and industry
