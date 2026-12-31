#!/usr/bin/env bash
# What somebody meets the first time: a new app from its framework's own
# starter, one API route that gives a stranger people's email addresses, and the
# published package run on it with npx. Run by .github/workflows/first-run.yml.
#   scripts/first-run.sh <framework> [version of validationroom]
# A version that is a path to a built cli.js runs that in place of the package.
set -uo pipefail
framework="$1"
version="${2:-latest}"
if [ -f "$version" ]; then run=(node "$(realpath "$version")"); else run=(npx -y "validationroom@$version"); fi
work="$(mktemp -d)"
cd "$work" || exit 1
export CI=1 npm_config_yes=true NEXT_TELEMETRY_DISABLED=1 ASTRO_TELEMETRY_DISABLED=1 NUXT_TELEMETRY_DISABLED=1
people='[{ id: 1, name: "Test One", email: "one@example.test" }]'
make() { mkdir -p "$(dirname "$1")" && cat > "$1"; }

case "$framework" in
  next)
    npx create-next-app@latest app --ts --app --no-eslint --no-tailwind --no-src-dir --use-npm --yes --disable-git
    cd app || exit 1
    make app/api/people/route.ts <<< "export async function GET() { return Response.json($people); }"
    ;;
  next-pages)
    npx create-next-app@latest app --ts --no-app --no-eslint --no-tailwind --no-src-dir --use-npm --yes --disable-git
    cd app || exit 1
    make pages/api/people.ts <<< "export default function handler(req: any, res: any) { res.status(200).json($people); }"
    ;;
  sveltekit)
    npx sv@latest create app --template minimal --types ts --no-add-ons --install npm
    cd app || exit 1
    make src/routes/api/people/+server.ts <<< "import { json } from '@sveltejs/kit'; export function GET() { return json($people); }"
    ;;
  nuxt)
    npx nuxi@latest init app --template minimal --packageManager npm --gitInit false --no-modules
    cd app || exit 1
    make server/api/people.get.ts <<< "export default defineEventHandler(() => ($people));"
    ;;
  react-router)
    npx create-react-router@latest app --yes --install --no-git-init
    cd app || exit 1
    make app/routes/people.ts <<< "export function loader() { return Response.json($people); }"
    make app/routes.ts <<< 'import { type RouteConfig, index, route } from "@react-router/dev/routes"; export default [index("routes/home.tsx"), route("api/people", "routes/people.ts")] satisfies RouteConfig;'
    ;;
  astro)
    npx create-astro@latest app --template minimal --install --no-git --yes
    cd app || exit 1
    make src/pages/api/people.ts <<< "export const prerender = false; export const GET = () => Response.json($people);"
    ;;
  nest)
    npx @nestjs/cli@latest new app --package-manager npm --skip-git --strict
    cd app || exit 1
    npm pkg set scripts.dev="nest start"
    make src/app.controller.ts <<< "import { Controller, Get } from '@nestjs/common'; @Controller('api') export class AppController { @Get('people') people() { return $people; } }"
    ;;
  express | hono | fastify)
    mkdir app && cd app || exit 1
    npm init -y > /dev/null
    npm pkg set type=module scripts.dev="node server.js"
    npm i "$framework" @hono/node-server
    case "$framework" in
      # The routes are in a file of their own and mounted under /api, as most real servers have them.
      express)
        make people.js <<< "import { Router } from 'express'; const router = Router(); router.route('/').get((req, res) => res.json($people)); export default router;"
        make server.js <<< "import express from 'express'; import people from './people.js'; const app = express(); app.use('/api/people', people); app.listen(process.env.PORT ?? 3000);"
        ;;
      hono)
        make people.js <<< "import { Hono } from 'hono'; export const people = new Hono(); people.get('/people', (c) => c.json($people));"
        make server.js <<< "import { Hono } from 'hono'; import { serve } from '@hono/node-server'; import { people } from './people.js'; const app = new Hono(); app.route('/api', people); serve({ fetch: app.fetch, port: Number(process.env.PORT ?? 3000) });"
        ;;
      fastify)
        make people.js <<< "export default async function people(fastify) { fastify.get('/people', async () => ($people)); }"
        make server.js <<< "import Fastify from 'fastify'; import people from './people.js'; const app = Fastify(); app.register(people, { prefix: '/api' }); app.listen({ port: Number(process.env.PORT ?? 3000) });"
        ;;
    esac
    ;;
  *) echo "No such framework: $framework"; exit 2 ;;
esac > "$work/make.log" 2>&1 || { tail -30 "$work/make.log"; echo "::error::Couldn't make the $framework app."; exit 1; }

# setsid, so the whole dev server can be stopped and not only npm.
setsid npm run dev > "$work/dev.log" 2>&1 &
server=$!
trap 'kill -- -"$server" 2>/dev/null' EXIT
# The address the server itself prints, which is what a person would open.
for _ in $(seq 1 60); do
  url="$(sed 's/\x1b\[[0-9;]*m//g' "$work/dev.log" | grep -oE 'http://(localhost|127\.0\.0\.1):[0-9]+' | head -1)"
  url="${url:-http://localhost:3000}"
  curl -fsS -o /dev/null "$url/api/people" 2>/dev/null && break
  sleep 1
done
if ! curl -fsS "$url/api/people" | grep -q "one@example.test"; then
  tail -30 "$work/dev.log"; echo "::error::The $framework app itself didn't start, so this says nothing about ValidationRoom."; exit 1
fi

# As a person would: no address given. It has to find the app by itself.
echo "=== $framework on $url"
"${run[@]}" map | tee "$work/map.log"
"${run[@]}" map --check --json > "$work/map.json"
echo "exit code of --check: $?"
if grep -q "/api/people" "$work/map.json" && grep -q "email" "$work/map.json"; then
  echo "- $framework: found the open route" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
else
  head -c 1500 "$work/map.json"
  echo "- $framework: **missed the open route**" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
  echo "::error::$framework: the map didn't show the open route."
  exit 1
fi

# Setup, for the agents that are set up by writing files. Claude Code's plugin needs the claude command.
wrong() { echo "- $framework: **setup went wrong**" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"; echo "::error::$framework: $1"; exit 1; }
"${run[@]}" setup --agent cursor,codex,other || wrong "setup didn't finish."
grep -q "hooks run cursor" .cursor/hooks.json && grep -q "hooks run codex" .codex/hooks.json && grep -q "validationroom map --check" AGENTS.md ||
  wrong "setup didn't write what it said it would."
"${run[@]}" setup --remove || wrong "setup --remove didn't finish."
if grep -qs validationroom .cursor/hooks.json .codex/hooks.json AGENTS.md; then wrong "setup --remove left something behind."; fi
echo "- $framework: set up, and taken out again" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
