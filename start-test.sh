# Starts a fresh test copy on http://localhost:8799 with a stand-in for Discord. Run it again to start over.
export NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1
kill $(cat /tmp/fd.pid /tmp/dev.pid 2>/dev/null) 2>/dev/null; rm -f /tmp/fd.pid /tmp/dev.pid
for i in $(seq 10); do curl -s -o /dev/null localhost:8799 || break; sleep 1; done
rm -rf .wrangler
npx wrangler d1 execute goblin-den --local --file schema.sql >/tmp/d1.log 2>&1 || tail -20 /tmp/d1.log
(node test/fake-discord.mjs >/tmp/fd.log 2>&1 & echo $! >/tmp/fd.pid)
(env -u HTTPS_PROXY -u HTTP_PROXY -u https_proxy -u http_proxy node node_modules/wrangler/bin/wrangler.js dev --port 8799 --test-scheduled >/tmp/dev.log 2>&1 & echo $! >/tmp/dev.pid)
for i in $(seq 40); do curl -s -o /dev/null localhost:8799 && break; sleep 1; done
curl -s -o /dev/null localhost:8799 && echo "Test copy ready on http://localhost:8799" || { echo "It did not start:"; tail -20 /tmp/dev.log; exit 1; }
